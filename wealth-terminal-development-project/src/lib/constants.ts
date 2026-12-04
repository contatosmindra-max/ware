export const FEE_RATE = 0.001; // 0.10% virtual fee
export const MAX_EXEC_AGE_MS = 30 * 60 * 1000; // reference price must be younger than this
export const LIVE_AGE_MS = 5 * 60 * 1000;
export const QUOTE_TTL_MS = 90 * 1000;

export type Category = "BITCOIN" | "ALTCOIN" | "STABLECOIN" | "OTHER";
export const CATEGORY_LABEL: Record<string, string> = {
  BITCOIN: "Bitcoin",
  ALTCOIN: "Altcoins",
  STABLECOIN: "Stablecoins",
  OTHER: "Outros criptoativos",
};

export const CORE_ASSETS = [
  { id: "bitcoin", symbol: "BTC", name: "Bitcoin", category: "BITCOIN", binance: "BTCUSDT" },
  { id: "ethereum", symbol: "ETH", name: "Ethereum", category: "ALTCOIN", binance: "ETHUSDT" },
  { id: "solana", symbol: "SOL", name: "Solana", category: "ALTCOIN", binance: "SOLUSDT" },
  { id: "binancecoin", symbol: "BNB", name: "BNB", category: "ALTCOIN", binance: "BNBUSDT" },
  { id: "ripple", symbol: "XRP", name: "XRP", category: "ALTCOIN", binance: "XRPUSDT" },
  { id: "cardano", symbol: "ADA", name: "Cardano", category: "ALTCOIN", binance: "ADAUSDT" },
  { id: "dogecoin", symbol: "DOGE", name: "Dogecoin", category: "ALTCOIN", binance: "DOGEUSDT" },
  { id: "avalanche-2", symbol: "AVAX", name: "Avalanche", category: "ALTCOIN", binance: "AVAXUSDT" },
  { id: "chainlink", symbol: "LINK", name: "Chainlink", category: "ALTCOIN", binance: "LINKUSDT" },
  { id: "litecoin", symbol: "LTC", name: "Litecoin", category: "ALTCOIN", binance: "LTCUSDT" },
  { id: "tether", symbol: "USDT", name: "Tether", category: "STABLECOIN", binance: null },
  { id: "usd-coin", symbol: "USDC", name: "USDC", category: "STABLECOIN", binance: null },
] as const;

export const DEFAULT_PORTFOLIOS = [
  { name: "Long Term", kind: "LONG_TERM", pct: 40, description: "Posições de longo prazo em BTC e ETH." },
  { name: "Trading", kind: "TRADING", pct: 30, description: "Operações táticas e ATLAS." },
  { name: "Crypto Reserve", kind: "RESERVE", pct: 20, description: "Reserva em caixa e stablecoins." },
  { name: "Experimental", kind: "EXPERIMENTAL", pct: 5, description: "Teses de alto risco." },
  { name: "Passive Income", kind: "PASSIVE", pct: 5, description: "Staking e recompensas simuladas." },
];

export const STRATEGIES = [
  { id: "MOMENTUM", name: "Momentum", desc: "Compra força relativa: ROC 14d positivo, preço acima da SMA20 e RSI saudável." },
  { id: "TREND", name: "Trend Following", desc: "Segue tendência: EMA20 acima da EMA50 e preço acima da EMA20." },
  { id: "MEAN_REVERSION", name: "Mean Reversion", desc: "Compra sobrevenda (RSI baixo / banda de Bollinger inferior) e realiza na média." },
  { id: "DCA", name: "DCA", desc: "Aportes periódicos de valor fixo, sem tentar prever o mercado." },
  { id: "BREAKOUT", name: "Breakout", desc: "Entra no rompimento da máxima de 20 dias; sai na perda da mínima de 10 dias." },
] as const;

export const INTERVALS = [
  { v: 15, l: "15 min" },
  { v: 60, l: "1 hora" },
  { v: 240, l: "4 horas" },
  { v: 1440, l: "24 horas" },
];

export const DISCLAIMER = "SIMULAÇÃO · FUNDOS VIRTUAIS · NÃO É CONSELHO FINANCEIRO";
