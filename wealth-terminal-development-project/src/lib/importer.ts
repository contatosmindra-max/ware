import "server-only";
import Decimal from "decimal.js";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { assets, botConfigs, cashBalances, imports, importLogs, portfolios, positions, profiles, transactions } from "@/db/schema";
import { FEE_RATE, MAX_EXEC_AGE_MS } from "@/lib/constants";
import { getFx, getQuotes } from "@/lib/market";
import { parseImport, type Issue, type ParsedImport } from "@/lib/import-parser";
import { recordSnapshot } from "@/lib/ledger";
import { applyAdjust, applyCashFlow, applyFill, TradeError } from "@/lib/trading";

export type PlanItem =
  | { kind: "PROFILE"; label: string }
  | { kind: "CASH"; currency: "USD" | "BRL"; from: string; to: string; delta: string; usd: number }
  | { kind: "HOLDING"; symbol: string; assetId: string; from: string; to: string; delta: string; price: number | null; priceNote: string }
  | { kind: "OP"; side: "BUY" | "SELL"; symbol: string; assetId: string; qty: string; price: number; priceNote: string; gross: number; fee: number; key: string; duplicate: boolean }
  | { kind: "FX"; brl: number; usd: number; rate: number }
  | { kind: "BOT"; label: string };

export type Plan = { parsed: ParsedImport; items: PlanItem[]; errors: Issue[]; warnings: Issue[]; alreadyApplied: boolean; portfolioId: string | null };

function quoteUsable(q?: { price: number | null; asOf: Date | null; status: string }) {
  return !!q && q.price != null && !!q.asOf && (q.status === "LIVE" || q.status === "DELAYED") && Date.now() - q.asOf.getTime() <= MAX_EXEC_AGE_MS;
}

export async function buildPlan(userId: string, raw: string, format: "TXT" | "JSON", portfolioId: string | null): Promise<Plan> {
  const parsed = parseImport(raw, format);
  const errors = [...parsed.errors];
  const warnings = [...parsed.warnings];
  const items: PlanItem[] = [];
  const plan: Plan = { parsed, items, errors, warnings, alreadyApplied: false, portfolioId };
  if (parsed.errors.length) return plan;
  const [applied] = await db.select({ id: imports.id }).from(imports).where(and(eq(imports.userId, userId), eq(imports.contentHash, parsed.hash), eq(imports.status, "APPLIED"))).limit(1);
  if (applied) {
    plan.alreadyApplied = true;
    errors.push({ message: "Este conteúdo já foi importado anteriormente. Reimportar criaria operações duplicadas." });
    return plan;
  }
  const needsPf = parsed.holdings.length || parsed.cash.length || parsed.operations.length;
  const [pf] = portfolioId ? await db.select().from(portfolios).where(and(eq(portfolios.id, portfolioId), eq(portfolios.userId, userId))).limit(1) : [];
  if (needsPf && !pf) {
    errors.push({ message: "Selecione a carteira de destino da importação." });
    return plan;
  }
  const symbols = [...new Set([...parsed.holdings.map((h) => h.symbol), ...parsed.operations.map((o) => o.symbol)])];
  const found = symbols.length ? await db.select().from(assets).where(inArray(assets.symbol, symbols)) : [];
  const bySym = new Map<string, typeof found[number]>();
  for (const a of found.sort((x, y) => (x.rank ?? 9999) - (y.rank ?? 9999))) if (!bySym.has(a.symbol)) bySym.set(a.symbol, a);
  for (const s of symbols) if (!bySym.has(s)) errors.push({ message: `Ativo ${s} não cadastrado. Adicione-o em Markets (busca) antes de importar.` });
  if (errors.length) return plan;

  const quotes = symbols.length ? await getQuotes([...bySym.values()].map((a) => a.id)) : {};
  const fx = await getFx();

  if (Object.keys(parsed.profile).length) items.push({ kind: "PROFILE", label: Object.entries(parsed.profile).map(([k, v]) => `${k.toUpperCase()}=${v}`).join(" · ") });

  const runCash = { USD: new Decimal(0), BRL: new Decimal(0) };
  const runPos = new Map<string, Decimal>();
  if (pf) {
    const cb = await db.select().from(cashBalances).where(eq(cashBalances.portfolioId, pf.id));
    for (const c of cb) if (c.currency === "USD" || c.currency === "BRL") runCash[c.currency] = new Decimal(c.amount);
    const ps = await db.select().from(positions).where(eq(positions.portfolioId, pf.id));
    for (const p of ps) runPos.set(p.assetId, new Decimal(p.quantity));
  }

  for (const c of parsed.cash) {
    const to = new Decimal(c.amount);
    const delta = to.minus(runCash[c.currency]);
    if (delta.isZero()) continue;
    let usd = delta;
    if (c.currency === "BRL") {
      if (!fx.rate) {
        errors.push({ line: c.line, message: "Taxa USD/BRL indisponível no momento; não é possível converter o saldo BRL." });
        continue;
      }
      usd = delta.div(fx.rate);
    }
    items.push({ kind: "CASH", currency: c.currency, from: runCash[c.currency].toFixed(2), to: to.toFixed(2), delta: delta.toFixed(2), usd: usd.toNumber() });
    runCash[c.currency] = to;
  }
  for (const h of parsed.holdings) {
    const a = bySym.get(h.symbol)!;
    const cur = runPos.get(a.id) ?? new Decimal(0);
    const to = new Decimal(h.qty);
    const delta = to.minus(cur);
    if (delta.isZero()) continue;
    const q = quotes[a.id];
    if (delta.gt(0) && !quoteUsable(q)) {
      errors.push({ line: h.line, message: `Sem cotação recente para ${h.symbol}: não é possível valorar o aumento de posição sem inventar preço.` });
      continue;
    }
    items.push({ kind: "HOLDING", symbol: h.symbol, assetId: a.id, from: cur.toString(), to: to.toString(), delta: delta.toString(), price: q?.price ?? null, priceNote: q?.price ? `${q.source} · ${q.asOf?.toISOString()}` : "—" });
    runPos.set(a.id, to);
  }
  const occ = new Map<string, number>();
  for (const o of parsed.operations) {
    const a = bySym.get(o.symbol)!;
    const q = quotes[a.id];
    let price: number;
    let note: string;
    if (o.price) {
      price = Number(o.price);
      note = "preço declarado no arquivo";
    } else if (quoteUsable(q)) {
      price = q!.price as number;
      note = `${q!.source} · ${q!.asOf!.toISOString()}`;
    } else {
      errors.push({ line: o.line, message: `Sem cotação recente para ${o.symbol}: operação SIMULATED_MARKET não pode ser precificada.` });
      continue;
    }
    const qty = new Decimal(o.qty);
    const gross = qty.mul(price).toDecimalPlaces(8);
    const fee = gross.mul(FEE_RATE).toDecimalPlaces(8);
    if (o.side === "BUY") {
      const need = gross.plus(fee);
      if (runCash.USD.lt(need) && fx.rate && runCash.BRL.gt(0)) {
        // settle the shortfall by converting BRL cash at the identified USD/BRL rate
        const brl = need.minus(runCash.USD).mul(fx.rate).toDecimalPlaces(2, Decimal.ROUND_UP);
        if (runCash.BRL.gte(brl)) {
          const usdIn = brl.div(fx.rate).toDecimalPlaces(8);
          items.push({ kind: "FX", brl: brl.toNumber(), usd: usdIn.toNumber(), rate: fx.rate });
          runCash.BRL = runCash.BRL.minus(brl);
          runCash.USD = runCash.USD.plus(usdIn);
        }
      }
      if (runCash.USD.lt(gross.plus(fee))) errors.push({ line: o.line, message: `Saldo USD insuficiente para BUY ${o.qty} ${o.symbol} (necessário ${gross.plus(fee).toFixed(2)}, disponível ${runCash.USD.toFixed(2)}).` });
      runCash.USD = runCash.USD.minus(gross.plus(fee));
      runPos.set(a.id, (runPos.get(a.id) ?? new Decimal(0)).plus(qty));
    } else {
      const have = runPos.get(a.id) ?? new Decimal(0);
      if (have.lt(qty)) errors.push({ line: o.line, message: `Quantidade insuficiente de ${o.symbol} para SELL ${o.qty} (disponível ${have.toString()}).` });
      runPos.set(a.id, have.minus(qty));
      runCash.USD = runCash.USD.plus(gross).minus(fee);
    }
    const base = `${pf!.id}:${parsed.date}:${o.side}:${o.symbol}:${o.qty}`;
    const n = (occ.get(base) ?? 0) + 1;
    occ.set(base, n);
    const key = `impop:${base}:${n}`;
    const [dup] = await db.select({ id: transactions.id }).from(transactions).where(and(eq(transactions.userId, userId), eq(transactions.dedupeKey, key))).limit(1);
    if (dup) errors.push({ line: o.line, message: `Operação duplicada: ${o.side} ${o.qty} ${o.symbol} em ${parsed.date} já foi importada.` });
    items.push({ kind: "OP", side: o.side, symbol: o.symbol, assetId: a.id, qty: o.qty, price, priceNote: note, gross: gross.toNumber(), fee: fee.toNumber(), key, duplicate: !!dup });
  }
  if (parsed.bot) items.push({ kind: "BOT", label: Object.entries(parsed.bot).filter(([k]) => k !== "name").map(([k, v]) => `${k.toUpperCase()}=${v}`).join(" · ") || "sem alterações" });
  if (parsed.currency === "BRL" && !parsed.cash.length && parsed.operations.length) warnings.push({ message: "CURRENCY=BRL: operações são liquidadas em USD (cotação de mercado). Valores BRL só existem no bloco CASH." });
  return plan;
}

export async function commitImport(userId: string, raw: string, format: "TXT" | "JSON", filename: string, portfolioId: string | null) {
  const plan = await buildPlan(userId, raw, format, portfolioId);
  const p = plan.parsed;
  const logFail = async (msg: string) => {
    if (plan.alreadyApplied || !p.hash) return;
    const [row] = await db.insert(imports).values({ userId, filename: filename.slice(0, 120), format, contentHash: p.hash, raw: raw.slice(0, 200_000), status: "FAILED", portfolioId, summary: { errors: plan.errors.length, message: msg } }).returning({ id: imports.id });
    await db.insert(importLogs).values(plan.errors.slice(0, 50).map((e) => ({ userId, importId: row.id, level: "ERROR", message: `${e.line ? `L${e.line}: ` : ""}${e.message}` })));
  };
  if (plan.errors.length) {
    await logFail("validation");
    return { ok: false as const, errors: plan.errors };
  }
  try {
    const importId = await db.transaction(async (tx) => {
      const dateTag = p.hash.slice(0, 12);
      for (const it of plan.items) {
        if (it.kind === "PROFILE") {
          await tx
            .update(profiles)
            .set({ ...(p.profile.name ? { displayName: p.profile.name } : {}), ...(p.profile.age ? { narrativeAge: p.profile.age } : {}), ...(p.profile.level ? { experience: p.profile.level } : {}), updatedAt: new Date() })
            .where(eq(profiles.userId, userId));
        } else if (it.kind === "CASH") {
          await applyCashFlow(tx, { userId, portfolioId: portfolioId!, currency: it.currency, amount: Number(it.delta), usdValue: it.usd, dedupeKey: `impcash:${dateTag}:${it.currency}`, source: "IMPORT", note: `Import ${p.date}: saldo ${it.from} → ${it.to}` });
        } else if (it.kind === "FX") {
          const k = `impfx:${dateTag}:${it.brl}`;
          await applyCashFlow(tx, { userId, portfolioId: portfolioId!, currency: "BRL", amount: -it.brl, usdValue: -it.usd, dedupeKey: `${k}:brl`, source: "IMPORT", note: `Conversão BRL→USD @ ${it.rate.toFixed(4)} (liquidação de compra)` });
          await applyCashFlow(tx, { userId, portfolioId: portfolioId!, currency: "USD", amount: it.usd, usdValue: it.usd, dedupeKey: `${k}:usd`, source: "IMPORT", note: `Conversão BRL→USD @ ${it.rate.toFixed(4)} (liquidação de compra)` });
        } else if (it.kind === "HOLDING") {
          const q = (await getQuotes([it.assetId], { noFetch: true }))[it.assetId];
          const price = q?.price ?? it.price;
          if (price == null) throw new TradeError(`Sem preço para ${it.symbol}`);
          await applyAdjust(tx, { userId, portfolioId: portfolioId!, assetId: it.assetId, delta: it.delta, price, priceAt: q?.asOf ?? null, priceSource: q?.source ?? "—", dedupeKey: `impadj:${dateTag}:${it.assetId}`, source: "IMPORT", note: `Import ${p.date}: ${it.from} → ${it.to}` });
        } else if (it.kind === "OP") {
          await applyFill(tx, { userId, portfolioId: portfolioId!, assetId: it.assetId, side: it.side, quantity: it.qty, price: it.price, priceAt: new Date(), priceSource: it.priceNote, source: "IMPORT", dedupeKey: it.key, note: `Import ${p.date}` });
        } else if (it.kind === "BOT" && p.bot) {
          const vals = { ...(p.bot.status ? { enabled: p.bot.status === "ACTIVE" } : {}), ...(p.bot.strategy ? { strategy: p.bot.strategy } : {}), ...(p.bot.risk ? { risk: p.bot.risk } : {}), updatedAt: new Date() };
          await tx.insert(botConfigs).values({ userId, portfolioId, ...vals }).onConflictDoUpdate({ target: botConfigs.userId, set: vals });
        }
      }
      const [row] = await tx
        .insert(imports)
        .values({ userId, filename: filename.slice(0, 120), format, contentHash: p.hash, raw: raw.slice(0, 200_000), status: "APPLIED", portfolioId, summary: { date: p.date, type: p.type, items: plan.items.length, notes: p.notes.slice(0, 500), warnings: plan.warnings.length } })
        .returning({ id: imports.id });
      await tx.insert(importLogs).values([
        { userId, importId: row.id, level: "INFO", message: `Importação aplicada: ${plan.items.length} item(ns) em modo SIMULATION.` },
        ...plan.items.map((it) => ({ userId, importId: row.id, level: "INFO", message: it.kind === "OP" ? `${it.side} ${it.qty} ${it.symbol} @ ${it.price} (${it.priceNote})` : it.kind === "CASH" ? `CASH ${it.currency}: ${it.from} → ${it.to}` : it.kind === "HOLDING" ? `PORTFOLIO ${it.symbol}: ${it.from} → ${it.to}` : it.kind === "FX" ? `FX BRL ${it.brl} → USD ${it.usd} @ ${it.rate}` : it.kind === "BOT" ? `BOT ${it.label}` : `PROFILE ${it.label}` })),
      ]);
      return row.id;
    });
    await recordSnapshot(userId, "EVENT");
    return { ok: true as const, importId, items: plan.items.length };
  } catch (e) {
    const msg = e instanceof TradeError ? e.message : (e as Error).message.includes("imports_applied_hash") ? "Importação duplicada" : "Falha interna; nenhuma alteração foi aplicada.";
    plan.errors.push({ message: msg });
    await logFail(msg).catch(() => undefined);
    return { ok: false as const, errors: plan.errors };
  }
}
