"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Landmark } from "lucide-react";
import { onboardAction } from "@/app/actions";
import { useAct } from "@/components/toast";
import { DEFAULT_PORTFOLIOS, STRATEGIES } from "@/lib/constants";

export function Onboarding({ email }: { email: string }) {
  const router = useRouter();
  const { run, pending } = useAct();
  const [f, setF] = useState({ displayName: "Young Investor", age: 17, country: "BR", currency: "USD", capital: 100000, simStart: new Date().toISOString().slice(0, 10), goal: "Construir patrimônio virtual com gestão de risco.", risk: "MEDIUM", experience: "BEGINNER", strategy: "MOMENTUM", narrative: "" });
  const set = (k: string, v: string | number) => setF((s) => ({ ...s, [k]: v }));
  return (
    <main className="mx-auto max-w-4xl p-4 md:p-8">
      <div className="mb-6 flex items-center gap-2"><Landmark size={16} className="text-[var(--c-up)]" /><span className="text-[12px] font-semibold tracking-[0.22em]">WEALTH TERMINAL</span><span className="ml-auto text-[11px] text-[var(--c-mute)]">{email}</span></div>
      <p className="eyebrow"><span className="num text-[var(--c-up)]">SETUP</span> / Configuração inicial da conta virtual</p>
      <h1 className="mt-2 text-[24px] font-medium tracking-tight">Defina o investidor fictício e o capital virtual</h1>
      <p className="mt-1 max-w-2xl text-[12.5px] text-[var(--c-mute)]">Tudo aqui é narrativa e simulação. O capital será distribuído em cinco carteiras e registrado no livro de transações como aporte virtual. Você poderá editar tudo depois.</p>
      <form
        className="mt-6 grid gap-4 md:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => onboardAction(f), (r) => r.ok && router.refresh());
        }}
      >
        <fieldset className="panel grid gap-3 p-4">
          <legend className="eyebrow px-1">Investor profile</legend>
          <div><label className="lbl" htmlFor="n">Nome de exibição</label><input id="n" className="input" required maxLength={60} value={f.displayName} onChange={(e) => set("displayName", e.target.value)} /></div>
          <div className="grid grid-cols-3 gap-3">
            <div><label className="lbl" htmlFor="a">Idade narrativa</label><input id="a" type="number" min={10} max={99} className="input" value={f.age} onChange={(e) => set("age", Number(e.target.value))} /></div>
            <div><label className="lbl" htmlFor="c">País</label><input id="c" className="input" maxLength={2} value={f.country} onChange={(e) => set("country", e.target.value.toUpperCase())} /></div>
            <div><label className="lbl" htmlFor="m">Moeda</label><select id="m" className="input" value={f.currency} onChange={(e) => set("currency", e.target.value)}><option>USD</option><option>BRL</option></select></div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="lbl" htmlFor="s">Início da simulação</label><input id="s" type="date" className="input" value={f.simStart} onChange={(e) => set("simStart", e.target.value)} /></div>
            <div><label className="lbl" htmlFor="k">Capital inicial virtual ({f.currency})</label><input id="k" type="number" min={100} step="any" className="input" value={f.capital} onChange={(e) => set("capital", Number(e.target.value))} /></div>
          </div>
          <div><label className="lbl" htmlFor="g">Objetivo financeiro</label><input id="g" className="input" maxLength={300} value={f.goal} onChange={(e) => set("goal", e.target.value)} /></div>
        </fieldset>
        <fieldset className="panel grid content-start gap-3 p-4">
          <legend className="eyebrow px-1">Estilo de investimento</legend>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="lbl" htmlFor="r">Perfil de risco</label><select id="r" className="input" value={f.risk} onChange={(e) => set("risk", e.target.value)}><option value="LOW">Conservador</option><option value="MEDIUM">Moderado</option><option value="HIGH">Agressivo</option></select></div>
            <div><label className="lbl" htmlFor="x">Experiência declarada</label><select id="x" className="input" value={f.experience} onChange={(e) => set("experience", e.target.value)}><option value="BEGINNER">Beginner</option><option value="INTERMEDIATE">Intermediate</option><option value="ADVANCED">Advanced</option><option value="EXPERT">Expert</option></select></div>
          </div>
          <div><label className="lbl" htmlFor="e">Estratégia predominante</label><select id="e" className="input" value={f.strategy} onChange={(e) => set("strategy", e.target.value)}>{STRATEGIES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
          <div><label className="lbl" htmlFor="t">Narrativa</label><textarea id="t" rows={3} className="input" maxLength={1000} value={f.narrative} onChange={(e) => set("narrative", e.target.value)} placeholder="Ex.: começou a operar aos 17 anos com aportes de mesada…" /></div>
          <div className="border-t border-[var(--c-line)] pt-3 text-[11px] text-[var(--c-mute)]">
            Alocação inicial: {DEFAULT_PORTFOLIOS.map((p) => `${p.name} ${p.pct}%`).join(" · ")}. O ATLAS inicia desativado.
          </div>
        </fieldset>
        <div className="flex items-center justify-between md:col-span-2">
          <span className="tag tag-warn">Patrimônio e operações 100% virtuais</span>
          <button className="btn btn-primary" disabled={pending}>{pending ? "Criando…" : "Criar conta virtual"}</button>
        </div>
      </form>
    </main>
  );
}
