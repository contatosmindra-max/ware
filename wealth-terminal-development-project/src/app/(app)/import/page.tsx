import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { botConfigs, importLogs, imports } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { getProfile, loadState } from "@/lib/ledger";
import { listAssets } from "@/lib/market";
import { ImportCenter } from "@/components/import-center";
import { PageHead } from "@/components/ui";
import type { PromptCtx } from "@/lib/import-prompt";

export const dynamic = "force-dynamic";

export default async function ImportPage() {
  const user = await requireUser();
  const [state, profile, [cfg], hist, as] = await Promise.all([
    loadState(user.id),
    getProfile(user.id),
    db.select().from(botConfigs).where(eq(botConfigs.userId, user.id)).limit(1),
    db.select().from(imports).where(eq(imports.userId, user.id)).orderBy(desc(imports.createdAt)).limit(25),
    listAssets(),
  ]);
  const logs = hist.length ? await db.select().from(importLogs).where(eq(importLogs.userId, user.id)).orderBy(desc(importLogs.createdAt)).limit(200) : [];
  const trading = state.portfolios.find((p) => p.name === "Trading") ?? state.portfolios[0];
  const hold = new Map<string, number>();
  for (const p of state.positions) hold.set(p.symbol, (hold.get(p.symbol) ?? 0) + p.qty);
  const ctx: PromptCtx = {
    date: new Date().toISOString().slice(0, 10),
    currency: profile.currency,
    name: profile.displayName.replace(/[^\p{L}\p{N} .'_-]/gu, "").slice(0, 60) || "INVESTOR",
    age: profile.narrativeAge,
    level: profile.experience,
    holdings: [...hold.entries()].map(([symbol, qty]) => ({ symbol, qty })),
    cashUsd: state.cashUsd,
    cashBrl: state.cashBrl,
    bot: cfg ? { status: cfg.enabled ? "ACTIVE" : "PAUSED", strategy: cfg.strategy, risk: cfg.risk } : null,
    knownSymbols: as.map((a) => a.symbol),
  };
  return (
    <>
      <PageHead code="09" title="Import Center" sub="Parser próprio e determinístico para o formato WEALTH_IMPORT_V1. O arquivo nunca executa código, comandos ou transações reais: é lido como texto, validado campo a campo e só então aplicado em transação atômica, com bloqueio de duplicidade." />
      <ImportCenter
        portfolios={state.portfolios.map((p) => ({ id: p.id, name: p.name }))}
        defaultPortfolio={trading?.id ?? null}
        ctx={ctx}
        history={hist.map((h) => ({ id: h.id, filename: h.filename, format: h.format, status: h.status, createdAt: h.createdAt.toISOString(), summary: h.summary ?? {}, hash: h.contentHash.slice(0, 10), logs: logs.filter((l) => l.importId === h.id).slice(0, 12).map((l) => ({ level: l.level, message: l.message })) }))}
      />
    </>
  );
}
