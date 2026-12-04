import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { botConfigs, botLogs, transactions } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { getProfile, loadState } from "@/lib/ledger";
import { listAssets } from "@/lib/market";
import { computeAnalytics } from "@/lib/analytics";
import { Studio, type StudioData } from "@/components/studio";
import { PageHead } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function StudioPage() {
  const user = await requireUser();
  const [state, profile, list, [cfg], logs, txs] = await Promise.all([
    loadState(user.id),
    getProfile(user.id),
    listAssets(),
    db.select().from(botConfigs).where(eq(botConfigs.userId, user.id)).limit(1),
    db.select().from(botLogs).where(eq(botLogs.userId, user.id)).orderBy(desc(botLogs.createdAt)).limit(6),
    db.select().from(transactions).where(eq(transactions.userId, user.id)).orderBy(desc(transactions.createdAt)).limit(12),
  ]);
  const an = await computeAnalytics(user.id, state);
  const sym = new Map(list.map((a) => [a.id, a.symbol]));
  const data: StudioData = {
    name: profile.displayName,
    age: profile.narrativeAge,
    generatedAt: new Date().toISOString(),
    equity: state.equity,
    profit: state.profit,
    roi: an.roi,
    realized: state.realized,
    unrealized: state.unrealized,
    cash: state.cashTotal,
    positions: state.positions.sort((a, b) => b.value - a.value).slice(0, 8).map((p) => ({ symbol: p.symbol, value: p.value, weight: p.weight, pnlPct: p.unrealizedPct })),
    txs: txs.map((t) => ({ at: t.createdAt.toISOString(), type: t.type, symbol: t.assetId ? sym.get(t.assetId) ?? "" : t.currency, qty: Number(t.quantity), price: t.price ? Number(t.price) : null, gross: Number(t.gross) })),
    atlas: { enabled: !!cfg?.enabled, strategy: cfg?.strategy ?? "—", risk: cfg?.risk ?? "—", decisions: an.atlas.logs.total, closed: an.atlas.closed, realized: an.atlas.realized, winRate: an.atlas.winRate, logs: logs.map((l) => ({ asset: l.asset, action: l.action, reason: l.reason, status: l.status, at: l.createdAt.toISOString() })) },
    assets: list.map((a) => ({ id: a.id, symbol: a.symbol, name: a.name })),
  };
  return (
    <>
      <PageHead code="10" title="Studio Mode" sub="Composição de capturas da própria simulação. Toda imagem carrega a marca SIMULAÇÃO e não reproduz extratos, comprovantes ou interfaces de terceiros." />
      <Studio data={data} />
    </>
  );
}
