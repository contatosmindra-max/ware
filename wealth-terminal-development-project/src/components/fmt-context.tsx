"use client";
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { makeFmt, type Cur, type Fmt } from "@/lib/format";

const Ctx = createContext<Fmt>(makeFmt("USD", 1));
export function FmtProvider({ cur, fx, children }: { cur: Cur; fx: number | null; children: ReactNode }) {
  const v = useMemo(() => makeFmt(cur, fx), [cur, fx]);
  return <Ctx.Provider value={v}>{children}</Ctx.Provider>;
}
export const useFmt = () => useContext(Ctx);
