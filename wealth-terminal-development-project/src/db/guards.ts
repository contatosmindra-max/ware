import { sql } from "drizzle-orm";
import { db } from "@/db";

/**
 * Database-level guards that Drizzle's schema push cannot express.
 * Idempotent; executed at server start (instrumentation.ts).
 * - transactions are append-only (history cannot be altered or deleted).
 */
export async function ensureGuards() {
  await db.execute(sql`
    create or replace function wt_block_tx_mutation() returns trigger as $$
    begin
      raise exception 'WEALTH TERMINAL: transactions ledger is append-only';
    end;
    $$ language plpgsql;
  `);
  await db.execute(sql`drop trigger if exists wt_tx_immutable on transactions;`);
  await db.execute(sql`
    create trigger wt_tx_immutable before update or delete on transactions
    for each row execute function wt_block_tx_mutation();
  `);
}
