import "server-only";
import { cache } from "react";
import { and, asc, desc, eq, gte, sql } from "drizzle-orm";
import { db } from "@/db";
import { assets, cashBalances, portfolios, positions, profiles, simulationSnapshots, transactions } from "@/db/schema";
import { getFx, getQuotes, ensureCoreAssets, type Fx, type Quote } from "@/lib/market";
import { makeFmt, type Cur } from "@/lib/format";

export type PositionView = {
  portfolioId: string;
  assetId: string;
  symbol: string;
  name: string;
  category: string;
  qty: number;
  avgCost: number;
  price: number | null;
  priced: boolean;
  status: Quote["status"];
  source: string;
  asOf: Date | null;
  change24h: number | null;
  value: number;
  cost: number;
  unrealized: number;
  unrealizedPct: number | null;
  realized: number;
  weight: number;
};

export type PortfolioView = {
  id: string;
  name: string;
  kind: string;
  description: string;
  targetPct: number;
  cashUsd: number;
  cashBrl: number;
  cashBrlUsd: number;
  positionsValue: number;
  equity: number;
  weight: number;
};

export type State = {
  fx: Fx;
  portfolios: PortfolioView[];
  positions: PositionView[];
  quotes: Record<string, Quote>;
  cashUsd: number;
  cashBrl: number;
  cashTotal: number; // USD equivalent
  positionsValue: number;
  costBasis: number;
  realized: number;
  unrealized: number;
  equity: number;
  netDeposits: number;
  profit: number;
  fullyPriced: boolean;
  assetCount: number;
};

export async function loadState(userId: string, opts?: { noFetch?: boolean; quotes?: Record<string, Quote> }): Promise<State> {
  await ensureCoreAssets();
  const [pfs, poss, cash, [dep]] = await Promise.all([
    db.select().from(portfolios).where(eq(portfolios.userId, userId)).orderBy(asc(portfolios.createdAt)),
    db.select({ p: positions, a: assets }).from(positions).innerJoin(assets, eq(assets.id, positions.assetId)).where(eq(positions.userId, userId)),
    db.select().from(cashBalances).where(eq(cashBalances.userId, userId)),
    db.select({ v: sql<string>`coalesce(sum(${transactions.flowUsd}),0)` }).from(transactions).where(eq(transactions.userId, userId)),
  ]);
  const held = poss.filter((x) => Number(x.p.quantity) > 0);
  const ids = [...new Set(held.map((x) => x.p.assetId))];
  const quotes = opts?.quotes ?? (await getQuotes(ids, { noFetch: opts?.noFetch }));
  const fx = await getFx();
  let fullyPriced = true;

  const views: PositionView[] = held.map(({ p, a }) => {
    const q = quotes[p.assetId];
    const qty = Number(p.quantity);
    const avg = Number(p.avgCost);
    const priced = !!q && q.price != null;
    if (!priced) fullyPriced = false;
    const price = priced ? (q.price as number) : null;
    const value = qty * (price ?? avg);
    const cost = qty * avg;
    return {
      portfolioId: p.portfolioId,
      assetId: p.assetId,
      symbol: a.symbol,
      name: a.name,
      category: a.category,
      qty,
      avgCost: avg,
      price,
      priced,
      status: q?.status ?? "UNAVAILABLE",
      source: q?.source ?? "—",
      asOf: q?.asOf ?? null,
      change24h: q?.change24h ?? null,
      value,
      cost,
      unrealized: priced ? value - cost : 0,
      unrealizedPct: priced && cost > 0 ? (value / cost - 1) * 100 : null,
      realized: Number(p.realizedPnl),
      weight: 0,
    };
  });
  const realizedAll = poss.reduce((s, x) => s + Number(x.p.realizedPnl), 0);

  let cashUsd = 0;
  let cashBrl = 0;
  const pv: PortfolioView[] = pfs.map((pf) => {
    const c = cash.filter((x) => x.portfolioId === pf.id);
    const usd = Number(c.find((x) => x.currency === "USD")?.amount ?? 0);
    const brl = Number(c.find((x) => x.currency === "BRL")?.amount ?? 0);
    cashUsd += usd;
    cashBrl += brl;
    const brlUsd = fx.rate ? brl / fx.rate : 0;
    if (brl > 0 && !fx.rate) fullyPriced = false;
    const pvalue = views.filter((v) => v.portfolioId === pf.id).reduce((s, v) => s + v.value, 0);
    return { id: pf.id, name: pf.name, kind: pf.kind, description: pf.description, targetPct: Number(pf.targetPct), cashUsd: usd, cashBrl: brl, cashBrlUsd: brlUsd, positionsValue: pvalue, equity: usd + brlUsd + pvalue, weight: 0 };
  });
  const cashTotal = cashUsd + (fx.rate ? cashBrl / fx.rate : 0);
  const positionsValue = views.reduce((s, v) => s + v.value, 0);
  const costBasis = views.reduce((s, v) => s + v.cost, 0);
  const unrealized = views.reduce((s, v) => s + v.unrealized, 0);
  const equity = cashTotal + positionsValue;
  for (const v of views) v.weight = equity > 0 ? (v.value / equity) * 100 : 0;
  for (const p of pv) p.weight = equity > 0 ? (p.equity / equity) * 100 : 0;
  const netDeposits = Number(dep?.v ?? 0);
  return { fx, portfolios: pv, positions: views, quotes, cashUsd, cashBrl, cashTotal, positionsValue, costBasis, realized: realizedAll, unrealized, equity, netDeposits, profit: equity - netDeposits, fullyPriced, assetCount: new Set(views.map((v) => v.assetId)).size };
}

export async function recordSnapshot(userId: string, kind: "AUTO" | "EVENT" = "EVENT", state?: State) {
  const s = state ?? (await loadState(userId));
  await db.insert(simulationSnapshots).values({
    userId,
    equity: s.equity.toFixed(8),
    cash: s.cashTotal.toFixed(8),
    positionsValue: s.positionsValue.toFixed(8),
    costBasis: s.costBasis.toFixed(8),
    realizedPnl: s.realized.toFixed(8),
    netDeposits: s.netDeposits.toFixed(8),
    kind,
    fullyPriced: s.fullyPriced,
  });
}

export type SnapPoint = { ts: number; equity: number; netDeposits: number; realized: number; cash: number; positionsValue: number; fullyPriced: boolean };

export async function loadSnapshots(userId: string, since?: Date): Promise<SnapPoint[]> {
  const rows = await db
    .select()
    .from(simulationSnapshots)
    .where(since ? and(eq(simulationSnapshots.userId, userId), gte(simulationSnapshots.ts, since)) : eq(simulationSnapshots.userId, userId))
    .orderBy(asc(simulationSnapshots.ts))
    .limit(20000);
  return rows.map((r) => ({ ts: r.ts.getTime(), equity: Number(r.equity), netDeposits: Number(r.netDeposits), realized: Number(r.realizedPnl), cash: Number(r.cash), positionsValue: Number(r.positionsValue), fullyPriced: r.fullyPriced }));
}

/** Change in equity over a window, net of external capital flows. */
export async function periodChange(userId: string, now: SnapPoint | { equity: number; netDeposits: number }, hours: number | null) {
  const since = hours == null ? null : new Date(Date.now() - hours * 3600_000);
  const base = since
    ? (await db.select().from(simulationSnapshots).where(and(eq(simulationSnapshots.userId, userId), sql`${simulationSnapshots.ts} <= ${since}`)).orderBy(desc(simulationSnapshots.ts)).limit(1))[0]
    : undefined;
  const first = base ?? (await db.select().from(simulationSnapshots).where(eq(simulationSnapshots.userId, userId)).orderBy(asc(simulationSnapshots.ts)).limit(1))[0];
  if (!first) return { pnl: null as number | null, pct: null as number | null, full: false, from: null as Date | null };
  const e0 = Number(first.equity);
  const f0 = Number(first.netDeposits);
  const pnl = now.equity - e0 - (now.netDeposits - f0);
  const baseCap = e0 + Math.max(0, 0);
  return { pnl, pct: baseCap > 0 ? (pnl / baseCap) * 100 : null, full: !!base || hours == null, from: first.ts };
}

export const getProfile = cache(async (userId: string) => {
  const [p] = await db.select().from(profiles).where(eq(profiles.userId, userId)).limit(1);
  if (p) return p;
  const [created] = await db.insert(profiles).values({ userId }).onConflictDoNothing().returning();
  return created ?? (await db.select().from(profiles).where(eq(profiles.userId, userId)).limit(1))[0];
});

export async function getFmt(userId: string) {
  const [p, fx] = await Promise.all([getProfile(userId), getFx()]);
  return makeFmt((p.currency === "BRL" ? "BRL" : "USD") as Cur, fx.rate);
}
