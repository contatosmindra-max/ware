import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const qty = (n: string) => numeric(n, { precision: 38, scale: 12 });
const px = (n: string) => numeric(n, { precision: 38, scale: 10 });
const usd = (n: string) => numeric(n, { precision: 38, scale: 8 });
const tstz = (n: string) => timestamp(n, { withTimezone: true });

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  createdAt: tstz("created_at").notNull().defaultNow(),
});

export const profiles = pgTable("profiles", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  displayName: text("display_name").notNull().default("Young Investor"),
  narrativeAge: integer("narrative_age").notNull().default(17),
  country: text("country").notNull().default("BR"),
  currency: text("currency").notNull().default("USD"),
  simStart: date("sim_start").notNull().defaultNow(),
  initialCapital: usd("initial_capital").notNull().default("0"),
  goal: text("goal").notNull().default(""),
  riskProfile: text("risk_profile").notNull().default("MEDIUM"),
  experience: text("experience").notNull().default("BEGINNER"),
  strategy: text("strategy").notNull().default("MOMENTUM"),
  narrative: text("narrative").notNull().default(""),
  onboarded: boolean("onboarded").notNull().default(false),
  updatedAt: tstz("updated_at").notNull().defaultNow(),
});

export const portfolios = pgTable(
  "portfolios",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    kind: text("kind").notNull().default("CUSTOM"),
    description: text("description").notNull().default(""),
    targetPct: numeric("target_pct", { precision: 9, scale: 4 }).notNull().default("0"),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("portfolios_user_name").on(t.userId, t.name), check("target_pct_range", sql`${t.targetPct} >= 0 AND ${t.targetPct} <= 100`)],
);

export const assets = pgTable("assets", {
  id: text("id").primaryKey(), // CoinGecko id
  symbol: text("symbol").notNull(),
  name: text("name").notNull(),
  category: text("category").notNull().default("OTHER"), // BITCOIN | ALTCOIN | STABLECOIN | OTHER
  binanceSymbol: text("binance_symbol"),
  rank: integer("rank"),
  image: text("image"),
  createdAt: tstz("created_at").notNull().defaultNow(),
});

export const positions = pgTable(
  "positions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    portfolioId: uuid("portfolio_id").notNull().references(() => portfolios.id, { onDelete: "cascade" }),
    assetId: text("asset_id").notNull().references(() => assets.id),
    quantity: qty("quantity").notNull().default("0"),
    avgCost: px("avg_cost").notNull().default("0"),
    realizedPnl: usd("realized_pnl").notNull().default("0"),
    updatedAt: tstz("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("positions_pf_asset").on(t.portfolioId, t.assetId),
    index("positions_user").on(t.userId),
    check("positions_qty_nonneg", sql`${t.quantity} >= 0`),
  ],
);

export const cashBalances = pgTable(
  "cash_balances",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    portfolioId: uuid("portfolio_id").notNull().references(() => portfolios.id, { onDelete: "cascade" }),
    currency: text("currency").notNull().default("USD"),
    amount: usd("amount").notNull().default("0"),
    updatedAt: tstz("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("cash_pf_cur").on(t.portfolioId, t.currency),
    index("cash_user").on(t.userId),
    check("cash_nonneg", sql`${t.amount} >= 0`),
  ],
);

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    portfolioId: uuid("portfolio_id").notNull().references(() => portfolios.id, { onDelete: "cascade" }),
    assetId: text("asset_id").notNull().references(() => assets.id),
    side: text("side").notNull(), // BUY | SELL
    type: text("type").notNull(), // MARKET | LIMIT | STOP_LOSS | TAKE_PROFIT
    quantity: qty("quantity").notNull(),
    price: px("price"),
    status: text("status").notNull().default("OPEN"), // OPEN | FILLED | CANCELED | REJECTED
    filledPrice: px("filled_price"),
    fee: usd("fee"),
    rejectReason: text("reject_reason"),
    source: text("source").notNull().default("MANUAL"),
    clientKey: text("client_key"),
    createdAt: tstz("created_at").notNull().defaultNow(),
    executedAt: tstz("executed_at"),
  },
  (t) => [
    index("orders_user_status").on(t.userId, t.status),
    uniqueIndex("orders_client_key").on(t.userId, t.clientKey),
    check("orders_qty_pos", sql`${t.quantity} > 0`),
  ],
);

export const transactions = pgTable(
  "transactions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    portfolioId: uuid("portfolio_id").notNull().references(() => portfolios.id, { onDelete: "cascade" }),
    assetId: text("asset_id").references(() => assets.id),
    // BUY | SELL | DEPOSIT | WITHDRAW | ADJUST | REWARD | STAKING | TRANSFER_IN | TRANSFER_OUT
    type: text("type").notNull(),
    quantity: qty("quantity").notNull().default("0"),
    price: px("price"),
    gross: usd("gross").notNull().default("0"), // USD value
    fee: usd("fee").notNull().default("0"),
    currency: text("currency").notNull().default("USD"),
    flowUsd: usd("flow_usd").notNull().default("0"), // external capital flow (+in / -out)
    realizedPnl: usd("realized_pnl").notNull().default("0"),
    source: text("source").notNull().default("MANUAL"), // MANUAL | ORDER | ATLAS | IMPORT | SYSTEM
    priceSource: text("price_source"),
    priceAt: tstz("price_at"),
    orderId: uuid("order_id"),
    dedupeKey: text("dedupe_key").notNull(),
    note: text("note").notNull().default(""),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("tx_dedupe").on(t.userId, t.dedupeKey),
    index("tx_user_created").on(t.userId, t.createdAt),
    index("tx_portfolio").on(t.portfolioId),
  ],
);

export const botConfigs = pgTable("bot_configs", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  portfolioId: uuid("portfolio_id").references(() => portfolios.id, { onDelete: "set null" }),
  enabled: boolean("enabled").notNull().default(false),
  assets: jsonb("assets").$type<string[]>().notNull().default(["bitcoin", "ethereum", "solana"]),
  capital: usd("capital").notNull().default("10000"),
  maxPerTrade: usd("max_per_trade").notNull().default("1000"),
  risk: text("risk").notNull().default("MEDIUM"),
  stopLossPct: numeric("stop_loss_pct", { precision: 7, scale: 2 }).notNull().default("8"),
  takeProfitPct: numeric("take_profit_pct", { precision: 7, scale: 2 }).notNull().default("15"),
  strategy: text("strategy").notNull().default("MOMENTUM"),
  intervalMinutes: integer("interval_minutes").notNull().default(60),
  lastRunAt: tstz("last_run_at"),
  nextRunAt: tstz("next_run_at"),
  updatedAt: tstz("updated_at").notNull().defaultNow(),
});

export const botLogs = pgTable(
  "bot_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    cycleKey: text("cycle_key").notNull(),
    assetId: text("asset_id"),
    asset: text("asset").notNull(),
    action: text("action").notNull(), // BUY | SELL | HOLD
    strategy: text("strategy").notNull(),
    reason: text("reason").notNull(),
    risk: text("risk").notNull().default("MEDIUM"),
    execution: text("execution").notNull().default("NONE"), // SIMULATED | NONE
    status: text("status").notNull().default("COMPLETED"), // COMPLETED | SKIPPED | FAILED
    price: px("price"),
    quantity: qty("quantity"),
    indicators: jsonb("indicators").$type<Record<string, number | string | null>>(),
    trigger: text("trigger").notNull().default("SCHEDULED"), // SCHEDULED | MANUAL
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("bot_logs_cycle").on(t.userId, t.cycleKey), index("bot_logs_user_created").on(t.userId, t.createdAt)],
);

export const priceHistory = pgTable(
  "price_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    assetId: text("asset_id").notNull(),
    interval: text("interval").notNull(), // tick | 1h | 4h | 1d | fx
    ts: tstz("ts").notNull(),
    open: px("open"),
    high: px("high"),
    low: px("low"),
    close: px("close").notNull(),
    volume: numeric("volume", { precision: 38, scale: 4 }),
    marketCap: numeric("market_cap", { precision: 38, scale: 2 }),
    change24h: numeric("change_24h", { precision: 12, scale: 4 }),
    source: text("source").notNull(),
    fetchedAt: tstz("fetched_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("price_unique").on(t.assetId, t.interval, t.ts), index("price_lookup").on(t.assetId, t.interval, t.ts)],
);

export const simulationSnapshots = pgTable(
  "simulation_snapshots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    ts: tstz("ts").notNull().defaultNow(),
    equity: usd("equity").notNull(),
    cash: usd("cash").notNull(),
    positionsValue: usd("positions_value").notNull(),
    costBasis: usd("cost_basis").notNull(),
    realizedPnl: usd("realized_pnl").notNull(),
    netDeposits: usd("net_deposits").notNull(),
    kind: text("kind").notNull().default("AUTO"), // AUTO | EVENT
    fullyPriced: boolean("fully_priced").notNull().default(true),
  },
  (t) => [index("snap_user_ts").on(t.userId, t.ts)],
);

export const imports = pgTable(
  "imports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    filename: text("filename").notNull().default("pasted.txt"),
    format: text("format").notNull().default("TXT"),
    contentHash: text("content_hash").notNull(),
    raw: text("raw").notNull(),
    status: text("status").notNull(), // APPLIED | FAILED
    portfolioId: uuid("portfolio_id").references(() => portfolios.id, { onDelete: "set null" }),
    summary: jsonb("summary").$type<Record<string, unknown>>(),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("imports_applied_hash").on(t.userId, t.contentHash).where(sql`${t.status} = 'APPLIED'`)],
);

export const importLogs = pgTable("import_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  importId: uuid("import_id").references(() => imports.id, { onDelete: "cascade" }),
  level: text("level").notNull().default("INFO"),
  message: text("message").notNull(),
  createdAt: tstz("created_at").notNull().defaultNow(),
});

export const incomeRecords = pgTable(
  "income_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    portfolioId: uuid("portfolio_id").references(() => portfolios.id, { onDelete: "cascade" }),
    assetId: text("asset_id"),
    category: text("category").notNull(), // REALIZED | REWARD | STAKING | DIVIDEND | FEE
    amount: usd("amount").notNull(), // USD, signed
    quantity: qty("quantity"),
    note: text("note").notNull().default(""),
    dedupeKey: text("dedupe_key").notNull(),
    ts: tstz("ts").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("income_dedupe").on(t.userId, t.dedupeKey), index("income_user_ts").on(t.userId, t.ts)],
);

export const settings = pgTable(
  "settings",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    value: jsonb("value").$type<unknown>().notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.key] })],
);

export const automationJobs = pgTable(
  "automation_jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(), // USER_TICK | MAINTENANCE
    slotKey: text("slot_key").notNull(),
    status: text("status").notNull().default("RUNNING"), // RUNNING | SUCCESS | FAILED | SKIPPED
    attempts: integer("attempts").notNull().default(1),
    scheduledFor: tstz("scheduled_for").notNull().defaultNow(),
    startedAt: tstz("started_at").notNull().defaultNow(),
    finishedAt: tstz("finished_at"),
    error: text("error"),
    result: jsonb("result").$type<Record<string, unknown>>(),
  },
  (t) => [uniqueIndex("jobs_slot").on(t.kind, t.slotKey), index("jobs_user_started").on(t.userId, t.startedAt)],
);
