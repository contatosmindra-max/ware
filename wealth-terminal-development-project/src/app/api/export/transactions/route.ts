import { and, desc, eq, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { assets, portfolios, transactions } from "@/db/schema";
import { userIdOrNull } from "@/lib/auth";

export const dynamic = "force-dynamic";

const esc = (v: unknown) => {
  let s = String(v ?? "");
  if (/^[=+\-@]/.test(s)) s = "'" + s; // CSV-injection guard
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export async function GET(req: Request) {
  const uid = await userIdOrNull();
  if (!uid) return new Response("unauthorized", { status: 401 });
  const u = new URL(req.url).searchParams;
  const where: SQL[] = [eq(transactions.userId, uid)];
  for (const [k, col] of [["type", transactions.type], ["pf", transactions.portfolioId], ["asset", transactions.assetId], ["source", transactions.source]] as const) {
    const v = u.get(k);
    if (v) where.push(eq(col, v));
  }
  const [rows, as, pfs] = await Promise.all([
    db.select().from(transactions).where(and(...where)).orderBy(desc(transactions.createdAt)).limit(5000),
    db.select().from(assets),
    db.select().from(portfolios).where(eq(portfolios.userId, uid)),
  ]);
  const sym = new Map(as.map((a) => [a.id, a.symbol]));
  const pn = new Map(pfs.map((p) => [p.id, p.name]));
  const head = "created_at_utc,type,portfolio,asset,quantity,price_usd,gross_usd,fee_usd,realized_pnl_usd,source,price_source,price_at,note";
  const lines = rows.map((t) => [t.createdAt.toISOString(), t.type, pn.get(t.portfolioId), t.assetId ? sym.get(t.assetId) : "", t.quantity, t.price, t.gross, t.fee, t.realizedPnl, t.source, t.priceSource, t.priceAt?.toISOString(), t.note].map(esc).join(","));
  return new Response([head, ...lines, "# SIMULATED DATA - virtual funds"].join("\n"), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="wealth-terminal-transactions.csv"' } });
}
