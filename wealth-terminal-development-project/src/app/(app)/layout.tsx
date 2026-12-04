import type { ReactNode } from "react";
import { requireUser } from "@/lib/auth";
import { getProfile } from "@/lib/ledger";
import { getFx, getQuotes, ensureCoreAssets } from "@/lib/market";
import { CORE_ASSETS } from "@/lib/constants";
import { FmtProvider } from "@/components/fmt-context";
import { ToastProvider } from "@/components/toast";
import { Shell } from "@/components/nav";
import { Onboarding } from "@/components/onboarding";
import { StatusTag } from "@/components/ui";
import { fmtPct, tone } from "@/lib/format";

export const dynamic = "force-dynamic";

async function Ticker() {
  const q = await getQuotes(CORE_ASSETS.slice(0, 10).map((a) => a.id));
  const list = CORE_ASSETS.slice(0, 10).map((a) => ({ a, q: q[a.id] }));
  const status = list.some((x) => x.q.status === "LIVE") ? "LIVE" : list.some((x) => x.q.status === "DELAYED") ? "DELAYED" : list.some((x) => x.q.status === "HISTORICAL") ? "HISTORICAL" : "UNAVAILABLE";
  const asOf = list.map((x) => x.q.asOf).filter(Boolean).sort((a, b) => b!.getTime() - a!.getTime())[0] ?? null;
  return (
    <div className="flex items-center gap-4 overflow-x-auto whitespace-nowrap text-[11px]" aria-label="Cotações">
      <StatusTag status={status} source="CoinGecko" asOf={asOf} />
      {list.map(({ a, q: x }) => (
        <span key={a.id} className="num flex items-center gap-1.5">
          <span className="text-[var(--c-mute)]">{a.symbol}</span>
          <span>{x.price != null ? x.price.toLocaleString("en-US", { maximumFractionDigits: x.price < 1 ? 4 : 2 }) : "—"}</span>
          <span className={tone(x.change24h)}>{fmtPct(x.change24h)}</span>
        </span>
      ))}
    </div>
  );
}

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  await ensureCoreAssets();
  const [profile, fx] = await Promise.all([getProfile(user.id), getFx()]);
  const cur = profile.currency === "BRL" ? "BRL" : "USD";
  return (
    <FmtProvider cur={cur} fx={fx.rate}>
      <ToastProvider>
        {profile.onboarded ? (
          <Shell ticker={<Ticker />} who={user.email}>
            {children}
          </Shell>
        ) : (
          <Onboarding email={user.email} />
        )}
      </ToastProvider>
    </FmtProvider>
  );
}
