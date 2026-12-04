"use client";
import { useState } from "react";
import { Play, Save } from "lucide-react";
import { backtestAction, runBotNowAction, saveBotAction } from "@/app/actions";
import { useAct } from "@/components/toast";
import { Panel } from "@/components/ui";
import { AreaChart } from "@/components/charts";
import { INTERVALS, STRATEGIES } from "@/lib/constants";
import { fmtDate, fmtPct, tone } from "@/lib/format";
import { useFmt } from "@/components/fmt-context";
import type { BacktestResult } from "@/lib/strategies";

type Cfg = { enabled: boolean; portfolioId: string; assets: string[]; capital: number; maxPerTrade: number; risk: string; stopLossPct: number; takeProfitPct: number; strategy: string; intervalMinutes: number };

export function BotConsole({ cfg, portfolios, assets }: { cfg: Cfg | null; portfolios: { id: string; name: string; cash: number }[]; assets: { id: string; symbol: string; name: string }[] }) {
  const f = useFmt();
  const { run, pending } = useAct();
  const [c, setC] = useState<Cfg>(cfg ?? { enabled: false, portfolioId: portfolios[0]?.id ?? "", assets: ["bitcoin", "ethereum", "solana"], capital: 10000, maxPerTrade: 1000, risk: "MEDIUM", stopLossPct: 8, takeProfitPct: 15, strategy: "MOMENTUM", intervalMinutes: 60 });
  const set = <K extends keyof Cfg>(k: K, v: Cfg[K]) => setC((s) => ({ ...s, [k]: v }));
  const [bt, setBt] = useState<BacktestResult | null>(null);
  const [btErr, setBtErr] = useState<string | null>(null);
  const [btAsset, setBtAsset] = useState("bitcoin");
  const [btBusy, setBtBusy] = useState(false);
  const strat = STRATEGIES.find((s) => s.id === c.strategy);
  return (
    <div className="grid gap-3 xl:grid-cols-[1fr_420px]">
      <Panel title="Configuração do ATLAS" right={<label className="flex cursor-pointer items-center gap-2 text-[12px]"><input type="checkbox" checked={c.enabled} onChange={(e) => set("enabled", e.target.checked)} /> {c.enabled ? "Ativo" : "Desativado"}</label>}>
        <form className="grid gap-3 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); run(() => saveBotAction(c)); }}>
          <div><label className="lbl" htmlFor="b-pf">Carteira operada</label><select id="b-pf" className="input" value={c.portfolioId} onChange={(e) => set("portfolioId", e.target.value)}>{portfolios.map((p) => <option key={p.id} value={p.id}>{p.name} — caixa $ {p.cash.toFixed(2)}</option>)}</select></div>
          <div><label className="lbl" htmlFor="b-st">Estratégia</label><select id="b-st" className="input" value={c.strategy} onChange={(e) => set("strategy", e.target.value)}>{STRATEGIES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
          <p className="m-0 text-[11px] text-[var(--c-mute)] md:col-span-2">{strat?.desc}</p>
          <div><label className="lbl" htmlFor="b-cap">Capital virtual do ATLAS (USD)</label><input id="b-cap" className="input" inputMode="decimal" value={c.capital} onChange={(e) => set("capital", Number(e.target.value))} /></div>
          <div><label className="lbl" htmlFor="b-mpt">Limite por operação (USD)</label><input id="b-mpt" className="input" inputMode="decimal" value={c.maxPerTrade} onChange={(e) => set("maxPerTrade", Number(e.target.value))} /></div>
          <div><label className="lbl" htmlFor="b-rk">Risco</label><select id="b-rk" className="input" value={c.risk} onChange={(e) => set("risk", e.target.value)}><option value="LOW">Baixo (33% do limite; só ativos de baixa vol.)</option><option value="MEDIUM">Médio (66%)</option><option value="HIGH">Alto (100%)</option></select></div>
          <div><label className="lbl" htmlFor="b-iv">Frequência de análise</label><select id="b-iv" className="input" value={c.intervalMinutes} onChange={(e) => set("intervalMinutes", Number(e.target.value))}>{INTERVALS.map((i) => <option key={i.v} value={i.v}>{i.l}</option>)}</select></div>
          <div><label className="lbl" htmlFor="b-sl">Stop loss (%)</label><input id="b-sl" className="input" inputMode="decimal" value={c.stopLossPct} onChange={(e) => set("stopLossPct", Number(e.target.value))} /></div>
          <div><label className="lbl" htmlFor="b-tp">Take profit (%)</label><input id="b-tp" className="input" inputMode="decimal" value={c.takeProfitPct} onChange={(e) => set("takeProfitPct", Number(e.target.value))} /></div>
          <fieldset className="md:col-span-2"><legend className="lbl">Ativos monitorados</legend>
            <div className="flex flex-wrap gap-1.5">{assets.map((a) => { const on = c.assets.includes(a.id); return <button type="button" key={a.id} aria-pressed={on} className={`btn btn-sm ${on ? "btn-primary" : ""}`} onClick={() => set("assets", on ? c.assets.filter((x) => x !== a.id) : [...c.assets, a.id])}>{a.symbol}</button>; })}</div>
          </fieldset>
          <div className="flex flex-wrap gap-2 md:col-span-2">
            <button className="btn btn-primary" disabled={pending}><Save size={13} /> Salvar configuração</button>
            <button type="button" className="btn" disabled={pending} onClick={() => run(runBotNowAction)}><Play size={13} /> Executar ciclo agora</button>
          </div>
          <p className="m-0 text-[11px] text-[var(--c-mute)] md:col-span-2">Ao ativar, o servidor passa a executar os ciclos mesmo com o navegador fechado. Se não houver cotação recente, o ciclo é ignorado e registrado — nenhum dado é inventado.</p>
        </form>
      </Panel>
      <Panel title="Simulação retrospectiva (backtest)">
        <p className="m-0 mb-2 text-[11px] text-[var(--c-mute)]">Aplica a estratégia e os parâmetros acima sobre candles diários históricos reais. É uma simulação do passado — não é prova nem previsão de resultado, e não altera sua carteira.</p>
        <div className="flex gap-2">
          <select aria-label="Ativo do backtest" className="input" value={btAsset} onChange={(e) => setBtAsset(e.target.value)}>{assets.map((a) => <option key={a.id} value={a.id}>{a.symbol}</option>)}</select>
          <button className="btn" disabled={btBusy} onClick={async () => { setBtBusy(true); setBtErr(null); const r = await backtestAction({ assetId: btAsset, strategy: c.strategy, capital: c.capital, perTrade: c.maxPerTrade, stopLossPct: c.stopLossPct, takeProfitPct: c.takeProfitPct, risk: c.risk }); setBtBusy(false); if (r.ok && r.result) setBt(r.result); else { setBt(null); setBtErr(r.error ?? "Falha"); } }}>{btBusy ? "Calculando…" : "Rodar"}</button>
        </div>
        {btErr && <p role="alert" className="mt-2 text-[12px] text-[var(--c-down)]">{btErr}</p>}
        {bt && (
          <div className="mt-3">
            <div className="tag tag-info mb-2">SIMULAÇÃO RETROSPECTIVA · {fmtDate(bt.from)} → {fmtDate(bt.to)} · {bt.days} dias</div>
            <AreaChart points={bt.curve.map((p) => ({ t: p.t, v: p.v }))} height={150} />
            <table className="tbl mt-2"><tbody>
              <tr><td>Retorno da estratégia</td><td className={`r num ${tone(bt.returnPct)}`}>{fmtPct(bt.returnPct)}</td></tr>
              <tr><td>Buy &amp; hold no período</td><td className={`r num ${tone(bt.buyHoldPct)}`}>{fmtPct(bt.buyHoldPct)}</td></tr>
              <tr><td>Drawdown máximo</td><td className="r num text-[var(--c-down)]">{fmtPct(bt.maxDrawdownPct, false)}</td></tr>
              <tr><td>Operações · acerto</td><td className="r num">{bt.trades} · {bt.winRate == null ? "—" : `${bt.winRate.toFixed(0)}%`}</td></tr>
              <tr><td>Capital final</td><td className="r num">{f.money(bt.curve.at(-1)?.v ?? 0)}</td></tr>
            </tbody></table>
          </div>
        )}
      </Panel>
    </div>
  );
}
