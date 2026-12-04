"use client";
import { useState } from "react";
import { updateProfileAction } from "@/app/actions";
import { useAct } from "@/components/toast";
import { Panel } from "@/components/ui";
import { STRATEGIES } from "@/lib/constants";

type P = { displayName: string; age: number; country: string; currency: string; simStart: string; goal: string; risk: string; experience: string; strategy: string; narrative: string };

export function ProfileForm({ p, initialCapital }: { p: P; initialCapital: string }) {
  const { run, pending } = useAct();
  const [f, setF] = useState(p);
  const set = (k: keyof P, v: string | number) => setF((s) => ({ ...s, [k]: v }));
  return (
    <Panel title="Investor profile">
      <form className="grid gap-3 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); run(() => updateProfileAction(f)); }}>
        <div><label className="lbl" htmlFor="p-n">Nome de exibição</label><input id="p-n" className="input" value={f.displayName} maxLength={60} onChange={(e) => set("displayName", e.target.value)} /></div>
        <div className="grid grid-cols-3 gap-2">
          <div><label className="lbl" htmlFor="p-a">Idade narrativa</label><input id="p-a" type="number" className="input" value={f.age} onChange={(e) => set("age", Number(e.target.value))} /></div>
          <div><label className="lbl" htmlFor="p-c">País</label><input id="p-c" className="input" maxLength={2} value={f.country} onChange={(e) => set("country", e.target.value.toUpperCase())} /></div>
          <div><label className="lbl" htmlFor="p-m">Moeda</label><select id="p-m" className="input" value={f.currency} onChange={(e) => set("currency", e.target.value)}><option>USD</option><option>BRL</option></select></div>
        </div>
        <div><label className="lbl" htmlFor="p-s">Data de início</label><input id="p-s" type="date" className="input" value={f.simStart} onChange={(e) => set("simStart", e.target.value)} /></div>
        <div><label className="lbl">Capital inicial virtual</label><div className="num flex h-[30px] items-center border border-[var(--c-line)] px-2 text-[12px] text-[var(--c-mute)]">{initialCapital} · registrado no livro (imutável)</div></div>
        <div className="md:col-span-2"><label className="lbl" htmlFor="p-g">Objetivo financeiro</label><input id="p-g" className="input" maxLength={300} value={f.goal} onChange={(e) => set("goal", e.target.value)} /></div>
        <div><label className="lbl" htmlFor="p-r">Perfil de risco</label><select id="p-r" className="input" value={f.risk} onChange={(e) => set("risk", e.target.value)}><option value="LOW">Conservador</option><option value="MEDIUM">Moderado</option><option value="HIGH">Agressivo</option></select></div>
        <div><label className="lbl" htmlFor="p-x">Experiência declarada</label><select id="p-x" className="input" value={f.experience} onChange={(e) => set("experience", e.target.value)}><option>BEGINNER</option><option>INTERMEDIATE</option><option>ADVANCED</option><option>EXPERT</option></select></div>
        <div className="md:col-span-2"><label className="lbl" htmlFor="p-e">Estratégia predominante</label><select id="p-e" className="input" value={f.strategy} onChange={(e) => set("strategy", e.target.value)}>{STRATEGIES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
        <div className="md:col-span-2"><label className="lbl" htmlFor="p-t">Narrativa</label><textarea id="p-t" rows={4} maxLength={1000} className="input" value={f.narrative} onChange={(e) => set("narrative", e.target.value)} /></div>
        <div className="flex items-center gap-3 md:col-span-2"><button className="btn btn-primary" disabled={pending}>Salvar perfil</button><span className="text-[11px] text-[var(--c-mute)]">Idade, país e narrativa são fictícios e personalizáveis; não são dados pessoais reais.</span></div>
      </form>
    </Panel>
  );
}
