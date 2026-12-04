"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { profiles, users } from "@/db/schema";
import { endSession, hashPassword, startSession, verifyPassword } from "@/lib/auth";

export type AuthState = { error?: string } | undefined;

async function isHttps() {
  const h = await headers();
  return h.get("x-forwarded-proto") === "https";
}
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/;

export async function registerAction(_: AuthState, fd: FormData): Promise<AuthState> {
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  const password = String(fd.get("password") ?? "");
  if (!EMAIL.test(email)) return { error: "E-mail inválido." };
  if (password.length < 8 || password.length > 200) return { error: "A senha deve ter ao menos 8 caracteres." };
  const [ex] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  if (ex) return { error: "Este e-mail já possui conta." };
  const [u] = await db.insert(users).values({ email, passwordHash: await hashPassword(password) }).returning({ id: users.id });
  await db.insert(profiles).values({ userId: u.id }).onConflictDoNothing();
  await startSession(u.id, await isHttps());
  redirect("/overview");
}

export async function loginAction(_: AuthState, fd: FormData): Promise<AuthState> {
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  const password = String(fd.get("password") ?? "");
  const [u] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  // constant-ish work to avoid user enumeration by timing
  const ok = u ? await verifyPassword(password, u.passwordHash) : (await hashPassword(password), false);
  if (!u || !ok) return { error: "Credenciais inválidas." };
  await startSession(u.id, await isHttps());
  redirect("/overview");
}

export async function logoutAction() {
  await endSession();
  redirect("/login");
}
