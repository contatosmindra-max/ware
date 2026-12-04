import { requireUser } from "@/lib/auth";
import { getQuotes, listAssets } from "@/lib/market";
import { MarketsView, type MarketRow } from "@/components/markets-view";
import { PageHead } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function Markets({ searchParams }: { searchParams: Promise<{ a?: string }> }) {
  await requireUser();
  const sp = await searchParams;
  const list = (await listAssets()).sort((a, b) => (a.rank ?? 9999) - (b.rank ?? 9999));
  const quotes = await getQuotes(list.map((a) => a.id));
  const rows: MarketRow[] = list.map((a) => {
    const q = quotes[a.id];
    return { id: a.id, symbol: a.symbol, name: a.name, category: a.category, price: q.price, change24h: q.change24h, volume: q.volume24h, marketCap: q.marketCap, source: q.source, asOf: q.asOf ? q.asOf.toISOString() : null, status: q.status };
  });
  return (
    <>
      <PageHead code="02" title="Markets" sub="Cotações de CoinGecko; candles e volume de dados públicos da Binance (com fallback CoinGecko). Cada dado informa fonte, horário e estado: tempo real, atrasado, histórico ou indisponível." />
      <MarketsView rows={rows} initial={sp.a && rows.some((r) => r.id === sp.a) ? sp.a : rows[0]?.id} />
    </>
  );
}
