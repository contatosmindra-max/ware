"use client";
import { useMemo, useState } from "react";
import { cancelOrderAction, placeOrderAction } from "@/app/actions";
import { useAct } from "@/components/toast";
import { Panel, StatusTag } from "@/components/ui";
import { useFmt } from "@/components/fmt-context";
import { fmtQty } from "@/lib/format";

type Q = { price: number | null; status: string; source: string; asOf: string | null };

export function CancelButton({ id }: { id: string }) {
  const { run, pending } = useAct();
  return <button className="btn btn-sm btn-danger" disabled={pending} onClick={() => run(() => cancelOrderAction(id))}>Cancelar</button>;
}

export function OrderTicket({ portfolios, assets, quotes, holdings, initialAsset, initialPf, feeRate }: {
  portfolios: { id: string; name: string; cash: number }[];
  assets: { id: string; symbol: string; name: string }[];
  quotes: Record<string, Q>;
  holdings: { pf: string; asset: string; qty: number; avg: number }[];
  initialAsset?: string;
  initialPf?: string;
  feeRate: number;
}) {
  const f = useFmt();
  const { run, pending } = useAct();
  const [pf, setPf] = useState(portfolios.find((p) => p.id === initialPf)?.id ?? portfolios.find((p) => p.name === "Trading")?.id ?? portfolios[0]?.id ?? "");
  const [asset, setAsset] = useState(assets.find((a) => a.id === initialAsset)?.id ?? assets[0]?.id ?? "");
  const [side, setSide] = useState<"BUY" | "SELL">("BUY");
  const [type, setType] = useState<"MARKET" | "LIMIT" | "STOP_LOSS" | "TAKE_PROFIT">("MARKET");
  const [qty, setQty] = useState("");
  const [price, setPrice] = useState("");
  const [key, setKey] = useState(() => crypto.randomUUID());
  const q = quotes[asset];
  const cash = portfolios.find((p) => p.id === pf)?.cash ?? 0;
  const held = holdings.find((h) => h.pf === pf && h.asset === asset);
  const eff = type === "MARKET" ? q?.price ?? null : Number(price) || null;
  const est = useMemo(() => {
    const n = Number(qty);
    if (!eff || !(n > 0)) return null;
    const gross = n * eff;
    return { gross, fee: gross * feeRate };
  }, [qty, eff, feeRate]);
  const effSide = type === "STOP_LOSS" || type === "TAKE_PROFIT" ? "SELL" : side;
  const maxBuy = q?.price ? cash / (q.price * (1 + feeRate)) : 0;
  return (
    <Panel title="Ticket de ordem" right={<span className="tag tag-warn">Virtual</span>}>
      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => placeOrderAction({ portfolioId: pf, assetId: asset, side: effSide, type, quantity: qty, price: type === "MARKET" ? null : price, clientKey: key }), (r) => { if (r.ok) { setQty(""); setKey(crypto.randomUUID()); } });
        }}
      >
        <div><label className="lbl" htmlFor="t-pf">Carteira</label><select id="t-pf" className="input" value={pf} onChange={(e) => setPf(e.target.value)}>{portfolios.map((p) => <option key={p.id} value={p.id}>{p.name} — caixa $ {p.cash.toFixed(2)}</option>)}</select></div>
        <div><label className="lbl" htmlFor="t-a">Ativo</label><select id="t-a" className="input" value={asset} onChange={(e) => setAsset(e.target.value)}>{assets.map((a) => <option key={a.id} value={a.id}>{a.symbol} — {a.name}</option>)}</select></div>
        <div className="flex items-center justify-between border border-[var(--c-line)] bg-[#0b0e10] px-3 py-2">
          <div><div className="eyebrow">Preço de referência</div><div className="num text-[15px]">{q?.price != null ? f.usd(q.price) : "Sem cotação"}</div></div>
          <StatusTag status={q?.status ?? "UNAVAILABLE"} source={q?.source} asOf={q?.asOf} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="seg w-full"><button type="button" className={`flex-1 ${effSide === "BUY" ? "on" : ""}`} disabled={type === "STOP_LOSS" || type === "TAKE_PROFIT"} onClick={() => setSide("BUY")}>Comprar</button><button type="button" className={`flex-1 ${effSide === "SELL" ? "on" : ""}`} onClick={() => setSide("SELL")}>Vender</button></div>
          <select aria-label="Tipo de ordem" className="input" value={type} onChange={(e) => setType(e.target.value as typeof type)}><option value="MARKET">Market</option><option value="LIMIT">Limit</option><option value="STOP_LOSS">Stop Loss</option><option value="TAKE_PROFIT">Take Profit</option></select>
        </div>
        {type !== "MARKET" && <div><label className="lbl" htmlFor="t-p">{type === "LIMIT" ? "Preço limite (USD)" : "Preço de disparo (USD)"}</label><input id="t-p" className="input" inputMode="decimal" required value={price} onChange={(e) => setPrice(e.target.value)} /></div>}
        <div>
          <label className="lbl" htmlFor="t-q">Quantidade</label>
          <input id="t-q" className="input" inputMode="decimal" required value={qty} onChange={(e) => setQty(e.target.value)} placeholder="0.00000000" />
          <div className="mt-1 flex gap-1">
            {[0.25, 0.5, 1].map((k) => (
              <button type="button" key={k} className="btn btn-sm" onClick={() => setQty((effSide === "BUY" ? maxBuy * 0.999 * k : (held?.qty ?? 0) * k).toFixed(8).replace(/0+$/, "").replace(/\.$/, ""))}>{k * 100}%</button>
            ))}
            <span className="ml-auto self-center text-[11px] text-[var(--c-mute)]">{effSide === "BUY" ? `máx. ≈ ${fmtQty(maxBuy)}` : `posição ${fmtQty(held?.qty ?? 0)}`}</span>
          </div>
        </div>
        <table className="tbl">
          <tbody>
            <tr><td className="text-[var(--c-mute)]">Valor bruto</td><td className="r num">{est ? f.usd(est.gross) : "—"}</td></tr>
            <tr><td className="text-[var(--c-mute)]">Taxa virtual ({(feeRate * 100).toFixed(2)}%)</td><td className="r num">{est ? f.usd(est.fee) : "—"}</td></tr>
            <tr><td className="text-[var(--c-mute)]">{effSide === "BUY" ? "Total debitado" : "Total creditado"}</td><td className="r num">{est ? f.usd(effSide === "BUY" ? est.gross + est.fee : est.gross - est.fee) : "—"}</td></tr>
            {effSide === "SELL" && held && est && eff && <tr><td className="text-[var(--c-mute)]">P/L estimado (pm {f.usd(held.avg)})</td><td className={`r num ${eff >= held.avg ? "text-[var(--c-up)]" : "text-[var(--c-down)]"}`}>{f.usd((eff - held.avg) * Number(qty) - est.fee)}</td></tr>}
          </tbody>
        </table>
        <button className={`btn ${effSide === "BUY" ? "btn-primary" : "btn-danger"} justify-center`} disabled={pending || !asset || !pf}>{pending ? "Processando…" : `${effSide === "BUY" ? "Comprar" : "Vender"} · ${type.replace("_", " ")} (simulado)`}</button>
        <p className="m-0 text-[11px] text-[var(--c-mute)]">Validações: saldo, quantidade, ordens duplicadas e cotação recente (≤30 min). Se a cotação estiver indisponível, a ordem a mercado é recusada — nada é inventado.</p>
      </form>
    </Panel>
  );
}
