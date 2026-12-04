"use client";
import { useState } from "react";
import { createPortfolioAction, depositAction, rewardAction, transferAction, updatePortfolioAction } from "@/app/actions";
import { useAct } from "@/components/toast";
import { Panel } from "@/components/ui";

type Pf = { id: string; name: string; description: string; targetPct: number; cash: number };

export function PortfolioTools({ portfolios, selected, assets }: { portfolios: Pf[]; selected: string | null; assets: { id: string; symbol: string; name: string }[] }) {
  const { run, pending } = useAct();
  const cur = portfolios.find((p) => p.id === selected) ?? portfolios[0];
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [dep, setDep] = useState({ amount: "", currency: "USD", withdraw: false });
  const [xf, setXf] = useState({ to: "", amount: "" });
  const [ed, setEd] = useState<{ id: string; name: string; description: string; targetPct: string } | null>(null);
  const [rw, setRw] = useState({ assetId: "bitcoin", category: "STAKING", quantity: "" });
  const edit = ed && ed.id === cur?.id ? ed : cur ? { id: cur.id, name: cur.name, description: cur.description, targetPct: String(cur.targetPct) } : null;
  if (!cur) return null;
  return (
    <div className="mt-3 grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
      <Panel title={`Caixa · ${cur.name}`}>
        <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); run(() => depositAction({ portfolioId: cur.id, amount: Number(dep.amount), currency: dep.currency, withdraw: dep.withdraw }), (r) => r.ok && setDep((d) => ({ ...d, amount: "" }))); }}>
          <div className="grid grid-cols-[1fr_90px] gap-2">
            <div><label className="lbl" htmlFor="dep-a">Valor</label><input id="dep-a" className="input" inputMode="decimal" required value={dep.amount} onChange={(e) => setDep({ ...dep, amount: e.target.value })} /></div>
            <div><label className="lbl" htmlFor="dep-c">Moeda</label><select id="dep-c" className="input" value={dep.currency} onChange={(e) => setDep({ ...dep, currency: e.target.value })}><option>USD</option><option>BRL</option></select></div>
          </div>
          <div className="seg w-fit"><button type="button" className={!dep.withdraw ? "on" : ""} onClick={() => setDep({ ...dep, withdraw: false })}>Aporte virtual</button><button type="button" className={dep.withdraw ? "on" : ""} onClick={() => setDep({ ...dep, withdraw: true })}>Retirada</button></div>
          <button className="btn btn-primary w-fit" disabled={pending}>Registrar</button>
          <p className="m-0 text-[11px] text-[var(--c-mute)]">Aportes são capital externo virtual: não contam como lucro.</p>
        </form>
      </Panel>
      <Panel title="Transferir caixa entre carteiras (USD)">
        <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); run(() => transferAction({ from: cur.id, to: xf.to, amount: Number(xf.amount) }), (r) => r.ok && setXf({ to: "", amount: "" })); }}>
          <div className="text-[11px] text-[var(--c-mute)]">Origem: <b className="text-[var(--c-text)]">{cur.name}</b> (disp. $ {cur.cash.toFixed(2)})</div>
          <div><label className="lbl" htmlFor="x-to">Destino</label><select id="x-to" className="input" required value={xf.to} onChange={(e) => setXf({ ...xf, to: e.target.value })}><option value="">Selecione…</option>{portfolios.filter((p) => p.id !== cur.id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
          <div><label className="lbl" htmlFor="x-a">Valor (USD)</label><input id="x-a" className="input" inputMode="decimal" required value={xf.amount} onChange={(e) => setXf({ ...xf, amount: e.target.value })} /></div>
          <button className="btn w-fit" disabled={pending}>Transferir</button>
        </form>
      </Panel>
      <Panel title={`Editar carteira · ${cur.name}`}>
        {edit && (
          <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); run(() => updatePortfolioAction({ id: edit.id, name: edit.name, description: edit.description, targetPct: Number(edit.targetPct) })); }}>
            <div><label className="lbl" htmlFor="e-n">Nome</label><input id="e-n" className="input" value={edit.name} onChange={(e) => setEd({ ...edit, name: e.target.value })} /></div>
            <div><label className="lbl" htmlFor="e-d">Descrição</label><input id="e-d" className="input" value={edit.description} onChange={(e) => setEd({ ...edit, description: e.target.value })} /></div>
            <div><label className="lbl" htmlFor="e-t">Alocação alvo (%)</label><input id="e-t" className="input" inputMode="decimal" value={edit.targetPct} onChange={(e) => setEd({ ...edit, targetPct: e.target.value })} /></div>
            <button className="btn w-fit" disabled={pending}>Salvar</button>
          </form>
        )}
      </Panel>
      <Panel title="Nova carteira">
        <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); run(() => createPortfolioAction({ name, description: desc }), (r) => r.ok && (setName(""), setDesc(""))); }}>
          <div><label className="lbl" htmlFor="n-n">Nome</label><input id="n-n" className="input" required minLength={2} maxLength={40} value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div><label className="lbl" htmlFor="n-d">Descrição</label><input id="n-d" className="input" maxLength={200} value={desc} onChange={(e) => setDesc(e.target.value)} /></div>
          <button className="btn w-fit" disabled={pending}>Criar carteira</button>
        </form>
      </Panel>
      <Panel title={`Recompensa / staking simulado · ${cur.name}`}>
        <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); run(() => rewardAction({ portfolioId: cur.id, assetId: rw.assetId, category: rw.category, quantity: Number(rw.quantity) }), (r) => r.ok && setRw({ ...rw, quantity: "" })); }}>
          <div className="grid grid-cols-2 gap-2">
            <div><label className="lbl" htmlFor="r-a">Ativo</label><select id="r-a" className="input" value={rw.assetId} onChange={(e) => setRw({ ...rw, assetId: e.target.value })}>{assets.map((a) => <option key={a.id} value={a.id}>{a.symbol}</option>)}</select></div>
            <div><label className="lbl" htmlFor="r-c">Tipo</label><select id="r-c" className="input" value={rw.category} onChange={(e) => setRw({ ...rw, category: e.target.value })}><option value="STAKING">Staking</option><option value="REWARD">Recompensa</option><option value="DIVIDEND">Provento</option></select></div>
          </div>
          <div><label className="lbl" htmlFor="r-q">Quantidade recebida</label><input id="r-q" className="input" inputMode="decimal" required value={rw.quantity} onChange={(e) => setRw({ ...rw, quantity: e.target.value })} /></div>
          <button className="btn w-fit" disabled={pending}>Registrar (SIMULATED)</button>
          <p className="m-0 text-[11px] text-[var(--c-mute)]">Creditado em unidades do ativo e valorado pela cotação identificada no momento do registro.</p>
        </form>
      </Panel>
    </div>
  );
}
