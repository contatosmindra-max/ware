"use client";
import { useRef, useState } from "react";
import type { Candle } from "@/lib/indicators";
import { useFmt } from "@/components/fmt-context";
import { fmtDateTime } from "@/lib/format";

export type Pt = { t: number; v: number };

function scale(vals: number[], pad = 0.06) {
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || Math.abs(max) * 0.02 || 1;
  return { lo: min - span * pad, hi: max + span * pad };
}

export function AreaChart({ points, height = 220, money = true, color = "#46b383", label = "Patrimônio" }: { points: Pt[]; height?: number; money?: boolean; color?: string; label?: string }) {
  const f = useFmt();
  const ref = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const W = 900;
  if (points.length < 2) {
    return (
      <div className="flex items-center justify-center border border-dashed border-[var(--c-line2)] text-[12px] text-[var(--c-mute)]" style={{ height }}>
        {points.length === 1 ? "Apenas 1 ponto registrado. A série se forma com o tempo (scheduler no servidor)." : "Sem pontos de série registrados."}
      </div>
    );
  }
  const { lo, hi } = scale(points.map((p) => p.v));
  const t0 = points[0].t;
  const t1 = points[points.length - 1].t;
  const x = (t: number) => ((t - t0) / (t1 - t0 || 1)) * W;
  const y = (v: number) => height - 18 - ((v - lo) / (hi - lo)) * (height - 28);
  const path = points.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join("");
  const area = `${path}L${W},${height - 18}L0,${height - 18}Z`;
  const hp = hover != null ? points[hover] : null;
  const up = points[points.length - 1].v >= points[0].v;
  const c = money ? (up ? color : "#cc6a63") : color;
  const fmt = (v: number) => (money ? f.money(v) : v.toFixed(2));
  const grid = [0, 0.25, 0.5, 0.75, 1].map((k) => lo + (hi - lo) * k);
  return (
    <div className="relative">
      <svg
        ref={ref}
        viewBox={`0 0 ${W} ${height}`}
        preserveAspectRatio="none"
        className="block w-full"
        style={{ height }}
        role="img"
        aria-label={`${label}: gráfico de ${points.length} pontos`}
        onPointerMove={(e) => {
          const r = ref.current!.getBoundingClientRect();
          const tt = t0 + ((e.clientX - r.left) / r.width) * (t1 - t0);
          let best = 0;
          let bd = Infinity;
          for (let i = 0; i < points.length; i++) {
            const d = Math.abs(points[i].t - tt);
            if (d < bd) (bd = d), (best = i);
          }
          setHover(best);
        }}
        onPointerLeave={() => setHover(null)}
      >
        {grid.map((g, i) => (
          <line key={i} x1="0" x2={W} y1={y(g)} y2={y(g)} stroke="#1a2026" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        ))}
        <path d={area} fill={c} opacity="0.08" />
        <path d={path} fill="none" stroke={c} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
        {hp && <line x1={x(hp.t)} x2={x(hp.t)} y1="0" y2={height - 18} stroke="#55606a" strokeWidth="1" vectorEffect="non-scaling-stroke" />}
      </svg>
      <div className="num pointer-events-none absolute left-1 top-0 flex flex-col text-[10px] text-[var(--c-dim)]">
        <span>{fmt(hi)}</span>
      </div>
      <div className="num pointer-events-none absolute bottom-0 left-1 right-1 flex justify-between text-[10px] text-[var(--c-dim)]">
        <span>{fmtDateTime(t0)}</span>
        <span>{fmtDateTime(t1)}</span>
      </div>
      {hp && (
        <div className="panel num pointer-events-none absolute right-2 top-2 px-2 py-1 text-[11px]">
          <div className="text-[var(--c-mute)]">{fmtDateTime(hp.t)}</div>
          <div>{fmt(hp.v)}</div>
        </div>
      )}
    </div>
  );
}

export function Sparkline({ values, w = 80, h = 22 }: { values: number[]; w?: number; h?: number }) {
  if (values.length < 2) return <span className="text-[var(--c-dim)]">—</span>;
  const { lo, hi } = scale(values, 0.1);
  const d = values.map((v, i) => `${i ? "L" : "M"}${((i / (values.length - 1)) * w).toFixed(1)},${(h - ((v - lo) / (hi - lo)) * h).toFixed(1)}`).join("");
  const up = values[values.length - 1] >= values[0];
  return (
    <svg width={w} height={h} aria-hidden>
      <path d={d} fill="none" stroke={up ? "#46b383" : "#cc6a63"} strokeWidth="1.2" />
    </svg>
  );
}

/** Static SVG candlesticks + volume (export-safe for Studio Mode). */
export function CandleSvg({ candles, width, height, volume = true, line = false }: { candles: Candle[]; width: number; height: number; volume?: boolean; line?: boolean }) {
  if (candles.length < 2) return <div style={{ width, height }} className="flex items-center justify-center text-[var(--c-mute)]">Sem dados de mercado</div>;
  const vh = volume ? height * 0.18 : 0;
  const ph = height - vh - 4;
  const { lo, hi } = scale(candles.flatMap((c) => [c.h, c.l]));
  const maxV = Math.max(...candles.map((c) => c.v ?? 0), 1);
  const bw = width / candles.length;
  const y = (v: number) => ph - ((v - lo) / (hi - lo)) * ph;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden>
      {[0.25, 0.5, 0.75].map((k) => (
        <line key={k} x1="0" x2={width} y1={ph * k} y2={ph * k} stroke="#1a2026" />
      ))}
      {line ? (
        <path d={candles.map((c, i) => `${i ? "L" : "M"}${(i * bw + bw / 2).toFixed(1)},${y(c.c).toFixed(1)}`).join("")} fill="none" stroke="#46b383" strokeWidth="2" />
      ) : (
        candles.map((c, i) => {
          const col = c.c >= c.o ? "#46b383" : "#cc6a63";
          const cx = i * bw + bw / 2;
          return (
            <g key={c.t}>
              <line x1={cx} x2={cx} y1={y(c.h)} y2={y(c.l)} stroke={col} />
              <rect x={cx - Math.max(1, bw * 0.34)} width={Math.max(2, bw * 0.68)} y={Math.min(y(c.o), y(c.c))} height={Math.max(1, Math.abs(y(c.o) - y(c.c)))} fill={col} />
            </g>
          );
        })
      )}
      {volume &&
        candles.map((c, i) => <rect key={c.t} x={i * bw + bw * 0.15} width={Math.max(1, bw * 0.7)} y={height - ((c.v ?? 0) / maxV) * vh} height={((c.v ?? 0) / maxV) * vh} fill="#2b333b" />)}
    </svg>
  );
}

export function PnlBars({ items, format }: { items: { key: string; pnl: number }[]; format?: (v: number) => string }) {
  const f = useFmt();
  const max = Math.max(...items.map((i) => Math.abs(i.pnl)), 1e-9);
  if (!items.length) return <div className="p-4 text-[12px] text-[var(--c-mute)]">Nenhuma venda registrada no período.</div>;
  return (
    <div className="space-y-1.5">
      {items.map((i) => (
        <div key={i.key} className="grid grid-cols-[84px_1fr_96px] items-center gap-2 text-[11px]">
          <span className="num text-[var(--c-mute)]">{i.key}</span>
          <div className="relative h-3 bg-[#12161a]">
            <div className="absolute top-0 h-3" style={{ left: i.pnl >= 0 ? "50%" : `${50 - (Math.abs(i.pnl) / max) * 50}%`, width: `${(Math.abs(i.pnl) / max) * 50}%`, background: i.pnl >= 0 ? "#46b383" : "#cc6a63" }} />
            <div className="absolute left-1/2 top-0 h-3 w-px bg-[#3a444d]" />
          </div>
          <span className={`num text-right ${i.pnl >= 0 ? "text-[var(--c-up)]" : "text-[var(--c-down)]"}`}>{(format ?? ((v) => f.money(v, { sign: true })))(i.pnl)}</span>
        </div>
      ))}
    </div>
  );
}
