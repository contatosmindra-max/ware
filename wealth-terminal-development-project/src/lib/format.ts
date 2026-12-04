export type Cur = "USD" | "BRL";

export function makeFmt(cur: Cur, fx: number | null) {
  const rate = cur === "BRL" ? fx ?? null : 1;
  const sym = cur === "BRL" ? "R$" : "$";
  const nf = (d: number) => new Intl.NumberFormat(cur === "BRL" ? "pt-BR" : "en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  const nfs = new Map<number, Intl.NumberFormat>();
  const get = (d: number) => {
    let f = nfs.get(d);
    if (!f) nfs.set(d, (f = nf(d)));
    return f;
  };
  return {
    cur,
    fx,
    sym,
    /** value stored in USD, shown in display currency */
    money(usd: number | null | undefined, opts?: { sign?: boolean; compact?: boolean }) {
      if (usd == null || Number.isNaN(usd) || rate == null) return "—";
      const v = usd * rate;
      const abs = Math.abs(v);
      let body: string;
      if (opts?.compact && abs >= 1e6) body = `${get(2).format(abs / 1e6)}M`;
      else if (opts?.compact && abs >= 1e4) body = `${get(1).format(abs / 1e3)}K`;
      else body = get(abs !== 0 && abs < 1 ? 4 : 2).format(abs);
      const s = v < 0 ? "-" : opts?.sign && v > 0 ? "+" : "";
      return `${s}${sym}\u00a0${body}`;
    },
    /** price in USD native (asset quotes) — always USD */
    usd(v: number | null | undefined) {
      if (v == null || Number.isNaN(v)) return "—";
      const d = Math.abs(v) >= 1000 ? 2 : Math.abs(v) >= 1 ? 3 : Math.abs(v) >= 0.01 ? 4 : 6;
      return `$\u00a0${new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: d }).format(v)}`;
    },
  };
}
export type Fmt = ReturnType<typeof makeFmt>;

export const fmtPct = (v: number | null | undefined, sign = true) =>
  v == null || !Number.isFinite(v) ? "—" : `${sign && v > 0 ? "+" : ""}${v.toFixed(2)}%`;

export const fmtQty = (v: number | null | undefined) =>
  v == null || !Number.isFinite(v) ? "—" : new Intl.NumberFormat("en-US", { maximumFractionDigits: 8 }).format(v);

export const fmtNum = (v: number | null | undefined, d = 2) =>
  v == null || !Number.isFinite(v) ? "—" : new Intl.NumberFormat("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }).format(v);

export const fmtCompact = (v: number | null | undefined) =>
  v == null || !Number.isFinite(v) ? "—" : new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 }).format(v);

export function fmtDateTime(d: Date | string | number | null | undefined) {
  if (d == null) return "—";
  const x = new Date(d);
  if (Number.isNaN(x.getTime())) return "—";
  return x.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " UTC";
}
export function fmtDate(d: Date | string | number | null | undefined) {
  if (d == null) return "—";
  const x = new Date(d);
  if (Number.isNaN(x.getTime())) return "—";
  return x.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" });
}
export function ago(d: Date | string | number | null | undefined, now = Date.now()) {
  if (d == null) return "—";
  const s = Math.max(0, Math.round((now - new Date(d).getTime()) / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}min`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}
export const tone = (v: number | null | undefined) => (v == null || v === 0 ? "text-[var(--c-mute)]" : v > 0 ? "text-[var(--c-up)]" : "text-[var(--c-down)]");
