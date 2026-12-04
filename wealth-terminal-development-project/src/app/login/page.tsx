"use client";
import { useActionState, useState } from "react";
import { Landmark, ShieldCheck } from "lucide-react";
import { loginAction, registerAction } from "@/app/auth/actions";

export default function LoginPage() {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [state, action, pending] = useActionState(mode === "login" ? loginAction : registerAction, undefined);
  return (
    <main className="grid min-h-screen grid-cols-1 lg:grid-cols-[1.15fr_1fr]">
      <section className="hidden flex-col justify-between border-r border-[var(--c-line)] bg-[#0c0f12] p-10 lg:flex">
        <div className="flex items-center gap-2">
          <Landmark size={18} className="text-[var(--c-up)]" />
          <span className="text-[13px] font-semibold tracking-[0.22em]">WEALTH TERMINAL</span>
        </div>
        <div className="max-w-lg">
          <p className="eyebrow">Plataforma independente · simulação</p>
          <h1 className="mt-3 text-[34px] font-medium leading-[1.1] tracking-tight">Administre uma vida financeira virtual com disciplina de mesa de operações.</h1>
          <ul className="mt-6 space-y-2 text-[12.5px] text-[var(--c-mute)]">
            <li>Cotações com fonte e horário identificados — nunca inventadas.</li>
            <li>Motor de ordens com saldo, taxa e preço médio auditáveis.</li>
            <li>ATLAS: bot autônomo executado no servidor, com o navegador fechado.</li>
            <li>Importação estruturada WEALTH_IMPORT_V1 com prévia e validação.</li>
          </ul>
        </div>
        <p className="num text-[11px] text-[var(--c-dim)]">Todo patrimônio, lucro e operação é VIRTUAL. Nenhuma ordem é enviada a corretoras reais.</p>
      </section>
      <section className="flex items-center justify-center p-6">
        <form action={action} className="w-full max-w-[360px]">
          <div className="mb-6 flex items-center gap-2 lg:hidden">
            <Landmark size={16} className="text-[var(--c-up)]" />
            <span className="text-[12px] font-semibold tracking-[0.22em]">WEALTH TERMINAL</span>
          </div>
          <div className="seg mb-5" role="tablist">
            <button type="button" role="tab" aria-selected={mode === "login"} className={mode === "login" ? "on" : ""} onClick={() => setMode("login")}>Entrar</button>
            <button type="button" role="tab" aria-selected={mode === "register"} className={mode === "register" ? "on" : ""} onClick={() => setMode("register")}>Criar conta</button>
          </div>
          <label className="lbl" htmlFor="email">E-mail</label>
          <input id="email" name="email" type="email" required autoComplete="email" className="input mb-3" />
          <label className="lbl" htmlFor="password">Senha</label>
          <input id="password" name="password" type="password" required minLength={8} autoComplete={mode === "login" ? "current-password" : "new-password"} className="input" />
          {mode === "register" && <p className="mt-1 text-[11px] text-[var(--c-mute)]">Mínimo de 8 caracteres.</p>}
          {state?.error && (
            <p role="alert" className="mt-3 border border-[#4a2c2a] bg-[#1a1111] px-3 py-2 text-[12px] text-[#e0a09b]">{state.error}</p>
          )}
          <button disabled={pending} className="btn btn-primary mt-5 w-full justify-center" type="submit">
            {pending ? "Processando…" : mode === "login" ? "Entrar no terminal" : "Criar conta virtual"}
          </button>
          <p className="mt-5 flex items-start gap-2 text-[11px] text-[var(--c-mute)]">
            <ShieldCheck size={13} className="mt-0.5 shrink-0" />
            Cada conta acessa exclusivamente os próprios dados. Senhas armazenadas com scrypt; sessão em cookie httpOnly.
          </p>
        </form>
      </section>
    </main>
  );
}
