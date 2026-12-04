import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { orders } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { getFmt, loadState } from "@/lib/ledger";
import { getQuotes, listAssets } from "@/lib/market";
import { matchOrders } from "@/lib/trading";
import { CancelButton, OrderTicket } from "@/components/order-ticket";
import { Empty, PageHead, Panel, SideTag } from "@/components/ui";
import { fmtDateTime, fmtQty } from "@/lib/format";
import { FEE_RATE } from "@/lib/constants";

export const dynamic = "force-dynamic";

export default async function Trading({ searchParams }: { searchParams: Promise<{ asset?: string; pf?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  await matchOrders(user.id).catch(() => undefined);
  const [state, f, list, open, done] = await Promise.all([
    loadState(user.id),
    getFmt(user.id),
    listAssets(),
    db.select().from(orders).where(and(eq(orders.userId, user.id), eq(orders.status, "OPEN"))).orderBy(desc(orders.createdAt)),
    db.select().from(orders).where(and(eq(orders.userId, user.id), inArray(orders.status, ["FILLED", "CANCELED", "REJECTED"]))).orderBy(desc(orders.createdAt)).limit(40),
  ]);
  const quotes = await getQuotes(list.map((a) => a.id));
  const sym = new Map(list.map((a) => [a.id, a.symbol]));
  const pfName = new Map(state.portfolios.map((p) => [p.id, p.name]));
  return (
    <>
      <PageHead code="04" title="Trading Engine" sub={`Motor de negociação virtual. Taxa simulada de ${(FEE_RATE * 100).toFixed(2)}% por execução. Preço de referência e horário gravados em cada execução. Nenhuma ordem é enviada a corretoras reais.`} />
      <div className="grid gap-3 xl:grid-cols-[380px_1fr]">
        <OrderTicket
          portfolios={state.portfolios.map((p) => ({ id: p.id, name: p.name, cash: p.cashUsd }))}
          assets={list.map((a) => ({ id: a.id, symbol: a.symbol, name: a.name }))}
          quotes={Object.fromEntries(Object.entries(quotes).map(([k, q]) => [k, { price: q.price, status: q.status, source: q.source, asOf: q.asOf ? q.asOf.toISOString() : null }]))}
          holdings={state.positions.map((p) => ({ pf: p.portfolioId, asset: p.assetId, qty: p.qty, avg: p.avgCost }))}
          initialAsset={sp.asset}
          initialPf={sp.pf}
          feeRate={FEE_RATE}
        />
        <div className="min-w-0 space-y-3">
          <Panel title="Ordens abertas" right={<span className="num text-[11px] text-[var(--c-mute)]">{open.length}</span>} flush>
            {open.length === 0 ? <Empty title="Nenhuma ordem aberta" hint="Ordens Limit, Stop Loss e Take Profit aguardam o gatilho. O servidor as avalia continuamente, mesmo com o navegador fechado." /> : (
              <div className="overflow-x-auto"><table className="tbl">
                <thead><tr><th>Criada</th><th>Carteira</th><th>Ativo</th><th>Tipo</th><th>Lado</th><th className="r">Qtd</th><th className="r">Gatilho (USD)</th><th className="r">Preço atual</th><th /></tr></thead>
                <tbody>{open.map((o) => (
                  <tr key={o.id}><td className="num text-[var(--c-mute)]">{fmtDateTime(o.createdAt)}</td><td>{pfName.get(o.portfolioId)}</td><td>{sym.get(o.assetId)}</td><td><span className="tag">{o.type}</span></td><td><SideTag side={o.side} /></td><td className="r num">{fmtQty(Number(o.quantity))}</td><td className="r num">{f.usd(Number(o.price))}</td><td className="r num">{quotes[o.assetId]?.price != null ? f.usd(quotes[o.assetId].price) : "N/D"}</td><td className="r"><CancelButton id={o.id} /></td></tr>
                ))}</tbody>
              </table></div>
            )}
          </Panel>
          <Panel title="Histórico de ordens (executadas, canceladas, rejeitadas)" flush>
            {done.length === 0 ? <Empty title="Sem ordens finalizadas" /> : (
              <div className="max-h-[420px] overflow-auto"><table className="tbl">
                <thead><tr><th>Data</th><th>Ativo</th><th>Tipo</th><th>Lado</th><th className="r">Qtd</th><th className="r">Preço exec.</th><th className="r">Taxa</th><th>Status</th><th>Origem</th></tr></thead>
                <tbody>{done.map((o) => (
                  <tr key={o.id}><td className="num text-[var(--c-mute)]">{fmtDateTime(o.executedAt ?? o.createdAt)}</td><td>{sym.get(o.assetId)}</td><td><span className="tag">{o.type}</span></td><td><SideTag side={o.side} /></td><td className="r num">{fmtQty(Number(o.quantity))}</td><td className="r num">{o.filledPrice ? f.usd(Number(o.filledPrice)) : "—"}</td><td className="r num">{o.fee ? f.usd(Number(o.fee)) : "—"}</td><td><span className={`tag ${o.status === "FILLED" ? "tag-up" : o.status === "REJECTED" ? "tag-down" : ""}`} title={o.rejectReason ?? ""}>{o.status}</span>{o.rejectReason && <span className="ml-2 text-[11px] text-[var(--c-mute)]">{o.rejectReason.slice(0, 60)}</span>}</td><td><span className="tag">{o.source}</span></td></tr>
                ))}</tbody>
              </table></div>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
