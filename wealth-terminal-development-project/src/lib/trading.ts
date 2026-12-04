import "server-only";
import { randomUUID } from "node:crypto";
import Decimal from "decimal.js";
import { and, eq, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { assets, cashBalances, incomeRecords, orders, portfolios, positions, transactions } from "@/db/schema";
import { FEE_RATE, MAX_EXEC_AGE_MS } from "@/lib/constants";
import { getQuotes, type Quote } from "@/lib/market";

Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export class TradeError extends Error {}

const NIL = "00000000-0000-0000-0000-000000000000";
const d8 = (x: Decimal) => x.toDecimalPlaces(8);
const d10 = (x: Decimal) => x.toDecimalPlaces(10);

export type Side = "BUY" | "SELL";
export type OrderType = "MARKET" | "LIMIT" | "STOP_LOSS" | "TAKE_PROFIT";

type FillParams = {
  userId: string;
  portfolioId: string;
  assetId: string;
  side: Side;
  quantity: string | number | Decimal;
  price: string | number | Decimal;
  priceAt: Date | null;
  priceSource: string;
  source: "ORDER" | "ATLAS" | "IMPORT" | "MANUAL";
  orderId?: string;
  dedupeKey: string;
  note?: string;
};

async function reserved(tx: Tx, portfolioId: string, assetId: string, excludeOrderId?: string) {
  const open = await tx
    .select()
    .from(orders)
    .where(and(eq(orders.portfolioId, portfolioId), eq(orders.status, "OPEN"), ne(orders.id, excludeOrderId ?? NIL)));
  let sellQty = new Decimal(0);
  let buyCash = new Decimal(0);
  for (const o of open) {
    if (o.side === "SELL" && o.assetId === assetId) sellQty = sellQty.plus(o.quantity);
    if (o.side === "BUY" && o.price) buyCash = buyCash.plus(new Decimal(o.quantity).mul(o.price).mul(1 + FEE_RATE));
  }
  return { sellQty, buyCash };
}

async function lockCash(tx: Tx, userId: string, portfolioId: string, currency = "USD") {
  await tx.insert(cashBalances).values({ userId, portfolioId, currency }).onConflictDoNothing();
  const [c] = await tx
    .select()
    .from(cashBalances)
    .where(and(eq(cashBalances.portfolioId, portfolioId), eq(cashBalances.currency, currency)))
    .for("update");
  return c;
}

async function lockPosition(tx: Tx, userId: string, portfolioId: string, assetId: string) {
  await tx.insert(positions).values({ userId, portfolioId, assetId }).onConflictDoNothing();
  const [p] = await tx
    .select()
    .from(positions)
    .where(and(eq(positions.portfolioId, portfolioId), eq(positions.assetId, assetId)))
    .for("update");
  return p;
}

async function assertPortfolio(tx: Tx, userId: string, portfolioId: string) {
  const [p] = await tx.select({ id: portfolios.id }).from(portfolios).where(and(eq(portfolios.id, portfolioId), eq(portfolios.userId, userId))).limit(1);
  if (!p) throw new TradeError("Carteira não encontrada");
}

/** Atomic fill: updates cash, position, ledger and income. Must run inside a DB transaction. */
export async function applyFill(tx: Tx, p: FillParams) {
  const q = new Decimal(p.quantity);
  const price = new Decimal(p.price);
  if (!q.gt(0) || !price.gt(0)) throw new TradeError("Quantidade e preço devem ser positivos");
  if (q.decimalPlaces() > 8) throw new TradeError("Quantidade excede 8 casas decimais");
  await assertPortfolio(tx, p.userId, p.portfolioId);
  const gross = d8(q.mul(price));
  const fee = d8(gross.mul(FEE_RATE));
  const cash = await lockCash(tx, p.userId, p.portfolioId);
  const pos = await lockPosition(tx, p.userId, p.portfolioId, p.assetId);
  const resv = await reserved(tx, p.portfolioId, p.assetId, p.orderId);
  const cashAmt = new Decimal(cash.amount);
  const posQty = new Decimal(pos.quantity);
  const avg = new Decimal(pos.avgCost);
  let realized = new Decimal(0);

  if (p.side === "BUY") {
    const total = gross.plus(fee);
    if (cashAmt.minus(resv.buyCash).lt(total)) throw new TradeError("Saldo disponível insuficiente para a compra (incluindo taxa e ordens abertas)");
    const newQty = posQty.plus(q);
    const newAvg = d10(posQty.mul(avg).plus(gross).div(newQty));
    await tx.update(cashBalances).set({ amount: cashAmt.minus(total).toFixed(8), updatedAt: new Date() }).where(eq(cashBalances.id, cash.id));
    await tx.update(positions).set({ quantity: newQty.toFixed(12), avgCost: newAvg.toFixed(10), updatedAt: new Date() }).where(eq(positions.id, pos.id));
  } else {
    if (posQty.minus(resv.sellQty).lt(q)) throw new TradeError("Quantidade disponível insuficiente para a venda (considere ordens abertas)");
    const gain = d8(price.minus(avg).mul(q));
    realized = gain.minus(fee);
    const newQty = posQty.minus(q);
    await tx.update(cashBalances).set({ amount: cashAmt.plus(gross).minus(fee).toFixed(8), updatedAt: new Date() }).where(eq(cashBalances.id, cash.id));
    await tx
      .update(positions)
      .set({
        quantity: newQty.toFixed(12),
        avgCost: newQty.isZero() ? "0" : avg.toFixed(10),
        realizedPnl: new Decimal(pos.realizedPnl).plus(realized).toFixed(8),
        updatedAt: new Date(),
      })
      .where(eq(positions.id, pos.id));
    await tx
      .insert(incomeRecords)
      .values({ userId: p.userId, portfolioId: p.portfolioId, assetId: p.assetId, category: "REALIZED", amount: gain.toFixed(8), quantity: q.toFixed(12), note: `Venda ${q.toString()} @ ${price.toString()}`, dedupeKey: `real:${p.dedupeKey}` })
      .onConflictDoNothing();
  }
  if (fee.gt(0)) {
    await tx
      .insert(incomeRecords)
      .values({ userId: p.userId, portfolioId: p.portfolioId, assetId: p.assetId, category: "FEE", amount: fee.negated().toFixed(8), note: `Taxa virtual ${(FEE_RATE * 100).toFixed(2)}%`, dedupeKey: `fee:${p.dedupeKey}` })
      .onConflictDoNothing();
  }
  const ins = await tx
    .insert(transactions)
    .values({
      userId: p.userId,
      portfolioId: p.portfolioId,
      assetId: p.assetId,
      type: p.side,
      quantity: q.toFixed(12),
      price: price.toFixed(10),
      gross: gross.toFixed(8),
      fee: fee.toFixed(8),
      realizedPnl: realized.toFixed(8),
      source: p.source,
      priceSource: p.priceSource,
      priceAt: p.priceAt,
      orderId: p.orderId,
      dedupeKey: p.dedupeKey,
      note: p.note ?? "",
    })
    .onConflictDoNothing()
    .returning({ id: transactions.id });
  if (!ins.length) throw new TradeError("Operação duplicada: esta execução já está registrada");
  return { txId: ins[0].id, fee: fee.toNumber(), gross: gross.toNumber(), realized: realized.toNumber() };
}

export async function applyCashFlow(tx: Tx, p: { userId: string; portfolioId: string; currency: "USD" | "BRL"; amount: number; usdValue: number; dedupeKey: string; source: "MANUAL" | "IMPORT" | "SYSTEM"; note?: string }) {
  if (!Number.isFinite(p.amount) || p.amount === 0) return null;
  await assertPortfolio(tx, p.userId, p.portfolioId);
  const cash = await lockCash(tx, p.userId, p.portfolioId, p.currency);
  const next = new Decimal(cash.amount).plus(p.amount);
  if (next.lt(0)) throw new TradeError(`Saldo ${p.currency} insuficiente para a retirada`);
  await tx.update(cashBalances).set({ amount: next.toFixed(8), updatedAt: new Date() }).where(eq(cashBalances.id, cash.id));
  const ins = await tx
    .insert(transactions)
    .values({
      userId: p.userId,
      portfolioId: p.portfolioId,
      type: p.amount > 0 ? "DEPOSIT" : "WITHDRAW",
      gross: new Decimal(p.usdValue).abs().toFixed(8),
      currency: p.currency,
      quantity: new Decimal(p.amount).abs().toFixed(12),
      flowUsd: new Decimal(p.usdValue).toFixed(8),
      source: p.source,
      dedupeKey: p.dedupeKey,
      note: p.note ?? "",
    })
    .onConflictDoNothing()
    .returning({ id: transactions.id });
  if (!ins.length) throw new TradeError("Movimentação duplicada");
  return ins[0].id;
}

export async function applyAdjust(tx: Tx, p: { userId: string; portfolioId: string; assetId: string; delta: number | string; price: number; priceAt: Date | null; priceSource: string; dedupeKey: string; source: "IMPORT" | "MANUAL"; note?: string }) {
  const delta = new Decimal(p.delta);
  if (delta.isZero()) return null;
  await assertPortfolio(tx, p.userId, p.portfolioId);
  const pos = await lockPosition(tx, p.userId, p.portfolioId, p.assetId);
  const q = new Decimal(pos.quantity);
  const newQty = q.plus(delta);
  if (newQty.lt(0)) throw new TradeError("Ajuste deixaria a posição negativa");
  const px = new Decimal(p.price);
  const value = d8(delta.abs().mul(px));
  const newAvg = delta.gt(0) ? d10(q.mul(pos.avgCost).plus(value).div(newQty)) : newQty.isZero() ? new Decimal(0) : new Decimal(pos.avgCost);
  await tx.update(positions).set({ quantity: newQty.toFixed(12), avgCost: newAvg.toFixed(10), updatedAt: new Date() }).where(eq(positions.id, pos.id));
  const ins = await tx
    .insert(transactions)
    .values({ userId: p.userId, portfolioId: p.portfolioId, assetId: p.assetId, type: "ADJUST", quantity: delta.toFixed(12), price: px.toFixed(10), gross: value.toFixed(8), flowUsd: (delta.gt(0) ? value : value.negated()).toFixed(8), source: p.source, priceSource: p.priceSource, priceAt: p.priceAt, dedupeKey: p.dedupeKey, note: p.note ?? "" })
    .onConflictDoNothing()
    .returning({ id: transactions.id });
  if (!ins.length) throw new TradeError("Ajuste duplicado");
  return ins[0].id;
}

/** Simulated reward/staking/dividend credited in asset units, valued at the reference quote. */
export async function applyReward(tx: Tx, p: { userId: string; portfolioId: string; assetId: string; category: "REWARD" | "STAKING" | "DIVIDEND"; quantity: number | string; price: number; priceAt: Date | null; priceSource: string; dedupeKey: string; note?: string }) {
  const qty = new Decimal(p.quantity);
  if (!qty.gt(0) || qty.decimalPlaces() > 8) throw new TradeError("Quantidade inválida");
  await assertPortfolio(tx, p.userId, p.portfolioId);
  const pos = await lockPosition(tx, p.userId, p.portfolioId, p.assetId);
  const q = new Decimal(pos.quantity);
  const px = new Decimal(p.price);
  const value = d8(qty.mul(px));
  const newQty = q.plus(qty);
  const newAvg = d10(q.mul(pos.avgCost).plus(value).div(newQty));
  await tx.update(positions).set({ quantity: newQty.toFixed(12), avgCost: newAvg.toFixed(10), updatedAt: new Date() }).where(eq(positions.id, pos.id));
  const ins = await tx
    .insert(transactions)
    .values({ userId: p.userId, portfolioId: p.portfolioId, assetId: p.assetId, type: p.category, quantity: qty.toFixed(12), price: px.toFixed(10), gross: value.toFixed(8), source: "MANUAL", priceSource: p.priceSource, priceAt: p.priceAt, dedupeKey: p.dedupeKey, note: p.note ?? "SIMULATED" })
    .onConflictDoNothing()
    .returning({ id: transactions.id });
  if (!ins.length) throw new TradeError("Registro duplicado");
  await tx.insert(incomeRecords).values({ userId: p.userId, portfolioId: p.portfolioId, assetId: p.assetId, category: p.category, amount: value.toFixed(8), quantity: qty.toFixed(12), note: p.note ?? "SIMULATED", dedupeKey: `inc:${p.dedupeKey}` }).onConflictDoNothing();
}

export async function transferCash(tx: Tx, p: { userId: string; from: string; to: string; amount: number; dedupeKey: string }) {
  if (p.from === p.to) throw new TradeError("Origem e destino devem ser diferentes");
  if (!(p.amount > 0)) throw new TradeError("Valor inválido");
  await assertPortfolio(tx, p.userId, p.from);
  await assertPortfolio(tx, p.userId, p.to);
  const [a, b] = p.from < p.to ? [p.from, p.to] : [p.to, p.from];
  await lockCash(tx, p.userId, a);
  await lockCash(tx, p.userId, b);
  const src = await lockCash(tx, p.userId, p.from);
  const dst = await lockCash(tx, p.userId, p.to);
  const amt = new Decimal(p.amount).toDecimalPlaces(8);
  const resv = await reserved(tx, p.from, "-");
  if (new Decimal(src.amount).minus(resv.buyCash).lt(amt)) throw new TradeError("Saldo disponível insuficiente na carteira de origem");
  await tx.update(cashBalances).set({ amount: new Decimal(src.amount).minus(amt).toFixed(8), updatedAt: new Date() }).where(eq(cashBalances.id, src.id));
  await tx.update(cashBalances).set({ amount: new Decimal(dst.amount).plus(amt).toFixed(8), updatedAt: new Date() }).where(eq(cashBalances.id, dst.id));
  await tx.insert(transactions).values([
    { userId: p.userId, portfolioId: p.from, type: "TRANSFER_OUT", gross: amt.toFixed(8), quantity: amt.toFixed(12), source: "MANUAL", dedupeKey: `${p.dedupeKey}:out`, note: "Transferência entre carteiras" },
    { userId: p.userId, portfolioId: p.to, type: "TRANSFER_IN", gross: amt.toFixed(8), quantity: amt.toFixed(12), source: "MANUAL", dedupeKey: `${p.dedupeKey}:in`, note: "Transferência entre carteiras" },
  ]);
}

export type PlaceInput = {
  portfolioId: string;
  assetId: string;
  side: Side;
  type: OrderType;
  quantity: number | string;
  price?: number | string | null;
  clientKey?: string;
  source?: "MANUAL" | "ATLAS";
};
export type PlaceResult = { ok: true; status: "FILLED" | "OPEN"; orderId: string; message: string } | { ok: false; error: string };

function execQuoteOk(q: Quote | undefined): q is Quote & { price: number; asOf: Date } {
  return !!q && q.price != null && !!q.asOf && (q.status === "LIVE" || q.status === "DELAYED") && Date.now() - q.asOf.getTime() <= MAX_EXEC_AGE_MS;
}

async function recordRejected(userId: string, i: PlaceInput, reason: string, id: string) {
  try {
    await db.insert(orders).values({ id, userId, portfolioId: i.portfolioId, assetId: i.assetId, side: i.side, type: i.type, quantity: String(i.quantity), price: i.price != null ? String(i.price) : null, status: "REJECTED", rejectReason: reason, source: i.source ?? "MANUAL", clientKey: i.clientKey ? `rej:${i.clientKey}` : null });
  } catch {
    /* audit only */
  }
}

export async function placeOrder(userId: string, input: PlaceInput): Promise<PlaceResult> {
  const id = randomUUID();
  try {
    const qty = new Decimal(input.quantity || 0);
    if (!qty.gt(0)) return { ok: false, error: "Informe uma quantidade maior que zero" };
    if (qty.decimalPlaces() > 8) return { ok: false, error: "Máximo de 8 casas decimais" };
    if (!["BUY", "SELL"].includes(input.side) || !["MARKET", "LIMIT", "STOP_LOSS", "TAKE_PROFIT"].includes(input.type)) return { ok: false, error: "Ordem inválida" };
    if ((input.type === "STOP_LOSS" || input.type === "TAKE_PROFIT") && input.side !== "SELL") return { ok: false, error: "Stop Loss e Take Profit são ordens de venda" };
    const limitPx = input.price != null && input.price !== "" ? new Decimal(input.price) : null;
    if (input.type !== "MARKET" && (!limitPx || !limitPx.gt(0))) return { ok: false, error: "Informe o preço de disparo/limite" };

    const [pf] = await db.select({ id: portfolios.id }).from(portfolios).where(and(eq(portfolios.id, input.portfolioId), eq(portfolios.userId, userId))).limit(1);
    if (!pf) return { ok: false, error: "Carteira não encontrada" };
    const [asset] = await db.select({ id: assets.id }).from(assets).where(eq(assets.id, input.assetId)).limit(1);
    if (!asset) return { ok: false, error: "Ativo desconhecido" };

    if (input.clientKey) {
      const [dup] = await db.select({ id: orders.id }).from(orders).where(and(eq(orders.userId, userId), eq(orders.clientKey, input.clientKey))).limit(1);
      if (dup) return { ok: false, error: "Ordem duplicada (já enviada)" };
    }
    const quote = (await getQuotes([input.assetId]))[input.assetId];

    if (input.type === "MARKET") {
      if (!execQuoteOk(quote)) {
        const reason = "Sem cotação recente disponível para referência de execução. Nenhum preço foi inventado.";
        await recordRejected(userId, input, reason, id);
        return { ok: false, error: reason };
      }
      await db.transaction(async (tx) => {
        await tx.insert(orders).values({ id, userId, portfolioId: input.portfolioId, assetId: input.assetId, side: input.side, type: "MARKET", quantity: qty.toFixed(12), status: "OPEN", source: input.source ?? "MANUAL", clientKey: input.clientKey ?? null });
        const r = await applyFill(tx, { userId, portfolioId: input.portfolioId, assetId: input.assetId, side: input.side, quantity: qty, price: quote.price, priceAt: quote.asOf, priceSource: quote.source, source: input.source === "ATLAS" ? "ATLAS" : "ORDER", orderId: id, dedupeKey: `order:${id}` });
        await tx.update(orders).set({ status: "FILLED", filledPrice: String(quote.price), fee: String(r.fee), executedAt: new Date() }).where(eq(orders.id, id));
      });
      return { ok: true, status: "FILLED", orderId: id, message: `Ordem a mercado executada a ${quote.price} (${quote.source}, ${quote.asOf.toISOString()})` };
    }

    // resting orders
    if (quote?.price != null) {
      if (input.type === "STOP_LOSS" && limitPx!.gte(quote.price)) return { ok: false, error: "Stop Loss deve estar abaixo do preço atual" };
      if (input.type === "TAKE_PROFIT" && limitPx!.lte(quote.price)) return { ok: false, error: "Take Profit deve estar acima do preço atual" };
    }
    await db.transaction(async (tx) => {
      await lockCash(tx, userId, input.portfolioId);
      const resv = await reserved(tx, input.portfolioId, input.assetId);
      const [same] = await tx
        .select({ id: orders.id })
        .from(orders)
        .where(and(eq(orders.portfolioId, input.portfolioId), eq(orders.assetId, input.assetId), eq(orders.side, input.side), eq(orders.type, input.type), eq(orders.status, "OPEN"), sql`${orders.quantity} = ${qty.toFixed(12)}`, sql`${orders.price} = ${limitPx!.toFixed(10)}`))
        .limit(1);
      if (same) throw new TradeError("Ordem duplicada: já existe uma ordem aberta idêntica");
      if (input.side === "BUY") {
        const cash = await lockCash(tx, userId, input.portfolioId);
        const need = d8(qty.mul(limitPx!).mul(1 + FEE_RATE));
        if (new Decimal(cash.amount).minus(resv.buyCash).lt(need)) throw new TradeError("Saldo insuficiente para reservar esta ordem limite");
      } else {
        const pos = await lockPosition(tx, userId, input.portfolioId, input.assetId);
        if (new Decimal(pos.quantity).minus(resv.sellQty).lt(qty)) throw new TradeError("Quantidade disponível insuficiente (considere ordens abertas)");
      }
      await tx.insert(orders).values({ id, userId, portfolioId: input.portfolioId, assetId: input.assetId, side: input.side, type: input.type, quantity: qty.toFixed(12), price: limitPx!.toFixed(10), source: input.source ?? "MANUAL", clientKey: input.clientKey ?? null });
    });
    const fills = await matchOrders(userId);
    const filled = fills.find((f) => f.orderId === id);
    return filled ? { ok: true, status: "FILLED", orderId: id, message: "Ordem já atingiu o gatilho e foi executada" } : { ok: true, status: "OPEN", orderId: id, message: "Ordem registrada e aguardando gatilho" };
  } catch (e) {
    if (e instanceof TradeError) {
      await recordRejected(userId, input, e.message, id);
      return { ok: false, error: e.message };
    }
    console.error("[placeOrder]", e);
    return { ok: false, error: "Falha interna ao processar a ordem. Nada foi alterado." };
  }
}

export async function cancelOrder(userId: string, orderId: string) {
  const r = await db
    .update(orders)
    .set({ status: "CANCELED", executedAt: new Date() })
    .where(and(eq(orders.id, orderId), eq(orders.userId, userId), eq(orders.status, "OPEN")))
    .returning({ id: orders.id });
  return r.length > 0;
}

function triggered(o: { side: string; type: string; price: string | null }, px: number): number | null {
  const t = o.price ? Number(o.price) : NaN;
  if (!Number.isFinite(t)) return null;
  if (o.type === "LIMIT") {
    if (o.side === "BUY" && px <= t) return Math.min(px, t);
    if (o.side === "SELL" && px >= t) return Math.max(px, t);
  }
  if (o.type === "STOP_LOSS" && px <= t) return px;
  if (o.type === "TAKE_PROFIT" && px >= t) return px;
  return null;
}

/** Evaluates open resting orders against the latest reference quotes. */
export async function matchOrders(userId?: string, quotesIn?: Record<string, Quote>) {
  const open = await db.select().from(orders).where(userId ? and(eq(orders.status, "OPEN"), eq(orders.userId, userId)) : eq(orders.status, "OPEN"));
  const fills: { orderId: string; userId: string }[] = [];
  if (!open.length) return fills;
  const quotes = quotesIn ?? (await getQuotes(open.map((o) => o.assetId)));
  for (const o of open) {
    if (o.type === "MARKET") continue;
    const q = quotes[o.assetId];
    if (!execQuoteOk(q)) continue;
    const fillPx = triggered(o, q.price);
    if (fillPx == null) continue;
    try {
      await db.transaction(async (tx) => {
        const [locked] = await tx.select().from(orders).where(eq(orders.id, o.id)).for("update");
        if (!locked || locked.status !== "OPEN") return;
        const r = await applyFill(tx, { userId: o.userId, portfolioId: o.portfolioId, assetId: o.assetId, side: o.side as Side, quantity: o.quantity, price: fillPx, priceAt: q.asOf, priceSource: q.source, source: o.source === "ATLAS" ? "ATLAS" : "ORDER", orderId: o.id, dedupeKey: `order:${o.id}`, note: `${o.type} @ ${o.price}` });
        await tx.update(orders).set({ status: "FILLED", filledPrice: String(fillPx), fee: String(r.fee), executedAt: new Date() }).where(eq(orders.id, o.id));
        fills.push({ orderId: o.id, userId: o.userId });
      });
    } catch (e) {
      if (e instanceof TradeError) await db.update(orders).set({ status: "REJECTED", rejectReason: e.message, executedAt: new Date() }).where(and(eq(orders.id, o.id), eq(orders.status, "OPEN")));
      else console.error("[matchOrders]", e);
    }
  }
  return fills;
}
