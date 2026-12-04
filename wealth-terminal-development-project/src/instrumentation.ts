export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  try {
    const { ensureGuards } = await import("@/db/guards");
    await ensureGuards();
  } catch (e) {
    console.warn("[guards] could not install DB guards:", (e as Error).message);
  }
  const { startScheduler } = await import("@/lib/scheduler");
  startScheduler();
}
