"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Check, Copy, Download, FileUp, ShieldCheck } from "lucide-react";
import { commitImportAction, previewImportAction } from "@/app/actions";
import { useToast } from "@/components/toast";
import { Empty, Panel } from "@/components/ui";
import { buildPrompt, buildSample, type PromptCtx } from "@/lib/import-prompt";
import { fmtDateTime } from "@/lib/format";
import type { Plan } from "@/lib/importer";

type Hist = { id: string; filename: string; format: string; status: string; createdAt: string; summary: Record<string, unknown>; hash: string; logs: { level: string; message: string }[] };

export function ImportCenter({ portfolios, defaultPortfolio, ctx, history }: { portfolios: { id: string; name: string }[]; defaultPortfolio: string | null; ctx: PromptCtx; history: Hist[] }) {
  const router = useRouter();
  const toast = useToast();
  const [tab, setTab] = useState<"import" | "gen" | "hist">("import");
  const [raw, setRaw] = useState("");
  const [filename, setFilename] = useState("pasted.txt");
  const [format, setFormat] = useState<"TXT" | "JSON">("TXT");
  const [pf, setPf] = useState(defaultPortfolio);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const prompt = buildPrompt(ctx);
  const sample = buildSample(ctx);

  const validate = async (text = raw, fmt = format, p = pf) => {
    setBusy(true);
    setDone(null);
    const r = await previewImportAction(text, fmt, p);
    setBusy(false);
    if (r.ok && r.plan) setPlan(r.plan);
    else toast(false, r.error ?? "Falha ao validar.");
  };
  const onFile = async (file: File) => {
    if (file.size > 200_000) return toast(false, "Arquivo acima de 200 KB.");
    const text = await file.text();
    const fmt = file.name.toLowerCase().endsWith(".json") ? "JSON" : "TXT";
    setRaw(text);
    setFilename(file.name);
    setFormat(fmt);
    setPlan(null);
    await validate(text, fmt);
  };
  const download = (name: string, text: string) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const ok = plan && plan.errors.length === 0;
  const tabBtn = (k: typeof tab, l: string) => <button className={tab === k ? "on" : ""} onClick={() => setTab(k)} role="tab" aria-selected={tab === k}>{l}</button>;

  return (
    <>
      <div className="seg mb-3" role="tablist">{tabBtn("import", "1 · Importar")}{tabBtn("gen", "2 · Gerador ChatGPT")}{tabBtn("hist", `3 · Histórico (${history.length})`)}</div>
      {tab === "import" && (
        <div className="grid gap-3 xl:grid-cols-[1fr_1fr]">
          <Panel title="Conteúdo" right={<span className="tag">{format}</span>}>
            <div className="grid gap-3">
              <div
                className="flex cursor-pointer flex-col items-center justify-center gap-1 border border-dashed border-[var(--c-line2)] p-5 text-center text-[12px] text-[var(--c-mute)] hover:border-[var(--c-up)]"
                onClick={() => fileRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) onFile(f); }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === "Enter" && fileRef.current?.click()}
              >
                <FileUp size={18} />
                <span>Arraste um arquivo .txt / .json ou clique para selecionar</span>
                <input ref={fileRef} type="file" accept=".txt,.json,text/plain,application/json" hidden onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
              </div>
              <div>
                <label className="lbl" htmlFor="raw">Ou cole o texto</label>
                <textarea id="raw" rows={14} className="input font-mono text-[12px]" spellCheck={false} value={raw} onChange={(e) => { setRaw(e.target.value); setPlan(null); setDone(null); }} placeholder={"WEALTH_IMPORT_V1\n\nTYPE: PORTFOLIO_UPDATE\nMODE: SIMULATION\n…\nEND_WEALTH_IMPORT"} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className="lbl" htmlFor="imp-f">Formato</label><select id="imp-f" className="input" value={format} onChange={(e) => { setFormat(e.target.value as "TXT" | "JSON"); setPlan(null); }}><option value="TXT">TXT (WEALTH_IMPORT_V1)</option><option value="JSON">JSON</option></select></div>
                <div><label className="lbl" htmlFor="imp-p">Carteira de destino</label><select id="imp-p" className="input" value={pf ?? ""} onChange={(e) => { setPf(e.target.value); setPlan(null); }}>{portfolios.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
              </div>
              <button className="btn btn-primary w-fit" disabled={busy || !raw.trim()} onClick={() => validate()}>{busy ? "Validando…" : "Validar e gerar prévia"}</button>
            </div>
          </Panel>
          <Panel title="Prévia e validação">
            {!plan ? <Empty title="Aguardando conteúdo" hint="Valide o arquivo para ver erros, avisos e exatamente o que será alterado antes de confirmar." /> : (
              <div className="grid gap-3 text-[12px]">
                <div className={`flex items-center gap-2 border px-3 py-2 ${ok ? "border-[#264a3a] text-[var(--c-up)]" : "border-[#4a2c2a] text-[var(--c-down)]"}`}>
                  {ok ? <ShieldCheck size={14} /> : <AlertTriangle size={14} />}
                  {ok ? "Arquivo válido — nada foi aplicado ainda." : `${plan.errors.length} erro(s): importação bloqueada.`}
                </div>
                {plan.errors.length > 0 && <ul className="m-0 list-none space-y-1 p-0">{plan.errors.map((e, i) => <li key={i} className="text-[var(--c-down)]">{e.line ? <span className="num text-[var(--c-dim)]">L{e.line} </span> : null}{e.message}</li>)}</ul>}
                {plan.warnings.length > 0 && <ul className="m-0 list-none space-y-1 p-0">{plan.warnings.map((e, i) => <li key={i} className="text-[var(--c-warn)]">{e.line ? <span className="num text-[var(--c-dim)]">L{e.line} </span> : null}{e.message}</li>)}</ul>}
                {plan.parsed.version && (
                  <table className="tbl"><tbody>
                    <tr><td>Versão / tipo / modo</td><td className="r num">{plan.parsed.version} · {plan.parsed.type} · {plan.parsed.mode}</td></tr>
                    <tr><td>Data / moeda</td><td className="r num">{plan.parsed.date} · {plan.parsed.currency}</td></tr>
                    <tr><td>Integridade (hash)</td><td className="r num">{plan.parsed.hash.slice(0, 16)}…</td></tr>
                  </tbody></table>
                )}
                {plan.items.length > 0 && (
                  <div>
                    <div className="eyebrow mb-1">Alterações propostas ({plan.items.length})</div>
                    <table className="tbl"><tbody>
                      {plan.items.map((it, i) => (
                        <tr key={i}>
                          <td><span className="tag">{it.kind}</span></td>
                          <td>
                            {it.kind === "CASH" && <span className="num">{it.currency}: {it.from} → {it.to} ({Number(it.delta) > 0 ? "+" : ""}{it.delta})</span>}
                            {it.kind === "HOLDING" && <span className="num">{it.symbol}: {it.from} → {it.to} <span className="text-[var(--c-mute)]">@ {it.price ?? "—"} ({it.priceNote})</span></span>}
                            {it.kind === "OP" && <span className="num">{it.side} {it.qty} {it.symbol} @ {it.price} <span className="text-[var(--c-mute)]">= {it.gross.toFixed(2)} + taxa {it.fee.toFixed(2)} · {it.priceNote}</span> {it.duplicate && <span className="tag tag-down">duplicada</span>}</span>}
                            {it.kind === "FX" && <span className="num">Converter R$ {it.brl.toFixed(2)} → $ {it.usd.toFixed(2)} @ {it.rate.toFixed(4)} <span className="text-[var(--c-mute)]">(liquidação da compra com caixa BRL)</span></span>}
                            {(it.kind === "BOT" || it.kind === "PROFILE") && <span className="num">{it.label}</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody></table>
                  </div>
                )}
                {plan.parsed.notes && <div><div className="eyebrow mb-1">Notas</div><p className="m-0 whitespace-pre-wrap text-[var(--c-mute)]">{plan.parsed.notes}</p></div>}
                {done && <div className="flex items-center gap-2 border border-[#264a3a] px-3 py-2 text-[var(--c-up)]"><Check size={14} /> {done}</div>}
                {ok && !done && (
                  <div className="flex items-center gap-2">
                    {!confirming ? <button className="btn btn-primary" onClick={() => setConfirming(true)}>Confirmar importação…</button> : (
                      <>
                        <button className="btn btn-primary" disabled={busy} onClick={async () => {
                          setBusy(true);
                          const r = await commitImportAction(raw, format, filename, pf);
                          setBusy(false); setConfirming(false);
                          if (r.ok) { setDone(`Importação aplicada: ${r.items} item(ns). Snapshot registrado.`); toast(true, "Importação aplicada em modo simulação."); router.refresh(); }
                          else { toast(false, r.errors[0]?.message ?? "Importação recusada."); setPlan((p) => (p ? { ...p, errors: r.errors } : p)); }
                        }}>{busy ? "Aplicando…" : "Sim, aplicar na simulação"}</button>
                        <button className="btn" onClick={() => setConfirming(false)}>Voltar</button>
                      </>
                    )}
                    <span className="text-[11px] text-[var(--c-mute)]">Aplicação atômica: tudo ou nada.</span>
                  </div>
                )}
              </div>
            )}
          </Panel>
        </div>
      )}
      {tab === "gen" && (
        <div className="grid gap-3 xl:grid-cols-2">
          <Panel title="Prompt para o ChatGPT" right={<>
            <button className="btn btn-sm" onClick={async () => { await navigator.clipboard.writeText(prompt); toast(true, "Prompt copiado."); }}><Copy size={11} /> Copiar prompt</button>
          </>}>
            <textarea readOnly rows={22} className="input font-mono text-[11.5px]" value={prompt} aria-label="Prompt gerado" />
            <p className="m-0 mt-2 text-[11px] text-[var(--c-mute)]">O prompt embute o contrato do formato, as regras de validação e o estado atual da sua simulação. Cole no ChatGPT, salve a resposta como .txt e importe na aba 1.</p>
          </Panel>
          <div className="grid content-start gap-3">
            <Panel title="TXT de exemplo (estado atual)" right={<>
              <button className="btn btn-sm" onClick={() => download(`wealth-export-${ctx.date}.txt`, sample)}><Download size={11} /> Baixar TXT</button>
              <button className="btn btn-sm" onClick={() => { setRaw(sample); setFilename(`wealth-export-${ctx.date}.txt`); setFormat("TXT"); setPlan(null); setTab("import"); }}>Enviar ao importador</button>
            </>}>
              <pre className="num m-0 max-h-[360px] overflow-auto bg-[#0b0e10] p-3 text-[11.5px] leading-relaxed">{sample}</pre>
            </Panel>
            <Panel title="Regras do parser">
              <ul className="m-0 space-y-1 pl-4 text-[12px] text-[var(--c-mute)]">
                <li>MODE precisa ser SIMULATION; execuções diferentes de SIMULATED_MARKET são rejeitadas.</li>
                <li>Linhas com &lt; &gt; ` $ \ ou “script” são recusadas. Nada é executado.</li>
                <li>Reimportar o mesmo conteúdo, ou a mesma operação na mesma data, é bloqueado.</li>
                <li>Ativos desconhecidos exigem cadastro prévio em Markets; sem cotação recente, a operação não é precificada.</li>
                <li>Arquivo truncado (sem END_WEALTH_IMPORT) é rejeitado.</li>
              </ul>
            </Panel>
          </div>
        </div>
      )}
      {tab === "hist" && (
        <Panel title="Histórico de importações" flush>
          {history.length === 0 ? <Empty title="Nenhuma importação" hint="Importações aplicadas e recusadas ficam registradas aqui, com logs." /> : (
            <div className="divide-y divide-[var(--c-line)]">{history.map((h) => (
              <details key={h.id} className="group px-3 py-2">
                <summary className="flex cursor-pointer flex-wrap items-center gap-3 text-[12px]"><span className="num text-[var(--c-mute)]">{fmtDateTime(h.createdAt)}</span><span>{h.filename}</span><span className="tag">{h.format}</span><span className={`tag ${h.status === "APPLIED" ? "tag-up" : "tag-down"}`}>{h.status}</span><span className="num text-[var(--c-dim)]">#{h.hash}</span></summary>
                <ul className="m-0 mt-2 list-none space-y-0.5 p-0 text-[11.5px]">{h.logs.map((l, i) => <li key={i} className={l.level === "ERROR" ? "text-[var(--c-down)]" : "text-[var(--c-mute)]"}>{l.message}</li>)}</ul>
              </details>
            ))}</div>
          )}
        </Panel>
      )}
    </>
  );
}
