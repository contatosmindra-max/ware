import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { assets, incomeRecords } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { getFmt, loadState } from "@/lib/ledger";
import { PnlBars } from "@/components/charts";
import { Empty, PageHead, Panel, Stat } from "@/components/ui";
import { fmtDateTime, fmtQty, tone } from "@/lib/format";

export const dynamic = "force-dynamic";
const LABEL: Record<string, string> = { REALIZED: "Ganhos realizados", REWARD: "Recompensas simuladas", STAKING: "Staking simulado", DIVIDEND: "Proventos", FEE: "Despesas e taxas" };

function weekKey(d: Date) {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
  return t.toISOString().slice(0, 10);
}

export default async function Income() {
  const user = await requireUser();
  const [rows, state, f, as] = await Promise.all([
    db.select().from(incomeRecords).where(eq(incomeRecords.userId, user.id)).orderBy(desc(incomeRecords.ts)).limit(5000),
    loadState(user.id),
    getFmt(user.id),
    db.select().from(assets),
  ]);
  const sym = new Map(as.map((a) => [a.id, a.symbol]));
  const sum = (c: string) => rows.filter((r) => r.category === c).reduce((s, r) => s + Number(r.amount), 0);
  const realized = sum("REALIZED");
  const fees = sum("FEE");
  const received = sum("REWARD") + sum("STAKING") + sum("DIVIDEND");
  const net = realized + fees + received;
  const group = (key: (d: Date) => string, n: number) => {
    const m = new Map<string, number>();
    for (const r of rows) m.set(key(r.ts), (m.get(key(r.ts)) ?? 0) + Number(r.amount));
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(-n).map(([k, v]) => ({ key: k, pnl: v }));
  };
  const daily = group((d) => d.toISOString().slice(0, 10), 14);
  const weekly = group(weekKey, 12);
  const monthly = group((d) => d.toISOString().slice(0, 7), 12);
  const yearly = group((d) => d.toISOString().slice(0, 4), 5);
  let acc = 0;
  const cum = [...rows].reverse().map((r) => (acc += Number(r.amount)));
  return (
    <>
      <PageHead code="08" title="Income" sub="Renda virtual por categoria. Lucro realizado (vendas) é separado da valorização não realizada: marcação a mercado não é dinheiro recebido." />
      <div className="panel grid grid-cols-2 divide-x divide-y divide-[var(--c-line)] md:grid-cols-5 md:divide-y-0">
        <Stat label="Ganhos realizados" value={f.money(realized, { sign: true })} tone={tone(realized)} sub="bruto de taxas" />
        <Stat label="Recompensas + staking" value={f.money(received, { sign: true })} tone={tone(received)} sub="simulados" />
        <Stat label="Despesas e taxas" value={f.money(fees, { sign: true })} tone={tone(fees)} sub="taxas virtuais" />
        <Stat label="Renda líquida realizada" value={f.money(net, { sign: true })} tone={tone(net)} sub="o que de fato entrou no caixa/posições" />
        <Stat label="Não realizado" value={f.money(state.unrealized, { sign: true })} tone="text-[var(--c-info)]" sub="NÃO recebido — apenas marcação" />
      </div>
      <div className="mt-3 grid gap-3 lg:grid-cols-2 xl:grid-cols-4">
        <Panel title="Renda diária (14d)"><PnlBars items={daily} /></Panel>
        <Panel title="Renda semanal"><PnlBars items={weekly} /></Panel>
        <Panel title="Renda mensal"><PnlBars items={monthly} /></Panel>
        <Panel title="Renda anual"><PnlBars items={yearly} /></Panel>
      </div>
      <Panel className="mt-3" title="Histórico acumulado de registros" right={<span className="num text-[11px] text-[var(--c-mute)]">acumulado {f.money(acc, { sign: true })}</span>} flush>
        {rows.length === 0 ? <Empty title="Sem registros de renda" hint="Vendas, taxas e recompensas simuladas aparecem aqui. Registre staking/recompensas em Portfolio." /> : (
          <div className="max-h-[480px] overflow-auto"><table className="tbl"><thead><tr><th>Data (UTC)</th><th>Categoria</th><th>Ativo</th><th className="r">Quantidade</th><th className="r">Valor</th><th className="r">Acumulado</th><th>Nota</th></tr></thead>
            <tbody>{rows.map((r, i) => <tr key={r.id}><td className="num text-[var(--c-mute)]">{fmtDateTime(r.ts)}</td><td><span className={`tag ${r.category === "FEE" ? "tag-down" : r.category === "REALIZED" ? "tag-up" : "tag-info"}`}>{LABEL[r.category] ?? r.category}</span></td><td>{r.assetId ? sym.get(r.assetId) : "—"}</td><td className="r num">{r.quantity ? fmtQty(Number(r.quantity)) : "—"}</td><td className={`r num ${tone(Number(r.amount))}`}>{f.money(Number(r.amount), { sign: true })}</td><td className="r num text-[var(--c-mute)]">{f.money(cum[rows.length - 1 - i], { sign: true })}</td><td className="text-[11px] text-[var(--c-mute)]">{r.note}</td></tr>)}</tbody></table></div>
        )}
      </Panel>
    </>
  );
}
