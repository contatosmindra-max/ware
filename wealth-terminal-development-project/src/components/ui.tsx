import type { ReactNode } from "react";
import { ago } from "@/lib/format";

export function Panel({ title, right, children, className = "", flush = false }: { title?: ReactNode; right?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) {
  return (
    <section className={`panel ${className}`}>
      {title !== undefined && (
        <header className="panel-h">
          <h2 className="eyebrow m-0">{title}</h2>
          {right && <div className="flex items-center gap-2">{right}</div>}
        </header>
      )}
      <div className={flush ? "" : "p-3"}>{children}</div>
    </section>
  );
}

export function PageHead({ code, title, sub, right }: { code: string; title: string; sub?: string; right?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-end justify-between gap-3 border-b border-[var(--c-line)] pb-3">
      <div>
        <div className="eyebrow flex items-center gap-2">
          <span className="num text-[var(--c-up)]">{code}</span>
          <span className="text-[var(--c-dim)]">/</span>
          <span>{title}</span>
        </div>
        {sub && <p className="m-0 mt-1 max-w-3xl text-[12px] text-[var(--c-mute)]">{sub}</p>}
      </div>
      {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
    </div>
  );
}

export function Stat({ label, value, sub, tone, big = false }: { label: string; value: ReactNode; sub?: ReactNode; tone?: string; big?: boolean }) {
  return (
    <div className="min-w-0 px-3 py-2.5">
      <div className="eyebrow">{label}</div>
      <div className={`num mt-1 truncate ${big ? "text-[26px] leading-none" : "text-[16px]"} ${tone ?? ""}`}>{value}</div>
      {sub && <div className="mt-1 truncate text-[11px] text-[var(--c-mute)]">{sub}</div>}
    </div>
  );
}

export function StatusTag({ status, source, asOf }: { status: string; source?: string; asOf?: Date | string | null }) {
  const cls = status === "LIVE" ? "tag-up" : status === "DELAYED" ? "tag-warn" : status === "HISTORICAL" ? "tag-info" : "tag-down";
  const label = { LIVE: "Tempo real", DELAYED: "Atrasado", HISTORICAL: "Histórico", UNAVAILABLE: "Indisponível" }[status] ?? status;
  return (
    <span className={`tag ${cls}`} title={`${source ?? ""}${asOf ? ` · ${new Date(asOf).toISOString()}` : ""}`}>
      <span className="inline-block h-1.5 w-1.5 rounded-full bg-current" />
      {label}
      {asOf ? <span className="num normal-case opacity-70">· {ago(asOf)}</span> : null}
    </span>
  );
}

export function Empty({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-1 px-4 py-8 text-[12px]">
      <div className="font-medium text-[var(--c-text)]">{title}</div>
      {hint && <div className="max-w-md text-[var(--c-mute)]">{hint}</div>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function SimBadge() {
  return <span className="tag tag-warn">Simulação · fundos virtuais</span>;
}

export function SideTag({ side }: { side: string }) {
  return <span className={`tag ${side === "BUY" || side === "DEPOSIT" || side === "REWARD" || side === "STAKING" ? "tag-up" : side === "SELL" || side === "WITHDRAW" ? "tag-down" : ""}`}>{side}</span>;
}

/** Stacked horizontal allocation bar (server-safe) */
export function AllocBar({ parts }: { parts: { key: string; value: number; color: string }[] }) {
  const total = parts.reduce((s, p) => s + Math.max(0, p.value), 0);
  if (total <= 0) return <div className="h-2 bg-[#14181c]" />;
  return (
    <div className="flex h-2 w-full overflow-hidden bg-[#14181c]" role="img" aria-label="Distribuição da carteira">
      {parts.map((p) => (
        <div key={p.key} style={{ width: `${(Math.max(0, p.value) / total) * 100}%`, background: p.color }} title={p.key} />
      ))}
    </div>
  );
}

export const PALETTE = ["#46b383", "#7a9bb5", "#c9a54e", "#8d7ab5", "#cc6a63", "#5fa6a0", "#b58a7a", "#8a949e", "#a3b57a", "#6b7f95"];
