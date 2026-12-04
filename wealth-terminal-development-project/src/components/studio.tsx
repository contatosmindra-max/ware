"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import { toPng } from "html-to-image";
import { studioDataAction } from "@/app/actions";
import { useToast } from "@/components/toast";
import { useFmt } from "@/components/fmt-context";
import { CandleSvg } from "@/components/charts";
import { Panel, PALETTE } from "@/components/ui";
import { ema, rsi, sma, supportResistance, type Candle } from "@/lib/indicators";
import { fmtDateTime, fmtPct, fmtQty } from "@/lib/format";

export type StudioData = {
  name: string; age: number; generatedAt: string; equity: number; profit: number; roi: number | null; realized: number; unrealized: number; cash: number;
  positions: { symbol: string; value: number; weight: number; pnlPct: number | null }[];
  txs: { at: string; type: string; symbol: string; qty: number; price: number | null; gross: number }[];
  atlas: { enabled: boolean; strategy: string; risk: string; decisions: number; closed: number; realized: number; winRate: number | null; logs: { asset: string; action: string; reason: string; status: string; at: string }[] };
  assets: { id: string; symbol: string; name: string }[];
};
type Series = { id: string; candles: Candle[]; source: string; status: string };
const SIZES = { "1080x1920": [1080, 1920], "1920x1080": [1920, 1080], "1080x1080": [1080, 1080] } as const;
const LAYOUTS = ["Portfolio Overview", "Crypto Performance", "Trading History", "Market Analysis", "ATLAS Report", "Wealth Evolution"] as const;
const col = (v: number) => (v >= 0 ? "#46b383" : "#cc6a63");

function Line({ pts, w, h }: { pts: { t: number; v: number }[]; w: number; h: number }) {
  if (pts.length < 2) return <div style={{ width: w, height: h, display: "flex", alignItems: "center", justifyContent: "center", color: "#8a949e", border: "1px dashed #2b333b", fontSize: 22 }}>Série ainda sem pontos suficientes</div>;
  const lo = Math.min(...pts.map((p) => p.v));
  const hi = Math.max(...pts.map((p) => p.v));
  const sp = hi - lo || 1;
  const t0 = pts[0].t, t1 = pts[pts.length - 1].t;
  const d = pts.map((p, i) => `${i ? "L" : "M"}${(((p.t - t0) / (t1 - t0 || 1)) * w).toFixed(1)},${(h - 6 - ((p.v - lo) / sp) * (h - 12)).toFixed(1)}`).join("");
  const c = col(pts[pts.length - 1].v - pts[0].v);
  return <svg width={w} height={h}><path d={`${d}L${w},${h}L0,${h}Z`} fill={c} opacity="0.1" /><path d={d} fill="none" stroke={c} strokeWidth="3" /></svg>;
}

export function Studio({ data }: { data: StudioData }) {
  const f = useFmt();
  const toast = useToast();
  const [fmt, setFmt] = useState<keyof typeof SIZES>("1080x1080");
  const [layout, setLayout] = useState<(typeof LAYOUTS)[number]>("Portfolio Overview");
  const [sel, setSel] = useState<string[]>(["bitcoin", "ethereum"]);
  const [days, setDays] = useState(30);
  const [chart, setChart] = useState<"candle" | "line">("candle");
  const [showNav, setShowNav] = useState(true);
  const [showVol, setShowVol] = useState(true);
  const [chartsFirst, setChartsFirst] = useState(true);
  const [hideValues, setHideValues] = useState(false);
  const [series, setSeries] = useState<Series[]>([]);
  const [snaps, setSnaps] = useState<{ t: number; v: number }[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [scale, setScale] = useState(0.4);
  const wrap = useRef<HTMLDivElement>(null);
  const node = useRef<HTMLDivElement>(null);
  const [W, H] = SIZES[fmt];
  const land = W > H;

  useEffect(() => {
    let live = true;
    setLoading(true);
    studioDataAction(sel, days).then((r) => { if (!live) return; setLoading(false); if (r.ok) { setSeries(r.series as Series[]); setSnaps(r.snaps); } }).catch(() => live && setLoading(false));
    return () => { live = false; };
  }, [sel, days]);
  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const fit = () => setScale(Math.min(1, el.clientWidth / W, 760 / H));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [W, H]);

  const m = (v: number, o?: { sign?: boolean }) => (hideValues ? "••••••" : f.money(v, o));
  const symOf = (id: string) => data.assets.find((a) => a.id === id)?.symbol ?? id;
  const toggle = (id: string) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= 4 ? s : [...s, id]));
  const exportPng = async () => {
    if (!node.current) return;
    setBusy(true);
    try {
      const url = await toPng(node.current, { width: W, height: H, pixelRatio: 1, cacheBust: true, backgroundColor: "#0a0c0e" });
      const a = document.createElement("a");
      a.href = url;
      a.download = `wealth-terminal-${layout.toLowerCase().replace(/\s+/g, "-")}-${fmt}.png`;
      a.click();
      toast(true, `PNG ${W}×${H} exportado.`);
    } catch {
      toast(false, "Falha ao gerar PNG.");
    }
    setBusy(false);
  };

  // ---- composition blocks (fixed pixel sizes: design canvas = W×H) ----
  const pad = 56;
  const inner = W - pad * 2;
  const chartW = land ? Math.floor((inner - 40) / 2) : inner;
  const lbl = { fontSize: 20, letterSpacing: "0.16em", textTransform: "uppercase" as const, color: "#8a949e" };
  const big = { fontFamily: "var(--font-plex-mono)", fontVariantNumeric: "tabular-nums" as const };

  const Kpis = ({ items }: { items: [string, string, string?][] }) => (
    <div style={{ display: "grid", gridTemplateColumns: `repeat(${land ? items.length : Math.min(items.length, 2)},1fr)`, gap: 0, border: "1px solid #20262c" }}>
      {items.map(([l, v, c], i) => <div key={i} style={{ padding: "22px 26px", borderRight: "1px solid #20262c", borderBottom: "1px solid #20262c" }}><div style={lbl}>{l}</div><div style={{ ...big, fontSize: 40, marginTop: 8, color: c ?? "#d8dde2" }}>{v}</div></div>)}
    </div>
  );
  const Table = ({ head, rows }: { head: string[]; rows: (string | { v: string; c?: string })[][] }) => (
    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 24 }}>
      <thead><tr>{head.map((h, i) => <th key={h} style={{ ...lbl, fontSize: 17, textAlign: i ? "right" : "left", padding: "10px 12px", borderBottom: "1px solid #2b333b" }}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => { const o = typeof c === "string" ? { v: c } : c; return <td key={j} style={{ ...(j ? big : {}), textAlign: j ? "right" : "left", padding: "12px", borderBottom: "1px solid #171c21", color: o.c }}>{o.v}</td>; })}</tr>)}</tbody>
    </table>
  );
  const ChartCard = ({ s, h }: { s: Series; h: number }) => {
    const last = s.candles.at(-1)?.c, first = s.candles[0]?.c;
    const chg = last && first ? (last / first - 1) * 100 : null;
    return (
      <div style={{ border: "1px solid #20262c", padding: 20, background: "#0f1215" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 10 }}>
          <span style={{ fontSize: 30, fontWeight: 600 }}>{symOf(s.id)}</span>
          <span style={{ ...big, fontSize: 28 }}>{last ? f.usd(last) : "N/D"} <span style={{ color: chg == null ? "#8a949e" : col(chg), fontSize: 24 }}>{fmtPct(chg)}</span></span>
        </div>
        <CandleSvg candles={s.candles} width={(land && layout === "Crypto Performance" ? chartW : chartW) - 42} height={h} volume={showVol} line={chart === "line"} />
        <div style={{ fontSize: 15, color: "#55606a", marginTop: 6 }}>{s.source} · {days} dias</div>
      </div>
    );
  };

  const body = (() => {
    switch (layout) {
      case "Portfolio Overview": {
        const parts = data.positions;
        const kp = <Kpis items={[["Patrimônio virtual", m(data.equity)], ["Lucro acumulado", m(data.profit, { sign: true }), col(data.profit)], ["Não realizado", m(data.unrealized, { sign: true }), col(data.unrealized)], ["Caixa", m(data.cash)]]} />;
        const alloc = (
          <div>
            <div style={{ display: "flex", height: 16, background: "#14181c", marginBottom: 18 }}>{[...parts.map((p, i) => ({ k: p.symbol, w: p.weight, c: PALETTE[i % PALETTE.length] })), { k: "Caixa", w: data.equity > 0 ? (data.cash / data.equity) * 100 : 0, c: "#2b333b" }].map((p) => <div key={p.k} style={{ width: `${p.w}%`, background: p.c }} />)}</div>
            <Table head={["Ativo", "Valor", "%", "P/L"]} rows={parts.map((p) => [p.symbol, m(p.value), `${p.weight.toFixed(1)}%`, { v: fmtPct(p.pnlPct), c: p.pnlPct == null ? "#8a949e" : col(p.pnlPct) }])} />
          </div>
        );
        return <div style={{ display: "grid", gap: 30 }}>{kp}{alloc}</div>;
      }
      case "Crypto Performance": {
        const cards = series.map((s) => <ChartCard key={s.id} s={s} h={land ? 300 : fmt === "1080x1080" ? 200 : 330} />);
        return <div style={{ display: "grid", gridTemplateColumns: land || fmt === "1080x1080" ? "1fr 1fr" : "1fr", gap: 24 }}>{cards.length ? cards : <div style={{ color: "#8a949e", fontSize: 24 }}>Selecione ativos.</div>}</div>;
      }
      case "Trading History":
        return <Table head={["Data", "Tipo", "Ativo", "Qtd", "Valor"]} rows={data.txs.slice(0, land ? 9 : fmt === "1080x1080" ? 9 : 14).map((t) => [fmtDateTime(t.at).replace(" UTC", ""), { v: t.type, c: t.type === "BUY" ? "#46b383" : t.type === "SELL" ? "#cc6a63" : "#8a949e" }, t.symbol, fmtQty(t.qty), hideValues ? "••••" : f.money(t.gross)])} />;
      case "Market Analysis": {
        const s = series[0];
        if (!s) return <div style={{ color: "#8a949e", fontSize: 24 }}>Selecione ao menos um ativo.</div>;
        const cl = s.candles.map((c) => c.c);
        const r = rsi(cl, 14).at(-1);
        const sr = supportResistance(s.candles);
        const lastc = cl.at(-1);
        return (
          <div style={{ display: "grid", gap: 24 }}>
            <ChartCard s={s} h={land ? 420 : fmt === "1080x1080" ? 330 : 700} />
            <Kpis items={[["RSI 14", r != null ? r.toFixed(1) : "N/D"], ["SMA 20", sma(cl, 20).at(-1) ? f.usd(sma(cl, 20).at(-1) as number) : "N/D"], ["EMA 50", ema(cl, 50).at(-1) ? f.usd(ema(cl, 50).at(-1) as number) : "N/D"], ["Suporte / Resist.", sr && lastc ? `${sr.support[0] ? f.usd(sr.support[0]) : "—"} / ${sr.resistance[0] ? f.usd(sr.resistance[0]) : "—"}` : "N/D"]]} />
          </div>
        );
      }
      case "ATLAS Report":
        return (
          <div style={{ display: "grid", gap: 26 }}>
            <Kpis items={[["Status", data.atlas.enabled ? "ATIVO" : "PAUSADO", data.atlas.enabled ? "#46b383" : "#8a949e"], ["Estratégia", data.atlas.strategy], ["Decisões", String(data.atlas.decisions)], ["P/L realizado", m(data.atlas.realized, { sign: true }), col(data.atlas.realized)]]} />
            <div>{data.atlas.logs.slice(0, land ? 4 : fmt === "1080x1080" ? 3 : 6).map((l, i) => (
              <div key={i} style={{ borderBottom: "1px solid #171c21", padding: "14px 4px", fontSize: 22 }}><b>{l.asset}</b> <span style={{ color: l.action === "BUY" ? "#46b383" : l.action === "SELL" ? "#cc6a63" : "#8a949e" }}>{l.action}</span> <span style={{ color: "#55606a" }}>· {l.status} · SIMULATED</span><div style={{ color: "#8a949e", fontSize: 20, marginTop: 4 }}>{l.reason.slice(0, 120)}</div></div>
            ))}{data.atlas.logs.length === 0 && <div style={{ color: "#8a949e", fontSize: 24 }}>Sem decisões registradas.</div>}</div>
          </div>
        );
      case "Wealth Evolution":
        return (
          <div style={{ display: "grid", gap: 26 }}>
            <Kpis items={[["Patrimônio virtual", m(data.equity)], ["ROI sobre aportes", fmtPct(data.roi), data.roi == null ? undefined : col(data.roi)]]} />
            <div style={{ border: "1px solid #20262c", padding: 20 }}><div style={lbl}>Evolução patrimonial · {days} dias</div><div style={{ marginTop: 14 }}><Line pts={hideValues ? snaps.map((p) => ({ t: p.t, v: p.v / (snaps[0]?.v || 1) })) : snaps} w={inner - 42} h={land ? 380 : fmt === "1080x1080" ? 330 : 720} /></div><div style={{ fontSize: 15, color: "#55606a", marginTop: 8 }}>{snaps.length} snapshots persistidos pelo servidor</div></div>
          </div>
        );
    }
  })();

  return (
    <div className="grid gap-3 xl:grid-cols-[320px_1fr]">
      <Panel title="Composição">
        <div className="grid gap-3">
          <div><label className="lbl" htmlFor="s-f">Formato</label><select id="s-f" className="input" value={fmt} onChange={(e) => setFmt(e.target.value as keyof typeof SIZES)}><option value="1080x1920">1080 × 1920 (story)</option><option value="1920x1080">1920 × 1080 (wide)</option><option value="1080x1080">1080 × 1080 (feed)</option></select></div>
          <div><label className="lbl" htmlFor="s-l">Layout</label><select id="s-l" className="input" value={layout} onChange={(e) => setLayout(e.target.value as typeof layout)}>{LAYOUTS.map((l) => <option key={l}>{l}</option>)}</select></div>
          <div><label className="lbl" htmlFor="s-p">Período</label><select id="s-p" className="input" value={days} onChange={(e) => setDays(Number(e.target.value))}><option value={7}>7 dias</option><option value={30}>30 dias</option><option value={90}>90 dias</option><option value={365}>1 ano</option></select></div>
          <fieldset><legend className="lbl">Ativos (até 4)</legend><div className="flex flex-wrap gap-1">{data.assets.map((a) => <button type="button" key={a.id} aria-pressed={sel.includes(a.id)} className={`btn btn-sm ${sel.includes(a.id) ? "btn-primary" : ""}`} onClick={() => toggle(a.id)}>{a.symbol}</button>)}</div></fieldset>
          <div className="grid gap-1.5 text-[12px]">
            <label className="flex items-center gap-2"><input type="checkbox" checked={showNav} onChange={(e) => setShowNav(e.target.checked)} /> Mostrar faixa de navegação</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={showVol} onChange={(e) => setShowVol(e.target.checked)} /> Volume nos gráficos</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={chartsFirst} onChange={(e) => setChartsFirst(e.target.checked)} /> Cabeçalho acima do conteúdo</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={hideValues} onChange={(e) => setHideValues(e.target.checked)} /> Ocultar valores monetários</label>
          </div>
          <div className="seg w-fit"><button className={chart === "candle" ? "on" : ""} onClick={() => setChart("candle")}>Candles</button><button className={chart === "line" ? "on" : ""} onClick={() => setChart("line")}>Linha</button></div>
          <button className="btn btn-primary justify-center" onClick={exportPng} disabled={busy || loading}><Download size={13} /> {busy ? "Gerando…" : `Exportar PNG ${W}×${H}`}</button>
          <p className="m-0 text-[11px] text-[var(--c-mute)]">A imagem exporta em tamanho real e inclui a identificação “SIMULAÇÃO · FUNDOS VIRTUAIS”.</p>
        </div>
      </Panel>
      <div ref={wrap} className="min-w-0 overflow-hidden border border-[var(--c-line)] bg-[#06080a] p-3">
        {loading && <div className="mb-2 text-[11px] text-[var(--c-mute)]">Carregando dados de mercado…</div>}
        <div style={{ width: W * scale, height: H * scale, margin: "0 auto" }}>
          <div style={{ transform: `scale(${scale})`, transformOrigin: "top left", width: W, height: H }}>
            <div ref={node} style={{ width: W, height: H, background: "#0a0c0e", color: "#d8dde2", fontFamily: "var(--font-plex), sans-serif", padding: pad, display: "flex", flexDirection: chartsFirst ? "column" : "column-reverse", justifyContent: "space-between", position: "relative", overflow: "hidden" }}>
              <div>
                {showNav && (
                  <div style={{ display: "flex", gap: 26, fontSize: 18, letterSpacing: "0.12em", color: "#55606a", textTransform: "uppercase", borderBottom: "1px solid #20262c", paddingBottom: 14, marginBottom: 26 }}>
                    {LAYOUTS.map((l) => <span key={l} style={{ color: l === layout ? "#d8dde2" : undefined, borderBottom: l === layout ? "2px solid #46b383" : undefined, paddingBottom: 12 }}>{l.split(" ")[0]}</span>)}
                  </div>
                )}
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginBottom: 30 }}>
                  <div><div style={{ ...lbl, color: "#46b383" }}>WEALTH TERMINAL · {layout}</div><div style={{ fontSize: land ? 52 : 46, fontWeight: 500, letterSpacing: "-0.02em", marginTop: 8 }}>{data.name}, {data.age}</div></div>
                  <div style={{ textAlign: "right", ...big, fontSize: 18, color: "#8a949e" }}>{fmtDateTime(data.generatedAt)}</div>
                </div>
                {body}
              </div>
              <div style={{ borderTop: "1px solid #20262c", paddingTop: 18, display: "flex", justifyContent: "space-between", fontSize: 17, color: "#8a949e", letterSpacing: "0.08em" }}>
                <span style={{ color: "#c9a54e", border: "1px solid #4a3f22", padding: "4px 12px" }}>SIMULAÇÃO · FUNDOS VIRTUAIS</span>
                <span>Não é extrato, comprovante nem recomendação · dados de mercado: CoinGecko / Binance</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
