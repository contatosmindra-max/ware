import "server-only";
import { and, desc, eq, lt, sql } from "drizzle-orm";
import { db, pool } from "@/db";
import { automationJobs, botConfigs, orders, portfolios, positions, simulationSnapshots } from "@/db/schema";
import { runBotCycle } from "@/lib/bot";
import { loadState, recordSnapshot } from "@/lib/ledger";
import { ensureCoreAssets, getFx, getQuotes, pruneTicks, type Quote } from "@/lib/market";
import { matchOrders } from "@/lib/trading";

const LOCK_ID = 727001;
const SLOT_MS = 5 * 60_000;

export type TickResult = { orderFills: number; bot: Record<string, unknown> | null; snapshot: boolean; downtime?: string };

export async function runUserTick(userId: string, o: { trigger: "SCHEDULED" | "MANUAL"; quotes?: Record<string, Quote> }): Promise<TickResult> {
  const res: TickResult = { orderFills: 0, bot: null, snapshot: false };
  const fills = await matchOrders(userId, o.quotes);
  res.orderFills = fills.length;
  const [cfg] = await db.select().from(botConfigs).where(eq(botConfigs.userId, userId)).limit(1);
  const now = Date.now();
  if (cfg && (cfg.enabled || o.trigger === "MANUAL")) {
    const due = o.trigger === "MANUAL" || !cfg.nextRunAt || cfg.nextRunAt.getTime() <= now;
    if (due) {
      const iv = cfg.intervalMinutes * 60_000;
      if (o.trigger === "SCHEDULED" && cfg.lastRunAt && now - cfg.lastRunAt.getTime() > 2 * iv) {
        const missed = Math.floor((now - cfg.lastRunAt.getTime()) / iv) - 1;
        res.downtime = `Retomada após indisponibilidade: ${missed} ciclo(s) não executado(s). Um ciclo foi processado com dados atuais; ciclos perdidos não foram inventados.`;
      }
      const slot = o.trigger === "MANUAL" ? `m${Math.floor(now / 60_000)}` : `s${Math.floor(now / iv)}`;
      res.bot = await runBotCycle(userId, { slot, trigger: o.trigger });
    }
  }
  const [last] = await db.select({ ts: simulationSnapshots.ts }).from(simulationSnapshots).where(eq(simulationSnapshots.userId, userId)).orderBy(desc(simulationSnapshots.ts)).limit(1);
  const needSnap = fills.length > 0 || (res.bot && (res.bot as { trades?: number }).trades) || !last || now - last.ts.getTime() > 15 * 60_000;
  if (needSnap) {
    const st = await loadState(userId, { quotes: o.quotes });
    // do not record AUTO points when nothing could be priced
    if (st.fullyPriced || st.positions.length === 0) {
      await recordSnapshot(userId, "AUTO", st);
      res.snapshot = true;
    }
  }
  return res;
}

export async function runScheduler() {
  const client = await pool.connect();
  const summary = { users: 0, ran: 0, failed: 0, skipped: 0, locked: false };
  try {
    const { rows } = await client.query("select pg_try_advisory_lock($1) as ok", [LOCK_ID]);
    if (!rows[0].ok) return { ...summary, locked: true };
    await ensureCoreAssets();
    await db
      .update(automationJobs)
      .set({ status: "FAILED", error: "Execução interrompida (processo reiniciado ou indisponível); recuperada pelo scheduler.", finishedAt: new Date() })
      .where(and(eq(automationJobs.status, "RUNNING"), lt(automationJobs.startedAt, new Date(Date.now() - 10 * 60_000))));

    const users = await db.selectDistinct({ id: portfolios.userId }).from(portfolios);
    summary.users = users.length;
    if (!users.length) return summary;

    const [heldRows, orderRows, botRows] = await Promise.all([
      db.selectDistinct({ a: positions.assetId }).from(positions).where(sql`${positions.quantity} > 0`),
      db.selectDistinct({ a: orders.assetId }).from(orders).where(eq(orders.status, "OPEN")),
      db.select({ assets: botConfigs.assets, enabled: botConfigs.enabled }).from(botConfigs),
    ]);
    const ids = new Set<string>([...heldRows.map((r) => r.a), ...orderRows.map((r) => r.a)]);
    botRows.filter((b) => b.enabled).forEach((b) => b.assets.forEach((a) => ids.add(a)));
    const quotes = ids.size ? await getQuotes([...ids]) : {};
    await getFx();

    const slot = Math.floor(Date.now() / SLOT_MS);
    for (const u of users) {
      const [job] = await db
        .insert(automationJobs)
        .values({ userId: u.id, kind: "USER_TICK", slotKey: `${u.id}:${slot}`, scheduledFor: new Date(slot * SLOT_MS) })
        .onConflictDoNothing()
        .returning({ id: automationJobs.id });
      if (!job) {
        summary.skipped++;
        continue;
      }
      try {
        const r = await runUserTick(u.id, { trigger: "SCHEDULED", quotes });
        await db.update(automationJobs).set({ status: "SUCCESS", finishedAt: new Date(), result: r as unknown as Record<string, unknown> }).where(eq(automationJobs.id, job.id));
        summary.ran++;
      } catch (e) {
        summary.failed++;
        await db.update(automationJobs).set({ status: "FAILED", finishedAt: new Date(), error: (e as Error).message.slice(0, 500) }).where(eq(automationJobs.id, job.id));
      }
    }
    const hour = Math.floor(Date.now() / 3600_000);
    const [m] = await db.insert(automationJobs).values({ kind: "MAINTENANCE", slotKey: `maint:${hour}` }).onConflictDoNothing().returning({ id: automationJobs.id });
    if (m) {
      try {
        await pruneTicks();
        await db.update(automationJobs).set({ status: "SUCCESS", finishedAt: new Date(), result: { pruned: "ticks > 7d" } }).where(eq(automationJobs.id, m.id));
      } catch (e) {
        await db.update(automationJobs).set({ status: "FAILED", finishedAt: new Date(), error: (e as Error).message }).where(eq(automationJobs.id, m.id));
      }
    }
    return summary;
  } finally {
    await client.query("select pg_advisory_unlock($1)", [LOCK_ID]).catch(() => undefined);
    client.release();
  }
}

export function startScheduler() {
  const g = globalThis as { __wtSched?: NodeJS.Timeout };
  if (g.__wtSched) return;
  let busy = false;
  const loop = async () => {
    if (busy) return;
    busy = true;
    try {
      await runScheduler();
    } catch (e) {
      console.error("[scheduler]", (e as Error).message);
    } finally {
      busy = false;
    }
  };
  g.__wtSched = setInterval(loop, 60_000);
  g.__wtSched.unref?.();
  setTimeout(loop, 10_000).unref?.();
  console.log("[scheduler] WEALTH TERMINAL server scheduler started (60s loop)");
}
