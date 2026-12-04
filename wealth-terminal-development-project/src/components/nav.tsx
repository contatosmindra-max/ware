"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Activity, ArrowLeftRight, Bot, Briefcase, Camera, ChartCandlestick, Coins, FileUp, Landmark, LayoutDashboard, LogOut, Menu, ScrollText, Settings2, X } from "lucide-react";
import { logoutAction } from "@/app/auth/actions";

const ITEMS = [
  { href: "/overview", label: "Overview", icon: LayoutDashboard, code: "01" },
  { href: "/markets", label: "Markets", icon: ChartCandlestick, code: "02" },
  { href: "/portfolio", label: "Portfolio", icon: Briefcase, code: "03" },
  { href: "/trading", label: "Trading", icon: ArrowLeftRight, code: "04" },
  { href: "/transactions", label: "Transactions", icon: ScrollText, code: "05" },
  { href: "/bot", label: "Bot Center", icon: Bot, code: "06" },
  { href: "/analytics", label: "Analytics", icon: Activity, code: "07" },
  { href: "/income", label: "Income", icon: Coins, code: "08" },
  { href: "/import", label: "Import Center", icon: FileUp, code: "09" },
  { href: "/studio", label: "Studio Mode", icon: Camera, code: "10" },
  { href: "/settings", label: "Settings", icon: Settings2, code: "11" },
];

export function Shell({ ticker, who, children }: { ticker: ReactNode; who: string; children: ReactNode }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const studio = path.startsWith("/studio");
  const nav = (
    <nav aria-label="Navegação principal" className="flex-1 overflow-y-auto py-2">
      {ITEMS.map((i) => (
        <Link key={i.href} href={i.href} className="navlink" aria-current={path === i.href || path.startsWith(i.href + "/") ? "page" : undefined} onClick={() => setOpen(false)}>
          <i.icon size={15} strokeWidth={1.6} />
          <span className="flex-1">{i.label}</span>
          <span className="num text-[10px] text-[var(--c-dim)]">{i.code}</span>
        </Link>
      ))}
    </nav>
  );
  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-[196px] shrink-0 flex-col border-r border-[var(--c-line)] bg-[#0c0f12] md:flex">
        <div className="flex h-11 items-center gap-2 border-b border-[var(--c-line)] px-4">
          <Landmark size={15} className="text-[var(--c-up)]" />
          <span className="text-[11px] font-semibold tracking-[0.22em]">WEALTH TERMINAL</span>
        </div>
        {nav}
        <div className="border-t border-[var(--c-line)] p-3">
          <div className="truncate text-[11px] text-[var(--c-mute)]" title={who}>{who}</div>
          <form action={logoutAction}>
            <button className="mt-1 flex items-center gap-1.5 text-[11px] text-[var(--c-mute)] hover:text-[var(--c-text)]"><LogOut size={12} /> Sair</button>
          </form>
        </div>
      </aside>
      {open && (
        <div className="fixed inset-0 z-40 md:hidden" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-black/60" onClick={() => setOpen(false)} />
          <aside className="absolute left-0 top-0 flex h-full w-[240px] flex-col border-r border-[var(--c-line)] bg-[#0c0f12]">
            <div className="flex h-11 items-center justify-between border-b border-[var(--c-line)] px-4">
              <span className="text-[11px] font-semibold tracking-[0.22em]">WEALTH TERMINAL</span>
              <button onClick={() => setOpen(false)} aria-label="Fechar menu"><X size={16} /></button>
            </div>
            {nav}
            <form action={logoutAction} className="border-t border-[var(--c-line)] p-3"><button className="flex items-center gap-1.5 text-[11px] text-[var(--c-mute)]"><LogOut size={12} /> Sair ({who})</button></form>
          </aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-11 items-center gap-3 border-b border-[var(--c-line)] bg-[#0a0c0e]/95 px-3 backdrop-blur-sm">
          <button className="md:hidden" onClick={() => setOpen(true)} aria-label="Abrir menu"><Menu size={18} /></button>
          <div className="min-w-0 flex-1 overflow-hidden">{ticker}</div>
          <span className="tag tag-warn hidden shrink-0 sm:inline-flex">Simulação · fundos virtuais</span>
        </header>
        <main className={`min-w-0 flex-1 ${studio ? "p-3" : "p-3 md:p-4"}`}>{children}</main>
        <footer className="border-t border-[var(--c-line)] px-4 py-2 text-[10.5px] text-[var(--c-dim)]">
          WEALTH TERMINAL · ambiente de simulação independente. Patrimônio, lucros e operações são virtuais e não constituem comprovante, extrato ou aconselhamento financeiro. Nenhuma ordem é enviada a corretoras.
        </footer>
      </div>
    </div>
  );
}
