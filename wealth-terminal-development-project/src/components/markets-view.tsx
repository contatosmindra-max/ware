"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CandlestickSeries, ColorType, HistogramSeries, LineSeries, createChart, type UTCTimestamp } from "lightweight-charts";
import { Plus, Search } from "lucide-react";
import { addAssetAction, candlesAction, searchAssetsAction } from "@/app/actions";
import { useAct } from "@/components/toast";
import { Empty, Panel, StatusTag } from "@/components/ui";
import { ema, macd, rsi, sma, supportResistance, type Candle } from "@/lib/indicators";
import { fmtCompact, fmtDateTime, fmtPct, tone } from "@/lib/format";
import { useFmt } from "@/components/fmt-context";

export type MarketRow = { id: string; symbol: string; name: string; category: string; price: number | null; change24h: number | null; volume: number | null; marketCap: number | null; source: string; asOf: string | null; status: string };
type Data = { candles: Candle[]; source: string; asOf: string | null; status: string; lineOnly: boolean };

export function MarketsView({ rows, initial }: { rows: MarketRow[]; initial?: string }) {
  const f = useFmt();
  const router = useRouter();
  const { run } = useAct();
  const [sel, setSel] = useState(initial ?? rows[0]?.id);
  const [iv, setIv] = useState<"1h" | "4h" | "1d">("1d");
  const [kind, setKind] = useState<"candle" | "line">("candle");
  const [ind, setInd] = useState({ vol: true, sma: true, ema: false, rsi: true, macd: true, sr: true });
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [q, setQ] = useState("");
  const [res, setRes] = useState<{ id: string; name: string; symbol: string; rank: number | null }[]>([]);
  const [searching, setSearching] = useState(false);
  const [filter, setFilter] = useState("");
  const el = useRef<HTMLDivElement>(null);
  const row = rows.find((r) => r.id === sel);

  useEffect(() => {
    if (!sel) return;
    let live = true;
    setLoading(true);
    setErr(null);
    candlesAction(sel, iv).then((r) => {
      if (!live) return;
      setLoading(false);
      if (r.ok && r.data) setData(r.data as Data);
      else {
        setData(null);
        setErr(r.error ?? "Histórico indisponível.");
      }
    }).catch(() => { if (live) { setLoading(false); setErr("Falha de comunicação."); } });
    return () => { live = false; };
  }, [sel, iv]);

  const closes = useMemo(() => data?.candles.map((c) => c.c) ?? [], [data]);

  useEffect(() => {
    if (!el.current || !data || data.candles.length < 2) return;
    const chart = createChart(el.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "#0f1215" }, textColor: "#8a949e", fontFamily: "IBM Plex Mono, monospace", fontSize: 10, panes: { separatorColor: "#20262c" } },
      grid: { vertLines: { color: "#161b20" }, horzLines: { color: "#161b20" } },
      rightPriceScale: { borderColor: "#20262c" },
      timeScale: { borderColor: "#20262c", timeVisible: iv !== "1d" },
      crosshair: { mode: 0 },
    });
    const T = (t: number) => Math.floor(t / 1000) as UTCTimestamp;
    const cs = data.candles;
    const main = kind === "candle" && !data.lineOnly
      ? chart.addSeries(CandlestickSeries, { upColor: "#46b383", downColor: "#cc6a63", borderVisible: false, wickUpColor: "#46b383", wickDownColor: "#cc6a63" })
      : chart.addSeries(LineSeries, { color: "#46b383", lineWidth: 2 });
    if (kind === "candle" && !data.lineOnly) main.setData(cs.map((c) => ({ time: T(c.t), open: c.o, high: c.h, low: c.l, close: c.c })) as never);
    else main.setData(cs.map((c) => ({ time: T(c.t), value: c.c })) as never);
    const line = (vals: (number | null)[], color: string) => {
      const s = chart.addSeries(LineSeries, { color, lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
      s.setData(vals.map((v, i) => (v == null ? null : { time: T(cs[i].t), value: v })).filter(Boolean) as never);
    };
    if (ind.sma) { line(sma(closes, 20), "#c9a54e"); line(sma(closes, 50), "#7a9bb5"); }
    if (ind.ema) line(ema(closes, 200), "#8d7ab5");
    if (ind.vol && cs.some((c) => c.v)) {
      const v = chart.addSeries(HistogramSeries, { priceFormat: { type: "volume" }, priceScaleId: "vol", priceLineVisible: false, lastValueVisible: false });
      chart.priceScale("vol").applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
      v.setData(cs.map((c) => ({ time: T(c.t), value: c.v ?? 0, color: c.c >= c.o ? "#2a4a3c" : "#4a2e2c" })) as never);
    }
    if (ind.sr && !data.lineOnly) {
      const sr = supportResistance(cs);
      sr?.support.forEach((p) => main.createPriceLine({ price: p, color: "#46b38388", lineStyle: 2, lineWidth: 1, title: "S" }));
      sr?.resistance.forEach((p) => main.createPriceLine({ price: p, color: "#cc6a6388", lineStyle: 2, lineWidth: 1, title: "R" }));
    }
    let pane = 1;
    if (ind.rsi) {
      const s = chart.addSeries(LineSeries, { color: "#7a9bb5", lineWidth: 1, priceLineVisible: false }, pane);
      s.setData(rsi(closes, 14).map((v, i) => (v == null ? null : { time: T(cs[i].t), value: v })).filter(Boolean) as never);
      s.createPriceLine({ price: 70, color: "#55606a", lineStyle: 2, lineWidth: 1, title: "" });
      s.createPriceLine({ price: 30, color: "#55606a", lineStyle: 2, lineWidth: 1, title: "" });
      pane++;
    }
    if (ind.macd) {
      const m = macd(closes);
      const h = chart.addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: false }, pane);
      h.setData(m.hist.map((v, i) => (v == null ? null : { time: T(cs[i].t), value: v, color: v >= 0 ? "#2a4a3c" : "#4a2e2c" })).filter(Boolean) as never);
      const l1 = chart.addSeries(LineSeries, { color: "#c9a54e", lineWidth: 1, priceLineVisible: false, lastValueVisible: false }, pane);
      l1.setData(m.line.map((v, i) => (v == null ? null : { time: T(cs[i].t), value: v })).filter(Boolean) as never);
      const l2 = chart.addSeries(LineSeries, { color: "#7a9bb5", lineWidth: 1, priceLineVisible: false, lastValueVisible: false }, pane);
      l2.setData(m.signal.map((v, i) => (v == null ? null : { time: T(cs[i].t), value: v })).filter(Boolean) as never);
    }
    chart.timeScale().fitContent();
    return () => chart.remove();
  }, [data, kind, ind, iv, closes]);

  const lastRsi = rsi(closes, 14).at(-1);
  const lastMacd = macd(closes);
  const sr = data && !data.lineOnly ? supportResistance(data.candles) : null;
  const filtered = rows.filter((r) => !filter || r.symbol.toLowerCase().includes(filter.toLowerCase()) || r.name.toLowerCase().includes(filter.toLowerCase()));
  const tog = (k: keyof typeof ind, l: string) => <button key={k} className={ind[k] ? "on" : ""} onClick={() => setInd((s) => ({ ...s, [k]: !s[k] }))} aria-pressed={ind[k]}>{l}</button>;

  return (
    <div className="grid gap-3 xl:grid-cols-[400px_1fr]">
      <Panel title="Ativos" right={<span className="num text-[11px] text-[var(--c-mute)]">{rows.length}</span>} flush>
        <div className="space-y-2 border-b border-[var(--c-line)] p-2">
          <input className="input" placeholder="Filtrar lista…" aria-label="Filtrar lista" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <form className="flex gap-1" onSubmit={async (e) => { e.preventDefault(); setSearching(true); const r = await searchAssetsAction(q); setSearching(false); setRes(r.results); if (!r.ok) run(async () => ({ ok: false, error: r.error })); }}>
            <input className="input" placeholder="Pesquisar outro ativo (CoinGecko)…" aria-label="Pesquisar ativo" value={q} onChange={(e) => setQ(e.target.value)} />
            <button className="btn" aria-label="Pesquisar" disabled={searching}><Search size={13} /></button>
          </form>
          {res.length > 0 && (
            <ul className="max-h-40 divide-y divide-[var(--c-line)] overflow-auto border border-[var(--c-line)]">
              {res.map((r) => {
                const have = rows.some((x) => x.id === r.id);
                return (
                  <li key={r.id} className="flex items-center justify-between px-2 py-1 text-[12px]">
                    <span>{r.name} <span className="num text-[var(--c-mute)]">{r.symbol}</span>{r.rank ? <span className="num text-[var(--c-dim)]"> #{r.rank}</span> : null}</span>
                    {have ? <button className="btn btn-sm" onClick={() => setSel(r.id)}>Ver</button> : <button className="btn btn-sm" onClick={() => run(() => addAssetAction(r.id), () => { setRes([]); setQ(""); router.refresh(); })}><Plus size={11} /> Adicionar</button>}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <div className="max-h-[560px] overflow-auto">
          <table className="tbl">
            <thead><tr><th>Ativo</th><th className="r">Preço</th><th className="r">24h</th></tr></thead>
            <tbody>
              {filtered.map((r) => (
                <tr key={r.id} className="cursor-pointer" style={r.id === sel ? { background: "#12181c" } : undefined} onClick={() => setSel(r.id)}>
                  <td><button className="text-left" aria-pressed={r.id === sel}><span className="font-medium">{r.symbol}</span> <span className="text-[var(--c-mute)]">{r.name}</span></button></td>
                  <td className="r num">{r.price != null ? f.usd(r.price) : <span className="text-[var(--c-down)]">N/D</span>}</td>
                  <td className={`r num ${tone(r.change24h)}`}>{fmtPct(r.change24h)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      <div className="min-w-0 space-y-3">
        {row ? (
          <>
            <div className="panel flex flex-wrap items-end justify-between gap-3 p-3">
              <div>
                <div className="eyebrow">{row.name} · {row.symbol} · {row.category}</div>
                <div className="num mt-1 text-[26px] leading-none">{row.price != null ? f.usd(row.price) : "Sem cotação"}</div>
                <div className={`num mt-1 text-[12px] ${tone(row.change24h)}`}>{fmtPct(row.change24h)} <span className="text-[var(--c-mute)]">24h</span></div>
              </div>
              <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-[11px] sm:grid-cols-3">
                <div><span className="eyebrow">Volume 24h</span><div className="num">{row.volume != null ? `$ ${fmtCompact(row.volume)}` : "N/D"}</div></div>
                <div><span className="eyebrow">Market cap</span><div className="num">{row.marketCap != null ? `$ ${fmtCompact(row.marketCap)}` : "N/D"}</div></div>
                <div><span className="eyebrow">Fonte</span><div>{row.source}</div></div>
                <div className="col-span-2 sm:col-span-3 flex items-center gap-2"><StatusTag status={row.status} source={row.source} asOf={row.asOf} /><span className="num text-[var(--c-mute)]">última atualização {fmtDateTime(row.asOf)}</span></div>
              </div>
              <div className="flex gap-2"><Link href={`/trading?asset=${row.id}`} className="btn btn-primary">Negociar</Link></div>
            </div>
            <Panel
              title="Gráfico"
              right={<>
                <div className="seg">{(["1h", "4h", "1d"] as const).map((x) => <button key={x} className={iv === x ? "on" : ""} onClick={() => setIv(x)}>{x}</button>)}</div>
                <div className="seg"><button className={kind === "candle" ? "on" : ""} onClick={() => setKind("candle")}>Candles</button><button className={kind === "line" ? "on" : ""} onClick={() => setKind("line")}>Linha</button></div>
              </>}
              flush
            >
              <div className="flex flex-wrap items-center gap-2 border-b border-[var(--c-line)] px-3 py-1.5"><span className="eyebrow">Indicadores</span><div className="seg">{tog("vol", "Volume")}{tog("sma", "SMA 20/50")}{tog("ema", "EMA 200")}{tog("rsi", "RSI 14")}{tog("macd", "MACD")}{tog("sr", "S/R")}</div></div>
              <div className="relative">
                <div ref={el} className="w-full" style={{ height: 120 + 260 + (ind.rsi ? 110 : 0) + (ind.macd ? 110 : 0) }} />
                {loading && <div className="absolute inset-0 flex items-center justify-center bg-[#0f1215]/80 text-[12px] text-[var(--c-mute)]">Carregando histórico…</div>}
                {!loading && err && <div className="absolute inset-0 bg-[#0f1215]"><Empty title="Histórico indisponível" hint={err} /></div>}
              </div>
              {data && <div className="flex flex-wrap items-center gap-3 border-t border-[var(--c-line)] px-3 py-1.5 text-[10.5px] text-[var(--c-dim)]"><StatusTag status={data.status} source={data.source} asOf={data.asOf} /><span>Fonte: {data.source}</span>{data.lineOnly && <span>Apenas fechamentos diários disponíveis (sem OHLC): exibindo linha.</span>}<span>{data.candles.length} candles</span></div>}
            </Panel>
            <Panel title="Leitura técnica (calculada sobre o histórico exibido)">
              {data ? (
                <div className="grid grid-cols-2 gap-3 text-[12px] md:grid-cols-4">
                  <div><div className="eyebrow">RSI 14</div><div className="num">{lastRsi != null ? lastRsi.toFixed(1) : "N/D"} <span className="text-[var(--c-mute)]">{lastRsi == null ? "" : lastRsi > 70 ? "sobrecompra" : lastRsi < 30 ? "sobrevenda" : "neutro"}</span></div></div>
                  <div><div className="eyebrow">MACD / sinal</div><div className="num">{lastMacd.line.at(-1) != null ? `${(lastMacd.line.at(-1) as number).toFixed(2)} / ${(lastMacd.signal.at(-1) ?? 0).toFixed(2)}` : "N/D"}</div></div>
                  <div><div className="eyebrow">Suporte</div><div className="num">{sr?.support.length ? sr.support.map((x) => f.usd(x)).join(" · ") : "não calculável"}</div></div>
                  <div><div className="eyebrow">Resistência</div><div className="num">{sr?.resistance.length ? sr.resistance.map((x) => f.usd(x)).join(" · ") : "não calculável"}</div></div>
                </div>
              ) : <span className="text-[var(--c-mute)]">Sem histórico para calcular indicadores.</span>}
            </Panel>
          </>
        ) : <Empty title="Nenhum ativo" />}
      </div>
    </div>
  );
}
