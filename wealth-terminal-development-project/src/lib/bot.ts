import "server-only";
import Decimal from "decimal.js";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { assets, botConfigs, botLogs, positions, transactions } from "@/db/schema";
import { FEE_RATE, MAX_EXEC_AGE_MS } from "@/lib/constants";
import { getCandles, getQuotes } from "@/lib/market";
import { evaluate, assetRisk, riskRank, SIZE_FRACTION, type Risk } from "@/lib/strategies";
import { placeOrder } from "@/lib/trading";
import { loadState } from "@/lib/ledger";

export type CycleSummary = { processed: number; trades: number; holds: number; skipped: number; failed: number; duplicates: number; note?: string };

export async function runBotCycle(userId: string, opts: { slot: string; trigger: "SCHEDULED" | "MANUAL" }): Promise<CycleSummary> {
  const sum: CycleSummary = { processed: 0, trades: 0, holds: 0, skipped: 0, failed: 0, duplicates: 0 };
  const [cfg] = await db.select().from(botConfigs).where(eq(botConfigs.userId, userId)).limit(1);
  if (!cfg) return { ...sum, note: "no config" };
  if (!cfg.enabled && opts.trigger === "SCHEDULED") return { ...sum, note: "disabled" };
  const nextRun = new Date(Date.now() + cfg.intervalMinutes * 60_000);
  if (!cfg.portfolioId) {
    await db.update(botConfigs).set({ lastRunAt: new Date(), nextRunAt: nextRun }).where(eq(botConfigs.userId, userId));
    return { ...sum, note: "no portfolio selected" };
  }
  const assetIds = cfg.assets;
  const quotes = await getQuotes(assetIds);
  const meta = await db.select().from(assets);
  const metaMap = new Map(meta.map((a) => [a.id, a]));
  const state = await loadState(userId, { quotes });
  const pf = state.portfolios.find((p) => p.id === cfg.portfolioId);
  let exposure = state.positions.filter((p) => p.portfolioId === cfg.portfolioId).reduce((s, p) => s + p.cost, 0);
  let cashLeft = pf?.cashUsd ?? 0;
  const capital = Number(cfg.capital);
  const maxTrade = Number(cfg.maxPerTrade);
  const cfgRisk = (["LOW", "MEDIUM", "HIGH"].includes(cfg.risk) ? cfg.risk : "MEDIUM") as Risk;

  for (const assetId of assetIds) {
    const a = metaMap.get(assetId);
    if (!a) continue;
    const cycleKey = `${opts.slot}:${assetId}`;
    const [log] = await db
      .insert(botLogs)
      .values({ userId, cycleKey, assetId, asset: a.symbol, action: "HOLD", strategy: cfg.strategy, reason: "Processando…", status: "COMPLETED", trigger: opts.trigger })
      .onConflictDoNothing()
      .returning({ id: botLogs.id });
    if (!log) {
      sum.duplicates++;
      continue;
    }
    sum.processed++;
    const finish = (v: Partial<typeof botLogs.$inferInsert>) => db.update(botLogs).set(v).where(eq(botLogs.id, log.id));
    try {
      const q = quotes[assetId];
      const usable = q && q.price != null && q.asOf && (q.status === "LIVE" || q.status === "DELAYED") && Date.now() - q.asOf.getTime() <= MAX_EXEC_AGE_MS;
      if (!usable || q.price == null) {
        await finish({ status: "SKIPPED", reason: "Sem cotação recente disponível. Decisão suspensa; nenhum dado foi inventado." });
        sum.skipped++;
        continue;
      }
      const cd = await getCandles(assetId, "1d", 120);
      if (cd.candles.length < 30) {
        await finish({ status: "SKIPPED", price: String(q.price), reason: `Histórico diário insuficiente (${cd.candles.length} candles).` });
        sum.skipped++;
        continue;
      }
      const candles = cd.candles.slice();
      const li = candles.length - 1;
      candles[li] = { ...candles[li], c: q.price, h: Math.max(candles[li].h, q.price), l: Math.min(candles[li].l, q.price) };
      const { risk, vol } = assetRisk(candles.map((c) => c.c));

      const [pos] = await db.select().from(positions).where(and(eq(positions.portfolioId, cfg.portfolioId), eq(positions.assetId, assetId))).limit(1);
      const qty = pos ? Number(pos.quantity) : 0;
      const avg = pos ? Number(pos.avgCost) : 0;
      const [lastBuy] = await db
        .select({ at: transactions.createdAt })
        .from(transactions)
        .where(and(eq(transactions.userId, userId), eq(transactions.assetId, assetId), eq(transactions.source, "ATLAS"), eq(transactions.type, "BUY")))
        .orderBy(desc(transactions.createdAt))
        .limit(1);
      const sig = evaluate(cfg.strategy, candles, { hasPosition: qty > 0, lastBuyAgeMin: lastBuy ? (Date.now() - lastBuy.at.getTime()) / 60000 : null, intervalMinutes: cfg.intervalMinutes });
      sig.indicators.vol14d = vol == null ? null : Math.round(vol * 100) / 100;
      let action = sig.action;
      let reason = sig.reason;
      if (qty > 0 && avg > 0) {
        const pnl = (q.price / avg - 1) * 100;
        if (pnl <= -Number(cfg.stopLossPct)) {
          action = "SELL";
          reason = `Stop loss ATLAS acionado: posição em ${pnl.toFixed(2)}% (limite −${cfg.stopLossPct}%). Perda simulada realizada.`;
        } else if (pnl >= Number(cfg.takeProfitPct)) {
          action = "SELL";
          reason = `Take profit ATLAS acionado: posição em +${pnl.toFixed(2)}% (alvo ${cfg.takeProfitPct}%).`;
        }
      }
      const base = { assetId, price: String(q.price), risk, indicators: sig.indicators } as const;

      if (action === "BUY") {
        if (riskRank(risk) > riskRank(cfgRisk)) {
          await finish({ ...base, status: "SKIPPED", action: "HOLD", reason: `Sinal de compra ignorado: risco do ativo (${risk}, vol 14d ${vol?.toFixed(2)}%) excede o perfil ${cfgRisk}.` });
          sum.skipped++;
          continue;
        }
        const budget = Math.min(maxTrade * SIZE_FRACTION[cfgRisk], capital - exposure, cashLeft / (1 + FEE_RATE));
        if (budget < 10) {
          await finish({ ...base, status: "SKIPPED", action: "HOLD", reason: `Sinal de compra sem execução: capital do ATLAS/saldo da carteira esgotado (orçamento ${budget.toFixed(2)} USD).` });
          sum.skipped++;
          continue;
        }
        const q8 = new Decimal(budget).div(new Decimal(q.price).mul(1 + FEE_RATE)).toDecimalPlaces(8, Decimal.ROUND_DOWN);
        const r = await placeOrder(userId, { portfolioId: cfg.portfolioId, assetId, side: "BUY", type: "MARKET", quantity: q8.toString(), clientKey: `atlas:${cycleKey}`, source: "ATLAS" });
        if (r.ok) {
          exposure += budget;
          cashLeft -= budget * (1 + FEE_RATE);
          sum.trades++;
          await finish({ ...base, action: "BUY", reason, execution: "SIMULATED", status: "COMPLETED", quantity: q8.toString() });
        } else {
          sum.failed++;
          await finish({ ...base, action: "BUY", reason: `${reason} — Execução recusada: ${r.error}`, status: "FAILED", quantity: q8.toString() });
        }
      } else if (action === "SELL" && qty > 0) {
        const r = await placeOrder(userId, { portfolioId: cfg.portfolioId, assetId, side: "SELL", type: "MARKET", quantity: String(pos!.quantity).replace(/0+$/, "").replace(/\.$/, ""), clientKey: `atlas:${cycleKey}`, source: "ATLAS" });
        if (r.ok) {
          sum.trades++;
          exposure = Math.max(0, exposure - qty * avg);
          cashLeft += qty * q.price;
          await finish({ ...base, action: "SELL", reason, execution: "SIMULATED", status: "COMPLETED", quantity: String(qty) });
        } else {
          sum.failed++;
          await finish({ ...base, action: "SELL", reason: `${reason} — Execução recusada: ${r.error}`, status: "FAILED", quantity: String(qty) });
        }
      } else {
        sum.holds++;
        await finish({ ...base, action: "HOLD", reason, status: "COMPLETED" });
      }
    } catch (e) {
      sum.failed++;
      await finish({ status: "FAILED", reason: `Erro interno no ciclo: ${(e as Error).message}` });
    }
  }
  await db.update(botConfigs).set({ lastRunAt: new Date(), nextRunAt: nextRun }).where(eq(botConfigs.userId, userId));
  return sum;
}
