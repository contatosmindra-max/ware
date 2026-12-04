import { and, desc, eq, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { assets, portfolios, transactions } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { getFmt } from "@/lib/ledger";
import { Empty, PageHead, Panel, SideTag } from "@/components/ui";
import { fmtDateTime, fmtQty, tone } from "@/lib/format";
import { Download } from "lucide-react";

export const dynamic = "force-dynamic";
const TYPES = ["BUY", "SELL", "DEPOSIT", "WITHDRAW", "ADJUST", "REWARD", "STAKING", "DIVIDEND", "TRANSFER_IN", "TRANSFER_OUT"];

export default async function Transactions({ searchParams }: { searchParams: Promise<{ type?: string; pf?: string; asset?: string; source?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const f = await getFmt(user.id);
  const where: SQL[] = [eq(transactions.userId, user.id)];
  if (sp.type && TYPES.includes(sp.type)) where.push(eq(transactions.type, sp.type));
  if (sp.pf) where.push(eq(transactions.portfolioId, sp.pf));
  if (sp.asset) where.push(eq(transactions.assetId, sp.asset));
  if (sp.source) where.push(eq(transactions.source, sp.source));
  const [rows, pfs, as] = await Promise.all([
    db.select().from(transactions).where(and(...where)).orderBy(desc(transactions.createdAt)).limit(300),
    db.select().from(portfolios).where(eq(portfolios.userId, user.id)),
    db.select().from(assets),
  ]);
  const sym = new Map(as.map((a) => [a.id, a.symbol]));
  const pn = new Map(pfs.map((p) => [p.id, p.name]));
  const qs = new URLSearchParams(Object.entries(sp).filter(([, v]) => v) as [string, string][]).toString();
  return (
    <>
      <PageHead code="05" title="Transactions" sub="Livro-razão append-only: o banco de dados bloqueia alterações e exclusões. Cada linha identifica origem, preço de referência, fonte e horário." right={<a className="btn btn-sm" href={`/api/export/transactions?${qs}`}><Download size={12} /> CSV</a>} />
      <form className="panel mb-3 flex flex-wrap items-end gap-3 p-3" method="get">
        <div><label className="lbl" htmlFor="f-t">Tipo</label><select id="f-t" name="type" defaultValue={sp.type ?? ""} className="input"><option value="">Todos</option>{TYPES.map((t) => <option key={t}>{t}</option>)}</select></div>
        <div><label className="lbl" htmlFor="f-p">Carteira</label><select id="f-p" name="pf" defaultValue={sp.pf ?? ""} className="input"><option value="">Todas</option>{pfs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
        <div><label className="lbl" htmlFor="f-a">Ativo</label><select id="f-a" name="asset" defaultValue={sp.asset ?? ""} className="input"><option value="">Todos</option>{as.map((a) => <option key={a.id} value={a.id}>{a.symbol}</option>)}</select></div>
        <div><label className="lbl" htmlFor="f-s">Origem</label><select id="f-s" name="source" defaultValue={sp.source ?? ""} className="input"><option value="">Todas</option>{["MANUAL", "ORDER", "ATLAS", "IMPORT", "SYSTEM"].map((s) => <option key={s}>{s}</option>)}</select></div>
        <button className="btn">Filtrar</button>
      </form>
      <Panel title="Livro de transações" right={<span className="num text-[11px] text-[var(--c-mute)]">{rows.length} linhas (máx. 300)</span>} flush>
        {rows.length === 0 ? <Empty title="Nenhuma transação encontrada" hint="Ajuste os filtros ou envie uma ordem no Trading." /> : (
          <div className="max-h-[70vh] overflow-auto"><table className="tbl">
            <thead><tr><th>Data (UTC)</th><th>Tipo</th><th>Carteira</th><th>Ativo</th><th className="r">Quantidade</th><th className="r">Preço (USD)</th><th className="r">Valor (USD)</th><th className="r">Taxa</th><th className="r">P/L realizado</th><th>Origem</th><th>Fonte do preço</th></tr></thead>
            <tbody>{rows.map((t) => (
              <tr key={t.id}>
                <td className="num text-[var(--c-mute)]">{fmtDateTime(t.createdAt)}</td><td><SideTag side={t.type} /></td><td>{pn.get(t.portfolioId)}</td><td>{t.assetId ? sym.get(t.assetId) : t.currency}</td>
                <td className="r num">{fmtQty(Number(t.quantity))}</td><td className="r num">{t.price ? f.usd(Number(t.price)) : "—"}</td><td className="r num">{f.money(Number(t.gross))}</td><td className="r num text-[var(--c-mute)]">{Number(t.fee) ? f.usd(Number(t.fee)) : "—"}</td>
                <td className={`r num ${tone(Number(t.realizedPnl))}`}>{t.type === "SELL" ? f.money(Number(t.realizedPnl), { sign: true }) : "—"}</td><td><span className="tag">{t.source}</span></td>
                <td className="text-[11px] text-[var(--c-mute)]" title={t.note}>{t.priceSource ? `${t.priceSource.slice(0, 28)}${t.priceAt ? ` · ${fmtDateTime(t.priceAt)}` : ""}` : t.note.slice(0, 40)}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </Panel>
    </>
  );
}
