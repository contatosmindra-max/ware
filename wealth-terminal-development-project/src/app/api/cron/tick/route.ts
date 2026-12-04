import { runScheduler } from "@/lib/scheduler";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// External trigger for serverless hosting (Vercel Cron, GitHub Actions, uptime pingers).
// Requires CRON_SECRET: `Authorization: Bearer <CRON_SECRET>`.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return Response.json({ ok: false, error: "CRON_SECRET not configured" }, { status: 503 });
  if (req.headers.get("authorization") !== `Bearer ${secret}`) return Response.json({ ok: false }, { status: 401 });
  try {
    return Response.json({ ok: true, summary: await runScheduler() });
  } catch (e) {
    return Response.json({ ok: false, error: (e as Error).message }, { status: 500 });
  }
}
