"use client";
export default function Err({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="panel max-w-xl p-5">
      <div className="eyebrow text-[var(--c-down)]">Erro de carregamento</div>
      <p className="mt-2 text-[12.5px]">Não foi possível montar esta tela. Os dados persistidos não foram alterados.</p>
      <p className="num mt-1 text-[11px] text-[var(--c-dim)]">{error.digest ?? error.message.slice(0, 120)}</p>
      <button className="btn mt-3" onClick={reset}>Tentar novamente</button>
    </div>
  );
}
