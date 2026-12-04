"use client";
import { createContext, useCallback, useContext, useState, useTransition, type ReactNode } from "react";
import { CheckCircle2, XCircle } from "lucide-react";

type T = { id: number; ok: boolean; text: string };
const Ctx = createContext<(ok: boolean, text: string) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<T[]>([]);
  const push = useCallback((ok: boolean, text: string) => {
    const id = Date.now() + Math.random();
    setItems((s) => [...s.slice(-3), { id, ok, text }]);
    setTimeout(() => setItems((s) => s.filter((x) => x.id !== id)), ok ? 4500 : 8000);
  }, []);
  return (
    <Ctx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`panel pointer-events-auto flex items-start gap-2 p-3 text-[12px] ${t.ok ? "border-[#2c5a45]" : "border-[#5a302d]"}`}>
            {t.ok ? <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-[var(--c-up)]" /> : <XCircle size={14} className="mt-0.5 shrink-0 text-[var(--c-down)]" />}
            <span>{t.text}</span>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export const useToast = () => useContext(Ctx);

/** Runs a server action with pending state and toast feedback. */
export function useAct() {
  const toast = useToast();
  const [pending, start] = useTransition();
  const run = useCallback(
    <R extends { ok: boolean; error?: string; message?: string }>(fn: () => Promise<R>, after?: (r: R) => void) => {
      start(async () => {
        try {
          const r = await fn();
          toast(r.ok, r.ok ? r.message ?? "Concluído." : r.error ?? "Falha na operação.");
          after?.(r);
        } catch {
          toast(false, "Falha de comunicação com o servidor.");
        }
      });
    },
    [toast],
  );
  return { run, pending };
}
