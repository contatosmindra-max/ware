import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { assets, priceHistory } from "@/db/schema";
import { CORE_ASSETS, LIVE_AGE_MS, QUOTE_TTL_MS } from "@/lib/constants";
import type { Candle } from "@/lib/indicators";

export type QStatus = "LIVE" | "DELAYED" | "HISTORICAL" | "UNAVAILABLE";
export type Quote = {
  assetId: string;
  price: number | null;
  change24h: number | null;
  volume24h: number | null;
  marketCap: number | null;
  source: string;
  asOf: Date | null;
  status: QStatus;
};

const CG = "https://api.coingecko.com/api/v3";
const BN = "https://data-api.binance.vision/api/v3";
const SRC_CG = "CoinGecko";
const SRC_BN = "Binance Spot (public market data)";

function cgHeaders(): Record<string, string> {
  const k = process.env.COINGECKO_API_KEY;
  return k ? { "x-cg-demo-api-key": k, accept: "application/json" } : { accept: "application/json" };
}

async function getJson<T>(url: string, headers?: Record<string, string>): Promise<T> {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(9000), cache: "no-store" });
  if (!res.ok) throw new Error(`${res.status} ${url.split("?")[0]}`);
  return (await res.json()) as T;
}

export async function ensureCoreAssets() {
  const g = globalThis as { __wtCore?: boolean };
  if (g.__wtCore) return;
  await db
    .insert(assets)
    .values(CORE_ASSETS.map((a, i) => ({ id: a.id, symbol: a.symbol, name: a.name, category: a.category, binanceSymbol: a.binance, rank: i + 1 })))
    .onConflictDoNothing();
  g.__wtCore = true;
}

function statusOf(asOf: Date | null, hasTick: boolean): QStatus {
  if (!asOf) return "UNAVAILABLE";
  if (!hasTick) return "HISTORICAL";
  return Date.now() - asOf.getTime() <= LIVE_AGE_MS ? "LIVE" : "DELAYED";
}

type CgMarket = {
  id: string;
  current_price: number | null;
  total_volume: number | null;
  market_cap: number | null;
  price_change_percentage_24h: number | null;
  last_updated: string;
};

const lastAttempt = new Map<string, number>();
const inflight = new Map<string, Promise<void>>();

async function refreshTicks(ids: string[]) {
  const key = [...ids].sort().join(",");
  const existing = inflight.get(key);
  if (existing) return existing;
  const p = (async () => {
    if (Date.now() - (lastAttempt.get(key) ?? 0) < 15_000) return;
    lastAttempt.set(key, Date.now());
    try {
      const chunks: string[][] = [];
      for (let i = 0; i < ids.length; i += 100) chunks.push(ids.slice(i, i + 100));
      for (const c of chunks) {
        const data = await getJson<CgMarket[]>(
          `${CG}/coins/markets?vs_currency=usd&ids=${encodeURIComponent(c.join(","))}&per_page=250&price_change_percentage=24h`,
          cgHeaders(),
        );
        const rows = data
          .filter((d) => d.current_price != null)
          .map((d) => ({
            assetId: d.id,
            interval: "tick",
            ts: new Date(d.last_updated),
            close: String(d.current_price),
            volume: d.total_volume != null ? String(d.total_volume) : null,
            marketCap: d.market_cap != null ? String(d.market_cap) : null,
            change24h: d.price_change_percentage_24h != null ? String(d.price_change_percentage_24h) : null,
            source: SRC_CG,
          }));
        if (rows.length) await db.insert(priceHistory).values(rows).onConflictDoNothing();
      }
    } catch (e) {
      console.warn("[market] refresh failed:", (e as Error).message);
    }
  })().finally(() => setTimeout(() => inflight.delete(key), 0));
  inflight.set(key, p);
  return p;
}

async function latestRows(ids: string[], interval: string) {
  if (!ids.length) return [];
  const res = await db.execute(sql`
    select distinct on (asset_id) asset_id, close, volume, market_cap, change_24h, source, ts
    from price_history
    where interval = ${interval} and asset_id in (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})
    order by asset_id, ts desc`);
  return res.rows as { asset_id: string; close: string; volume: string | null; market_cap: string | null; change_24h: string | null; source: string; ts: Date }[];
}

/** Quotes with explicit provenance. Never fabricates a price. */
export async function getQuotes(ids: string[], opts?: { maxAgeMs?: number; noFetch?: boolean }): Promise<Record<string, Quote>> {
  const uniq = [...new Set(ids)];
  const out: Record<string, Quote> = {};
  if (!uniq.length) return out;
  const maxAge = opts?.maxAgeMs ?? QUOTE_TTL_MS;
  let ticks = await latestRows(uniq, "tick");
  const fresh = new Set(ticks.filter((r) => Date.now() - new Date(r.ts).getTime() <= maxAge).map((r) => r.asset_id));
  const stale = uniq.filter((i) => !fresh.has(i));
  if (stale.length && !opts?.noFetch) {
    await refreshTicks(uniq);
    ticks = await latestRows(uniq, "tick");
  }
  const tickMap = new Map(ticks.map((r) => [r.asset_id, r]));
  const missing = uniq.filter((i) => !tickMap.has(i));
  const dailyMap = new Map((await latestRows(missing, "1d")).map((r) => [r.asset_id, r]));
  for (const id of uniq) {
    const t = tickMap.get(id);
    const d = dailyMap.get(id);
    const r = t ?? d;
    if (!r) {
      out[id] = { assetId: id, price: null, change24h: null, volume24h: null, marketCap: null, source: "—", asOf: null, status: "UNAVAILABLE" };
      continue;
    }
    const asOf = new Date(r.ts);
    out[id] = {
      assetId: id,
      price: Number(r.close),
      change24h: r.change_24h != null ? Number(r.change_24h) : null,
      volume24h: r.volume != null ? Number(r.volume) : null,
      marketCap: r.market_cap != null ? Number(r.market_cap) : null,
      source: r.source,
      asOf,
      status: statusOf(asOf, !!t),
    };
  }
  return out;
}

export type Fx = { rate: number | null; asOf: Date | null; source: string };
/** BRL per 1 USD, derived from Tether quotes (USDT/BRL ÷ USDT/USD). */
export async function getFx(): Promise<Fx> {
  const rows = await latestRows(["usd-brl"], "fx");
  const r = rows[0];
  if (r && Date.now() - new Date(r.ts).getTime() < 10 * 60_000) return { rate: Number(r.close), asOf: new Date(r.ts), source: r.source };
  try {
    const d = await getJson<{ tether: { usd: number; brl: number } }>(`${CG}/simple/price?ids=tether&vs_currencies=usd,brl`, cgHeaders());
    if (d.tether?.usd && d.tether?.brl) {
      const rate = d.tether.brl / d.tether.usd;
      const ts = new Date();
      await db.insert(priceHistory).values({ assetId: "usd-brl", interval: "fx", ts, close: String(rate), source: `${SRC_CG} (USDT/BRL ÷ USDT/USD)` }).onConflictDoNothing();
      return { rate, asOf: ts, source: `${SRC_CG} (USDT)` };
    }
  } catch (e) {
    console.warn("[fx] failed:", (e as Error).message);
  }
  return r ? { rate: Number(r.close), asOf: new Date(r.ts), source: r.source } : { rate: null, asOf: null, source: "—" };
}

export type CandleResult = { candles: Candle[]; source: string; asOf: Date | null; status: QStatus; lineOnly: boolean; interval: string };
const candleCache = new Map<string, { at: number; v: CandleResult }>();

export async function getCandles(assetId: string, interval: "1h" | "4h" | "1d" = "1d", limit = 300): Promise<CandleResult> {
  const key = `${assetId}:${interval}:${limit}`;
  const hit = candleCache.get(key);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.v;
  const [asset] = await db.select().from(assets).where(eq(assets.id, assetId)).limit(1);
  let candles: Candle[] = [];
  let source = "";
  let lineOnly = false;
  try {
    if (asset?.binanceSymbol) {
      const k = await getJson<(string | number)[][]>(`${BN}/klines?symbol=${asset.binanceSymbol}&interval=${interval}&limit=${limit}`);
      candles = k.map((r) => ({ t: Number(r[0]), o: Number(r[1]), h: Number(r[2]), l: Number(r[3]), c: Number(r[4]), v: Number(r[5]) * Number(r[4]) }));
      source = SRC_BN;
    }
  } catch (e) {
    console.warn("[candles] binance failed", (e as Error).message);
  }
  if (!candles.length) {
    try {
      const d = await getJson<{ prices: [number, number][]; total_volumes: [number, number][] }>(
        `${CG}/coins/${encodeURIComponent(assetId)}/market_chart?vs_currency=usd&days=${Math.min(365, interval === "1d" ? limit : 30)}&interval=daily`,
        cgHeaders(),
      );
      const vols = new Map(d.total_volumes.map(([t, v]) => [t, v]));
      candles = d.prices.map(([t, p]) => ({ t, o: p, h: p, l: p, c: p, v: vols.get(t) ?? null }));
      source = `${SRC_CG} (daily closes)`;
      lineOnly = true;
    } catch (e) {
      console.warn("[candles] coingecko failed", (e as Error).message);
    }
  }
  if (candles.length) {
    const persist = candles.slice(-500);
    try {
      await db
        .insert(priceHistory)
        .values(
          persist.map((c) => ({
            assetId,
            interval: lineOnly ? "1d" : interval,
            ts: new Date(c.t),
            open: String(c.o),
            high: String(c.h),
            low: String(c.l),
            close: String(c.c),
            volume: c.v != null ? String(c.v) : null,
            source,
          })),
        )
        .onConflictDoUpdate({
          target: [priceHistory.assetId, priceHistory.interval, priceHistory.ts],
          set: { open: sql`excluded.open`, high: sql`excluded.high`, low: sql`excluded.low`, close: sql`excluded.close`, volume: sql`excluded.volume`, source: sql`excluded.source`, fetchedAt: sql`now()` },
        });
    } catch (e) {
      console.warn("[candles] persist failed", (e as Error).message);
    }
    const v: CandleResult = { candles, source, asOf: new Date(), status: "LIVE", lineOnly, interval };
    candleCache.set(key, { at: Date.now(), v });
    return v;
  }
  // fall back to persisted history
  const rows = await db
    .select()
    .from(priceHistory)
    .where(and(eq(priceHistory.assetId, assetId), eq(priceHistory.interval, interval)))
    .orderBy(desc(priceHistory.ts))
    .limit(limit);
  if (!rows.length) return { candles: [], source: "—", asOf: null, status: "UNAVAILABLE", lineOnly: false, interval };
  const cs: Candle[] = rows
    .reverse()
    .map((r) => ({ t: r.ts.getTime(), o: Number(r.open ?? r.close), h: Number(r.high ?? r.close), l: Number(r.low ?? r.close), c: Number(r.close), v: r.volume != null ? Number(r.volume) : null }));
  return { candles: cs, source: `${rows[0].source} (stored)`, asOf: rows[rows.length - 1].fetchedAt, status: "HISTORICAL", lineOnly: false, interval };
}

const STABLES = new Set(["USDT", "USDC", "DAI", "FDUSD", "TUSD", "USDE", "PYUSD", "USDD"]);

export async function searchAssets(q: string) {
  const d = await getJson<{ coins: { id: string; name: string; symbol: string; market_cap_rank: number | null; thumb: string }[] }>(
    `${CG}/search?query=${encodeURIComponent(q.slice(0, 40))}`,
    cgHeaders(),
  );
  return d.coins.slice(0, 10).map((c) => ({ id: c.id, name: c.name, symbol: c.symbol.toUpperCase(), rank: c.market_cap_rank, image: c.thumb }));
}

export async function addAsset(coinId: string) {
  if (!/^[a-z0-9-]{1,80}$/.test(coinId)) throw new Error("Identificador de ativo inválido");
  const [ex] = await db.select().from(assets).where(eq(assets.id, coinId)).limit(1);
  if (ex) return ex;
  const d = await getJson<(CgMarket & { symbol: string; name: string; image: string; market_cap_rank: number | null })[]>(
    `${CG}/coins/markets?vs_currency=usd&ids=${coinId}&per_page=1`,
    cgHeaders(),
  );
  const c = d[0];
  if (!c || c.current_price == null) throw new Error("Ativo sem cotação disponível na fonte");
  const symbol = c.symbol.toUpperCase();
  const category = coinId === "bitcoin" ? "BITCOIN" : STABLES.has(symbol) ? "STABLECOIN" : c.market_cap_rank && c.market_cap_rank <= 100 ? "ALTCOIN" : "OTHER";
  const [row] = await db
    .insert(assets)
    .values({ id: coinId, symbol, name: c.name, category, rank: c.market_cap_rank, image: c.image })
    .onConflictDoNothing()
    .returning();
  await refreshTicks([coinId]);
  return row ?? (await db.select().from(assets).where(eq(assets.id, coinId)).limit(1))[0];
}

export async function listAssets(ids?: string[]) {
  await ensureCoreAssets();
  const q = db.select().from(assets);
  return ids ? q.where(inArray(assets.id, ids)) : q;
}

export async function pruneTicks() {
  await db.execute(sql`delete from price_history where interval = 'tick' and ts < now() - interval '7 days'`);
}
