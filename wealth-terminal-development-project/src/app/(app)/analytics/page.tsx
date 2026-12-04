import { requireUser } from "@/lib/auth";
import { computeAnalytics } from "@/lib/analytics";
import { getFmt } from "@/lib/ledger";
import { AreaChart, PnlBars } from "@/components/charts";
import { Empty, PageHead, Panel, Stat } from "@/components/ui";
import { CATEGORY_LABEL } from "@/lib/constants";
import { fmtNum, fmtPct, tone } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function Analytics() {
  const user = await requireUser();
  const [a, f] = await Promise.all([computeAnalytics(user.id), getFmt(user.id)]);
  const s = a.state;
  const na = "N/D";
  const total = s.equity || 1;
  return (
    <>
      <PageHead code="07" title="Analytics" sub="Todos os indicadores são calculados a partir de snapshots, transações e posições persistidos. Quando não há dados suficientes, o indicador é marcado como N/D — nunca estimado." />
      <div className="panel grid grid-cols-2 divide-x divide-y divide-[var(--c-line)] md:grid-cols-4 md:divide-y-0 xl:grid-cols-6">
        <Stat label="ROI (sobre aportes)" value={fmtPct(a.roi)} tone={tone(a.roi)} sub={`aportes ${f.money(s.netDeposits, { compact: true })}`} />
        <Stat label="P/L total" value={f.money(s.profit, { sign: true })} tone={tone(s.profit)} sub={`real. ${f.money(s.realized, { compact: true })} · não real. ${f.money(s.unrealized, { compact: true })}`} />
        <Stat label="Retorno ponderado (TWR)" value={a.twr == null ? na : fmtPct(a.twr)} tone={tone(a.twr)} sub={`${a.idx.length} dias na série`} />
        <Stat label="Drawdown máximo" value={a.mdd == null ? na : fmtPct(a.mdd, false)} tone={a.mdd ? "text-[var(--c-down)]" : ""} sub="índice líquido de aportes" />
        <Stat label="Volatilidade anual." value={a.vol == null ? na : `${a.vol.toFixed(1)}%`} sub={a.vol == null ? `requer ≥5 dias (${a.volDays})` : `${a.volDays} retornos diários`} />
        <Stat label="Risco / retorno" value={a.riskReturn == null ? na : fmtNum(a.riskReturn)} sub="ROI ÷ |drawdown|" />
      </div>
      <div className="mt-3 grid gap-3 xl:grid-cols-[1.4fr_1fr]">
        <Panel title="Índice de rentabilidade (base 100, líquido de aportes)"><AreaChart points={a.idx.map((p) => ({ t: p.t, v: p.v }))} height={200} money={false} label="Índice" /></Panel>
        <Panel title="Qualidade das operações" flush>
          <table className="tbl"><tbody>
            <tr><td>Vendas fechadas</td><td className="r num">{a.tradesClosed}</td></tr>
            <tr><td>Taxa de operações positivas</td><td className="r num">{a.winRate == null ? na : `${a.winRate.toFixed(1)}%`}</td></tr>
            <tr><td>Ganho médio</td><td className="r num text-[var(--c-up)]">{a.avgWin == null ? na : f.money(a.avgWin)}</td></tr>
            <tr><td>Perda média</td><td className="r num text-[var(--c-down)]">{a.avgLoss == null ? na : f.money(a.avgLoss)}</td></tr>
            <tr><td>Fator de lucro</td><td className="r num">{a.profitFactor == null ? na : a.profitFactor.toFixed(2)}</td></tr>
            <tr><td>Expectativa por operação</td><td className={`r num ${tone(a.expectancy)}`}>{a.expectancy == null ? na : f.money(a.expectancy, { sign: true })}</td></tr>
          </tbody></table>
        </Panel>
      </div>
      <Panel className="mt-3" title="Rentabilidade por ativo" flush>
        {a.byAsset.length === 0 ? <Empty title="Sem posições ou vendas" /> : (
          <div className="overflow-x-auto"><table className="tbl"><thead><tr><th>Ativo</th><th className="r">Valor atual</th><th className="r">Realizado</th><th className="r">Não realizado</th><th className="r">Total</th><th className="r">Vendas</th><th className="r">Acerto</th></tr></thead>
            <tbody>{a.byAsset.map((r) => <tr key={r.symbol}><td className="font-medium">{r.symbol}</td><td className="r num">{f.money(r.value)}</td><td className={`r num ${tone(r.realized)}`}>{f.money(r.realized, { sign: true })}</td><td className={`r num ${tone(r.unrealized)}`}>{f.money(r.unrealized, { sign: true })}</td><td className={`r num ${tone(r.realized + r.unrealized)}`}>{f.money(r.realized + r.unrealized, { sign: true })}</td><td className="r num">{r.sells}</td><td className="r num">{r.sells ? `${((r.wins / r.sells) * 100).toFixed(0)}%` : "—"}</td></tr>)}</tbody></table></div>
        )}
      </Panel>
      <div className="mt-3 grid gap-3 lg:grid-cols-3">
        <Panel title="P/L realizado · diário (30d)"><PnlBars items={a.daily} /></Panel>
        <Panel title="P/L realizado · semanal"><PnlBars items={a.weekly} /></Panel>
        <Panel title="P/L realizado · mensal"><PnlBars items={a.monthly} /></Panel>
      </div>
      <div className="mt-3 grid gap-3 lg:grid-cols-3">
        <Panel title="Exposição por moeda" flush><table className="tbl"><tbody>{a.currency.map((c) => <tr key={c.key}><td>{c.key}</td><td className="r num">{f.money(c.value)}</td><td className="r num text-[var(--c-mute)]">{((c.value / total) * 100).toFixed(1)}%</td></tr>)}</tbody></table></Panel>
        <Panel title="Distribuição por categoria" flush><table className="tbl"><tbody>{a.categories.length === 0 ? <tr><td className="text-[var(--c-mute)]">Sem posições</td></tr> : a.categories.map((c) => <tr key={c.key}><td>{CATEGORY_LABEL[c.key] ?? c.key}</td><td className="r num">{f.money(c.value)}</td><td className="r num text-[var(--c-mute)]">{((c.value / total) * 100).toFixed(1)}%</td></tr>)}</tbody></table></Panel>
        <Panel title="Desempenho do ATLAS" flush>
          {!a.atlas.configured ? <Empty title="ATLAS não configurado" /> : (
            <table className="tbl"><tbody>
              <tr><td>Decisões registradas</td><td className="r num">{a.atlas.logs.total}</td></tr>
              <tr><td>Operações fechadas</td><td className="r num">{a.atlas.closed}</td></tr>
              <tr><td>P/L realizado</td><td className={`r num ${tone(a.atlas.realized)}`}>{f.money(a.atlas.realized, { sign: true })}</td></tr>
              <tr><td>P/L não realizado (carteira do bot)</td><td className={`r num ${tone(a.atlas.unrealized)}`}>{f.money(a.atlas.unrealized, { sign: true })}</td></tr>
              <tr><td>Taxa de acerto</td><td className="r num">{a.atlas.winRate == null ? na : `${a.atlas.winRate.toFixed(0)}%`}</td></tr>
              <tr><td>Falhas / ignoradas</td><td className="r num">{a.atlas.logs.failed} / {a.atlas.logs.skipped}</td></tr>
            </tbody></table>
          )}
        </Panel>
      </div>
      <p className="mt-3 text-[11px] text-[var(--c-dim)]">Base de cálculo: {a.snapshots} snapshots persistidos, {a.tradesClosed} vendas. Desempenho simulado não indica resultado futuro nem constitui comprovante de ganhos.</p>
    </>
  );
}
