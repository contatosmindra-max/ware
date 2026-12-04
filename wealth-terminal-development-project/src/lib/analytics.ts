import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { assets, botConfigs, botLogs, transactions } from "@/db/schema";
import { loadSnapshots, loadState, type State } from "@/lib/ledger";
import { maxDrawdown, returns, stdev } from "@/lib/indicators";

export type Bucket = { key: string; pnl: number; trades: number };

function bucketize(rows: { at: Date; pnl: number }[], keyFn: (d: Date) => string): Bucket[] {
  const m = new Map<string, Bucket>();
  for (const r of rows) {
    const k = keyFn(r.at);
    const b = m.get(k) ?? { key: k, pnl: 0, trades: 0 };
    b.pnl += r.pnl;
    b.trades++;
    m.set(k, b);
  }
  return [...m.values()].sort((a, b) => a.key.localeCompare(b.key));
}
const isoWeek = (d: Date) => {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return `${t.getUTCFullYear()}-W${String(Math.ceil(((t.getTime() - y0.getTime()) / 86400000 + 1) / 7)).padStart(2, "0")}`;
};

export async function computeAnalytics(userId: string, preState?: State) {
  const state = preState ?? (await loadState(userId));
  const [snaps, sells, allAssets, [cfg], botRows] = await Promise.all([
    loadSnapshots(userId),
    db.select().from(transactions).where(and(eq(transactions.userId, userId), eq(transactions.type, "SELL"))).orderBy(desc(transactions.createdAt)),
    db.select().from(assets),
    db.select().from(botConfigs).where(eq(botConfigs.userId, userId)).limit(1),
    db.select({ action: botLogs.action, status: botLogs.status }).from(botLogs).where(eq(botLogs.userId, userId)),
  ]);
  const sym = new Map(allAssets.map((a) => [a.id, a.symbol]));

  // daily resample (last snapshot per UTC day) → time-weighted return index net of flows
  const daily = new Map<string, (typeof snaps)[number]>();
  for (const s of snaps.filter((x) => x.fullyPriced)) daily.set(new Date(s.ts).toISOString().slice(0, 10), s);
  const days = [...daily.values()];
  const idx: number[] = [100];
  const dr: number[] = [];
  for (let i = 1; i < days.length; i++) {
    const prev = days[i - 1];
    const cur = days[i];
    const r = prev.equity > 0 ? (cur.equity - prev.equity - (cur.netDeposits - prev.netDeposits)) / prev.equity : 0;
    dr.push(r);
    idx.push(idx[idx.length - 1] * (1 + r));
  }
  const sd = stdev(dr);
  const vol = dr.length >= 5 && sd != null ? sd * Math.sqrt(365) * 100 : null;
  const mdd = idx.length >= 2 ? maxDrawdown(idx) : null;
  const twr = idx.length >= 2 ? idx[idx.length - 1] - 100 : null;
  const pnls = sells.map((s) => Number(s.realizedPnl));
  const wins = pnls.filter((p) => p > 0);
  const losses = pnls.filter((p) => p < 0);
  const sumW = wins.reduce((a, b) => a + b, 0);
  const sumL = Math.abs(losses.reduce((a, b) => a + b, 0));
  const roi = state.netDeposits > 0 ? (state.profit / state.netDeposits) * 100 : null;

  const byAsset = new Map<string, { symbol: string; realized: number; unrealized: number; sells: number; wins: number; value: number }>();
  for (const s of sells) {
    const k = s.assetId ?? "?";
    const b = byAsset.get(k) ?? { symbol: sym.get(k) ?? k, realized: 0, unrealized: 0, sells: 0, wins: 0, value: 0 };
    b.realized += Number(s.realizedPnl);
    b.sells++;
    if (Number(s.realizedPnl) > 0) b.wins++;
    byAsset.set(k, b);
  }
  for (const p of state.positions) {
    const b = byAsset.get(p.assetId) ?? { symbol: p.symbol, realized: 0, unrealized: 0, sells: 0, wins: 0, value: 0 };
    b.unrealized += p.unrealized;
    b.value += p.value;
    byAsset.set(p.assetId, b);
  }
  const rows = sells.map((s) => ({ at: s.createdAt, pnl: Number(s.realizedPnl) }));
  const cat = new Map<string, number>();
  for (const p of state.positions) cat.set(p.category, (cat.get(p.category) ?? 0) + p.value);

  const atlasSells = sells.filter((s) => s.source === "ATLAS");
  const atlasPnl = atlasSells.map((s) => Number(s.realizedPnl));
  const botPos = cfg?.portfolioId ? state.positions.filter((p) => p.portfolioId === cfg.portfolioId) : [];
  const logs = { total: botRows.length, buy: 0, sell: 0, hold: 0, failed: 0, skipped: 0 };
  for (const l of botRows) {
    if (l.action === "BUY") logs.buy++;
    else if (l.action === "SELL") logs.sell++;
    else logs.hold++;
    if (l.status === "FAILED") logs.failed++;
    if (l.status === "SKIPPED") logs.skipped++;
  }
  return {
    state,
    roi,
    twr,
    mdd,
    vol,
    volDays: dr.length,
    idx: days.map((d, i) => ({ t: d.ts, v: idx[i] })),
    tradesClosed: sells.length,
    winRate: sells.length ? (wins.length / sells.length) * 100 : null,
    avgWin: wins.length ? sumW / wins.length : null,
    avgLoss: losses.length ? -sumL / losses.length : null,
    profitFactor: sumL > 0 ? sumW / sumL : null,
    expectancy: sells.length ? pnls.reduce((a, b) => a + b, 0) / sells.length : null,
    riskReturn: roi != null && mdd != null && mdd < 0 ? roi / Math.abs(mdd) : null,
    byAsset: [...byAsset.values()].sort((a, b) => b.realized + b.unrealized - (a.realized + a.unrealized)),
    daily: bucketize(rows, (d) => d.toISOString().slice(0, 10)).slice(-30),
    weekly: bucketize(rows, isoWeek).slice(-12),
    monthly: bucketize(rows, (d) => d.toISOString().slice(0, 7)).slice(-12),
    categories: [...cat.entries()].map(([k, v]) => ({ key: k, value: v })),
    currency: [
      { key: "USD (caixa)", value: state.cashUsd },
      { key: "BRL (caixa, em USD)", value: state.fx.rate ? state.cashBrl / state.fx.rate : 0 },
      { key: "Criptoativos (cotados em USD)", value: state.positionsValue },
    ],
    atlas: {
      configured: !!cfg,
      logs,
      closed: atlasSells.length,
      realized: atlasPnl.reduce((a, b) => a + b, 0),
      winRate: atlasSells.length ? (atlasPnl.filter((p) => p > 0).length / atlasSells.length) * 100 : null,
      unrealized: botPos.reduce((s, p) => s + p.unrealized, 0),
      open: botPos.length,
    },
    snapshots: snaps.length,
  };
}
