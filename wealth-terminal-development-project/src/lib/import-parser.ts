// WEALTH_IMPORT_V1 parser. Pure string processing: never evaluates, executes or fetches anything.
import { createHash } from "node:crypto";

export type Issue = { line?: number; message: string };
export type ParsedImport = {
  format: "TXT" | "JSON";
  version: string | null;
  type: string | null;
  mode: string | null;
  date: string | null;
  currency: string | null;
  profile: { age?: number; level?: string; name?: string };
  holdings: { symbol: string; qty: string; line: number }[];
  cash: { currency: "USD" | "BRL"; amount: string; line: number }[];
  bot: { name?: string; status?: string; strategy?: string; risk?: string } | null;
  operations: { side: "BUY" | "SELL"; symbol: string; qty: string; venue: string; price?: string; line: number }[];
  notes: string;
  errors: Issue[];
  warnings: Issue[];
  hash: string;
};

export const MAX_IMPORT_CHARS = 200_000;
const SECTIONS = ["PROFILE", "PORTFOLIO", "CASH", "BOT", "OPERATIONS", "NOTES"] as const;
const TYPES = ["PORTFOLIO_UPDATE", "OPERATIONS", "BOT_UPDATE", "REPORT"];
const LEVELS = ["BEGINNER", "INTERMEDIATE", "ADVANCED", "EXPERT"];
const STRATS = ["MOMENTUM", "TREND", "TREND_FOLLOWING", "MEAN_REVERSION", "DCA", "BREAKOUT"];
const BOT_STATUS = ["ACTIVE", "PAUSED", "INACTIVE"];
const RISKS = ["LOW", "MEDIUM", "HIGH"];
const QTY_RE = /^\d{1,18}(\.\d{1,8})?$/;
const SYM_RE = /^[A-Z0-9]{2,12}$/;
const UNSAFE = /[<>`$\\]|javascript:|\bon\w+\s*=|\bexec\b|\beval\b/i;

export function normalizeForHash(raw: string) {
  return raw
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((l) => l.trim().replace(/\s+/g, " "))
    .filter(Boolean)
    .join("\n")
    .toUpperCase();
}

export function parseImport(rawIn: string, format: "TXT" | "JSON" = "TXT"): ParsedImport {
  const out: ParsedImport = { format, version: null, type: null, mode: null, date: null, currency: null, profile: {}, holdings: [], cash: [], bot: null, operations: [], notes: "", errors: [], warnings: [], hash: "" };
  const err = (message: string, line?: number) => out.errors.push({ message, line });
  const warn = (message: string, line?: number) => out.warnings.push({ message, line });

  let raw = rawIn ?? "";
  if (raw.length > MAX_IMPORT_CHARS) {
    err(`Arquivo excede o limite de ${MAX_IMPORT_CHARS} caracteres.`);
    return out;
  }
  if (format === "JSON") {
    try {
      raw = jsonToText(JSON.parse(raw));
    } catch (e) {
      err(`JSON inválido: ${(e as Error).message}`);
      return out;
    }
  }
  raw = raw.replace(/^\uFEFF/, "");
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(raw)) {
    err("Arquivo contém caracteres de controle/binários e foi rejeitado.");
    return out;
  }
  out.hash = createHash("sha256").update(normalizeForHash(raw)).digest("hex");
  const lines = raw.split(/\r?\n/);
  let i = 0;
  while (i < lines.length && !lines[i].trim()) i++;
  const head = (lines[i] ?? "").trim();
  if (head !== "WEALTH_IMPORT_V1") {
    err(`Cabeçalho inválido: esperado "WEALTH_IMPORT_V1", encontrado "${head.slice(0, 40)}".`, i + 1);
    return out;
  }
  out.version = "WEALTH_IMPORT_V1";
  let ended = false;
  let section: (typeof SECTIONS)[number] | null = null;
  const notes: string[] = [];
  const seenSyms = new Set<string>();
  const seenCash = new Set<string>();
  const bot: NonNullable<ParsedImport["bot"]> = {};
  let hasBot = false;

  for (let n = i + 1; n < lines.length; n++) {
    const ln = n + 1;
    const line = lines[n].trim();
    if (!line) continue;
    if (line === "END_WEALTH_IMPORT") {
      ended = true;
      const rest = lines.slice(n + 1).some((l) => l.trim());
      if (rest) warn("Conteúdo após END_WEALTH_IMPORT foi ignorado.", ln + 1);
      break;
    }
    if (section === "NOTES") {
      notes.push(line.slice(0, 500));
      continue;
    }
    if (UNSAFE.test(line)) {
      err("Linha contém caracteres/padrões não permitidos (<, >, `, $, \\, script).", ln);
      continue;
    }
    const m = /^([A-Z_]+):\s*(.*)$/.exec(line);
    if (m && (SECTIONS as readonly string[]).includes(m[1]) && m[2] === "") {
      section = m[1] as (typeof SECTIONS)[number];
      continue;
    }
    if (section === "OPERATIONS") {
      const parts = line.split(";").map((s) => s.trim());
      if (parts.length < 4 || parts.length > 5) {
        err(`Operação malformada (esperado SIDE;ASSET;QTY;SIMULATED_MARKET[;PRICE]): "${line.slice(0, 60)}"`, ln);
        continue;
      }
      const [sideRaw, sym, qty, venue, price] = parts;
      const side = sideRaw.toUpperCase();
      if (side !== "BUY" && side !== "SELL") err(`Lado inválido "${sideRaw}" (use BUY ou SELL).`, ln);
      if (!SYM_RE.test(sym.toUpperCase())) err(`Símbolo inválido "${sym}".`, ln);
      if (!QTY_RE.test(qty) || Number(qty) <= 0) err(`Quantidade inválida "${qty}" (positiva, até 8 casas).`, ln);
      if (venue.toUpperCase() !== "SIMULATED_MARKET") err(`Execução "${venue}" não permitida: somente SIMULATED_MARKET. Operações reais são bloqueadas.`, ln);
      if (price !== undefined && (!/^\d{1,18}(\.\d{1,10})?$/.test(price) || Number(price) <= 0)) err(`Preço inválido "${price}".`, ln);
      if (out.operations.length >= 500) {
        err("Limite de 500 operações por importação.", ln);
        continue;
      }
      if ((side === "BUY" || side === "SELL") && SYM_RE.test(sym.toUpperCase()) && QTY_RE.test(qty))
        out.operations.push({ side, symbol: sym.toUpperCase(), qty, venue: "SIMULATED_MARKET", price, line: ln });
      continue;
    }
    if (!m) {
      warn(`Linha ignorada (formato "CHAVE: valor" esperado): "${line.slice(0, 50)}"`, ln);
      continue;
    }
    const key = m[1];
    const val = m[2].trim();
    if (section === null) {
      if (key === "TYPE") out.type = val.toUpperCase();
      else if (key === "MODE") out.mode = val.toUpperCase();
      else if (key === "DATE") out.date = val;
      else if (key === "CURRENCY") out.currency = val.toUpperCase();
      else warn(`Campo desconhecido "${key}" ignorado.`, ln);
    } else if (section === "PROFILE") {
      if (key === "AGE") {
        if (!/^\d{1,2}$/.test(val) || Number(val) < 10 || Number(val) > 99) err(`AGE inválida "${val}" (10–99).`, ln);
        else out.profile.age = Number(val);
      } else if (key === "LEVEL") {
        if (!LEVELS.includes(val.toUpperCase())) err(`LEVEL inválido "${val}" (${LEVELS.join(", ")}).`, ln);
        else out.profile.level = val.toUpperCase();
      } else if (key === "NAME") {
        if (val.length < 1 || val.length > 60 || !/^[\p{L}\p{N} .'_-]+$/u.test(val)) err("NAME inválido (até 60 caracteres, letras/números).", ln);
        else out.profile.name = val;
      } else warn(`Campo de PROFILE desconhecido "${key}".`, ln);
    } else if (section === "PORTFOLIO") {
      if (!SYM_RE.test(key)) err(`Símbolo inválido "${key}".`, ln);
      else if (!QTY_RE.test(val)) err(`Quantidade inválida para ${key}: "${val}" (≥ 0, até 8 casas).`, ln);
      else if (seenSyms.has(key)) err(`Ativo duplicado em PORTFOLIO: ${key}.`, ln);
      else {
        seenSyms.add(key);
        out.holdings.push({ symbol: key, qty: val, line: ln });
      }
    } else if (section === "CASH") {
      if (key !== "USD" && key !== "BRL") err(`Moeda de caixa não suportada "${key}" (USD, BRL).`, ln);
      else if (!/^\d{1,18}(\.\d{1,8})?$/.test(val)) err(`Saldo inválido para ${key}: "${val}".`, ln);
      else if (seenCash.has(key)) err(`Moeda duplicada em CASH: ${key}.`, ln);
      else {
        seenCash.add(key);
        out.cash.push({ currency: key, amount: val, line: ln });
      }
    } else if (section === "BOT") {
      hasBot = true;
      const v = val.toUpperCase();
      if (key === "NAME") {
        bot.name = v;
        if (v !== "ATLAS") warn("Somente o bot ATLAS é suportado; NAME será ignorado.", ln);
      } else if (key === "STATUS") {
        if (!BOT_STATUS.includes(v)) err(`BOT STATUS inválido "${val}".`, ln);
        else bot.status = v;
      } else if (key === "STRATEGY") {
        if (!STRATS.includes(v)) err(`BOT STRATEGY inválida "${val}" (${STRATS.join(", ")}).`, ln);
        else bot.strategy = v === "TREND_FOLLOWING" ? "TREND" : v;
      } else if (key === "RISK") {
        if (!RISKS.includes(v)) err(`BOT RISK inválido "${val}".`, ln);
        else bot.risk = v;
      } else warn(`Campo de BOT desconhecido "${key}".`, ln);
    }
  }
  if (!ended) err("Marcador END_WEALTH_IMPORT ausente: arquivo possivelmente truncado (integridade).");
  if (hasBot) out.bot = bot;
  out.notes = notes.join("\n");

  if (!out.type) err("Campo TYPE ausente.");
  else if (!TYPES.includes(out.type)) err(`TYPE inválido "${out.type}" (${TYPES.join(", ")}).`);
  if (!out.mode) err("Campo MODE ausente.");
  else if (out.mode !== "SIMULATION") err(`MODE "${out.mode}" não permitido: somente SIMULATION.`);
  if (!out.date) err("Campo DATE ausente.");
  else {
    const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(out.date);
    const dt = d ? new Date(Date.UTC(+d[1], +d[2] - 1, +d[3])) : null;
    if (!d || !dt || dt.getUTCMonth() !== +d[2] - 1 || dt.getUTCDate() !== +d[3]) err(`DATE inválida "${out.date}" (AAAA-MM-DD).`);
    else if (dt.getTime() > Date.now() + 36 * 3600_000) warn(`DATE ${out.date} está no futuro; a data de importação real será usada no histórico.`);
  }
  if (!out.currency) err("Campo CURRENCY ausente.");
  else if (out.currency !== "USD" && out.currency !== "BRL") err(`CURRENCY "${out.currency}" não suportada (USD, BRL).`);
  if (out.type === "PORTFOLIO_UPDATE" && !out.holdings.length && !out.cash.length && !out.operations.length && !out.bot && !Object.keys(out.profile).length) warn("PORTFOLIO_UPDATE sem nenhum bloco aplicável.");
  if (out.type === "OPERATIONS" && !out.operations.length) err("TYPE OPERATIONS exige ao menos uma operação.");
  if (out.type === "BOT_UPDATE" && !out.bot) err("TYPE BOT_UPDATE exige bloco BOT.");
  return out;
}

function jsonToText(j: unknown): string {
  if (!j || typeof j !== "object" || Array.isArray(j)) throw new Error("raiz deve ser um objeto");
  const o = j as Record<string, unknown>;
  const s = (v: unknown) => String(v ?? "");
  const up = (k: string) => {
    for (const kk of Object.keys(o)) if (kk.toLowerCase() === k.toLowerCase()) return o[kk];
    return undefined;
  };
  const L: string[] = [s(up("version") ?? "WEALTH_IMPORT_V1")];
  L.push(`TYPE: ${s(up("type"))}`, `MODE: ${s(up("mode"))}`, `DATE: ${s(up("date"))}`, `CURRENCY: ${s(up("currency"))}`);
  const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
  const p = obj(up("profile"));
  if (p) {
    L.push("PROFILE:");
    for (const [k, v] of Object.entries(p)) L.push(`${k.toUpperCase()}: ${s(v)}`);
  }
  const pf = obj(up("portfolio"));
  if (pf) {
    L.push("PORTFOLIO:");
    for (const [k, v] of Object.entries(pf)) L.push(`${k.toUpperCase()}: ${s(v)}`);
  }
  const c = obj(up("cash"));
  if (c) {
    L.push("CASH:");
    for (const [k, v] of Object.entries(c)) L.push(`${k.toUpperCase()}: ${s(v)}`);
  }
  const b = obj(up("bot"));
  if (b) {
    L.push("BOT:");
    for (const [k, v] of Object.entries(b)) L.push(`${k.toUpperCase()}: ${s(v)}`);
  }
  const ops = up("operations");
  if (Array.isArray(ops)) {
    L.push("OPERATIONS:");
    for (const op of ops) {
      if (typeof op === "string") L.push(op);
      else {
        const x = obj(op) ?? {};
        const g = (a: string, b2: string) => x[a] ?? x[b2];
        L.push([s(g("side", "action")), s(g("asset", "symbol")), s(g("quantity", "qty")), s(x.venue ?? "SIMULATED_MARKET"), x.price != null ? s(x.price) : ""].filter((v, idx) => idx < 4 || v).join(";"));
      }
    }
  }
  const nt = up("notes");
  if (nt) L.push("NOTES:", ...s(nt).split(/\r?\n/));
  L.push("END_WEALTH_IMPORT");
  return L.join("\n");
}
