import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowRightLeft, Magnet, Move, Play, Redo2, RotateCw, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/cnc/AppShell";
import { NestingCanvas } from "@/components/cnc/NestingCanvas";
import { lazy, Suspense } from "react";
import type { View3DStyle } from "@/components/cnc/Nesting3DViewer";
const Nesting3DViewer = lazy(() => import("@/components/cnc/Nesting3DViewer").then((m) => ({ default: m.Nesting3DViewer })));
import { OffcutsPanel, toNestingOffcuts, useOffcuts } from "@/components/cnc/OffcutsPanel";
import { fmt, round } from "@/lib/cnc/geometry";
import { openPieceEditor, useCnc } from "@/lib/cnc/store";
import { cncSettingsOf } from "@/lib/cnc/cnc/cnc-exporter";
import { validateNestingClearances } from "@/lib/cnc/nesting-validation";
import { sheetName } from "@/lib/cnc/sheet-naming";
import { effectiveGrainAxis, grainMaterialKey } from "@/lib/cnc/material-grain";
import { SHEET_ORIGIN_LABELS, type SheetOrigin } from "@/lib/cnc/coordinates";

export const Route = createFileRoute("/_authenticated/nesting")({
  head: () => ({
    meta: [
      { title: "Nesting e editor CAD — Nestor Corte Pro" },
      {
        name: "description",
        content:
          "Nesting automático em chapas verticais, com edição manual, zoom, pan, rotação validada, undo/redo e cálculo de aproveitamento.",
      },
      { property: "og:title", content: "Nesting e editor CAD — Nestor Corte Pro" },
      { property: "og:description", content: "Posicionamento automático e revisão manual do plano de corte." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: NestingPage,
});

const STAGES = [
  "Upload",
  "Leitura",
  "Interpretação",
  "Validação",
  "Geometria",
  "Nesting",
  "Auditoria",
  "DXF",
  "Relatório",
  "Finalização",
];

function NestingPage() {
  const {
    pieces,
    project,
    nesting,
    nestingStale,
    colors,
    reprocess,
    movePlaced,
    beginDrag,
    movePlacedToSheet,
    rotatePlaced,
    deletePlaced,
    undo,
    redo,
    validation,
    setProject,
  } = useCnc();
  const quality = project.settings.nestingQuality ?? "advanced";
  const materialOptions = [...new Map(pieces.filter((piece) => piece.material.trim() && piece.material !== "NÃO INFORMADO").map((piece) => [
    grainMaterialKey(piece.material, piece.thickness),
    { key: grainMaterialKey(piece.material, piece.thickness), material: piece.material, thickness: piece.thickness },
  ] as const)).values()].sort((a, b) => a.material.localeCompare(b.material, "pt-BR") || (a.thickness ?? 0) - (b.thickness ?? 0));
  const updateMaterialGrain = (key: string, enabled: boolean, axis: "COMP" | "PROF") => {
    const current = project.settings.materialGrainRules ?? {};
    setProject({ ...project, settings: { ...project.settings, materialGrainRules: { ...current, [key]: { enabled, axis } } } });
    toast.info("Configuração salva. Gere novamente o nesting antes de exportar.");
  };
  const [sheetIdx, setSheetIdx] = useState(0);
  const [focusRequest, setFocusRequest] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ stage: string; pct: number } | null>(null);
  const [collisionOn, setCollisionOn] = useState(true);
  const [moveTarget, setMoveTarget] = useState<number | null>(null);
  const [useStock, setUseStock] = useState(true);
  const offcuts = useOffcuts();
  const [mode3d, setMode3d] = useState(false);
  const [style3d, setStyle3d] = useState<View3DStyle>("textured");
  const [ortho, setOrtho] = useState(false);
  const [allSheets, setAllSheets] = useState(false);
  const [view3d, setView3d] = useState<{ key: number; view: "iso" | "top" | "front" | "left" }>({ key: 0, view: "iso" });

  const run = async () => {
    if (!pieces.length) {
      toast.error("Nenhuma peça carregada.");
      return;
    }
    setProgress({ stage: "Iniciando", pct: 0 });
    await reprocess((stage, pct) => setProgress({ stage, pct }), useStock ? toNestingOffcuts(offcuts.data ?? []) : []);
    setProgress(null);
    setSheetIdx(0);
    toast.success("Nesting concluído e nova versão registrada.");
  };

  const rotateSelected = (id: string) => {
    const err = rotatePlaced(id, !collisionOn);
    if (err) toast.error(err);
  };
  const dropToSheet = (id: string, sheetIndex: number) => {
    const err = movePlacedToSheet(id, sheetIndex, !collisionOn);
    if (err) toast.error(err);
  };
  // Atalhos: R/Espaço gira, setas movem 1 mm (Shift = 10 mm), Delete remove.
  const keysRef = useRef({ selected, nesting, collisionOn, rotateSelected, movePlaced, deletePlaced });
  keysRef.current = { selected, nesting, collisionOn, rotateSelected, movePlaced, deletePlaced };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(t.tagName))) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = keysRef.current;
      if (!k.selected || !k.nesting) return;
      const item = k.nesting.sheets.flatMap((q) => q.items).find((i) => i.instanceId === k.selected);
      if (!item) return;
      const step = e.shiftKey ? 10 : 1;
      const d: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
      if (e.key === "r" || e.key === "R" || e.key === " ") {
        e.preventDefault();
        k.rotateSelected(item.instanceId);
      } else if (d[e.key]) {
        e.preventDefault();
        const [dx, dy] = d[e.key]!;
        if (!k.movePlaced(item.instanceId, item.x + dx, item.y + dy, !k.collisionOn)) toast.error("Movimento bloqueado por colisão ou margem.");
      } else if (e.key === "Delete") {
        e.preventDefault();
        k.deletePlaced(item.instanceId);
        setSelected(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const activeSheetIdx = nesting?.sheets[sheetIdx] ? sheetIdx : 0;
  const sheet = nesting?.sheets[activeSheetIdx];
  const selectedItem = sheet?.items.find((i) => i.instanceId === selected) ?? null;
  const selectedPiece = pieces.find((p) => p.id === selectedItem?.pieceId) ?? null;
  const clearanceValidation = validateNestingClearances(nesting, project.settings.sheet, pieces, project.settings);

  return (
    <div className="nesting-page flex min-h-0 flex-col">
      <PageHeader title="Nesting" />
      <div className="nesting-workspace grid min-h-0 flex-1 gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(280px,320px)]">
        <section className="nesting-center flex min-h-0 min-w-0 flex-col" aria-label="Visualização do nesting">
          {sheet && <div className="mb-2 flex flex-wrap items-center gap-2" role="toolbar" aria-label="Modo de visualização">
            <Button size="sm" variant={mode3d ? "outline" : "default"} onClick={() => setMode3d(false)}>2D Técnico</Button>
            <Button size="sm" variant={mode3d ? "default" : "outline"} onClick={() => setMode3d(true)}>3D Realista</Button>
            {mode3d && <>
              <span className="mx-1 h-5 w-px bg-border" />
              {(["textured", "solid", "wire"] as View3DStyle[]).map((s) => <Button key={s} size="sm" variant={style3d === s ? "secondary" : "ghost"} onClick={() => setStyle3d(s)}>{s === "textured" ? "Texturizado" : s === "solid" ? "Sólido" : "Aramado"}</Button>)}
              <span className="mx-1 h-5 w-px bg-border" />
              <Button size="sm" variant="ghost" onClick={() => setOrtho(!ortho)}>{ortho ? "Ortogonal" : "Perspectiva"}</Button>
              {(["iso", "top", "front", "left"] as const).map((v) => <Button key={v} size="sm" variant="ghost" onClick={() => setView3d({ key: view3d.key + 1, view: v })}>{v === "iso" ? "Iso" : v === "top" ? "Topo" : v === "front" ? "Frente" : "Lateral"}</Button>)}
              <span className="mx-1 h-5 w-px bg-border" />
              <Button size="sm" variant={allSheets ? "secondary" : "ghost"} onClick={() => setAllSheets(!allSheets)}>{allSheets ? "Todas as chapas" : "Chapa atual"}</Button>
              {!allSheets && nesting && nesting.sheets.length > 1 && <select aria-label="Chapa" value={activeSheetIdx} onChange={(e) => setSheetIdx(Number(e.target.value))} className="num rounded border border-border bg-card px-2 py-1 text-xs">{nesting.sheets.map((s, i) => <option key={s.index} value={i}>{sheetName(s)}</option>)}</select>}
            </>}
          </div>}
          {sheet && mode3d ? (
            <Suspense fallback={<div className="technical-viewer flex flex-1 items-center justify-center text-sm text-muted-foreground">Carregando 3D…</div>}>
              <Nesting3DViewer sheets={nesting?.sheets ?? []} activeIndex={activeSheetIdx} showAll={allSheets} pieces={pieces} settings={project.settings}
                selected={selected} onSelect={(id) => { setSelected(id); if (id && nesting) { const i = nesting.sheets.findIndex((s) => s.items.some((it) => it.instanceId === id)); if (i >= 0) setSheetIdx(i); } }}
                style={style3d} ortho={ortho} viewKey={view3d} />
            </Suspense>
          ) : sheet ? (
            <NestingCanvas
              key={nesting?.createdAt}
              sheets={nesting?.sheets ?? []}
              activeIndex={activeSheetIdx}
              focusRequest={focusRequest}
              onActiveIndexChange={setSheetIdx}
              pieces={pieces}
              settings={project.settings}
              colors={colors}
              selected={selected}
              onSelect={setSelected}
              onMove={(id, x, y) => movePlaced(id, x, y, !collisionOn, false)}
              onDragStart={beginDrag}
              onEditPiece={openPieceEditor}
              onDropToSheet={dropToSheet}
              collisionEnabled={collisionOn}
              showAll={allSheets}
            />
          ) : <div className="technical-viewer flex min-h-0 flex-1 items-center justify-center p-6 text-center text-sm text-muted-foreground">Nenhum nesting executado. Carregue peças e clique em “Gerar plano de corte”.</div>}
        </section>

        <aside className="nesting-side min-w-0 space-y-3 overflow-y-auto pl-1" aria-label="Configurações do nesting">
            <section className="border-b border-border pb-3">
              <h2 className="tech-label mb-2">Controle de veio por material</h2>
              <p className="mb-3 text-xs text-muted-foreground">COMP: veio acompanha o comprimento (X original). PROF: veio acompanha a profundidade (Y original). Mudanças exigem novo nesting.</p>
              <div className="space-y-2">
                {materialOptions.map((entry) => {
                  const rule = project.settings.materialGrainRules?.[entry.key];
                  const enabled = rule?.enabled ?? false;
                  const axis = rule?.axis ?? "COMP";
                  return (
                    <div key={entry.key} className="rounded border border-border p-2">
                      <div className="mb-2 text-xs font-semibold">{entry.material} · {entry.thickness ?? "NÃO INFORMADO"} mm</div>
                      <div className="flex items-center justify-between gap-2">
                        <label className="flex items-center gap-2 text-xs">
                          <input type="checkbox" aria-label={`Ativar veio de ${entry.material}`} checked={enabled} onChange={(e) => updateMaterialGrain(entry.key, e.target.checked, axis)} />
                          Veio {enabled ? "ativado" : "desativado"}
                        </label>
                        <select className="rounded border border-border bg-card px-2 py-1 text-xs" aria-label={`Orientação do veio de ${entry.material}`} value={axis} onChange={(e) => updateMaterialGrain(entry.key, enabled, e.target.value as "COMP" | "PROF")}>
                          <option value="COMP">COMP</option>
                          <option value="PROF">PROF</option>
                        </select>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
            <section className="border-b border-border pb-3">
              <h2 className="tech-label mb-2">Peça selecionada</h2>
              {selectedItem && selectedPiece ? (
                <>
                  <dl className="num space-y-1 text-sm">
                    <Row k="Código" v={`${selectedItem.code} (${selectedItem.copyIndex})`} />
                    <Row k="Dimensão" v={`${fmt(selectedItem.width)} × ${fmt(selectedItem.height)} mm`} />
                    <Row k="Posição" v={`X ${fmt(selectedItem.x)} / Y ${fmt(selectedItem.y)}`} />
                    <Row k="Rotação" v={`${selectedItem.rotation}°`} />
                    <Row k="Veio" v={effectiveGrainAxis(selectedPiece, project.settings) ?? "Sem restrição"} />
                    <Row k="Operações" v={String(selectedPiece.operations.length)} />
                  </dl>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <Button variant="outline" size="sm"
                      onClick={() => rotateSelected(selectedItem.instanceId)}
                      title="Atalho: R ou Espaço"
                      className="h-auto min-h-9 whitespace-normal px-1 text-xs"
                    >
                      <RotateCw className="size-3.5" />
                      Rotacionar {effectiveGrainAxis(selectedPiece, project.settings) !== null ? "180°" : "90°"}
                    </Button>
                    <Button variant="destructive" size="sm"
                      onClick={() => (deletePlaced(selectedItem.instanceId), setSelected(null))}
                      className="h-auto min-h-9 whitespace-normal px-1 text-xs"
                    >
                      <Trash2 className="size-3.5" /> Remover da chapa
                    </Button>
                  </div>
                  {selectedPiece.rotationLocked && (
                    <p className="mt-2 text-xs text-warning">Rotação bloqueada nesta peça.</p>
                  )}
                  {!selectedPiece.rotationLocked &&
                    (effectiveGrainAxis(selectedPiece, project.settings) !== null) && (
                      <p className="mt-2 text-xs text-muted-foreground">Veio travado no eixo Y; somente giro de 180°.</p>
                    )}
                </>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Clique em uma peça no visualizador. Arraste para reposicionar (colisões são bloqueadas).
                </p>
              )}
            </section>
          <section className="border-b border-border pb-3" aria-label="Mover peça para outra chapa">
            <h2 className="tech-label mb-2 flex items-center gap-2"><ArrowRightLeft className="size-4" /> Mover peça para outra chapa</h2>
            {selectedItem && nesting && sheet ? <>
              <p className="num mb-2 text-xs text-muted-foreground">{selectedItem.code} · {sheetName(sheet)}</p>
              {(() => {
                const targets = nesting.sheets.filter((s) =>
                  s.index !== sheet.index &&
                  (s.thickness ?? null) === (sheet.thickness ?? null) &&
                  (s.material ?? "").trim().toLowerCase() === (sheet.material ?? "").trim().toLowerCase(),
                );
                return (
                  <div>
                  <div className="flex gap-2">
                    <select
                      aria-label="Chapa de destino"
                      value={moveTarget !== null && targets.some((s) => s.index === moveTarget) ? moveTarget : ""}
                      onChange={(e) => setMoveTarget(e.target.value ? Number(e.target.value) : null)}
                      className="num min-w-0 flex-1 rounded border border-border bg-card px-2 py-1.5 text-xs"
                    >
                      <option value="">Chapa de destino…</option>
                      {targets.map((s) => <option key={s.index} value={s.index}>{sheetName(s)} · {round(s.utilization, 1)}%</option>)}
                    </select>
                    <Button variant="outline" size="sm"
                      disabled={moveTarget === null || !targets.some((s) => s.index === moveTarget)}
                      onClick={() => {
                        if (moveTarget === null) return;
                        const err = movePlacedToSheet(selectedItem.instanceId, moveTarget, !collisionOn);
                        if (err) { toast.error(err); return; }
                        const target = nesting.sheets.find((s) => s.index === moveTarget);
                        toast.success(`${selectedItem.code} movida para ${target ? sheetName(target) : "a chapa selecionada"}.`);
                        const idx = nesting.sheets.findIndex((s) => s.index === moveTarget);
                         if (idx >= 0) { setSheetIdx(idx); setFocusRequest((n) => n + 1); }
                        setMoveTarget(null);
                      }}
                    ><ArrowRightLeft className="size-3.5" /> Mover</Button>
                  </div>
                  {!targets.length && <p className="mt-2 text-xs text-muted-foreground">Nenhuma outra chapa com o mesmo material e espessura.</p>}
                  </div>
                );
              })()}
            </> : <div className="space-y-2"><Button variant="outline" size="sm" disabled className="w-full"><ArrowRightLeft className="size-3.5" /> Mover</Button><p className="text-xs text-muted-foreground">Selecione uma peça na chapa para movê-la.</p></div>}
          </section>
          <section className="border-b border-border pb-3">
            <h2 className="tech-label mb-3">Configurações do nesting</h2>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="icon" onClick={undo} title="Desfazer" aria-label="Desfazer"><Undo2 className="size-4" /></Button>
              <Button variant="outline" size="icon" onClick={redo} title="Refazer" aria-label="Refazer"><Redo2 className="size-4" /></Button>
              <Button variant={collisionOn ? "outline" : "secondary"} size="sm" onClick={() => {
                const next = !collisionOn;
                setCollisionOn(next);
                toast.message(next ? "Colisão ativada." : "Colisão desligada — movimentação livre das peças.");
              }} aria-pressed={!collisionOn} title={collisionOn ? "Colisão ativa (clique para desligar)" : "Colisão desligada (clique para ativar)"}>
                {collisionOn ? <Magnet className="size-4" /> : <Move className="size-4" />}
                Colisão: {collisionOn ? "ativa" : "desligada"}
              </Button>
            </div>
            <label className="mt-3 block text-xs text-muted-foreground">Qualidade do nesting
              <select aria-label="Qualidade do nesting" value={quality}
                onChange={(e) => setProject({ ...project, settings: { ...project.settings, nestingQuality: e.target.value as "fast" | "advanced" } })}
                className="mt-1 w-full rounded border border-border bg-card px-2 py-1.5 text-xs text-foreground">
                <option value="advanced">Avançado — mais aproveitamento (até ~6 s)</option>
                <option value="fast">Rápido</option>
              </select>
            </label>
            <label className="mt-3 block text-xs text-muted-foreground">Ponto zero da chapa
              <select aria-label="Ponto zero da chapa" value={project.settings.cnc?.sheetOrigin ?? "bl"}
                onChange={(e) => {
                  const origin = e.target.value as SheetOrigin;
                  setProject({ ...project, settings: { ...project.settings, cnc: { ...cncSettingsOf(project.settings), sheetOrigin: origin } } });
                  toast.success(`Ponto zero: ${SHEET_ORIGIN_LABELS[origin]}. ${nesting && !nestingStale ? "Plano atualizado." : "Gere novamente o plano antes de exportar."}`);
                }}
                className="mt-1 w-full rounded border border-border bg-card px-2 py-1.5 text-xs text-foreground">
                {(Object.keys(SHEET_ORIGIN_LABELS) as SheetOrigin[]).map((o) => (
                  <option key={o} value={o}>{SHEET_ORIGIN_LABELS[o]}</option>
                ))}
              </select>
            </label>
            <Button onClick={run} className="mt-3 w-full" disabled={progress !== null}>
              <Play className="size-4" /> {nesting ? "Reprocessar" : "Gerar plano de corte"}
            </Button>
          </section>
          {progress && (
            <div className="processing-progress border-l-2 border-border pl-3" role="status" aria-live="polite">
              <div className="mb-2 flex items-center justify-between text-sm"><span>{progress.stage}...</span><span className="num">{progress.pct}%</span></div>
              <div className="h-2 overflow-hidden rounded bg-secondary"><div className="h-full bg-nestor-green transition-all" style={{ width: `${progress.pct}%` }} /></div>
              <ol className="num mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">{STAGES.map((stage, i) => <li key={stage}>{i + 1}. {stage}</li>)}</ol>
            </div>
          )}
          {nestingStale && nesting && <p className="border-l-2 border-warning bg-warning/10 p-2 text-xs text-warning">NESTING DESATUALIZADO — houve alteração em peças, operações ou parâmetros. Reprocesse antes de exportar.</p>}
          {!collisionOn && <p className="border-l-2 border-warning bg-warning/10 p-2 text-xs text-warning">COLISÃO DESLIGADA — sobreposições aparecem em vermelho.</p>}
          {validation.counts.CRITICAL > 0 && <p className="border-l-2 border-critical bg-critical/10 p-2 text-xs text-critical">{validation.counts.CRITICAL} erro(s) crítico(s). A exportação final está bloqueada até a resolução.</p>}
          {clearanceValidation.issues.length > 0 && (
            <section className="border-l-2 border-critical bg-critical/5 p-2 text-xs text-critical">
              <h2 className="font-semibold">CONFLITOS DE GAP E MARGEM</h2>
              <ul className="mt-2 space-y-1">{clearanceValidation.issues.slice(0, 12).map((issue) => <li key={issue.id}>{issue.message}</li>)}</ul>
            </section>
          )}
          <OffcutsPanel useStock={useStock} onUseStockChange={setUseStock} compact />
        </aside>
      </div>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-2">
      <dt className="text-muted-foreground">{k}</dt>
      <dd>{v}</dd>
    </div>
  );
}
