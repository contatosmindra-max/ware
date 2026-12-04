# WEALTH TERMINAL

Plataforma independente de **simulação** de investimentos em criptomoedas (fundos 100% virtuais).
Next.js (App Router) · PostgreSQL · Drizzle ORM · Tailwind · Lucide · TradingView Lightweight Charts.

> Adaptação de arquitetura: o ambiente de execução é Next.js + PostgreSQL local. Em vez de Supabase Auth/RLS, a autenticação é própria
> (scrypt + cookie httpOnly assinado) e **todas** as consultas são filtradas pelo `user_id` da sessão. O scheduler roda no servidor.

## Variáveis de ambiente (`.env.example`)
| Variável | Uso |
|---|---|
| `DATABASE_URL` | PostgreSQL |
| `SESSION_SECRET` | assinatura da sessão (defina em produção) |
| `CRON_SECRET` | habilita `GET /api/cron/tick` (`Authorization: Bearer …`) |
| `COINGECKO_API_KEY` | opcional (demo key) para reduzir rate-limit |

## Comandos
`npm run build && npm start` · `npx drizzle-kit push` (aplica o schema). Triggers de segurança (livro append-only) são instalados em `instrumentation.ts`.

## Automação offline
`src/lib/scheduler.ts`: loop de 60 s no servidor (lock consultivo do Postgres, jobs únicos por janela de 5 min em `automation_jobs`,
recuperação de jobs interrompidos, ciclos do ATLAS com chave única por ativo/ciclo). Em hospedagem serverless use `vercel.json`
(Vercel Cron → `/api/cron/tick`).

## Módulos
`src/lib`: `trading` (motor de ordens, decimal.js) · `bot`/`strategies` (ATLAS e backtest) · `import-parser`/`importer` (WEALTH_IMPORT_V1) ·
`market` (CoinGecko/Binance, proveniência e status) · `ledger`/`analytics` (valuation, snapshots, métricas) · `scheduler`.
