// Pure technical-analysis helpers (shared by server, bot and client charts).
export type Candle = { t: number; o: number; h: number; l: number; c: number; v: number | null };

export function sma(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = [];
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    out.push(i >= period - 1 ? sum / period : null);
  }
  return out;
}

export function ema(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = [];
  const k = 2 / (period + 1);
  let prev: number | null = null;
  for (let i = 0; i < values.length; i++) {
    if (i < period - 1) {
      out.push(null);
      continue;
    }
    if (prev == null) {
      let s = 0;
      for (let j = i - period + 1; j <= i; j++) s += values[j];
      prev = s / period;
    } else prev = values[i] * k + prev * (1 - k);
    out.push(prev);
  }
  return out;
}

export function rsi(values: number[], period = 14): (number | null)[] {
  const out: (number | null)[] = values.map(() => null);
  if (values.length <= period) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = values[i] - values[i - 1];
    if (d >= 0) gain += d;
    else loss -= d;
  }
  gain /= period;
  loss /= period;
  out[period] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  for (let i = period + 1; i < values.length; i++) {
    const d = values[i] - values[i - 1];
    gain = (gain * (period - 1) + (d > 0 ? d : 0)) / period;
    loss = (loss * (period - 1) + (d < 0 ? -d : 0)) / period;
    out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  }
  return out;
}

export function macd(values: number[], fast = 12, slow = 26, signal = 9) {
  const ef = ema(values, fast);
  const es = ema(values, slow);
  const line = values.map((_, i) => (ef[i] != null && es[i] != null ? (ef[i] as number) - (es[i] as number) : null));
  const firstIdx = line.findIndex((x) => x != null);
  const sig: (number | null)[] = values.map(() => null);
  if (firstIdx >= 0) {
    const sub = line.slice(firstIdx) as number[];
    const es2 = ema(sub, signal);
    es2.forEach((x, i) => (sig[firstIdx + i] = x));
  }
  const hist = line.map((x, i) => (x != null && sig[i] != null ? x - (sig[i] as number) : null));
  return { line, signal: sig, hist };
}

export function bollinger(values: number[], period = 20, mult = 2) {
  const mid = sma(values, period);
  return values.map((_, i) => {
    const m = mid[i];
    if (m == null) return null;
    let s = 0;
    for (let j = i - period + 1; j <= i; j++) s += (values[j] - m) ** 2;
    const sd = Math.sqrt(s / period);
    return { mid: m, upper: m + mult * sd, lower: m - mult * sd };
  });
}

export function stdev(xs: number[]): number | null {
  if (xs.length < 2) return null;
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1));
}

export function returns(values: number[]): number[] {
  const r: number[] = [];
  for (let i = 1; i < values.length; i++) if (values[i - 1] > 0) r.push(values[i] / values[i - 1] - 1);
  return r;
}

/** Pivot-based support/resistance. Returns null when not enough data. */
export function supportResistance(candles: Candle[], lookback = 3, take = 2) {
  if (candles.length < lookback * 2 + 5) return null;
  const last = candles[candles.length - 1].c;
  const sup: number[] = [];
  const res: number[] = [];
  for (let i = lookback; i < candles.length - lookback; i++) {
    let isLow = true;
    let isHigh = true;
    for (let j = 1; j <= lookback; j++) {
      if (candles[i].l > candles[i - j].l || candles[i].l > candles[i + j].l) isLow = false;
      if (candles[i].h < candles[i - j].h || candles[i].h < candles[i + j].h) isHigh = false;
    }
    if (isLow && candles[i].l < last) sup.push(candles[i].l);
    if (isHigh && candles[i].h > last) res.push(candles[i].h);
  }
  const support = sup.sort((a, b) => b - a).slice(0, take);
  const resistance = res.sort((a, b) => a - b).slice(0, take);
  return { support, resistance };
}

export function maxDrawdown(series: number[]): number {
  let peak = -Infinity;
  let mdd = 0;
  for (const v of series) {
    if (v > peak) peak = v;
    if (peak > 0) mdd = Math.min(mdd, v / peak - 1);
  }
  return mdd * 100;
}
