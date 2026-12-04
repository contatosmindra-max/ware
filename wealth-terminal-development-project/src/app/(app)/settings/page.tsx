import { asc, desc, eq, and, inArray } from "drizzle-orm";
import { db } from "@/db";
import { assets, automationJobs, botConfigs, botLogs, transactions } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { getFmt, getProfile, loadSnapshots, loadState } from "@/lib/ledger";
import { ProfileForm } from "@/components/profile-form";
import { PageHead, Panel } from "@/components/ui";
import { fmtDate, fmtDateTime } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function Settings() {
  const user = await requireUser();
  const [profile, state, f, snaps, [cfg], [firstLog], trades, jobs, as] = await Promise.all([
    getProfile(user.id),
    loadState(user.id),
    getFmt(user.id),
    loadSnapshots(user.id),
    db.select().from(botConfigs).where(eq(botConfigs.userId, user.id)).limit(1),
    db.select().from(botLogs).where(eq(botLogs.userId, user.id)).orderBy(asc(botLogs.createdAt)).limit(1),
    db.select().from(transactions).where(and(eq(transactions.userId, user.id), inArray(transactions.type, ["BUY", "SELL"]))).orderBy(asc(transactions.createdAt)).limit(500),
    db.select().from(automationJobs).where(eq(automationJobs.userId, user.id)).orderBy(desc(automationJobs.startedAt)).limit(5),
    db.select().from(assets),
  ]);
  const sym = new Map(as.map((a) => [a.id, a.symbol]));
  const ev: { at: Date | string; title: string; text: string }[] = [];
  ev.push({ at: profile.simStart, title: "Início", text: `Simulação iniciada com capital virtual de ${f.money(Number(profile.initialCapital))}.` });
  if (trades[0]) ev.push({ at: trades[0].createdAt, title: "Primeira operação", text: `${trades[0].type} ${Number(trades[0].quantity)} ${sym.get(trades[0].assetId ?? "") ?? ""} (${trades[0].source}).` });
  if (firstLog || cfg) ev.push({ at: firstLog?.createdAt ?? cfg!.updatedAt, title: "Primeira estratégia", text: `ATLAS configurado com ${cfg?.strategy ?? firstLog?.strategy}.` });
  const seen = new Set<string>();
  for (const t of trades) if (t.type === "BUY" && t.assetId && !seen.has(t.assetId)) { seen.add(t.assetId); if (seen.size > 1) ev.push({ at: t.createdAt, title: "Novo ativo", text: `${sym.get(t.assetId)} entrou na carteira.` }); }
  const peak = snaps.filter((s) => s.fullyPriced).sort((a, b) => b.equity - a.equity)[0];
  if (peak) ev.push({ at: new Date(peak.ts), title: "Crescimento da carteira", text: `Maior patrimônio registrado: ${f.money(peak.equity)}.` });
  ev.push({ at: new Date(), title: "Evolução do patrimônio", text: `Hoje: ${f.money(state.equity)} (lucro ${f.money(state.profit, { sign: true })} sobre aportes).` });
  ev.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
  return (
    <>
      <PageHead code="11" title="Settings · Investor Profile" sub="Dados narrativos e parâmetros da simulação. Tudo é fictício e editável." />
      <div className="grid gap-3 xl:grid-cols-[1fr_380px]">
        <ProfileForm p={{ displayName: profile.displayName, age: profile.narrativeAge, country: profile.country, currency: profile.currency, simStart: profile.simStart, goal: profile.goal, risk: profile.riskProfile, experience: profile.experience, strategy: profile.strategy, narrative: profile.narrative }} initialCapital={f.money(Number(profile.initialCapital))} />
        <Panel title="Linha do tempo da trajetória">
          <ol className="relative m-0 list-none border-l border-[var(--c-line2)] p-0 pl-4">
            {ev.map((e, i) => (
              <li key={i} className="relative pb-4 last:pb-0">
                <span className="absolute -left-[21px] top-1.5 h-2 w-2 bg-[var(--c-up)]" />
                <div className="num text-[10.5px] text-[var(--c-dim)]">{fmtDate(e.at)}</div>
                <div className="text-[12.5px] font-medium">{e.title}</div>
                <div className="text-[12px] text-[var(--c-mute)]">{e.text}</div>
              </li>
            ))}
          </ol>
          {profile.narrative && <p className="m-0 mt-4 border-t border-[var(--c-line)] pt-3 text-[12px] italic text-[var(--c-mute)]">“{profile.narrative}”</p>}
        </Panel>
      </div>
      <div className="mt-3 grid gap-3 lg:grid-cols-3">
        <Panel title="Dados e fontes" flush>
          <table className="tbl"><tbody>
            <tr><td>Cotações</td><td className="r">CoinGecko API</td></tr>
            <tr><td>Candles / volume</td><td className="r">Binance market data (público) → fallback CoinGecko</td></tr>
            <tr><td>USD/BRL</td><td className="r num">{state.fx.rate ? `${state.fx.rate.toFixed(4)} · ${fmtDateTime(state.fx.asOf)}` : "indisponível"}</td></tr>
            <tr><td>Chave opcional</td><td className="r num">COINGECKO_API_KEY</td></tr>
          </tbody></table>
        </Panel>
        <Panel title="Automação no servidor" flush>
          <table className="tbl"><tbody>
            {jobs.length === 0 ? <tr><td className="text-[var(--c-mute)]">Nenhum job executado ainda.</td></tr> : jobs.map((j) => <tr key={j.id}><td className="num text-[var(--c-mute)]">{fmtDateTime(j.startedAt)}</td><td className="r"><span className={`tag ${j.status === "SUCCESS" ? "tag-up" : j.status === "FAILED" ? "tag-down" : ""}`}>{j.status}</span></td></tr>)}
          </tbody></table>
          <p className="m-0 border-t border-[var(--c-line)] p-3 text-[11px] text-[var(--c-mute)]">Loop interno a cada 60 s + endpoint <span className="num">GET /api/cron/tick</span> (Authorization: Bearer CRON_SECRET) para Vercel Cron / agendadores externos.</p>
        </Panel>
        <Panel title="Segurança e isolamento">
          <ul className="m-0 space-y-1.5 pl-4 text-[12px] text-[var(--c-mute)]">
            <li>Todas as consultas filtram por <span className="num">user_id</span> da sessão (cookie httpOnly assinado).</li>
            <li>Livro de transações append-only por trigger no PostgreSQL.</li>
            <li>Valores com precisão decimal (decimal.js / numeric) e transações atômicas com locks de linha.</li>
            <li>Nenhuma integração com corretoras: operações reais são impossíveis.</li>
          </ul>
        </Panel>
      </div>
    </>
  );
}
