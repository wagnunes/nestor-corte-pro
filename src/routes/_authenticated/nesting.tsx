import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Magnet, Move, Play, Redo2, RotateCw, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/cnc/AppShell";
import { NestingCanvas } from "@/components/cnc/NestingCanvas";
import { lazy, Suspense } from "react";
import type { View3DStyle } from "@/components/cnc/Nesting3DViewer";
const Nesting3DViewer = lazy(() => import("@/components/cnc/Nesting3DViewer").then((m) => ({ default: m.Nesting3DViewer })));
import { OffcutsPanel, toNestingOffcuts, useOffcuts } from "@/components/cnc/OffcutsPanel";
import { openPieceEditor, useCnc } from "@/lib/cnc/store";
import { cncSettingsOf } from "@/lib/cnc/cnc/cnc-exporter";
import { KEEP_BEST_NESTING } from "@/lib/cnc/nesting-task";
import { validateNestingClearances } from "@/lib/cnc/nesting-validation";
import { isSmallPiece, smallEdgePenalty } from "@/lib/cnc/nesting";
import { gapForSheet } from "@/lib/cnc/import-sheet";
import { sheetName } from "@/lib/cnc/sheet-naming";
import { effectiveGrainAxis } from "@/lib/cnc/material-grain";
import { grainGroupsOf, grainGroupErrors } from "@/lib/cnc/grain-groups";
import { offcutSheetKey, allowsGeneratedOffcutsForSheet } from "@/lib/cnc/offcut-generation";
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
    dirty,
  } = useCnc();
  const [sheetIdx, setSheetIdx] = useState(0);
  const [focusRequest, setFocusRequest] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ stage: string; pct: number } | null>(null);
  const activeSearch = useRef<AbortController | null>(null);
  useEffect(() => () => activeSearch.current?.abort(), []);
  const [collisionOn, setCollisionOn] = useState(true);
  const [useStock, setUseStock] = useState(true);
  const offcuts = useOffcuts();
  const generationMode=project.settings.offcutGeneration?.mode??"all";
  const generationMaterial=project.settings.offcutGeneration?.material??"";
  const materialChoices=useMemo(()=>{
    const materials=new Map<string,string>();
    const add=(value:string|null|undefined)=>{
      const label=(value??"").trim();
      if(label)materials.set(label.toLocaleUpperCase("pt-BR"),
        materials.get(label.toLocaleUpperCase("pt-BR"))??label);
    };
    for(const piece of pieces)add(piece.material||project.settings.sheet.material);
    for(const sheet of nesting?.sheets??[])add(sheet.material||project.settings.sheet.material);
    return [...materials.values()].sort((a,b)=>a.localeCompare(b,"pt-BR"));
  },[pieces,nesting?.sheets,project.settings.sheet.material]);
  const selectedGenerationMaterial=materialChoices.find(m=>
    m.toLocaleUpperCase("pt-BR")===generationMaterial.trim().toLocaleUpperCase("pt-BR"));
  const materialSelectionKnown=Boolean(selectedGenerationMaterial);
  const offcutSheetGroups=useMemo(()=>{
    const groups=new Map<string,{label:string;sheets:NonNullable<typeof nesting>["sheets"]}>();
    for(const sh of nesting?.sheets??[]){
      const label=`${sh.material?.trim()||"NÃO INFORMADO"} · ${sh.thickness??"?"} mm`;
      const key=JSON.stringify([(sh.material??"").trim().toLocaleUpperCase("pt-BR"),sh.thickness]);
      const group=groups.get(key)??{label,sheets:[]};
      group.sheets.push(sh);
      groups.set(key,group);
    }
    return [...groups.values()].sort((a,b)=>a.label.localeCompare(b.label,"pt-BR"));
  },[nesting?.sheets]);
  const excludedOffcutSheets=project.settings.offcutGeneration?.excludedSheetKeys??[];
  const selectedSheetCount=nesting?.sheets.filter(sh=>allowsGeneratedOffcutsForSheet(sh,project.settings)).length??0;
  const setSheetCutting=(keys:string[],enabled:boolean)=>{
    const excludes=new Set(excludedOffcutSheets);
    for(const key of keys)if(enabled)excludes.delete(key);else excludes.add(key);
    setProject({...project,settings:{...project.settings,offcutGeneration:{
      ...project.settings.offcutGeneration,mode:"sheets",excludedSheetKeys:[...excludes].sort(),
    }}});
  };
  const [mode3d, setMode3d] = useState(false);
  const [style3d, setStyle3d] = useState<View3DStyle>("textured");
  const [ortho, setOrtho] = useState(false);
  const [allSheets, setAllSheets] = useState(false);
  const view3d = { key: 0, view: "iso" as const };

  const run = async () => {
    if (!pieces.length) {
      toast.error("Nenhuma peça carregada.");
      return;
    }
    if (activeSearch.current) return;
    const controller = new AbortController();
    activeSearch.current = controller;
    setProgress({ stage: "Iniciando", pct: 0 });
    try {
      await reprocess((stage, pct) => setProgress({ stage, pct }),
        useStock ? toNestingOffcuts(offcuts.data ?? []) : [], controller.signal);
      setSheetIdx(0);
      if (controller.signal.aborted) toast.info("Busca encerrada. Plano conferido disponível.");
      else if (pieces.some((p) => p.grainGroup))
        toast.message("Nesting processado. Confira as peças não posicionadas e os grupos de veio antes da fabricação.");
      else toast.success("Nesting concluído e nova versão registrada.");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        if (controller.signal.reason === KEEP_BEST_NESTING) toast.info("Busca cancelada.");
      } else toast.error(error instanceof Error ? error.message : "Falha ao gerar o nesting.");
    } finally {
      activeSearch.current = null;
      setProgress(null);
    }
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
  const keysRef = useRef({ selected, nesting, pieces, collisionOn, rotateSelected, movePlaced, deletePlaced });
  keysRef.current = { selected, nesting, pieces, collisionOn, rotateSelected, movePlaced, deletePlaced };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(t.tagName))) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = keysRef.current;
      if (!k.selected || !k.nesting) return;
      const item = k.nesting.sheets.flatMap((q) => q.items).find((i) => i.instanceId === k.selected);
      if (!item) return;
      const groupedPiece = k.pieces.find((piece) => piece.id === item.pieceId && piece.grainGroup);
      if (groupedPiece && ["r", "R", " ", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Delete"].includes(e.key)) {
        e.preventDefault();
        toast.warning("Peça protegida por grupo de veio. Desagrupe na tela Peças antes de editar sua posição.");
        return;
      }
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
  const grainGroups = useMemo(() => grainGroupsOf(pieces), [pieces]);
  const grainErrors = useMemo(() => grainGroupErrors(pieces, project.settings), [pieces, project.settings]);
  const clearanceValidation = validateNestingClearances(nesting, project.settings.sheet, pieces, project.settings);
  const smallEdgeRiskCount = (nesting?.sheets ?? []).reduce((total, sh) => {
    const margin = project.settings.sheet.margin;
    const usable = { x: margin, y: margin, width: sh.width - 2 * margin, height: sh.height - 2 * margin };
    const gap = gapForSheet(project.settings.sheet, sh.thickness);
    return total + sh.items.filter((item) =>
      isSmallPiece(item.width, item.height) &&
      smallEdgePenalty(item.x, item.y, item.width, item.height, usable, gap) > 0).length;
  }, 0);
  return (
    <div className="nesting-page flex min-h-0 flex-col">
      <PageHeader title="Nesting" />
      <div className="nesting-workspace grid min-h-0 flex-1 gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(280px,320px)]">
        <section className="nesting-center flex min-h-0 min-w-0 flex-col" aria-label="Visualização do nesting">
          {sheet && <div className="mb-2 flex flex-wrap items-center justify-between gap-2" role="toolbar" aria-label="Modo de visualização">
            <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant={mode3d ? "outline" : "default"} onClick={() => setMode3d(false)}>2D Técnico</Button>
            <Button size="sm" variant={mode3d ? "default" : "outline"} onClick={() => setMode3d(true)}>3D Realista</Button>
            {mode3d && <>
              <span className="mx-1 h-5 w-px bg-border" />
              {(["textured", "solid"] as View3DStyle[]).map((s) => <Button key={s} size="sm" variant={style3d === s ? "secondary" : "ghost"} onClick={() => setStyle3d(s)}>{s === "textured" ? "Texturizado" : "Sólido"}</Button>)}
              <span className="mx-1 h-5 w-px bg-border" />
              <Button size="sm" variant="ghost" onClick={() => setOrtho(!ortho)}>{ortho ? "Ortogonal" : "Perspectiva"}</Button>
              <span className="mx-1 h-5 w-px bg-border" />
              <Button size="sm" variant={allSheets ? "secondary" : "ghost"} onClick={() => setAllSheets(!allSheets)}>{allSheets ? "Todas as chapas" : "Chapa atual"}</Button>
              {!allSheets && nesting && nesting.sheets.length > 1 && <select aria-label="Chapa" value={activeSheetIdx} onChange={(e) => setSheetIdx(Number(e.target.value))} className="num rounded border border-border bg-card px-2 py-1 text-xs">{nesting.sheets.map((s, i) => <option key={s.index} value={i}>{sheetName(s)}</option>)}</select>}
            </>}
            </div>
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Ações do nesting">
              <Button variant="outline" size="icon" onClick={undo} title="Desfazer" aria-label="Desfazer" className="border-primary/40 bg-primary/10 text-primary hover:bg-primary/20"><Undo2 className="size-4" /></Button>
              <Button variant="outline" size="icon" onClick={redo} title="Refazer" aria-label="Refazer" className="border-primary/40 bg-primary/10 text-primary hover:bg-primary/20"><Redo2 className="size-4" /></Button>
              <Button variant="outline" size="sm" onClick={() => {
                const next = !collisionOn;
                setCollisionOn(next);
                toast.message(next ? "Colisão ativada." : "Colisão desligada — movimentação livre das peças.");
              }} aria-pressed={collisionOn} title={collisionOn ? "Colisão ativa (clique para desligar)" : "Colisão desligada (clique para ativar)"} className={collisionOn ? "border-accent/50 bg-accent/15 text-accent hover:bg-accent/25" : "border-warning/50 bg-warning/15 text-warning hover:bg-warning/25"}>
                {collisionOn ? <Magnet className="size-4" /> : <Move className="size-4" />}
                Colisão: {collisionOn ? "ativa" : "desligada"}
              </Button>
              <Button variant="outline" size="sm" disabled={!selectedItem || !selectedPiece || !!selectedPiece.grainGroup} onClick={() => { if (selectedItem) rotateSelected(selectedItem.instanceId); }} title="Atalho: R ou Espaço" className="border-primary/40 bg-primary/10 text-primary hover:bg-primary/20">
                <RotateCw className="size-4" /> Rotacionar {selectedPiece && effectiveGrainAxis(selectedPiece, project.settings) !== null ? "180°" : "90°"}
              </Button>
              <Button variant="destructive" size="sm" disabled={!selectedItem || !!selectedPiece?.grainGroup} onClick={() => { if (selectedItem) { deletePlaced(selectedItem.instanceId); setSelected(null); } }}>
                <Trash2 className="size-4" /> Remover da chapa
              </Button>
            </div>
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
          {grainGroups.length > 0 && <section className="rounded border border-border p-2 text-xs" aria-label="Grupos de veio ativos">
            <h2 className="font-semibold text-sm">Grupos de veio ({grainGroups.length})</h2>
            <p className="mt-1 text-muted-foreground">
              Cada grupo é encaixado inteiro na mesma chapa; seus membros não podem ser movidos ou girados isoladamente.
            </p>
            {grainGroups.map((group, i) => (
              <p key={group.id} className={group.pieces.some((p) => grainErrors.has(p.id)) ? "mt-1 text-critical" : "mt-1"}>
                Grupo {i + 1}: {group.pieces.map((p) => p.code).join(" → ")}
                {grainErrors.has(group.pieces[0]!.id) ? " — configuração inválida" : ""}
              </p>
            ))}
          </section>}
          {!!nesting?.unplaced.length && !nestingStale && (
            <section role="alert" className="rounded border border-critical/60 bg-critical/5 p-2 text-xs text-critical">
              <h2 className="font-semibold">Atenção: {nesting.unplaced.length} peça(s) não posicionada(s)</h2>
              <p className="my-1">Essas peças não entram no plano de corte. A fabricação permanece bloqueada até resolver.</p>
              <ul className="mt-1 max-h-36 space-y-1 overflow-y-auto">
                {nesting.unplaced.slice(0, 25).map((p, i) => <li key={p.pieceId + "-" + i}>
                  <strong>{p.code}</strong>: {p.reason}
                </li>)}
              </ul>
            </section>
          )}
          {selectedPiece?.grainGroup && <div className="mb-3 rounded border border-warning/50 bg-warning/5 p-2 text-xs text-warning" role="status">
            A peça <strong>{selectedPiece.code}</strong> pertence a um grupo de veio.
            Para manter o alinhamento, mover, girar e remover individualmente estão bloqueados.
            Reordene ou desagrupe na tela Peças e reprocesse o nesting.
          </div>}
          <section className="border-b border-border pb-3">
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
            <details className="group mt-3 rounded-md border border-border text-xs">
              <summary className="cursor-pointer select-none px-3 py-2 font-semibold text-foreground hover:bg-secondary/40">
                Agrupar peças do mesmo tamanho
              </summary>
              <fieldset className="border-t border-border px-3 pb-2 pt-1 text-muted-foreground"
                aria-label="Agrupar peças do mesmo tamanho">
              {(() => {
                const mats = [...new Set(pieces.map((p) => (p.material || project.settings.sheet.material || "").trim()).filter(Boolean))].sort();
                const sel = new Set((project.settings.groupSameSizeMaterials ?? []).map((m) => m.toUpperCase()));
                if (!mats.length) return <p className="mt-1">Nenhum material no lote.</p>;
                return mats.map((m) => (
                  <label key={m} className="mt-1 flex items-center gap-2 text-foreground">
                    <input type="checkbox" checked={sel.has(m.toUpperCase())}
                      onChange={(e) => {
                        const next = new Set(project.settings.groupSameSizeMaterials ?? []);
                        for (const x of [...next]) if (x.toUpperCase() === m.toUpperCase()) next.delete(x);
                        if (e.target.checked) next.add(m);
                        setProject({ ...project, settings: { ...project.settings, groupSameSizeMaterials: [...next] } });
                      }} />
                    <span className="truncate">{m}</span>
                  </label>
                ));
              })()}
              <p className="mt-1">Vale ao gerar/reprocessar o plano.</p>
              </fieldset>
            </details>
            <details className="group mt-3 rounded-md border border-border text-xs">
              <summary className="cursor-pointer select-none px-3 py-2 font-semibold text-foreground hover:bg-secondary/40">
                Recortar sobras na CNC
              </summary>
              <fieldset className="border-t border-border px-3 pb-2 pt-2"
                aria-label="Recortes de sobras na CNC por material">
              <label className="block text-muted-foreground">
                Executar recortes de sobras para
                <select
                  aria-label="Selecionar recorte de sobras na CNC"
                  value={generationMode}
                  onChange={e=>{
                    const mode=e.target.value as "all"|"material"|"none"|"sheets";
                    const prior=generationMaterial.trim();
                    const selected=materialChoices.find(m=>m.toLocaleUpperCase("pt-BR")===prior.toLocaleUpperCase("pt-BR"))
                      ??materialChoices[0]??"";
                    setProject({...project,settings:{...project.settings,
                      offcutGeneration:{...project.settings.offcutGeneration,mode,material:mode==="material"?selected:prior}}});
                  }}
                  className="mt-1 block w-full rounded border border-border bg-card px-2 py-1.5 text-xs text-foreground"
                >
                  <option value="all">Todos os materiais</option>
                  <option value="material">Somente um material</option>
                  <option value="sheets">Escolher por chapa</option>
                  <option value="none">Não recortar sobras</option>
                </select>
              </label>
              {generationMode==="material"&&(
                <label className="mt-2 block text-muted-foreground">
                  Material autorizado
                  <select
                    aria-label="Material para recorte de sobras na CNC"
                    value={selectedGenerationMaterial??generationMaterial}
                    onChange={e=>setProject({...project,settings:{...project.settings,
                      offcutGeneration:{mode:"material",material:e.target.value}}})}
                    className="mt-1 block w-full rounded border border-border bg-card px-2 py-1.5 text-xs text-foreground"
                  >
                    {!materialSelectionKnown&&(
                      <option value={generationMaterial}>
                        {generationMaterial?generationMaterial+" (não encontrado no lote)":"Selecione um material"}
                      </option>
                    )}
                    {materialChoices.map(m=><option key={m} value={m}>{m}</option>)}
                  </select>
                </label>
              )}
              {generationMode==="sheets"&&(
                <div className="mt-3 space-y-2" aria-label="Selecionar recorte de sobras em cada chapa">
                  <p className="text-xs text-muted-foreground">
                    {selectedSheetCount} de {nesting?.sheets.length??0} chapa(s) com recorte de sobras ativado.
                    Cada chapa tem seu próprio controle; desmarcar não remove os cortes das peças.
                  </p>
                  {!nesting?.sheets.length&&<p role="status" className="text-xs text-muted-foreground">
                    Gere o plano de corte para selecionar as chapas individualmente.
                  </p>}
                  <div className="max-h-64 space-y-3 overflow-y-auto pr-1">
                    {offcutSheetGroups.map(group=>(
                      <div key={group.label} className="rounded border border-border/70 p-2">
                        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-foreground">{group.label}</span>
                          <div className="flex gap-2">
                            <button type="button" className="text-primary underline-offset-2 hover:underline"
                              onClick={()=>setSheetCutting(group.sheets.map(offcutSheetKey),true)}>
                              Todas
                            </button>
                            <button type="button" className="text-muted-foreground underline-offset-2 hover:underline"
                              onClick={()=>setSheetCutting(group.sheets.map(offcutSheetKey),false)}>
                              Nenhuma
                            </button>
                          </div>
                        </div>
                        <div className="space-y-1.5">
                          {group.sheets.map(sh=>(
                            <label key={offcutSheetKey(sh)} className="flex items-center gap-2 text-foreground">
                              <input type="checkbox"
                                aria-label={`Recortar sobras na CNC — ${sheetName(sh)}`}
                                checked={allowsGeneratedOffcutsForSheet(sh,project.settings)}
                                onChange={e=>setSheetCutting([offcutSheetKey(sh)],e.target.checked)}/>
                              <span className="min-w-0 truncate" title={sheetName(sh)}>{sheetName(sh)}</span>
                              {sh.offcutId&&<span className="text-muted-foreground">(sobra do estoque)</span>}
                            </label>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              </fieldset>
            </details>
            <Button onClick={run} className="mt-3 w-full" disabled={progress !== null}>
              <Play className="size-4" /> {nesting ? "Reprocessar" : "Gerar plano de corte"}
            </Button>
          </section>
          {progress && (
            <div className="processing-progress border-l-2 border-border pl-3" role="status" aria-live="polite">
              <div className="mb-2 flex items-center justify-between text-sm"><span>{progress.stage}...</span><span className="num">{progress.pct}%</span></div>
              <div className="h-2 overflow-hidden rounded bg-secondary"><div className="h-full bg-nestor-green transition-all" style={{ width: `${progress.pct}%` }} /></div>
              <Button size="sm" variant="outline" className="mt-2" onClick={() => activeSearch.current?.abort(KEEP_BEST_NESTING)}>Parar busca</Button>
            </div>
          )}
          {project.replacementOf && dirty && !nestingStale && nesting?.sheets.some((sheet) => sheet.offcutId) && (
            <p className="border-l-2 border-warning bg-warning/10 p-2 text-xs text-warning">
              Salve o plano de reposição para reservar as sobras usadas.
            </p>
          )}
          {nestingStale && nesting && <p className="border-l-2 border-warning bg-warning/10 p-2 text-xs text-warning">NESTING DESATUALIZADO — confira as peças, as operações e a disponibilidade das sobras. Reprocesse antes de exportar.</p>}
          {!collisionOn && <p className="border-l-2 border-warning bg-warning/10 p-2 text-xs text-warning">COLISÃO DESLIGADA — sobreposições aparecem em vermelho.</p>}
          {smallEdgeRiskCount > 0 && <p className="border-l-2 border-warning bg-warning/10 p-2 text-xs text-warning" role="status">
            PEÇAS PEQUENAS — {smallEdgeRiskCount} perto das bordas úteis. Confira vácuo, fixação e passadas antes da CNC.
            O posicionamento otimizado não garante retenção física.
          </p>}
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

