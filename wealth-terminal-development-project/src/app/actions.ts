"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { botConfigs, portfolios, profiles, settings } from "@/db/schema";
import { userIdOrNull } from "@/lib/auth";
import { DEFAULT_PORTFOLIOS } from "@/lib/constants";
import { commitImport, buildPlan, type Plan } from "@/lib/importer";
import { getFx, getQuotes, addAsset, searchAssets, getCandles, ensureCoreAssets, type CandleResult } from "@/lib/market";
import { loadSnapshots, recordSnapshot } from "@/lib/ledger";
import { backtest, type BacktestResult } from "@/lib/strategies";
import { applyCashFlow, applyReward, cancelOrder, placeOrder, transferCash, TradeError, type PlaceInput } from "@/lib/trading";
import { runUserTick } from "@/lib/scheduler";

type R = { ok: boolean; error?: string; message?: string };
const fail = (error: string): R => ({ ok: false, error });
const refresh = () => revalidatePath("/", "layout");
const num = (v: unknown) => {
  const n = typeof v === "number" ? v : Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) ? n : NaN;
};
const str = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);
const oneOf = <T extends string>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);

async function guard<T extends R>(fn: (uid: string) => Promise<T>): Promise<T | R> {
  const uid = await userIdOrNull();
  if (!uid) return fail("Sessão expirada. Faça login novamente.");
  try {
    return await fn(uid);
  } catch (e) {
    if (e instanceof TradeError) return fail(e.message);
    console.error("[action]", e);
    const m = (e as Error).message ?? "";
    if (m.includes("portfolios_user_name")) return fail("Já existe uma carteira com este nome.");
    return fail("Não foi possível concluir a operação. Nada foi alterado.");
  }
}

export async function onboardAction(input: Record<string, unknown>): Promise<R> {
  return guard(async (uid) => {
    const [pr] = await db.select().from(profiles).where(eq(profiles.userId, uid)).limit(1);
    if (pr?.onboarded) return fail("Conta já configurada.");
    const cur = oneOf(input.currency, ["USD", "BRL"] as const, "USD");
    let capital = num(input.capital);
    if (!(capital >= 100) || capital > 1e12) return fail("Capital inicial virtual deve estar entre 100 e 1.000.000.000.000.");
    if (cur === "BRL") {
      const fx = await getFx();
      if (!fx.rate) return fail("Cotação USD/BRL indisponível agora. Use USD ou tente novamente em instantes.");
      capital = capital / fx.rate;
    }
    const age = num(input.age);
    if (!(age >= 10 && age <= 99)) return fail("Idade narrativa inválida (10–99).");
    const name = str(input.displayName, 60);
    if (!name) return fail("Informe o nome de exibição.");
    await ensureCoreAssets();
    await db.transaction(async (tx) => {
      await tx
        .insert(profiles)
        .values({ userId: uid })
        .onConflictDoNothing();
      await tx
        .update(profiles)
        .set({
          displayName: name,
          narrativeAge: Math.round(age),
          country: str(input.country, 2).toUpperCase() || "BR",
          currency: cur,
          simStart: str(input.simStart, 10) || new Date().toISOString().slice(0, 10),
          initialCapital: capital.toFixed(8),
          goal: str(input.goal, 300),
          riskProfile: oneOf(input.risk, ["LOW", "MEDIUM", "HIGH"] as const, "MEDIUM"),
          experience: oneOf(input.experience, ["BEGINNER", "INTERMEDIATE", "ADVANCED", "EXPERT"] as const, "BEGINNER"),
          strategy: oneOf(input.strategy, ["MOMENTUM", "TREND", "MEAN_REVERSION", "DCA", "BREAKOUT"] as const, "MOMENTUM"),
          narrative: str(input.narrative, 1000),
          onboarded: true,
          updatedAt: new Date(),
        })
        .where(eq(profiles.userId, uid));
      let tradingId = "";
      for (const d of DEFAULT_PORTFOLIOS) {
        const [p] = await tx.insert(portfolios).values({ userId: uid, name: d.name, kind: d.kind, description: d.description, targetPct: String(d.pct) }).returning({ id: portfolios.id });
        if (d.kind === "TRADING") tradingId = p.id;
        await applyCashFlow(tx, { userId: uid, portfolioId: p.id, currency: "USD", amount: (capital * d.pct) / 100, usdValue: (capital * d.pct) / 100, dedupeKey: `init:${d.kind}`, source: "SYSTEM", note: "Capital inicial virtual" });
      }
      const trading = (capital * 30) / 100;
      await tx
        .insert(botConfigs)
        .values({ userId: uid, portfolioId: tradingId, enabled: false, capital: trading.toFixed(2), maxPerTrade: (trading * 0.1).toFixed(2), strategy: oneOf(input.strategy, ["MOMENTUM", "TREND", "MEAN_REVERSION", "DCA", "BREAKOUT"] as const, "MOMENTUM"), risk: oneOf(input.risk, ["LOW", "MEDIUM", "HIGH"] as const, "MEDIUM") })
        .onConflictDoNothing();
    });
    await recordSnapshot(uid, "EVENT");
    refresh();
    return { ok: true, message: "Conta virtual configurada." };
  });
}

export async function updateProfileAction(input: Record<string, unknown>): Promise<R> {
  return guard(async (uid) => {
    const age = num(input.age);
    if (!(age >= 10 && age <= 99)) return fail("Idade narrativa inválida (10–99).");
    const name = str(input.displayName, 60);
    if (!name) return fail("Informe o nome de exibição.");
    await db
      .update(profiles)
      .set({
        displayName: name,
        narrativeAge: Math.round(age),
        country: str(input.country, 2).toUpperCase() || "BR",
        currency: oneOf(input.currency, ["USD", "BRL"] as const, "USD"),
        simStart: str(input.simStart, 10),
        goal: str(input.goal, 300),
        riskProfile: oneOf(input.risk, ["LOW", "MEDIUM", "HIGH"] as const, "MEDIUM"),
        experience: oneOf(input.experience, ["BEGINNER", "INTERMEDIATE", "ADVANCED", "EXPERT"] as const, "BEGINNER"),
        strategy: oneOf(input.strategy, ["MOMENTUM", "TREND", "MEAN_REVERSION", "DCA", "BREAKOUT"] as const, "MOMENTUM"),
        narrative: str(input.narrative, 1000),
        updatedAt: new Date(),
      })
      .where(eq(profiles.userId, uid));
    refresh();
    return { ok: true, message: "Perfil atualizado." };
  });
}

export async function createPortfolioAction(input: { name: string; description?: string }): Promise<R> {
  return guard(async (uid) => {
    const name = str(input.name, 40);
    if (name.length < 2) return fail("Nome da carteira muito curto.");
    await db.insert(portfolios).values({ userId: uid, name, kind: "CUSTOM", description: str(input.description, 200) });
    refresh();
    return { ok: true, message: `Carteira "${name}" criada.` };
  });
}

export async function updatePortfolioAction(input: { id: string; name: string; description: string; targetPct: number }): Promise<R> {
  return guard(async (uid) => {
    const t = num(input.targetPct);
    if (!(t >= 0 && t <= 100)) return fail("Alocação alvo deve estar entre 0 e 100%.");
    const name = str(input.name, 40);
    if (name.length < 2) return fail("Nome inválido.");
    const r = await db.update(portfolios).set({ name, description: str(input.description, 200), targetPct: t.toFixed(4) }).where(and(eq(portfolios.id, input.id), eq(portfolios.userId, uid))).returning({ id: portfolios.id });
    if (!r.length) return fail("Carteira não encontrada.");
    refresh();
    return { ok: true, message: "Carteira atualizada." };
  });
}

export async function depositAction(input: { portfolioId: string; amount: number; currency: string; withdraw?: boolean }): Promise<R> {
  return guard(async (uid) => {
    const cur = oneOf(input.currency, ["USD", "BRL"] as const, "USD");
    const amt = num(input.amount);
    if (!(amt > 0) || amt > 1e12) return fail("Valor inválido.");
    let usd = amt;
    if (cur === "BRL") {
      const fx = await getFx();
      if (!fx.rate) return fail("Cotação USD/BRL indisponível; não é possível converter.");
      usd = amt / fx.rate;
    }
    const sign = input.withdraw ? -1 : 1;
    await db.transaction((tx) => applyCashFlow(tx, { userId: uid, portfolioId: input.portfolioId, currency: cur, amount: sign * amt, usdValue: sign * usd, dedupeKey: `cash:${randomUUID()}`, source: "MANUAL", note: input.withdraw ? "Retirada virtual" : "Aporte virtual" }));
    await recordSnapshot(uid, "EVENT");
    refresh();
    return { ok: true, message: input.withdraw ? "Retirada virtual registrada." : "Aporte virtual registrado." };
  });
}

export async function transferAction(input: { from: string; to: string; amount: number }): Promise<R> {
  return guard(async (uid) => {
    await db.transaction((tx) => transferCash(tx, { userId: uid, from: input.from, to: input.to, amount: num(input.amount), dedupeKey: `xfer:${randomUUID()}` }));
    refresh();
    return { ok: true, message: "Transferência concluída." };
  });
}

export async function placeOrderAction(input: PlaceInput): Promise<R> {
  return guard(async (uid) => {
    const r = await placeOrder(uid, { ...input, quantity: String(input.quantity), price: input.price == null || input.price === "" ? null : String(input.price) });
    if (r.ok) {
      if (r.status === "FILLED") await recordSnapshot(uid, "EVENT");
      refresh();
      return { ok: true, message: r.message };
    }
    refresh();
    return fail(r.error);
  });
}

export async function cancelOrderAction(orderId: string): Promise<R> {
  return guard(async (uid) => {
    const ok = await cancelOrder(uid, orderId);
    refresh();
    return ok ? { ok: true, message: "Ordem cancelada." } : fail("Ordem não está mais aberta.");
  });
}

export async function addAssetAction(coinId: string): Promise<R> {
  return guard(async () => {
    try {
      const a = await addAsset(coinId);
      refresh();
      return { ok: true, message: `${a.name} (${a.symbol}) adicionado.` };
    } catch (e) {
      return fail((e as Error).message);
    }
  });
}

export async function searchAssetsAction(q: string) {
  const uid = await userIdOrNull();
  if (!uid || q.trim().length < 2) return { ok: false as const, error: "Digite ao menos 2 caracteres.", results: [] };
  try {
    return { ok: true as const, results: await searchAssets(q.trim()) };
  } catch {
    return { ok: false as const, error: "Busca indisponível no momento (fonte de dados sem resposta).", results: [] };
  }
}

export async function candlesAction(assetId: string, interval: "1h" | "4h" | "1d"): Promise<{ ok: boolean; data?: Omit<CandleResult, "asOf"> & { asOf: string | null }; error?: string }> {
  const uid = await userIdOrNull();
  if (!uid) return { ok: false, error: "Sessão expirada" };
  const r = await getCandles(assetId, interval, 300);
  if (!r.candles.length) return { ok: false, error: "Histórico indisponível para este ativo na fonte de dados." };
  const q = (await getQuotes([assetId]))[assetId];
  void q;
  return { ok: true, data: { ...r, asOf: r.asOf ? r.asOf.toISOString() : null } };
}

export async function rewardAction(input: { portfolioId: string; assetId: string; category: string; quantity: number }): Promise<R> {
  return guard(async (uid) => {
    const q = (await getQuotes([input.assetId]))[input.assetId];
    if (!q || q.price == null || q.status === "UNAVAILABLE" || q.status === "HISTORICAL") return fail("Sem cotação recente para valorar a recompensa.");
    const category = oneOf(input.category, ["REWARD", "STAKING", "DIVIDEND"] as const, "REWARD");
    await db.transaction((tx) => applyReward(tx, { userId: uid, portfolioId: input.portfolioId, assetId: input.assetId, category, quantity: String(input.quantity), price: q.price as number, priceAt: q.asOf, priceSource: q.source, dedupeKey: `reward:${randomUUID()}`, note: "SIMULATED" }));
    await recordSnapshot(uid, "EVENT");
    refresh();
    return { ok: true, message: "Recompensa simulada registrada." };
  });
}

export async function saveBotAction(input: { enabled: boolean; portfolioId: string; assets: string[]; capital: number; maxPerTrade: number; risk: string; stopLossPct: number; takeProfitPct: number; strategy: string; intervalMinutes: number }): Promise<R> {
  return guard(async (uid) => {
    const cap = num(input.capital);
    const mpt = num(input.maxPerTrade);
    const sl = num(input.stopLossPct);
    const tp = num(input.takeProfitPct);
    if (!(cap > 0) || !(mpt > 0) || mpt > cap) return fail("Capital e limite por operação inválidos (limite ≤ capital).");
    if (!(sl > 0 && sl <= 90) || !(tp > 0 && tp <= 1000)) return fail("Stop loss (0–90%) e take profit (0–1000%) inválidos.");
    if (!input.assets.length || input.assets.length > 20) return fail("Escolha de 1 a 20 ativos monitorados.");
    const [pf] = await db.select({ id: portfolios.id }).from(portfolios).where(and(eq(portfolios.id, input.portfolioId), eq(portfolios.userId, uid))).limit(1);
    if (!pf) return fail("Carteira do ATLAS inválida.");
    const vals = {
      portfolioId: pf.id,
      enabled: !!input.enabled,
      assets: input.assets.filter((a) => /^[a-z0-9-]{1,80}$/.test(a)),
      capital: cap.toFixed(2),
      maxPerTrade: mpt.toFixed(2),
      risk: oneOf(input.risk, ["LOW", "MEDIUM", "HIGH"] as const, "MEDIUM"),
      stopLossPct: sl.toFixed(2),
      takeProfitPct: tp.toFixed(2),
      strategy: oneOf(input.strategy, ["MOMENTUM", "TREND", "MEAN_REVERSION", "DCA", "BREAKOUT"] as const, "MOMENTUM"),
      intervalMinutes: [15, 60, 240, 1440].includes(input.intervalMinutes) ? input.intervalMinutes : 60,
      nextRunAt: input.enabled ? new Date() : null,
      updatedAt: new Date(),
    };
    await db.insert(botConfigs).values({ userId: uid, ...vals }).onConflictDoUpdate({ target: botConfigs.userId, set: vals });
    refresh();
    return { ok: true, message: input.enabled ? "ATLAS ativo. O servidor executará os ciclos mesmo com o navegador fechado." : "Configuração salva. ATLAS pausado." };
  });
}

export async function runBotNowAction(): Promise<R> {
  return guard(async (uid) => {
    const r = await runUserTick(uid, { trigger: "MANUAL" });
    refresh();
    const b = r.bot as { processed?: number; trades?: number; skipped?: number; failed?: number } | null;
    return { ok: true, message: b ? `Ciclo manual: ${b.processed} ativos analisados, ${b.trades} operações simuladas, ${b.skipped} ignorados, ${b.failed} falhas.` : "Nenhum ciclo executado (sem configuração)." };
  });
}

export async function backtestAction(input: { assetId: string; strategy: string; capital: number; perTrade: number; stopLossPct: number; takeProfitPct: number; risk: string }): Promise<{ ok: boolean; error?: string; result?: BacktestResult }> {
  const uid = await userIdOrNull();
  if (!uid) return { ok: false, error: "Sessão expirada" };
  const cd = await getCandles(input.assetId, "1d", 365);
  if (cd.candles.length < 60) return { ok: false, error: "Histórico diário insuficiente para retrospectiva (mín. 60 dias)." };
  const result = backtest(input.strategy, cd.candles, { capital: num(input.capital) || 10000, perTrade: num(input.perTrade) || 1000, stopLossPct: num(input.stopLossPct) || 8, takeProfitPct: num(input.takeProfitPct) || 15, risk: input.risk });
  if (!result) return { ok: false, error: "Dados insuficientes." };
  return { ok: true, result };
}

export async function previewImportAction(raw: string, format: "TXT" | "JSON", portfolioId: string | null): Promise<{ ok: boolean; plan?: Omit<Plan, never>; error?: string }> {
  const uid = await userIdOrNull();
  if (!uid) return { ok: false, error: "Sessão expirada" };
  try {
    return { ok: true, plan: await buildPlan(uid, raw, format, portfolioId) };
  } catch (e) {
    console.error(e);
    return { ok: false, error: "Falha ao validar o arquivo." };
  }
}

export async function commitImportAction(raw: string, format: "TXT" | "JSON", filename: string, portfolioId: string | null) {
  const uid = await userIdOrNull();
  if (!uid) return { ok: false as const, errors: [{ message: "Sessão expirada" }] };
  const r = await commitImport(uid, raw, format, filename, portfolioId);
  refresh();
  return r;
}

export async function studioDataAction(assetIds: string[], days: number) {
  const uid = await userIdOrNull();
  if (!uid) return { ok: false as const };
  const since = new Date(Date.now() - days * 86400_000);
  const snaps = await loadSnapshots(uid, days >= 3650 ? undefined : since);
  const series = await Promise.all(
    assetIds.slice(0, 4).map(async (id) => {
      const c = await getCandles(id, "1d", Math.min(365, Math.max(30, days)));
      return { id, candles: c.candles.slice(-Math.max(7, days)), source: c.source, status: c.status };
    }),
  );
  return { ok: true as const, snaps: snaps.map((s) => ({ t: s.ts, v: s.equity })), series };
}

export async function saveSettingAction(key: string, value: unknown): Promise<R> {
  return guard(async (uid) => {
    if (!/^[a-z_]{1,40}$/.test(key)) return fail("Chave inválida");
    await db.insert(settings).values({ userId: uid, key, value: value as never }).onConflictDoUpdate({ target: [settings.userId, settings.key], set: { value: value as never } });
    refresh();
    return { ok: true, message: "Preferência salva." };
  });
}
