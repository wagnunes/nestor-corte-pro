import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import JSZip from "jszip";
import { toast } from "sonner";
import { AlertTriangle, Copy, Download, PenLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/cnc/AppShell";
import { useCnc } from "@/lib/cnc/store";
import { downloadBlob } from "@/lib/cnc/exporters";
import { sheetName } from "@/lib/cnc/sheet-naming";
import { cncSettingsOf } from "@/lib/cnc/cnc/cnc-exporter";
import { generatePenGcode, PEN_DEPTH, penSettingsOf, validatePenSettings, type PenMarkingSettings } from "@/lib/penMarking";

export const Route = createFileRoute("/_authenticated/marcacao-caneta")({
  head: () => ({
    meta: [
      { title: "Marcação com caneta — CNC NEST PRO" },
      { name: "description", content: "Gera G-code para a CNC escrever com caneta o código da etiqueta em cada peça antes do corte." },
      { property: "og:title", content: "Marcação com caneta — CNC NEST PRO" },
      { property: "og:description", content: "Prévia por chapa e G-code de marcação das peças com caneta na CNC." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: PenPage,
});

function Num({ label, value, onChange, step = 1 }: { label: string; value: number | null; onChange: (v: number | null) => void; step?: number }) {
  return (
    <label className="block text-xs"><span className="text-muted-foreground">{label}</span>
      <input type="number" step={step} className="mt-1 w-full rounded border border-border bg-background px-2 py-1 text-sm num"
        value={value ?? ""} onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))} />
    </label>
  );
}
function Sel<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <label className="block text-xs"><span className="text-muted-foreground">{label}</span>
      <select className="mt-1 w-full rounded border border-border bg-background px-2 py-1 text-sm" value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  );
}

function PenPage() {
  const { project, pieces, nesting, setProject } = useCnc();
  const o = penSettingsOf(project.settings.penMarking);
  const set = (patch: Partial<PenMarkingSettings>) =>
    setProject({ ...project, settings: { ...project.settings, penMarking: { ...o, ...patch } } });
  const n = (k: keyof PenMarkingSettings) => (v: number | null) => set({ [k]: v ?? NaN } as Partial<PenMarkingSettings>);
  const errors = validatePenSettings(o);
  const tools = cncSettingsOf(project.settings).tools;
  const [generated, setGenerated] = useState(false);
  const [current, setCurrent] = useState(0);

  const results = useMemo(() => (generated && nesting && !errors.length ? generatePenGcode(nesting, pieces, o) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [generated, nesting, pieces, JSON.stringify(o)]);
  const idx = Math.min(current, Math.max((results?.length ?? 1) - 1, 0));
  const r = results?.[idx];
  const tot = results?.reduce((a, x) => ({ marked: a.marked + x.marks.length, reduced: a.reduced + x.reduced.length, skipped: a.skipped + x.skipped.length, min: a.min + x.minutes }), { marked: 0, reduced: 0, skipped: 0, min: 0 });

  if (!nesting?.sheets.length) {
    return (<div><PageHeader title="Marcação com caneta" /><p className="text-sm text-muted-foreground">Gere o nesting primeiro. <Link to="/nesting" className="underline">Ir para Gerar nesting</Link></p></div>);
  }

  const zip = async () => {
    if (!results) return;
    const z = new JSZip();
    results.filter((x) => !x.error).forEach((x) => z.file(x.filename, x.text));
    downloadBlob(await z.generateAsync({ type: "blob" }), "MARCACAO_CANETA.zip", "application/zip");
  };

  return (
    <div className="sheet-workspace-page pen-marking-page flex min-h-0 flex-col">
      <PageHeader title="Marcação com caneta" />
      <div className="mb-3 flex items-center gap-2 rounded border border-warning/50 bg-warning/10 px-3 py-2 text-sm">
        <AlertTriangle className="h-4 w-4 shrink-0 text-warning" />
        Teste sempre em uma sobra de chapa antes de rodar em produção e use tinta removível com álcool.
      </div>
      <div className="sheet-workspace grid min-h-0 flex-1 gap-3 lg:grid-cols-[minmax(220px,260px)_minmax(0,1fr)_minmax(280px,320px)]">
        <aside className="sheet-workspace-side min-w-0 space-y-3 overflow-y-auto pr-1" aria-label="Chapas e relatório">
          <section className="border-b border-border pb-3"><h2 className="tech-label mb-2">Chapas</h2>
            {nesting.sheets.map((s, i) => (
              <button key={s.index} onClick={() => setCurrent(i)} className={`block w-full rounded px-2 py-1 text-left text-sm ${i === idx ? "bg-primary/15 font-semibold" : "hover:bg-muted"}`}>{sheetName(s)}</button>
            ))}
          </section>
          {tot && (<section className="border-b border-border pb-3 text-sm"><h2 className="tech-label mb-2">Resumo</h2>
            <p>Marcadas: <b className="num">{tot.marked}</b></p><p>Altura reduzida: <b className="num">{tot.reduced}</b></p>
            <p>Puladas: <b className="num">{tot.skipped}</b></p><p>Tempo estimado: <b className="num">{tot.min.toFixed(1)} min</b></p></section>)}
          {r && (<section className="space-y-2 text-sm"><h2 className="tech-label">Esta chapa · {r.minutes.toFixed(1)} min</h2>
            {r.duplicates.length > 0 && <p className="rounded border border-warning/50 bg-warning/10 p-2">Estes códigos se repetem na chapa: {r.duplicates.map((d) => `${d.code} (${d.pieces.join(", ")})`).join("; ")}</p>}
            {r.reduced.length > 0 && <div><p className="font-semibold text-warning">Altura reduzida</p>{r.reduced.map((m) => <p key={m.instanceId}>{m.code} · {m.pieceCode} · {m.point.height} mm</p>)}</div>}
            {r.skipped.length > 0 && <div><p className="font-semibold text-destructive">Puladas</p>{r.skipped.map((s) => <p key={s.instanceId}>{s.code} · {s.pieceCode}: {s.reason}</p>)}</div>}
          </section>)}
        </aside>

        <section className="sheet-workspace-center flex min-h-0 min-w-0 flex-col" aria-label="Prévia da marcação">
          {r ? <Preview r={r} /> : <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">Clique em “Gerar marcação com caneta”.</div>}
        </section>

        <aside className="sheet-workspace-side min-w-0 space-y-3 overflow-y-auto pl-1" aria-label="Configurações da caneta">
          <section className="space-y-2 border-b border-border pb-3">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={o.enabled} onChange={(e) => set({ enabled: e.target.checked })} /> Ativar marcação</label>
            <Button className="w-full" disabled={!o.enabled || errors.length > 0} onClick={() => { setGenerated(true); toast.success("Marcação gerada."); }}><PenLine className="mr-2 h-4 w-4" />Gerar marcação com caneta</Button>
            {r && !r.error && (<div className="grid grid-cols-2 gap-2">
              <Button variant="outline" size="sm" onClick={() => downloadBlob(r.text, r.filename, "text/plain;charset=utf-8")}><Download className="mr-1 h-4 w-4" />Baixar G-code</Button>
              <Button variant="outline" size="sm" onClick={() => navigator.clipboard.writeText(r.text).then(() => toast.success("G-code copiado."))}><Copy className="mr-1 h-4 w-4" />Copiar</Button>
              <Button variant="outline" size="sm" className="col-span-2" onClick={zip}>Baixar todas (.zip)</Button>
            </div>)}
            {errors.map((e) => <p key={e} className="text-xs text-destructive">{e}</p>)}
          </section>
          <section className="space-y-2 border-b border-border pb-3">
            <label className="block text-xs"><span className="text-muted-foreground">Ferramenta (porta-caneta)</span>
              <select className="mt-1 w-full rounded border border-border bg-background px-2 py-1 text-sm" value={o.tool ?? ""}
                onChange={(e) => set({ tool: e.target.value === "" ? null : Number(e.target.value) })}>
                <option value="">Sem troca de ferramenta</option>
                {tools.map((t) => <option key={t.number} value={t.number}>T{t.number} · {t.description} · Ø{t.diameter}</option>)}
              </select>
            </label>
            {tools.length === 0 && <p className="text-xs text-muted-foreground">Nenhuma ferramenta no banco — importe um .vtdb na tela CNC.</p>}
            {o.tool !== null && !tools.some((t) => t.number === o.tool) && <p className="text-xs text-warning">T{o.tool} não está no banco de ferramentas.</p>}
            <div className="rounded border border-border px-2 py-1.5 text-xs">
              <span className="text-muted-foreground">Ponta da caneta nesta chapa</span>
              <p className="num text-sm font-semibold">{r ? (r.markZ !== null ? `Z ${r.markZ.toFixed(1)} mm` : "Espessura não informada") : nesting.sheets[idx]?.thickness != null ? `Z ${(nesting.sheets[idx]!.thickness! - PEN_DEPTH).toFixed(1)} mm` : "Espessura não informada"}</p>
              <span className="text-muted-foreground">Espessura − {PEN_DEPTH} mm (para dentro da chapa)</span>
            </div>
            {r?.error && <p className="text-xs text-destructive">{r.error}</p>}
          </section>
          <section className="grid grid-cols-2 gap-2">
            <Num label="Altura do texto (mm)" value={o.textHeight} onChange={n("textHeight")} />
            <Num label="Altura mínima (mm)" value={o.minTextHeight} onChange={n("minTextHeight")} />
            <Num label="Avanço (mm/min)" value={o.feed} onChange={n("feed")} step={100} />
            <Num label="Z seguro (mm)" value={o.safeZ} onChange={n("safeZ")} />
            <Num label="Margem da borda (mm)" value={o.edgeMargin} onChange={n("edgeMargin")} />
            <Num label="Offset caneta X (mm)" value={o.offsetX} onChange={n("offsetX")} step={0.1} />
            <Num label="Offset caneta Y (mm)" value={o.offsetY} onChange={n("offsetY")} step={0.1} />
            <Num label="Folga de furos (mm)" value={o.featureClearance} onChange={n("featureClearance")} />
          </section>
          <section className="space-y-2">
            <Sel label="Orientação do texto" value={o.orientation} onChange={(v) => set({ orientation: v })} options={[["GRAIN", "Alinhado ao veio"], ["LONGEST", "Alinhado ao maior lado"]]} />
            <Sel label="Posição preferida" value={o.position} onChange={(v) => set({ position: v })} options={[["CENTER", "Centro da peça"], ["BOTTOM_LEFT", "Canto inferior esquerdo"]]} />
            <Sel label="Face a marcar" value={o.face} onChange={(v) => set({ face: v })} options={[["HIDDEN", "Face oculta"], ["TOP", "Face de cima"]]} />
            <Sel label="Pós-processador" value={o.post} onChange={(v) => set({ post: v })} options={[["GENERIC", "Genérico (G-code padrão)"], ["MACH3", "Mach3"], ["SYNTEC", "Syntec/NcStudio"]]} />
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={o.testStroke} onChange={(e) => set({ testStroke: e.target.checked })} /> Risco de teste de 30 mm</label>
            {o.testStroke && <div className="grid grid-cols-2 gap-2">
              <Num label="Teste X (vazio = auto)" value={o.testX} onChange={(v) => set({ testX: v })} />
              <Num label="Teste Y (vazio = auto)" value={o.testY} onChange={(v) => set({ testY: v })} />
            </div>}
          </section>
        </aside>
      </div>
    </div>
  );
}

function Preview({ r }: { r: NonNullable<ReturnType<typeof generatePenGcode>[number]> }) {
  const { sheet } = r;
  const H = sheet.height;
  const reduced = new Set(r.reduced.map((m) => m.instanceId));
  const skipped = new Set(r.skipped.map((s) => s.instanceId));
  return (
    <div className="technical-viewer flex min-h-0 flex-1 items-center justify-center p-2">
      <svg viewBox={`-20 -20 ${sheet.width + 40} ${H + 40}`} className="h-full max-h-full w-auto max-w-full" role="img" aria-label={`Prévia da marcação ${sheetName(sheet)}`}>
        <rect x={0} y={0} width={sheet.width} height={H} fill="var(--card)" stroke="currentColor" strokeWidth={3} />
        {sheet.items.map((it) => (
          <rect key={it.instanceId} x={it.x} y={H - it.y - it.height} width={it.width} height={it.height}
            fill={skipped.has(it.instanceId) ? "color-mix(in oklch, var(--destructive) 20%, transparent)" : reduced.has(it.instanceId) ? "color-mix(in oklch, var(--warning) 20%, transparent)" : "var(--muted)"}
            stroke="currentColor" strokeWidth={2} />
        ))}
        {r.marks.map((m) => m.strokes.map((pl, i) => (
          <polyline key={`${m.instanceId}-${i}`} points={pl.map((p) => `${p.x},${H - p.y}`).join(" ")} fill="none"
            stroke={reduced.has(m.instanceId) ? "var(--warning)" : "var(--primary)"} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
        )))}
      </svg>
    </div>
  );
}
