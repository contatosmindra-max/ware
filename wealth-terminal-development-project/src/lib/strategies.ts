// Pure strategy engine (no I/O): shared by the live ATLAS cycle and the retrospective backtester.
import { bollinger, ema, maxDrawdown, returns, rsi, sma, stdev, type Candle } from "@/lib/indicators";
import { FEE_RATE } from "@/lib/constants";

export type Action = "BUY" | "SELL" | "HOLD";
export type Risk = "LOW" | "MEDIUM" | "HIGH";
export type Signal = { action: Action; reason: string; indicators: Record<string, number | string | null> };
export type Ctx = { hasPosition: boolean; lastBuyAgeMin: number | null; intervalMinutes: number };

const RANK: Record<Risk, number> = { LOW: 0, MEDIUM: 1, HIGH: 2 };
export const riskRank = (r: string) => RANK[(r as Risk) in RANK ? (r as Risk) : "MEDIUM"];
export const SIZE_FRACTION: Record<Risk, number> = { LOW: 0.33, MEDIUM: 0.66, HIGH: 1 };

export function assetRisk(closes: number[]): { risk: Risk; vol: number | null } {
  const sd = stdev(returns(closes.slice(-15)));
  if (sd == null) return { risk: "MEDIUM", vol: null };
  const vol = sd * 100;
  return { risk: vol < 2.2 ? "LOW" : vol < 4.5 ? "MEDIUM" : "HIGH", vol };
}

const r2 = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 100) / 100);

export function evaluate(strategy: string, candles: Candle[], ctx: Ctx): Signal {
  const closes = candles.map((c) => c.c);
  const n = closes.length;
  const price = closes[n - 1];
  const rs = rsi(closes, 14)[n - 1];
  const s20 = sma(closes, 20)[n - 1];
  const e20 = ema(closes, 20)[n - 1];
  const e50 = ema(closes, 50)[n - 1];
  const roc = n > 14 ? (price / closes[n - 15] - 1) * 100 : null;
  const bb = bollinger(closes, 20, 2)[n - 1];
  const ind = { price: r2(price), rsi14: r2(rs), sma20: r2(s20), ema20: r2(e20), ema50: r2(e50), roc14: r2(roc) } as Record<string, number | string | null>;
  const hold = (reason: string): Signal => ({ action: "HOLD", reason, indicators: ind });

  switch (strategy) {
    case "MOMENTUM": {
      if (roc == null || rs == null || s20 == null) return hold("Dados insuficientes para ROC/RSI/SMA.");
      if (!ctx.hasPosition && roc > 3 && price > s20 && rs >= 50 && rs <= 72)
        return { action: "BUY", reason: `Momentum favorável: ROC14 ${roc.toFixed(1)}%, preço acima da SMA20 e RSI ${rs.toFixed(0)} em zona saudável.`, indicators: ind };
      if (ctx.hasPosition && (roc < -3 || rs > 80 || price < s20))
        return { action: "SELL", reason: `Momentum deteriorou: ROC14 ${roc.toFixed(1)}%, RSI ${rs.toFixed(0)}${price < s20 ? ", preço perdeu a SMA20" : ""}.`, indicators: ind };
      return hold(`Sem sinal: ROC14 ${roc.toFixed(1)}%, RSI ${rs.toFixed(0)}.`);
    }
    case "TREND": {
      if (e20 == null || e50 == null) return hold("Histórico insuficiente para EMA50.");
      if (!ctx.hasPosition && e20 > e50 && price > e20) return { action: "BUY", reason: `Tendência de alta: EMA20 (${e20.toFixed(2)}) > EMA50 (${e50.toFixed(2)}) e preço acima da EMA20.`, indicators: ind };
      if (ctx.hasPosition && (e20 < e50 || price < e50)) return { action: "SELL", reason: `Tendência perdida: EMA20 abaixo da EMA50 ou preço abaixo da EMA50.`, indicators: ind };
      return hold(e20 > e50 ? "Tendência de alta já posicionada ou preço sem confirmação acima da EMA20." : "Tendência de baixa/lateral — sem entrada.");
    }
    case "MEAN_REVERSION": {
      if (rs == null || !bb || s20 == null) return hold("Dados insuficientes para RSI/Bollinger.");
      if (!ctx.hasPosition && (rs < 32 || price < bb.lower)) return { action: "BUY", reason: `Sobrevenda: RSI ${rs.toFixed(0)}${price < bb.lower ? " e preço abaixo da banda inferior" : ""}; expectativa de retorno à média (sem garantia).`, indicators: ind };
      if (ctx.hasPosition && (rs > 62 || price > s20 * 1.02)) return { action: "SELL", reason: `Retorno à média: RSI ${rs.toFixed(0)} / preço acima da SMA20. Realizando posição.`, indicators: ind };
      return hold(`Preço dentro das bandas, RSI ${rs.toFixed(0)}.`);
    }
    case "DCA": {
      const gap = Math.max(ctx.intervalMinutes, 1440);
      if (ctx.lastBuyAgeMin == null || ctx.lastBuyAgeMin >= gap) return { action: "BUY", reason: `Aporte periódico (DCA) a cada ${Math.round(gap / 60)}h, independente de previsão de preço.`, indicators: ind };
      return hold(`Próximo aporte DCA em ~${Math.max(1, Math.round((gap - ctx.lastBuyAgeMin) / 60))}h.`);
    }
    case "BREAKOUT": {
      if (n < 22) return hold("Histórico insuficiente (20 dias) para breakout.");
      const prev = candles.slice(-21, -1);
      const hi20 = Math.max(...prev.map((c) => c.h));
      const lo10 = Math.min(...candles.slice(-11, -1).map((c) => c.l));
      ind.high20 = r2(hi20);
      ind.low10 = r2(lo10);
      if (!ctx.hasPosition && price > hi20) return { action: "BUY", reason: `Rompimento da máxima de 20 dias (${hi20.toFixed(2)}).`, indicators: ind };
      if (ctx.hasPosition && price < lo10) return { action: "SELL", reason: `Perda da mínima de 10 dias (${lo10.toFixed(2)}): saída do rompimento.`, indicators: ind };
      return hold(`Preço ${price.toFixed(2)} dentro do canal 10–20 dias.`);
    }
    default:
      return hold("Estratégia desconhecida.");
  }
}

export type BacktestResult = {
  from: number;
  to: number;
  days: number;
  returnPct: number;
  buyHoldPct: number;
  maxDrawdownPct: number;
  trades: number;
  winRate: number | null;
  curve: { t: number; v: number }[];
  log: { t: number; side: "BUY" | "SELL"; price: number; qty: number; why: string; pnl?: number }[];
};

export function backtest(strategy: string, candles: Candle[], o: { capital: number; perTrade: number; stopLossPct: number; takeProfitPct: number; risk: string }): BacktestResult | null {
  const warm = 55;
  if (candles.length < warm + 5) return null;
  let cash = o.capital;
  let qty = 0;
  let avg = 0;
  let lastBuy: number | null = null;
  let wins = 0;
  let closed = 0;
  const log: BacktestResult["log"] = [];
  const curve: { t: number; v: number }[] = [];
  for (let i = warm; i < candles.length; i++) {
    const slice = candles.slice(0, i + 1);
    const price = candles[i].c;
    const t = candles[i].t;
    const { risk } = assetRisk(slice.map((c) => c.c));
    let sig = evaluate(strategy, slice, { hasPosition: qty > 0, lastBuyAgeMin: lastBuy == null ? null : (t - lastBuy) / 60000, intervalMinutes: 1440 });
    if (qty > 0) {
      const pnl = (price / avg - 1) * 100;
      if (pnl <= -o.stopLossPct) sig = { ...sig, action: "SELL", reason: `Stop loss (${pnl.toFixed(1)}%)` };
      else if (pnl >= o.takeProfitPct) sig = { ...sig, action: "SELL", reason: `Take profit (${pnl.toFixed(1)}%)` };
    }
    if (sig.action === "BUY" && riskRank(risk) <= riskRank(o.risk)) {
      const budget = Math.min(o.perTrade * SIZE_FRACTION[(o.risk as Risk) in SIZE_FRACTION ? (o.risk as Risk) : "MEDIUM"], cash);
      if (budget > 10) {
        const q = budget / (price * (1 + FEE_RATE));
        cash -= q * price * (1 + FEE_RATE);
        avg = (qty * avg + q * price) / (qty + q);
        qty += q;
        lastBuy = t;
        log.push({ t, side: "BUY", price, qty: q, why: sig.reason });
      }
    } else if (sig.action === "SELL" && qty > 0) {
      const proceeds = qty * price * (1 - FEE_RATE);
      const pnl = proceeds - qty * avg;
      closed++;
      if (pnl > 0) wins++;
      cash += proceeds;
      log.push({ t, side: "SELL", price, qty, why: sig.reason, pnl });
      qty = 0;
      avg = 0;
    }
    curve.push({ t, v: cash + qty * price });
  }
  const first = candles[warm].c;
  const last = candles[candles.length - 1].c;
  return {
    from: candles[warm].t,
    to: candles[candles.length - 1].t,
    days: candles.length - warm,
    returnPct: (curve[curve.length - 1].v / o.capital - 1) * 100,
    buyHoldPct: (last / first - 1) * 100,
    maxDrawdownPct: maxDrawdown(curve.map((c) => c.v)),
    trades: log.length,
    winRate: closed ? (wins / closed) * 100 : null,
    curve,
    log: log.slice(-40),
  };
}
