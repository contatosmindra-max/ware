import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { automationJobs, botConfigs, botLogs } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { loadState } from "@/lib/ledger";
import { listAssets } from "@/lib/market";
import { BotConsole } from "@/components/bot-console";
import { Empty, PageHead, Panel, SideTag, Stat } from "@/components/ui";
import { ago, fmtDateTime } from "@/lib/format";
import { computeAnalytics } from "@/lib/analytics";

export const dynamic = "force-dynamic";

export default async function BotCenter() {
  const user = await requireUser();
  const [state, list, [cfg], logs, jobs] = await Promise.all([
    loadState(user.id),
    listAssets(),
    db.select().from(botConfigs).where(eq(botConfigs.userId, user.id)).limit(1),
    db.select().from(botLogs).where(eq(botLogs.userId, user.id)).orderBy(desc(botLogs.createdAt)).limit(60),
    db.select().from(automationJobs).where(eq(automationJobs.userId, user.id)).orderBy(desc(automationJobs.startedAt)).limit(12),
  ]);
  const an = await computeAnalytics(user.id, state);
  return (
    <>
      <PageHead code="06" title="Bot Center · ATLAS" sub="Autonomous Trading and Liquidity Analysis System. Robô virtual que analisa, decide e executa operações simuladas no servidor. Não garante lucros: pode gerar perdas simuladas." />
      <div className="panel mb-3 grid grid-cols-2 divide-x divide-[var(--c-line)] md:grid-cols-5">
        <Stat label="Status" value={<span className={cfg?.enabled ? "text-[var(--c-up)]" : "text-[var(--c-mute)]"}>{cfg?.enabled ? "ATIVO" : "PAUSADO"}</span>} sub={cfg?.enabled ? `próximo ciclo: ${cfg.nextRunAt ? fmtDateTime(cfg.nextRunAt) : "agora"}` : "sem execução automática"} />
        <Stat label="Último ciclo" value={cfg?.lastRunAt ? `${ago(cfg.lastRunAt)} atrás` : "—"} sub={cfg?.lastRunAt ? fmtDateTime(cfg.lastRunAt) : "nunca executado"} />
        <Stat label="Decisões" value={String(an.atlas.logs.total)} sub={`${an.atlas.logs.buy} compras · ${an.atlas.logs.sell} vendas · ${an.atlas.logs.hold} manter`} />
        <Stat label="Execuções com falha" value={String(an.atlas.logs.failed)} sub={`${an.atlas.logs.skipped} ignoradas`} />
        <Stat label="Posições do ATLAS" value={String(an.atlas.open)} sub={`${an.atlas.closed} fechadas`} />
      </div>
      <BotConsole
        cfg={cfg ? { enabled: cfg.enabled, portfolioId: cfg.portfolioId ?? "", assets: cfg.assets, capital: Number(cfg.capital), maxPerTrade: Number(cfg.maxPerTrade), risk: cfg.risk, stopLossPct: Number(cfg.stopLossPct), takeProfitPct: Number(cfg.takeProfitPct), strategy: cfg.strategy, intervalMinutes: cfg.intervalMinutes } : null}
        portfolios={state.portfolios.map((p) => ({ id: p.id, name: p.name, cash: p.cashUsd }))}
        assets={list.map((a) => ({ id: a.id, symbol: a.symbol, name: a.name }))}
      />
      <div className="mt-3 grid gap-3 xl:grid-cols-[1fr_380px]">
        <Panel title="ATLAS — Operation log" right={<span className="num text-[11px] text-[var(--c-mute)]">{logs.length} mais recentes</span>} flush>
          {logs.length === 0 ? <Empty title="Nenhuma decisão registrada" hint="Ative o ATLAS ou execute um ciclo manual. Cada decisão é registrada com motivo, risco e indicadores." /> : (
            <div className="max-h-[640px] divide-y divide-[#171c21] overflow-auto">
              {logs.map((l) => (
                <article key={l.id} className="px-3 py-2.5 font-mono text-[11.5px] leading-relaxed">
                  <div className="flex flex-wrap items-center gap-2"><span className="text-[var(--c-dim)]">{fmtDateTime(l.createdAt)}</span><b className="font-semibold">{l.asset}</b><SideTag side={l.action} /><span className="tag">{l.strategy}</span><span className={`tag ${l.status === "FAILED" ? "tag-down" : l.status === "SKIPPED" ? "tag-warn" : "tag-up"}`}>{l.status}</span>{l.trigger === "MANUAL" && <span className="tag tag-info">manual</span>}</div>
                  <div className="mt-1 grid gap-x-6 text-[var(--c-mute)] sm:grid-cols-[auto_1fr]"><span>Reason:</span><span className="text-[var(--c-text)]">{l.reason}</span><span>Risk:</span><span>{l.risk}</span><span>Execution:</span><span>{l.execution}{l.price ? ` @ ${Number(l.price).toLocaleString("en-US")} USD` : ""}{l.quantity ? ` · qty ${Number(l.quantity)}` : ""}</span>{l.indicators && <><span>Indicators:</span><span className="text-[var(--c-dim)]">{Object.entries(l.indicators).filter(([, v]) => v != null).map(([k, v]) => `${k}=${v}`).join(" · ")}</span></>}</div>
                </article>
              ))}
            </div>
          )}
        </Panel>
        <Panel title="Histórico de processamento (servidor)" flush>
          {jobs.length === 0 ? <Empty title="Nenhum job registrado" hint="O scheduler do servidor registra um job a cada janela de 5 minutos." /> : (
            <table className="tbl"><thead><tr><th>Início</th><th>Status</th><th>Resultado</th></tr></thead>
              <tbody>{jobs.map((j) => {
                const r = j.result as { bot?: { trades?: number; processed?: number } | null; orderFills?: number; downtime?: string } | null;
                return <tr key={j.id}><td className="num text-[var(--c-mute)]">{fmtDateTime(j.startedAt)}</td><td><span className={`tag ${j.status === "SUCCESS" ? "tag-up" : j.status === "FAILED" ? "tag-down" : "tag-warn"}`}>{j.status}</span></td><td className="max-w-[170px] truncate text-[11px] text-[var(--c-mute)]" title={j.error ?? r?.downtime ?? ""}>{j.error ?? r?.downtime ?? (r ? `${r.orderFills ?? 0} ordens · ${r.bot ? `${r.bot.processed} ativos, ${r.bot.trades} ops` : "sem ciclo"}` : "…")}</td></tr>;
              })}</tbody></table>
          )}
          <div className="border-t border-[var(--c-line)] p-3 text-[11px] text-[var(--c-mute)]">Execução independente do navegador: loop interno do servidor (60 s) + endpoint <span className="num">/api/cron/tick</span> para agendadores externos. Locks consultivos e chaves únicas impedem ciclos e operações duplicados; jobs interrompidos são recuperados.</div>
        </Panel>
      </div>
    </>
  );
}
