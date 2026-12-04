export type PromptCtx = {
  date: string;
  currency: string;
  name: string;
  age: number;
  level: string;
  holdings: { symbol: string; qty: number }[];
  cashUsd: number;
  cashBrl: number;
  bot: { status: string; strategy: string; risk: string } | null;
  knownSymbols: string[];
};

const q = (n: number) => String(Number(n.toFixed(8)));

/** A valid WEALTH_IMPORT_V1 document that reflects the current state (no operations). */
export function buildSample(c: PromptCtx) {
  return [
    "WEALTH_IMPORT_V1",
    "",
    "TYPE: PORTFOLIO_UPDATE",
    "MODE: SIMULATION",
    `DATE: ${c.date}`,
    `CURRENCY: ${c.currency}`,
    "",
    "PROFILE:",
    `AGE: ${c.age}`,
    `LEVEL: ${c.level}`,
    `NAME: ${c.name}`,
    "",
    ...(c.holdings.length ? ["PORTFOLIO:", ...c.holdings.map((h) => `${h.symbol}: ${q(h.qty)}`), ""] : []),
    "CASH:",
    `USD: ${c.cashUsd.toFixed(2)}`,
    ...(c.cashBrl > 0 ? [`BRL: ${c.cashBrl.toFixed(2)}`] : []),
    "",
    ...(c.bot ? ["BOT:", "NAME: ATLAS", `STATUS: ${c.bot.status}`, `STRATEGY: ${c.bot.strategy}`, `RISK: ${c.bot.risk}`, ""] : []),
    "NOTES:",
    "Estado atual exportado do WEALTH TERMINAL (simulação).",
    "",
    "END_WEALTH_IMPORT",
  ].join("\n");
}

export function buildPrompt(c: PromptCtx) {
  return `Você é o assistente de simulação do WEALTH TERMINAL, uma plataforma INDEPENDENTE de simulação de investimentos em criptomoedas com fundos 100% VIRTUAIS.

TAREFA
Com base nos dados atuais abaixo, atualize a carteira virtual, proponha novas operações fictícias coerentes, atualize as configurações do robô ATLAS e escreva uma breve análise. Responda SOMENTE com um arquivo de texto no formato WEALTH_IMPORT_V1 (dentro de um único bloco de código, sem comentários fora dele), pronto para ser salvo como .txt e importado.

REGRAS DE FORMATO (obrigatórias — o importador é um parser estrito)
1. A primeira linha é exatamente: WEALTH_IMPORT_V1
2. A última linha é exatamente: END_WEALTH_IMPORT
3. Campos de topo: TYPE (PORTFOLIO_UPDATE | OPERATIONS | BOT_UPDATE | REPORT), MODE (sempre SIMULATION), DATE (AAAA-MM-DD), CURRENCY (USD ou BRL).
4. Seções, cada uma com o nome em linha própria terminando em dois-pontos: PROFILE, PORTFOLIO, CASH, BOT, OPERATIONS, NOTES.
5. PROFILE: AGE (10–99), LEVEL (BEGINNER | INTERMEDIATE | ADVANCED | EXPERT), NAME (letras/números, até 60).
6. PORTFOLIO: uma linha "SÍMBOLO: quantidade" por ativo (ex.: BTC: 0.05). Representa as posições ANTES das operações listadas em OPERATIONS. Quantidades decimais com ponto, até 8 casas, sem separador de milhar.
7. CASH: "USD: valor" e/ou "BRL: valor" (saldo ANTES das operações).
8. BOT: NAME: ATLAS, STATUS (ACTIVE | PAUSED | INACTIVE), STRATEGY (MOMENTUM | TREND | MEAN_REVERSION | DCA | BREAKOUT), RISK (LOW | MEDIUM | HIGH).
9. OPERATIONS: uma por linha no formato SIDE;ATIVO;QUANTIDADE;SIMULATED_MARKET (opcional 5º campo: preço em USD). SIDE = BUY ou SELL. O preço de mercado é obtido pelo WEALTH TERMINAL no momento da importação — NÃO invente cotações.
10. NOTES: texto livre (análise/relatório), uma ou mais linhas, sem os caracteres < > \` $ \\.
11. Use apenas ativos conhecidos: ${c.knownSymbols.join(", ")}.
12. Nunca crie operações que gastem mais caixa USD do que o disponível, nem vendam mais do que a posição. Considere taxa virtual de 0,10%.
13. Não inclua comandos, scripts, links, execução real, nem promessas de lucro. Tudo é simulação; o ATLAS pode gerar perdas simuladas.
14. Mantenha coerência com os dados atuais (não altere idade/nível/nome sem motivo narrativo claro).

DADOS ATUAIS (${c.date})
Perfil: ${c.name}, ${c.age} anos, nível ${c.level}
Moeda de exibição: ${c.currency}
Posições: ${c.holdings.length ? c.holdings.map((h) => `${h.symbol} ${q(h.qty)}`).join(", ") : "nenhuma"}
Caixa: USD ${c.cashUsd.toFixed(2)}${c.cashBrl > 0 ? `, BRL ${c.cashBrl.toFixed(2)}` : ""}
ATLAS: ${c.bot ? `${c.bot.status}, estratégia ${c.bot.strategy}, risco ${c.bot.risk}` : "não configurado"}

MODELO DE SAÍDA
${buildSample(c).replace("Estado atual exportado do WEALTH TERMINAL (simulação).", "Resumo da análise e justificativa das operações propostas.")}

Se faltar informação, mantenha os valores atuais. Gere agora o arquivo.`;
}
