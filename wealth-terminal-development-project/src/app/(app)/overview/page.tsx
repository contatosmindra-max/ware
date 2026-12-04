import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { assets, botConfigs, botLogs, transactions } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { getFmt, getProfile, loadSnapshots, loadState, periodChange } from "@/lib/ledger";
import { AreaChart } from "@/components/charts";
import { AllocBar, Empty, PageHead, PALETTE, Panel, SideTag, Stat, StatusTag } from "@/components/ui";
import { ago, fmtDateTime, fmtPct, fmtQty, tone } from "@/lib/format";

export const dynamic = "force-dynamic";

const PERIODS = [
  { k: "1d", l: "Hoje", h: 24 },
  { k: "7d", l: "7 dias", h: 168 },
  { k: "30d", l: "30 dias", h: 720 },
  { k: "90d", l: "90 dias", h: 2160 },
  { k: "1y", l: "1 ano", h: 8760 },
  { k: "all", l: "Todo o período", h: null },
] as const;

export default async function Overview({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const period = PERIODS.find((x) => x.k === sp.p) ?? PERIODS[2];
  const [state, f, profile] = await Promise.all([loadState(user.id), getFmt(user.id), getProfile(user.id)]);
  const since = period.h ? new Date(Date.now() - period.h * 3600_000) : undefined;
  const [snaps, d1, d7, d30, dp, recent, logs, [cfg], allAssets] = await Promise.all([
    loadSnapshots(user.id, since),
    periodChange(user.id, state, 24),
    periodChange(user.id, state, 168),
    periodChange(user.id, state, 720),
    periodChange(user.id, state, period.h),
    db.select().from(transactions).where(eq(transactions.userId, user.id)).orderBy(desc(transactions.createdAt)).limit(8),
    db.select().from(botLogs).where(eq(botLogs.userId, user.id)).orderBy(desc(botLogs.createdAt)).limit(6),
    db.select().from(botConfigs).where(eq(botConfigs.userId, user.id)).limit(1),
    db.select().from(assets),
  ]);
  const sym = new Map(allAssets.map((a) => [a.id, a.symbol]));
  const pts = snaps.filter((s) => s.fullyPriced).map((s) => ({ t: s.ts, v: s.equity }));
  if (state.fullyPriced) pts.push({ t: Date.now(), v: state.equity });
  const roi = state.netDeposits > 0 ? (state.profit / state.netDeposits) * 100 : null;
  const byAsset = new Map<string, number>();
  for (const p of state.positions) byAsset.set(p.symbol, (byAsset.get(p.symbol) ?? 0) + p.value);
  const parts = [...byAsset.entries()].sort((a, b) => b[1] - a[1]).map(([k, v], i) => ({ key: k, value: v, color: PALETTE[i % PALETTE.length] }));
  parts.push({ key: "Caixa", value: state.cashTotal, color: "#2b333b" });
  const worst = state.positions.map((p) => p.status).sort()[0];
  const chg = (c: { pnl: number | null; pct: number | null; full: boolean }, label: string) => (
    <div className="px-3 py-2.5">
      <div className="eyebrow">{label}</div>
      <div className={`num mt-1 text-[15px] ${tone(c.pnl)}`}>{c.pnl == null ? "—" : f.money(c.pnl, { sign: true })}</div>
      <div className={`num text-[11px] ${tone(c.pct)}`}>{c.pct == null ? "sem base de comparação" : fmtPct(c.pct)}{c.pnl != null && !c.full ? " · desde o início da série" : ""}</div>
    </div>
  );
  return (
    <>
      <PageHead
        code="01"
        title="Overview"
        sub={`${profile.displayName}, ${profile.narrativeAge} anos · ${profile.experience} · estratégia ${profile.strategy} · simulação desde ${profile.simStart.split("-").reverse().join("/")}`}
        right={<div className="seg" role="tablist" aria-label="Período">{PERIODS.map((x) => <Link key={x.k} href={`/overview?p=${x.k}`} className={`inline-block ${period.k === x.k ? "on" : ""}`} style={{ padding: "4px 10px", fontSize: 11 }} aria-current={period.k === x.k}>{x.l}</Link>)}</div>}
      />
      {!state.fullyPriced && (
        <div className="mb-3 border border-[#4a3f22] bg-[#17140b] px-3 py-2 text-[12px] text-[var(--c-warn)]">
          Alguns ativos estão sem cotação disponível; foram valorados ao preço médio e não entram na série automática. Nenhum preço foi inventado.
        </div>
      )}
      <div className="panel grid grid-cols-2 divide-x divide-y divide-[var(--c-line)] lg:grid-cols-[1.6fr_1fr_1fr_1fr_1fr] lg:divide-y-0">
        <div className="col-span-2 lg:col-span-1">
          <Stat big label="Patrimônio virtual total" value={f.money(state.equity)} sub={<>Lucro acumulado <span className={`num ${tone(state.profit)}`}>{f.money(state.profit, { sign: true })}</span> · ROI <span className={`num ${tone(roi)}`}>{fmtPct(roi)}</span></>} />
        </div>
        {chg(d1, "Variação diária")}
        {chg(d7, "Variação semanal")}
        {chg(d30, "Variação mensal")}
        {chg(await periodChange(user.id, state, null), "Rentabilidade histórica")}
      </div>
      <div className="mt-3 grid gap-3 xl:grid-cols-[1fr_340px]">
        <Panel title={`Evolução patrimonial · ${period.l}`} right={<><span className={`num text-[11px] ${tone(dp.pnl)}`}>{dp.pnl == null ? "" : `${f.money(dp.pnl, { sign: true })} (líquido de aportes)`}</span></>} flush>
          <div className="p-3"><AreaChart points={pts} height={250} /></div>
          <div className="border-t border-[var(--c-line)] px-3 py-1.5 text-[10.5px] text-[var(--c-dim)]">{snaps.length} snapshots persistidos · série gravada pelo servidor a cada ~15 min e a cada evento. Variações descontam aportes/retiradas.</div>
        </Panel>
        <div className="panel grid grid-cols-2 divide-x divide-y divide-[var(--c-line)] [&>*:nth-child(odd)]:border-l-0">
          <Stat label="Saldo disponível" value={f.money(state.cashTotal)} sub={state.cashBrl > 0 ? `inclui R$ ${state.cashBrl.toFixed(2)}` : "USD em caixa"} />
          <Stat label="Capital investido" value={f.money(state.costBasis)} sub="custo das posições" />
          <Stat label="Lucro realizado" value={f.money(state.realized, { sign: true })} tone={tone(state.realized)} sub="vendas executadas" />
          <Stat label="Não realizado" value={f.money(state.unrealized, { sign: true })} tone={tone(state.unrealized)} sub="marcação a mercado" />
          <Stat label="Ativos" value={String(state.assetCount)} sub={`${state.portfolios.length} carteiras`} />
          <Stat label="Aportes líquidos" value={f.money(state.netDeposits)} sub="capital virtual injetado" />
        </div>
      </div>
      <div className="mt-3 grid gap-3 xl:grid-cols-2">
        <Panel title="Distribuição da carteira" right={worst ? <StatusTag status={worst} /> : null}>
          {state.equity <= 0 ? <Empty title="Carteira vazia" /> : (
            <>
              <AllocBar parts={parts} />
              <table className="tbl mt-3">
                <tbody>
                  {parts.filter((p) => p.value > 0).map((p) => (
                    <tr key={p.key}><td><span className="mr-2 inline-block h-2 w-2" style={{ background: p.color }} />{p.key}</td><td className="r num">{f.money(p.value)}</td><td className="r num text-[var(--c-mute)]">{((p.value / state.equity) * 100).toFixed(1)}%</td></tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </Panel>
        <Panel title="Atividade do ATLAS" right={<span className={`tag ${cfg?.enabled ? "tag-up" : ""}`}>{cfg?.enabled ? "Ativo" : "Pausado"}</span>} flush>
          {logs.length === 0 ? <Empty title="Sem decisões registradas" hint="Configure e ative o ATLAS no Bot Center. O servidor executa os ciclos mesmo com o navegador fechado." action={<Link href="/bot" className="btn btn-sm">Abrir Bot Center</Link>} /> : (
            <table className="tbl"><tbody>
              {logs.map((l) => (
                <tr key={l.id}><td className="num text-[var(--c-mute)]">{ago(l.createdAt)}</td><td>{l.asset}</td><td><SideTag side={l.action} /></td><td className="max-w-[260px] truncate text-[var(--c-mute)]" title={l.reason}>{l.reason}</td><td className="r"><span className="tag">{l.status}</span></td></tr>
              ))}
            </tbody></table>
          )}
        </Panel>
      </div>
      <Panel className="mt-3" title="Últimas operações" right={<Link className="text-[11px] text-[var(--c-mute)] hover:text-[var(--c-text)]" href="/transactions">Ver livro completo →</Link>} flush>
        {recent.length === 0 ? <Empty title="Nenhuma operação registrada" hint="Use o Trading para enviar ordens virtuais." action={<Link href="/trading" className="btn btn-sm">Ir ao Trading</Link>} /> : (
          <div className="overflow-x-auto"><table className="tbl">
            <thead><tr><th>Data (UTC)</th><th>Tipo</th><th>Ativo</th><th className="r">Qtd</th><th className="r">Preço (USD)</th><th className="r">Valor</th><th>Origem</th></tr></thead>
            <tbody>{recent.map((t) => (
              <tr key={t.id}><td className="num text-[var(--c-mute)]">{fmtDateTime(t.createdAt)}</td><td><SideTag side={t.type} /></td><td>{t.assetId ? sym.get(t.assetId) : "—"}</td><td className="r num">{t.assetId ? fmtQty(Number(t.quantity)) : "—"}</td><td className="r num">{t.price ? f.usd(Number(t.price)) : "—"}</td><td className="r num">{f.money(Number(t.gross))}</td><td><span className="tag">{t.source}</span></td></tr>
            ))}</tbody>
          </table></div>
        )}
      </Panel>
    </>
  );
}
