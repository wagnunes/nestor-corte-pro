import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { ArrowRightLeft, Magnet, Move, Play, Redo2, RotateCw, Trash2, Undo2 } from "lucide-react";
import { PageHeader } from "@/components/cnc/AppShell";
import { NestingCanvas } from "@/components/cnc/NestingCanvas";
import { OffcutsPanel, toNestingOffcuts, useOffcuts } from "@/components/cnc/OffcutsPanel";
import { fmt, round } from "@/lib/cnc/geometry";
import { useCnc } from "@/lib/cnc/store";
import { validateNestingClearances } from "@/lib/cnc/nesting-validation";
import { sheetName } from "@/lib/cnc/sheet-naming";

export const Route = createFileRoute("/_authenticated/nesting")({
  head: () => ({
    meta: [
      { title: "Nesting e editor CAD — Nestor Corte Pro" },
      {
        name: "description",
        content:
          "Nesting automático em chapas de MDF 1840 × 2740 mm (largura X, altura Y) com edição manual, zoom, pan, rotação validada, undo/redo e cálculo de aproveitamento.",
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
  } = useCnc();
  const [sheetIdx, setSheetIdx] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ stage: string; pct: number } | null>(null);
  const [collisionOn, setCollisionOn] = useState(true);
  const [moveTarget, setMoveTarget] = useState<number | null>(null);
  const [useStock, setUseStock] = useState(true);
  const offcuts = useOffcuts();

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

  const sheet = nesting?.sheets[sheetIdx];
  const selectedItem = sheet?.items.find((i) => i.instanceId === selected) ?? null;
  const selectedPiece = pieces.find((p) => p.id === selectedItem?.pieceId) ?? null;
  const clearanceValidation = validateNestingClearances(nesting, project.settings.sheet);

  return (
    <div>
      <PageHeader
        title="Nesting"
        actions={
          <>
            <button onClick={undo} className="rounded border border-border bg-card px-2 py-2 text-sm hover:bg-secondary" title="Undo">
              <Undo2 className="size-4" />
            </button>
            <button onClick={redo} className="rounded border border-border bg-card px-2 py-2 text-sm hover:bg-secondary" title="Redo">
              <Redo2 className="size-4" />
            </button>
            <button
              onClick={() => {
                const next = !collisionOn;
                setCollisionOn(next);
                toast.message(next ? "Colisão ativada." : "Colisão desligada — movimentação livre das peças.");
              }}
              aria-pressed={!collisionOn}
              title={collisionOn ? "Colisão ativa (clique para desligar)" : "Colisão desligada (clique para ativar)"}
              className={`inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm ${
                collisionOn
                  ? "border-border bg-card hover:bg-secondary"
                  : "border-warning/60 bg-warning/15 text-warning hover:bg-warning/25"
              }`}
            >
              {collisionOn ? <Magnet className="size-4" /> : <Move className="size-4" />}
              {collisionOn ? "Colisão: ativa" : "Colisão: desligada"}
            </button>
            <button
              onClick={run}
              className="inline-flex items-center gap-2 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            >
              <Play className="size-4" /> {nesting ? "Reprocessar" : "Gerar plano de corte"}
            </button>
          </>
        }
      />

      {progress && (
        <div className="panel processing-progress mb-4 p-4" role="status" aria-live="polite">
          <div className="mb-2 flex items-center justify-between text-sm">
            <span className="font-display font-semibold text-card-foreground">{progress.stage}...</span>
            <span className="num">{progress.pct}%</span>
          </div>
          <div className="h-2 overflow-hidden rounded bg-secondary">
            <div className="h-full bg-nestor-green transition-all" style={{ width: `${progress.pct}%` }} />
          </div>
          <ol className="num mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
            {STAGES.map((s, i) => (
              <li key={s}>
                {i + 1}. {s}
              </li>
            ))}
          </ol>
        </div>
      )}

      {nestingStale && nesting && (
        <p className="mb-4 rounded border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning">
          NESTING DESATUALIZADO — houve alteração em peças, operações ou parâmetros. Reprocesse antes de exportar.
        </p>
      )}
      {!collisionOn && (
        <p className="mb-4 rounded border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning">
          COLISÃO DESLIGADA — as peças podem ser sobrepostas livremente. Peças sobrepostas aparecem em vermelho no
          visualizador.
        </p>
      )}
      {validation.counts.CRITICAL > 0 && (
        <p className="mb-4 rounded border border-critical/40 bg-critical/10 px-3 py-2 text-sm text-critical">
          {validation.counts.CRITICAL} erro(s) crítico(s) detectado(s). A exportação final está bloqueada até a resolução.
        </p>
      )}
      {clearanceValidation.issues.length > 0 && (
        <section className="panel mb-4 border-critical/40 bg-critical/5 p-4">
          <h2 className="text-sm font-semibold text-critical">CONFLITOS DE GAP E MARGEM</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Corrija as posições destacadas em vermelho antes de exportar o DXF.
          </p>
          <ul className="mt-2 space-y-1 text-xs text-critical">
            {clearanceValidation.issues.slice(0, 12).map((issue) => (
              <li key={issue.id}>{issue.message}</li>
            ))}
          </ul>
        </section>
      )}

      {!nesting ? (
        <p className="panel p-6 text-sm text-muted-foreground">
          Nenhum nesting executado. Carregue peças e clique em “Gerar plano de corte”.
        </p>
      ) : (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_200px]">
          <div>
            <div className="mb-3 flex flex-wrap gap-1.5">
              {nesting.sheets.map((s, i) => (
                (() => {
                  const sheetHasConflict = s.items.some((item) =>
                    clearanceValidation.conflictingInstanceIds.has(item.instanceId),
                  );
                  return (
                <button
                  key={s.index}
                  onClick={() => (setSheetIdx(i), setSelected(null))}
                  className={`num rounded border px-2.5 py-1 text-xs ${
                    sheetHasConflict
                      ? "border-critical bg-critical/10 text-critical"
                      : i === sheetIdx
                        ? "border-primary bg-primary/15 text-primary"
                        : "border-border bg-card hover:bg-secondary"
                  }`}
                >
                  {sheetName(s)} · {round(s.utilization, 1)}%{sheetHasConflict ? " · CONFLITO" : ""}
                </button>
                  );
                })()
              ))}
            </div>
            {sheet && (
              <NestingCanvas
                sheet={sheet}
                pieces={pieces}
                settings={project.settings}
                colors={colors}
                selected={selected}
                onSelect={setSelected}
                onMove={(id, x, y) => movePlaced(id, x, y, !collisionOn, false)}
                onDragStart={beginDrag}
                collisionEnabled={collisionOn}
              />
            )}
            <div className="mt-3 flex flex-wrap gap-3 text-xs text-muted-foreground">
              {[
                ["Corte", colors.CORTE],
                ["Furo", colors.FURO],
                ["Rasgo/Canal", colors.RASGO],
                ["Pocket/Recorte", colors.POCKET],
                ["Marcação", colors.MARCACAO],
                ["Veio", colors.VEIO],
              ].map(([label, color]) => (
                <span key={label} className="flex items-center gap-1.5">
                  <span className="inline-block size-3 rounded-sm" style={{ backgroundColor: color }} /> {label}
                </span>
              ))}
            </div>
          </div>

          <div className="space-y-4">
            <section className="panel p-4">
              <h2 className="tech-label mb-2">Resumo do nesting</h2>
              <dl className="num space-y-1 text-sm">
                <Row k="Chapas" v={String(nesting.sheets.length)} />
                <Row k="Peças posicionadas" v={String(nesting.totalPieces)} />
                <Row k="Aproveitamento médio" v={`${round(nesting.averageUtilization, 2)}%`} />
                <Row k="Desperdício médio" v={`${round(100 - nesting.averageUtilization, 2)}%`} />
                <Row k="Não posicionadas" v={String(nesting.unplaced.length)} />
              </dl>
              {nesting.unplaced.length > 0 && (
                <ul className="mt-2 space-y-1 text-xs text-critical">
                  {nesting.unplaced.map((u, i) => (
                    <li key={i}>
                      {u.code}: {u.reason}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="panel p-4">
              <h2 className="tech-label mb-2">Peça selecionada</h2>
              {selectedItem && selectedPiece ? (
                <>
                  <dl className="num space-y-1 text-sm">
                    <Row k="Código" v={`${selectedItem.code} (${selectedItem.copyIndex})`} />
                    <Row k="Dimensão" v={`${fmt(selectedItem.width)} × ${fmt(selectedItem.height)} mm`} />
                    <Row k="Posição" v={`X ${fmt(selectedItem.x)} / Y ${fmt(selectedItem.y)}`} />
                    <Row k="Rotação" v={`${selectedItem.rotation}°`} />
                    <Row k="Veio" v={selectedPiece.grainDirection} />
                    <Row k="Operações" v={String(selectedPiece.operations.length)} />
                  </dl>
                  <div className="mt-3 flex gap-2">
                    <button
                      onClick={() => rotatePlaced(selectedItem.instanceId)}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded border border-border bg-card px-2 py-1.5 text-xs hover:bg-secondary"
                    >
                      <RotateCw className="size-3.5" />
                      Rotacionar {selectedPiece.grainDirection === "vertical" || selectedPiece.grainDirection === "horizontal" ? "180°" : "90°"}
                    </button>
                    <button
                      onClick={() => (deletePlaced(selectedItem.instanceId), setSelected(null))}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded border border-destructive/50 bg-destructive/10 px-2 py-1.5 text-xs text-destructive hover:bg-destructive/20"
                    >
                      <Trash2 className="size-3.5" /> Remover da chapa
                    </button>
                  </div>
                  <div className="mt-3 border-t border-border pt-3">
                      <span className="tech-label mb-2 block">Mover para outra chapa</span>
                      {(() => {
                        const targets = nesting.sheets.filter(
                          (s) =>
                            s.index !== sheet?.index &&
                            (s.thickness ?? null) === (sheet?.thickness ?? null) &&
                            (s.material ?? "").trim().toLowerCase() === (sheet?.material ?? "").trim().toLowerCase(),
                        );
                        if (targets.length === 0) {
                          return (
                            <p className="text-xs text-muted-foreground">
                              Nenhuma outra chapa com o mesmo material e espessura.
                            </p>
                          );
                        }
                        return (
                      <div>
                      <select
                          value={moveTarget ?? ""}
                          onChange={(e) => setMoveTarget(e.target.value ? Number(e.target.value) : null)}
                          className="num w-full rounded border border-border bg-card px-2 py-1.5 text-xs"
                        >
                          <option value="">Chapa de destino…</option>
                          {targets.map((s) => (
                              <option key={s.index} value={s.index}>
                                {sheetName(s)} · {round(s.utilization, 1)}%
                              </option>
                            ))}
                        </select>
                        <button
                          disabled={moveTarget === null}
                          onClick={() => {
                            if (moveTarget === null) return;
                            const err = movePlacedToSheet(selectedItem.instanceId, moveTarget, !collisionOn);
                            if (err) {
                              toast.error(err);
                              return;
                            }
                            const target = nesting.sheets.find((s) => s.index === moveTarget);
                            toast.success(`${selectedItem.code} movida para ${target ? sheetName(target) : "a chapa selecionada"}.`);
                            const idx = nesting.sheets.findIndex((s) => s.index === moveTarget);
                            if (idx >= 0) setSheetIdx(idx);
                            setMoveTarget(null);
                          }}
                          className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded border border-primary/60 bg-primary/10 px-2 py-1.5 text-xs font-semibold text-primary hover:bg-primary/20 disabled:opacity-50"
                        >
                          <ArrowRightLeft className="size-3.5" /> Mover
                        </button>
                      </div>
                        );
                      })()}
                    </div>
                  {selectedPiece.rotationLocked && (
                    <p className="mt-2 text-xs text-warning">Rotação bloqueada nesta peça.</p>
                  )}
                  {!selectedPiece.rotationLocked &&
                    (selectedPiece.grainDirection === "vertical" || selectedPiece.grainDirection === "horizontal") && (
                      <p className="mt-2 text-xs text-muted-foreground">Veio travado no eixo Y; somente giro de 180°.</p>
                    )}
                </>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Clique em uma peça no visualizador. Arraste para reposicionar (colisões são bloqueadas).
                </p>
              )}
            </section>
          </div>
        </div>
      )}
      <OffcutsPanel useStock={useStock} onUseStockChange={setUseStock} />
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
