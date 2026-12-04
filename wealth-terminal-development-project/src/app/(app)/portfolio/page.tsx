import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getFmt, loadState } from "@/lib/ledger";
import { listAssets } from "@/lib/market";
import { CATEGORY_LABEL } from "@/lib/constants";
import { Empty, PageHead, Panel, Stat, StatusTag } from "@/components/ui";
import { PortfolioTools } from "@/components/portfolio-tools";
import { fmtPct, fmtQty, tone } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function PortfolioPage({ searchParams }: { searchParams: Promise<{ pf?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const [state, f, allAssets] = await Promise.all([loadState(user.id), getFmt(user.id), listAssets()]);
  const sel = state.portfolios.find((p) => p.id === sp.pf) ?? null;
  const pos = state.positions.filter((p) => !sel || p.portfolioId === sel.id).sort((a, b) => b.value - a.value);
  const pfName = new Map(state.portfolios.map((p) => [p.id, p.name]));
  const total = sel ? sel.equity : state.equity;
  const cats = ["BITCOIN", "ALTCOIN", "STABLECOIN", "OTHER"].map((c) => ({ c, v: pos.filter((p) => p.category === c).reduce((s, p) => s + p.value, 0) }));
  const cashShown = sel ? sel.cashUsd + sel.cashBrlUsd : state.cashTotal;
  return (
    <>
      <PageHead code="03" title="Portfolio" sub="Múltiplas carteiras com caixa e posições próprios. Preço médio ponderado; lucro não realizado calculado sobre a última cotação identificada." />
      <div className="mb-3 flex flex-wrap gap-1.5" role="tablist" aria-label="Carteiras">
        <Link href="/portfolio" className={`btn btn-sm ${!sel ? "btn-primary" : ""}`}>Todas · {f.money(state.equity, { compact: true })}</Link>
        {state.portfolios.map((p) => (
          <Link key={p.id} href={`/portfolio?pf=${p.id}`} className={`btn btn-sm ${sel?.id === p.id ? "btn-primary" : ""}`}>{p.name} · {f.money(p.equity, { compact: true })}</Link>
        ))}
      </div>
      <div className="panel grid grid-cols-2 divide-x divide-[var(--c-line)] md:grid-cols-5">
        <Stat label={sel ? sel.name : "Patrimônio"} value={f.money(total)} />
        <Stat label="Caixa" value={f.money(cashShown)} sub={sel && sel.cashBrl > 0 ? `R$ ${sel.cashBrl.toFixed(2)} + $ ${sel.cashUsd.toFixed(2)}` : undefined} />
        <Stat label="Posições" value={f.money(pos.reduce((s, p) => s + p.value, 0))} />
        <Stat label="Não realizado" value={f.money(pos.reduce((s, p) => s + p.unrealized, 0), { sign: true })} tone={tone(pos.reduce((s, p) => s + p.unrealized, 0))} />
        <Stat label="Realizado (posições)" value={f.money(pos.reduce((s, p) => s + p.realized, 0), { sign: true })} tone={tone(pos.reduce((s, p) => s + p.realized, 0))} />
      </div>
      <Panel className="mt-3" title="Posições" flush right={<Link href={sel ? `/trading?pf=${sel.id}` : "/trading"} className="btn btn-sm btn-primary">Nova ordem</Link>}>
        {pos.length === 0 ? <Empty title="Sem posições abertas" hint="Compre ativos pelo Trading. Para ativos fora da lista inicial, pesquise e adicione em Markets." action={<Link href="/markets" className="btn btn-sm">Abrir Markets</Link>} /> : (
          <div className="overflow-x-auto"><table className="tbl">
            <thead><tr><th>Ativo</th>{!sel && <th>Carteira</th>}<th>Categoria</th><th className="r">Quantidade</th><th className="r">Preço médio</th><th className="r">Preço atual</th><th className="r">Valor</th><th className="r">% total</th><th className="r">P/L não real.</th><th className="r">P/L %</th><th>Cotação</th><th /></tr></thead>
            <tbody>{pos.map((p) => (
              <tr key={p.portfolioId + p.assetId}>
                <td><span className="font-medium">{p.symbol}</span> <span className="text-[var(--c-mute)]">{p.name}</span></td>
                {!sel && <td className="text-[var(--c-mute)]">{pfName.get(p.portfolioId)}</td>}
                <td className="text-[var(--c-mute)]">{CATEGORY_LABEL[p.category] ?? p.category}</td>
                <td className="r num">{fmtQty(p.qty)}</td>
                <td className="r num">{f.usd(p.avgCost)}</td>
                <td className="r num">{p.price != null ? f.usd(p.price) : "N/D"}</td>
                <td className="r num">{f.money(p.value)}</td>
                <td className="r num text-[var(--c-mute)]">{p.weight.toFixed(1)}%</td>
                <td className={`r num ${tone(p.unrealized)}`}>{p.priced ? f.money(p.unrealized, { sign: true }) : "—"}</td>
                <td className={`r num ${tone(p.unrealizedPct)}`}>{fmtPct(p.unrealizedPct)}</td>
                <td><StatusTag status={p.status} source={p.source} asOf={p.asOf} /></td>
                <td className="r"><Link className="btn btn-sm" href={`/trading?asset=${p.assetId}&pf=${p.portfolioId}`}>Operar</Link> <Link className="btn btn-sm" href={`/transactions?asset=${p.assetId}`}>Histórico</Link></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </Panel>
      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <Panel title="Categorias" flush>
          <table className="tbl"><tbody>{cats.map((c) => <tr key={c.c}><td>{CATEGORY_LABEL[c.c]}</td><td className="r num">{f.money(c.v)}</td><td className="r num text-[var(--c-mute)]">{total > 0 ? ((c.v / total) * 100).toFixed(1) : "0.0"}%</td></tr>)}<tr><td>Caixa</td><td className="r num">{f.money(cashShown)}</td><td className="r num text-[var(--c-mute)]">{total > 0 ? ((cashShown / total) * 100).toFixed(1) : "0.0"}%</td></tr></tbody></table>
        </Panel>
        <Panel title="Alocação por carteira (alvo × atual)" flush>
          <table className="tbl"><thead><tr><th>Carteira</th><th className="r">Patrimônio</th><th className="r">Atual</th><th className="r">Alvo</th><th className="r">Desvio</th></tr></thead>
            <tbody>{state.portfolios.map((p) => <tr key={p.id}><td><Link href={`/portfolio?pf=${p.id}`}>{p.name}</Link></td><td className="r num">{f.money(p.equity)}</td><td className="r num">{p.weight.toFixed(1)}%</td><td className="r num">{p.targetPct.toFixed(1)}%</td><td className={`r num ${tone(p.weight - p.targetPct)}`}>{(p.weight - p.targetPct > 0 ? "+" : "") + (p.weight - p.targetPct).toFixed(1)} pp</td></tr>)}</tbody></table>
        </Panel>
      </div>
      <PortfolioTools portfolios={state.portfolios.map((p) => ({ id: p.id, name: p.name, description: p.description, targetPct: p.targetPct, cash: p.cashUsd }))} selected={sel?.id ?? null} assets={allAssets.map((a) => ({ id: a.id, symbol: a.symbol, name: a.name }))} />
    </>
  );
}
