import { duplicateOperation } from "@/lib/cnc/operation-duplicate";
import { PieceGraphicLayer, type PieceGraphicController } from "@/components/cnc/PieceGraphicLayer";
import {f4gCustomSource,isUnresolvedF4gCustom,resolveF4gCustomPiece,type F4gCustomDecision} from "@/lib/cnc/format4-custom-resolution";
import { useEffect, useRef, useState } from "react";
import { buildHardwareTemplate, detectHardwareKind, HARDWARE_BRANDS, HARDWARE_MODELS, type HardwareBrand, type HardwareKind } from "@/lib/cnc/hardware-templates";
import { toast } from "sonner";
import { DxfContourImport } from "@/components/cnc/DxfContourImport";
import { dxfContourBounds, editDxfContourOperation, importedDxfContourPoints } from "@/lib/cnc/dxf-piece-contours";
import { decodePoints, fmt, type Point } from "@/lib/cnc/geometry";
import type { CNCOperation, Face, GrainDirection, OperationType, Piece } from "@/lib/cnc/types";
import { isRhexVBitBevel, RHEX_VBIT_BEVEL_LABEL, RHEX_VBIT_BEVEL_PENDING } from "@/lib/cnc/rhex-vbit-bevel";
import { rhexOperationEdge, RHEX_EDGE_LABELS } from "@/lib/cnc/rhex-machining-face";
import { buildTapeRegistry, distinctTapes, pieceTapes, EDGE_LABEL, DEFAULT_TAPE_COLOR } from "@/lib/cnc/tapes";
import { matchingPieces, previewOperationApplication, type OperationApplyScope } from "@/lib/cnc/apply-operation-equal-pieces";

const GROOVE_TYPES: OperationType[] = ["SLOT", "CHANNEL", "RECESS", "POCKET"];
const HOLE_TYPES: OperationType[] = ["HOLE", "THROUGH_HOLE", "BLIND_HOLE", "DRILLING", "HINGE", "MINIFIX", "DOWEL"];
const isGroove = (t: string) => (GROOVE_TYPES as string[]).includes(t);
const isHole = (t: string) => (HOLE_TYPES as string[]).includes(t);
export function Toggle({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`rounded-full border px-2.5 py-1 text-[10px] font-medium transition-colors ${
        on ? "border-accent bg-accent/15 text-accent" : "border-border bg-card text-muted-foreground hover:bg-secondary"
      }`}
    >
      {children}
    </button>
  );
}

/** Recortes internos passantes da peça, em coordenadas locais (mm, origem inferior-esquerda). */
function localThroughCutouts(piece: Piece): Point[][] {
  const depth = piece.thickness;
  if (!depth || depth <= 0) return [];
  const w = piece.width, h = piece.height;
  if (!w || !h) return [];
  return piece.operations.flatMap((op) => {
    if (op.type !== "INNER_CUT" && op.type !== "RECESS") return [];
    if (op.depth === null || op.depth < depth - 0.01) return [];
    let points = decodePoints(op.metadata?.["points"]);
    if (!points.length && op.x !== null && op.y !== null && op.width !== null && op.height !== null && op.width > 0 && op.height > 0)
      points = [
        { x: op.x, y: op.y },
        { x: op.x + op.width, y: op.y },
        { x: op.x + op.width, y: op.y + op.height },
        { x: op.x, y: op.y + op.height },
      ];
    if (points.length < 3 || !points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))) return [];
    if (points.some((p) => p.x <= 0 || p.y <= 0 || p.x >= w || p.y >= h)) return [];
    return [points];
  });
}

/** Contorno externo real da peça (coordenadas locais); null = usar retângulo. */
export function localOuterContour(piece: Piece): Point[] | null {
  const points = piece.contour;
  const w = piece.width, h = piece.height;
  if (!points || points.length < 3 || points.length > 2000 || !w || !h) return null;
  if (!points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))) return null;
  if (points.some((p) => p.x < -0.01 || p.y < -0.01 || p.x > w + 0.01 || p.y > h + 0.01)) return null;
  return points;
}

type ViewState = { k: number; x: number; y: number };
const FIT: ViewState = { k: 1, x: 0, y: 0 };

export function PieceViewer({
  piece, highlightId, emphasis = false, fillHeight = false, graphic,
}: { piece: Piece; highlightId?: string | null; emphasis?: boolean; fillHeight?: boolean;
  graphic?: PieceGraphicController }) {
  const [showBanding, setShowBanding] = useState(true);
  const [showHoles, setShowHoles] = useState(true);
  const [showGrooves, setShowGrooves] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [view, setView] = useState<ViewState>(FIT);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const dragRef = useRef<{ px: number; py: number } | null>(null);

  const w = piece.width;
  const h = piece.height;

  // zoom pela roda ancorado no cursor (listener nativo não-passivo)
  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1);
      setView((v) => {
        const k = Math.min(8, Math.max(0.5, v.k * Math.exp(-dy * 0.0015)));
        const r = k / v.k;
        return { k, x: px - (px - v.x) * r, y: py - (py - v.y) * r };
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // Outra peça na mesma janela sempre abre enquadrada, sem herdar zoom anterior.
  useEffect(() => setView(FIT), [piece.id]);

  const zoomBy = (factor: number) => {
    const el = frameRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = rect.width / 2;
    const py = rect.height / 2;
    setView((v) => {
      const k = Math.min(8, Math.max(0.5, v.k * factor));
      const r = k / v.k;
      return { k, x: px - (px - v.x) * r, y: py - (py - v.y) * r };
    });
  };

  if (!w || !h || w <= 0 || h <= 0) {
    return (
      <section className="panel p-4">
        <h2 className="tech-label mb-2">Visualização — {piece.code}</h2>
        <p className="text-xs text-muted-foreground">Dimensões não informadas — impossível renderizar a peça.</p>
      </section>
    );
  }

  // canvas interno: largura fixa 1000 unidades, altura proporcional + moldura de cotas
  const cw = 1000;
  const ch = Math.max(80, Math.round((h / w) * cw));
  const pad = 56;
  const u = cw / w; // unidades por mm
  const sy = (y: number) => ch - y * u; // origem inferior-esquerda -> SVG
  const edges = piece.edgeBanding;
  const tapes = pieceTapes(piece);
  const tapeReg = buildTapeRegistry([piece]);
  const tapeColor = (k: "top" | "bottom" | "left" | "right") =>
    distinctTapes(piece).length > 1 ? tapeReg.color(tapes[k]) : DEFAULT_TAPE_COLOR;
  const bandStroke = Math.max(3, 1.2 * u);
  const bandInset = bandStroke / 2;
  const gridStep = w > 1200 ? 100 : w > 400 ? 50 : 10;
  const gridLinesX = Array.from({ length: Math.floor(w / gridStep) }, (_, i) => (i + 1) * gridStep);
  const gridLinesY = Array.from({ length: Math.floor(h / gridStep) }, (_, i) => (i + 1) * gridStep);

  const faceOperations = piece.operations.filter((op) => !rhexOperationEdge(op));
  const holes = faceOperations.filter((o) => isHole(o.type));
  const grooves = faceOperations.filter((o) => isGroove(o.type));
  const selectedOperation = piece.operations.find((op) => op.id === highlightId) ?? null;

  const outer = localOuterContour(piece);
  const cutouts = localThroughCutouts(piece);
  const toPath = (points: Point[]) =>
    points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x * u} ${sy(p.y)}`).join(" ") + " Z";
  const bodyFill = emphasis ? "color-mix(in oklab, var(--color-foreground) 9%, var(--color-card))" : "var(--color-secondary)";

  return (
    <section className={fillHeight ? "technical-viewer technical-viewer--fullscreen" : "technical-viewer"}>
      <div className="technical-viewer__bar px-4">
        <div>
          <h2 className="tech-label">Visualização</h2>
          <p className="num text-xs font-medium">
            {piece.code} · {fmt(w)} × {fmt(h)} mm
            {piece.thickness ? ` × ${fmt(piece.thickness)}` : ""}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Reduzir zoom"
              onClick={() => zoomBy(1 / 1.25)}
              className="rounded border border-border bg-card px-2 py-0.5 text-xs hover:bg-secondary"
            >
              −
            </button>
            <button
              type="button"
              onClick={() => setView(FIT)}
              aria-label="Ajustar a peça inteira na visualização"
              className="rounded border border-border bg-card px-2 py-0.5 text-[10px] hover:bg-secondary"
            >
              Ajustar
            </button>
            <button
              type="button"
              aria-label="Aumentar zoom"
              onClick={() => zoomBy(1.25)}
              className="rounded border border-border bg-card px-2 py-0.5 text-xs hover:bg-secondary"
            >
              +
            </button>
          </div>
          <div className="num flex flex-col items-end gap-0.5 text-[10px] text-muted-foreground">
            <span>{holes.length} furos</span>
            <span>{grooves.length} rasgos</span>
            {selectedOperation && <span className="font-semibold text-info" role="status">
              Em destaque: {isRhexVBitBevel(selectedOperation) ? RHEX_VBIT_BEVEL_LABEL : selectedOperation.type}
            </span>}
          </div>
        </div>
      </div>

      <div className="technical-viewer__canvas p-4">
        <div
          ref={frameRef}
          className="piece-viewer__frame touch-none overflow-hidden rounded border border-border bg-card p-3 shadow-inner"
          style={{ cursor: graphic && graphic.mode !== "pan" ? "crosshair" : dragRef.current ? "grabbing" : "grab" }}
          onPointerDown={(e) => {
            if (graphic && graphic.mode !== "pan" && !e.altKey) return;
            dragRef.current = { px: e.clientX, py: e.clientY };
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            const d = dragRef.current;
            if (!d) return;
            const dx = e.clientX - d.px;
            const dy = e.clientY - d.py;
            dragRef.current = { px: e.clientX, py: e.clientY };
            setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
          }}
          onPointerUp={() => (dragRef.current = null)}
          onPointerCancel={() => (dragRef.current = null)}
        >
          <div
            className="h-full w-full"
            style={{
              transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})`,
              transformOrigin: "0 0",
            }}
          >
          <svg
            viewBox={`${-pad} ${-pad} ${cw + pad * 2} ${ch + pad * 2}`}
            preserveAspectRatio="xMidYMid meet"
            className="block h-full w-full text-foreground"
            role="img"
            aria-label={`Croqui da peça ${piece.code}`}
          >
            {/* corpo da peça: contorno real do DXF ou retângulo (fallback) */}
            {outer ? (
              <path d={toPath(outer)} fill={bodyFill} opacity={emphasis ? 1 : 0.65} />
            ) : (
              <rect
                x={0}
                y={0}
                width={cw}
                height={ch}
                fill={bodyFill}
                opacity={emphasis ? 1 : 0.65}
              />
            )}
            {/* vazios de recortes internos passantes */}
            {cutouts.map((points, i) => (
              <path key={`cut${i}`} d={toPath(points)} fill="var(--color-card)" stroke="currentColor" strokeWidth={1.5} strokeDasharray="8 5" opacity={0.95} />
            ))}
            {showGrid && (
              <g stroke="currentColor" strokeWidth={0.8} opacity={emphasis ? 0.32 : 0.18}>
                {gridLinesX.map((v) => (
                  <line key={`gx${v}`} x1={v * u} y1={0} x2={v * u} y2={ch} />
                ))}
                {gridLinesY.map((v) => (
                  <line key={`gy${v}`} x1={0} y1={sy(v)} x2={cw} y2={sy(v)} />
                ))}
              </g>
            )}
            {/* contorno */}
            {outer ? (
              <path d={toPath(outer)} fill="none" stroke="currentColor" strokeWidth={emphasis ? 4.5 : 3} />
            ) : (
              <rect x={0} y={0} width={cw} height={ch} fill="none" stroke="currentColor" strokeWidth={emphasis ? 4.5 : 3} />
            )}

            {/* cotas */}
            <g stroke="currentColor" strokeWidth={1.2} opacity={emphasis ? 0.9 : 0.65}>
              <line x1={0} y1={ch + 26} x2={cw} y2={ch + 26} />
              <line x1={0} y1={ch + 18} x2={0} y2={ch + 34} />
              <line x1={cw} y1={ch + 18} x2={cw} y2={ch + 34} />
              <line x1={-26} y1={0} x2={-26} y2={ch} />
              <line x1={-34} y1={0} x2={-18} y2={0} />
              <line x1={-34} y1={ch} x2={-18} y2={ch} />
            </g>
            <text
              x={cw / 2}
              y={ch + 52}
              textAnchor="middle"
              fill="currentColor"
              fontSize={26}
              opacity={emphasis ? 0.95 : 0.75}
            >
              {fmt(w)} mm
            </text>
            <text
              x={-36}
              y={ch / 2}
              textAnchor="middle"
              fill="currentColor"
              fontSize={26}
              opacity={emphasis ? 0.95 : 0.75}
              transform={`rotate(-90 -36 ${ch / 2})`}
            >
              {fmt(h)} mm
            </text>

            {/* fita de borda */}
            {showBanding && (
              <g
                strokeWidth={bandStroke}
                strokeDasharray={`${Math.min(6 * u, 24)} ${Math.min(4 * u, 16)}`}
                fill="none"
              >
                {edges.top && <line stroke={tapeColor("top")} x1={0} y1={bandInset} x2={cw} y2={bandInset} />}
                {edges.bottom && (
                  <line stroke={tapeColor("bottom")} x1={0} y1={ch - bandInset} x2={cw} y2={ch - bandInset} />
                )}
                {edges.left && <line stroke={tapeColor("left")} x1={bandInset} y1={0} x2={bandInset} y2={ch} />}
                {edges.right && (
                  <line stroke={tapeColor("right")} x1={cw - bandInset} y1={0} x2={cw - bandInset} y2={ch} />
                )}
              </g>
            )}

            {/* operações */}
            {faceOperations.map((op) => {
              const hot = selectedOperation?.id === op.id;
              const dimmed = !!selectedOperation && !hot;
              const contour = importedDxfContourPoints(op);
              if (contour.length >= 3) return (
                <path key={op.id} d={toPath(contour)} data-selected-operation={hot ? op.id : undefined}
                  fill={hot ? "var(--color-info)" : "none"} fillOpacity={0.12}
                  stroke={hot ? "var(--color-info)" : "currentColor"} strokeWidth={hot ? 3 : 1.5}
                  vectorEffect="non-scaling-stroke" strokeDasharray="5 3" opacity={dimmed ? 0.3 : 1} pointerEvents="none">
                  <title>Recorte DXF</title>
                </path>
              );
              if (op.type === "RECESS") {
                if (!showGrooves) return null;
                const points = decodePoints(op.metadata?.["points"]);
                const { x, y, width, height, diameter } = op;
                let shape: React.ReactNode = null;
                if (points.length >= 3) {
                  shape = <path d={toPath(points)} />;
                } else if (x !== null && y !== null) {
                  if (diameter !== null && diameter > 0) {
                    shape = <circle cx={x * u} cy={sy(y)} r={diameter * u / 2} />;
                  } else if (width !== null && height !== null && width > 0 && height > 0) {
                    shape = <rect x={x * u} y={sy(y + height)} width={width * u} height={height * u} />;
                  }
                }
                if (!shape) return null;
                return (
                  <g key={op.id} fill={hot ? "var(--color-info)" : "var(--color-op-slot)"}
                    opacity={dimmed ? 0.3 : 1} data-selected-operation={hot ? op.id : undefined}>
                    <title>{`RECESS ${fmt(width)}×${fmt(height)} @ X${fmt(x)} Y${fmt(y)}`}</title>
                    {shape}
                  </g>
                );
              }
              if (op.x === null || op.y === null) return null;
              if (isHole(op.type)) {
                if (!showHoles) return null;
                const d = op.diameter ?? 5;
                const r = Math.max((d / 2) * u, 3);
                return (
                  <g key={op.id} data-selected-operation={hot ? op.id : undefined} opacity={dimmed ? 0.3 : 1}>
                    <circle
                      cx={op.x * u}
                      cy={sy(op.y)}
                      r={r}
                      fill={hot ? "color-mix(in oklab, var(--color-op-hole) 20%, transparent)" : "none"}
                      stroke="var(--color-op-hole)"
                      strokeWidth={hot ? 4 : 2}
                    >
                      <title>{`${op.type} Ø${fmt(op.diameter)} @ X${fmt(op.x)} Y${fmt(op.y)}`}</title>
                    </circle>
                    {hot && <>
                      <circle cx={op.x * u} cy={sy(op.y)} r={r + 12} fill="none"
                        stroke="var(--color-info)" strokeWidth={5} strokeDasharray="10 5"
                        pointerEvents="none" />
                      <circle cx={op.x * u} cy={sy(op.y)} r={r + 19} fill="none"
                        stroke="var(--color-info)" strokeWidth={1.5}
                        pointerEvents="none" />
                    </>}
                  </g>
                );
              }
              if (isGroove(op.type)) {
                if (!showGrooves) return null;
                const gw = (op.width ?? 0) * u;
                const gh = (op.height ?? 0) * u;
                if (gw <= 0 && gh <= 0) return null;
                const horizontal = gw >= gh;
                const sw = Math.max(horizontal ? gh : gw, 2.5);
                const x1 = op.x * u;
                const y1 = sy(op.y + (op.height ?? 0));
                const common = {
                  stroke: hot ? "var(--color-info)" : "var(--color-op-slot)",
                  strokeWidth: sw,
                  strokeLinecap: "round" as const,
                  opacity: dimmed ? 0.3 : 1,
                  style: hot ? { filter: "drop-shadow(0 0 8px var(--color-info))" } : undefined,
                  "data-selected-operation": hot ? op.id : undefined,
                };
                return horizontal ? (
                  <line key={op.id} x1={x1} y1={y1 + gh / 2} x2={x1 + gw} y2={y1 + gh / 2} {...common}>
                    <title>{`${op.type} ${fmt(op.width)}×${fmt(op.height)} @ X${fmt(op.x)} Y${fmt(op.y)}`}</title>
                  </line>
                ) : (
                  <line key={op.id} x1={x1 + gw / 2} y1={y1} x2={x1 + gw / 2} y2={y1 + gh} {...common}>
                    <title>{`${op.type} ${fmt(op.width)}×${fmt(op.height)} @ X${fmt(op.x)} Y${fmt(op.y)}`}</title>
                  </line>
                );
              }
              // Outras operações com posição (marcações, referências etc.) ganham
              // um marcador visual ao serem escolhidas, sem alterar a geometria.
              if (hot && op.type !== "OUTER_CUT") {
                const px = op.x * u;
                const py = sy(op.y);
                return (
                  <g key={op.id} data-selected-operation={op.id} pointerEvents="none"
                    stroke="var(--color-info)" fill="none">
                    <circle cx={px} cy={py} r={18} strokeWidth={4} />
                    <path d={`M${px - 28} ${py}H${px + 28} M${px} ${py - 28}V${py + 28}`}
                      strokeWidth={2.5} />
                  </g>
                );
              }
              return null;
            })}
            {/* OUTER_CUT é o contorno da peça, não um furo ou rasgo.
                Selecioná-lo destaca o perímetro já existente no desenho. */}
            {selectedOperation?.type === "OUTER_CUT" && (
              <g data-selected-operation={selectedOperation.id} pointerEvents="none">
                {outer ? (
                  <path d={toPath(outer)} fill="none" stroke="var(--color-info)"
                    strokeWidth={10} strokeLinejoin="round" strokeDasharray="24 10" />
                ) : (
                  <rect x={0} y={0} width={cw} height={ch} fill="none"
                    stroke="var(--color-info)" strokeWidth={10} strokeDasharray="24 10" />
                )}
              </g>
            )}
            {graphic && graphic.mode !== "pan" && (
              <PieceGraphicLayer piece={{ ...piece, operations: faceOperations }} scale={u} height={ch} graphic={graphic} />
            )}
          </svg>
          </div>
        </div>
        <div className="technical-viewer__legend -mx-4 -mb-4 mt-3">
          <span className="technical-viewer__legend-item text-op-hole">
            <span className="inline-block size-2.5 rounded-full border-2 border-current" /> furo
          </span>
          <span className="technical-viewer__legend-item text-op-slot">
            <span className="technical-viewer__swatch" /> rasgo (espessura real)
          </span>
          <span className="technical-viewer__legend-item text-op-hole">
            <span className="inline-block w-4 border-t-2 border-dashed border-current" /> fita de borda
          </span>
        </div>
      </div>
    </section>
  );
}

export function BandingRotationPanel({
  piece,
  onChange,
}: {
  piece: Piece;
  onChange: (patch: Partial<Piece>) => void;
}) {
  return (
    <section className="panel p-4">
      <h2 className="tech-label mb-3">Fitas de borda e rotação</h2>
      <div className="flex flex-wrap items-center gap-4 text-xs">
        <div className="flex flex-wrap gap-3">
          {(["top", "bottom", "left", "right"] as const).map((s) => {
            const tapes = pieceTapes(piece);
            const reg = buildTapeRegistry([piece]);
            const color = distinctTapes(piece).length > 1 ? reg.color(tapes[s]) : DEFAULT_TAPE_COLOR;
            return (
              <label key={s} className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={piece.edgeBanding[s]}
                  onChange={(e) =>
                    onChange({ edgeBanding: { ...piece.edgeBanding, [s]: e.target.checked } })
                  }
                />
                <span
                  className="inline-block h-2.5 w-2.5 rounded-sm"
                  style={{ background: piece.edgeBanding[s] ? color : "transparent", border: `1px solid ${color}` }}
                />
                {EDGE_LABEL[s]}
                <input
                  type="text"
                  placeholder="cor / fita"
                  className="input h-6 w-28 px-1 text-[11px]"
                  disabled={!piece.edgeBanding[s]}
                  value={piece.edgeTapes?.[s] ?? ""}
                  onChange={(e) =>
                    onChange({
                      edgeTapes: {
                        top: piece.edgeTapes?.top ?? null,
                        bottom: piece.edgeTapes?.bottom ?? null,
                        left: piece.edgeTapes?.left ?? null,
                        right: piece.edgeTapes?.right ?? null,
                        [s]: e.target.value.trim() || null,
                      },
                    })
                  }
                />
              </label>
            );
          })}
        </div>
        <div className="h-4 w-px bg-border" />
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={piece.rotationLocked}
            onChange={(e) => onChange({ rotationLocked: e.target.checked })}
          />
          rotação bloqueada
        </label>
      </div>
    </section>
  );
}

export function HingePanel({
  piece,
  onUpdate,
}: {
  piece: Piece;
  onUpdate: (opId: string, patch: Partial<CNCOperation>) => void;
}) {
  const hinges = piece.operations.filter((o) => o.type === "HINGE");
  if (hinges.length === 0) return null;

  // Dobradiças ficam sempre sobre a MAIOR dimensão da peça: eixo do furo a
  // "offset" de cada extremidade do lado maior e a "edge" da aresta do lado menor.
  const w = piece.width ?? 0;
  const h = piece.height ?? 0;
  const alongX = w > h; // porta deitada: furos na horizontal; em pé: na vertical
  const axis = alongX ? ("x" as const) : ("y" as const);
  const cross = alongX ? ("y" as const) : ("x" as const);
  const maior = alongX ? w : h;
  const sorted = [...hinges].sort((a, b) => (a[axis] ?? 0) - (b[axis] ?? 0));
  const first = sorted[0]!;
  const offset = first[axis] ?? 117.5;
  const edge = first[cross] ?? 22.5;
  const dia = first.diameter ?? 35;
  const dep = first.depth ?? 13;

  const apply = (patch: { offset?: number; edge?: number; diameter?: number; depth?: number }) => {
    const n = sorted.length;
    sorted.forEach((op, i) => {
      const p: Partial<CNCOperation> = {};
      if (patch.offset !== undefined) {
        // extremos no offset; intermediários igualmente distribuídos
        const t = n === 1 ? 0.5 : i / (n - 1);
        p[axis] = Math.round((patch.offset + (maior - 2 * patch.offset) * t) * 10) / 10;
      }
      if (patch.edge !== undefined) p[cross] = patch.edge;
      if (patch.diameter !== undefined) p.diameter = patch.diameter;
      if (patch.depth !== undefined) p.depth = patch.depth;
      onUpdate(op.id, p);
    });
    toast.success("Furos de dobradiça ajustados.");
  };

  return (
    <section className="panel border-accent/40 p-4">
      <h2 className="tech-label mb-1">Furos de dobradiça — Porta ({hinges.length})</h2>
      <p className="mb-3 text-[11px] text-muted-foreground">
        Quantidade por tamanho (≤900 = 2 · 910–1500 = 3 · 1510–2000 = 4 · 2010–2700 = 5 furos), sobre a
        maior dimensão ({alongX ? `comprimento X = ${fmt(w)} mm` : `altura Y = ${fmt(h)} mm`}): extremos na
        distância das extremidades e intermediários igualmente distribuídos.
      </p>
      <div className="grid grid-cols-2 gap-2">
        <Num label={`Distância das extremidades ${alongX ? "X" : "Y"} (mm)`} value={offset} onChange={(v) => v !== null && apply({ offset: v })} />
        <Num label={`Distância da aresta ${alongX ? "Y" : "X"} (mm)`} value={edge} onChange={(v) => v !== null && apply({ edge: v })} />
        <Num label="Diâmetro (mm)" value={dia} onChange={(v) => v !== null && apply({ diameter: v })} />
        <Num label="Profundidade (mm)" value={dep} onChange={(v) => v !== null && apply({ depth: v })} />
      </div>
      <p className="num mt-2 text-[11px] text-muted-foreground">
        Furos atuais: {sorted.map((o) => `${alongX ? "X" : "Y"} ${fmt(o[axis])}`).join(" · ")}
      </p>
    </section>
  );
}

/** Duas ações EXPLÍCITAS. As caixas começam vazias: jamais extrair
 * coordenadas de comandos desconhecidos ou inferir dimensões da peça.
 */
function UninterpretedF4gOperation({
  piece,op,onResolve,
}:{
  piece:Piece;op:CNCOperation;
  onResolve:(opId:string,decision:F4gCustomDecision)=>void;
}){
  const source=f4gCustomSource(piece,op);
  const [kind,setKind]=useState<"HOLE"|"CHANNEL">(
    source.command==="G81"?"HOLE":"CHANNEL");
  const [x,setX]=useState<number|null>(null);
  const [y,setY]=useState<number|null>(null);
  const [diameter,setDiameter]=useState<number|null>(null);
  const [width,setWidth]=useState<number|null>(null);
  const [height,setHeight]=useState<number|null>(null);
  const [depth,setDepth]=useState<number|null>(null);
  const [error,setError]=useState<string|null>(null);
  const confirmDiscard=()=>{
    if(!window.confirm(
      `Descartar a usinagem F4G não interpretada da peça ${piece.code}?
Comando original: ${source.raw||"(ausente)"}
Essa operação NÃO será executada pela CNC. A decisão ficará no histórico da peça e poderá ser desfeita pelo botão Desfazer.`))return;
    onResolve(op.id,{kind:"DISCARD"});
  };
  const confirmConvert=()=>{
    if(x===null||y===null||depth===null||
       (kind==="HOLE"?diameter===null:width===null||height===null)){
      setError("Informe X, Y, profundidade e o diâmetro ou comprimento/largura.");
      return;
    }
    const decision:F4gCustomDecision=kind==="HOLE"
      ?{kind:"CONVERT",type:"HOLE",x,y,depth,diameter:diameter!}
      :{kind:"CONVERT",type:"CHANNEL",x,y,depth,width:width!,height:height!};
    try{
      // Validar geometricamente antes de pedir confirmação e antes de persistir.
      resolveF4gCustomPiece(piece,op.id,decision);
      setError(null);
      if(!window.confirm(
        `Substituir a usinagem F4G não interpretada por ${kind} na face A da peça ${piece.code}?
Verifique as coordenadas e a profundidade digitadas: elas NÃO são inferidas do arquivo.
A decisão ficará no histórico; o nesting deverá ser reprocessado.`))return;
      onResolve(op.id,decision);
    }catch(e){
      setError(e instanceof Error?e.message:"Dados de usinagem inválidos.");
    }
  };
  return (
    <div className="mt-2 space-y-2 rounded-md border border-warning/50 bg-warning/5 p-3"
      data-f4g-custom-pending={op.id}>
      <p className="text-sm font-semibold text-warning">Usinagem não interpretada</p>
      <p className="text-xs text-foreground">
        {source.reason} — ${source.file}{source.line!==null?`, linha ${source.line}`:""}
      </p>
      <div className="max-h-24 overflow-auto rounded border border-border bg-card p-2">
        <code className="whitespace-pre-wrap break-all text-[11px]">
          {source.raw||"Comando original indisponível"}
        </code>
      </div>
      <p className="text-xs text-muted-foreground">
        Sem decisão do operador, a exportação permanece bloqueada.
        Descartar registra o comando no histórico; converter exige coordenadas reais confirmadas.
      </p>
      <button type="button" onClick={confirmDiscard}
        className="rounded border border-destructive px-2 py-1 text-xs text-destructive hover:bg-destructive/10">
        Descartar operação
      </button>
      <div className="space-y-2 border-t border-border pt-2">
        <label className="block">
          <span className="tech-label">Informar coordenadas — converter para</span>
          <select aria-label={`Converter usinagem não interpretada ${op.id}`}
            className="mt-1 w-full rounded border border-input bg-background p-1.5 text-xs"
            value={kind} onChange={e=>setKind(e.target.value as "CHANNEL"|"HOLE")}>
            <option value="CHANNEL">Canal (CHANNEL)</option>
            <option value="HOLE">Furo (HOLE)</option>
          </select>
        </label>
        <div className="grid grid-cols-2 gap-2">
          <Num label="X (mm)" value={x} onChange={setX}/>
          <Num label="Y (mm)" value={y} onChange={setY}/>
          {kind==="HOLE"
            ?<Num label="Diâmetro (mm)" value={diameter} onChange={setDiameter}/>
            :<>
              <Num label="Comprimento X (mm)" value={width} onChange={setWidth}/>
              <Num label="Largura Y (mm)" value={height} onChange={setHeight}/>
            </>}
          <Num label="Profundidade (mm)" value={depth} onChange={setDepth}/>
        </div>
        <p className="text-xs text-muted-foreground">
          Coordenadas locais da peça (X/Y) na face A. Profundidade menor que a espessura;
          canais devem ficar dentro da peça. Outros bloqueios CNC continuam sujeitos à validação.
        </p>
        {error&&<p role="alert" className="text-xs text-destructive">{error}</p>}
        <button type="button" onClick={confirmConvert}
          className="rounded border border-accent bg-accent/10 px-3 py-1.5 text-xs font-semibold text-accent hover:bg-accent/20">
          Confirmar coordenadas e converter
        </button>
      </div>
    </div>
  );
}

const contourFields = [
  ["x", "X (mm)"], ["y", "Y (mm)"], ["width", "Largura (mm)"], ["height", "Altura (mm)"], ["depth", "Profundidade (mm)"],
] as const;

function DxfCutoutFields({ piece, op, onSave }: { piece: Piece; op: CNCOperation; onSave: (op: CNCOperation) => void }) {
  const [draft, setDraft] = useState(() => {
    const b = dxfContourBounds(importedDxfContourPoints(op));
    return { x: String(b.minX), y: String(b.minY), width: String(+(b.maxX - b.minX).toFixed(4)),
      height: String(+(b.maxY - b.minY).toFixed(4)), depth: op.depth?.toString() ?? "" };
  });
  function apply() {
    const number = (value: string) => value.trim() ? Number(value) : NaN;
    try {
      onSave(editDxfContourOperation(piece, op, {
        x: number(draft.x), y: number(draft.y), width: number(draft.width), height: number(draft.height),
        depth: draft.depth.trim() ? number(draft.depth) : null,
      }));
      toast.success("Recorte DXF atualizado. Reprocesse o nesting.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível editar o recorte DXF.");
    }
  }
  return (
    <fieldset>
      <legend className="mb-1 text-xs font-medium">Editar recorte DXF</legend>
      <div className="grid grid-cols-3 gap-1.5">
        {contourFields.map(([field, label]) => (
          <label key={field} className="block">
            <span className="tech-label">{label}</span>
            <input type="number" step="any" value={draft[field]}
              onChange={(e) => setDraft({ ...draft, [field]: e.target.value })}
              className="num w-full rounded border border-input bg-background px-1 py-0.5 text-xs" />
          </label>
        ))}
      </div>
      <button type="button" onClick={apply}
        className="mt-2 rounded border border-info/50 px-2 py-1 text-xs text-info hover:bg-info/10">
        Aplicar edição
      </button>
    </fieldset>
  );
}

export function OperationsPanel({
  piece,
  pieces,
  selectedOperationId,
  onSelectOperation,
  onUpdate,
  onAdd,
  onAddMany,
  onRemove,
  onResolveUninterpreted,
  onSwitchContourRole,
  onApplyPiecePatch,
}: {
  piece: Piece;
  pieces: Piece[];
  selectedOperationId: string | null;
  onSelectOperation: (opId: string) => void;
  onUpdate: (opId: string, patch: Partial<CNCOperation>) => void;
  onAdd: (op: CNCOperation, scope: OperationApplyScope) => void;
  onAddMany: (ops: CNCOperation[], scope: OperationApplyScope) => void;
  onRemove: (opId: string) => void;
  onResolveUninterpreted:(opId:string,decision:F4gCustomDecision)=>void;
  onSwitchContourRole: (opId: string, role: "INNER_CUT" | "OUTER_CUT") => void;
  onApplyPiecePatch?: (patch: Partial<Piece>) => void;
}) {
  const recognizedKind = detectHardwareKind(piece);
  const [hardwareOpen, setHardwareOpen] = useState(false);
  const [hardwareKind, setHardwareKind] = useState<HardwareKind>(recognizedKind ?? "door");
  const [hardwareBrand, setHardwareBrand] = useState<HardwareBrand>("Hettich");
  const [hardwareModel, setHardwareModel] = useState("OUTRO");
  const [hardwareFace, setHardwareFace] = useState<"TOP" | "BOTTOM">("TOP");
  const [hardwareFaceEdge, setHardwareFaceEdge] = useState<"left" | "right" | "top" | "bottom">("top");
  const [hardwareCount, setHardwareCount] = useState(5);
  const [hardwareEnd, setHardwareEnd] = useState<number | null>(100);
  const [hardwareEdge, setHardwareEdge] = useState<number | null>(21.5);
  const [hardwareLeft, setHardwareLeft] = useState<number | null>(null);
  const [hardwareRight, setHardwareRight] = useState<number | null>(null);
  const [hardwareBottom, setHardwareBottom] = useState<number | null>(null);
  const [hardwareDia, setHardwareDia] = useState<number | null>(35);
  const [hardwareDepth, setHardwareDepth] = useState<number | null>(13);
  const [hardwareError, setHardwareError] = useState<string | null>(null);
  const [hardwareScope, setHardwareScope] = useState<OperationApplyScope>("selected");
  const equalPieces = matchingPieces(pieces, piece.id);
  const suggestedHardwareModel = HARDWARE_MODELS[hardwareBrand][hardwareKind];
  const hardwareConfig = hardwareKind === "door" ? {
    kind: "door" as const, brand: hardwareBrand, model: hardwareModel.trim(), face: hardwareFace, hingeEdge: hardwareFaceEdge,
    count: hardwareCount, endOffset: hardwareEnd ?? NaN, edgeDistance: hardwareEdge ?? NaN,
    diameter: hardwareDia ?? NaN, depth: hardwareDepth ?? NaN,
  } : {
    kind: "drawer" as const, brand: hardwareBrand, model: hardwareModel.trim(), face: hardwareFace,
    leftOffset: hardwareLeft ?? NaN, rightOffset: hardwareRight ?? NaN, bottomOffset: hardwareBottom ?? NaN,
    diameter: hardwareDia ?? NaN, depth: hardwareDepth ?? NaN,
  };
  const hardwarePreview = buildHardwareTemplate(piece, hardwareConfig);
  const effectiveHardwareScope: OperationApplyScope = hardwareScope === "equal" && equalPieces.length > 1 ? "equal" : "selected";
  const hardwareTargets = effectiveHardwareScope === "equal" ? equalPieces : [piece];
  const hardwarePending = hardwarePreview.operations.reduce((sum, op) =>
    sum + previewOperationApplication(pieces, piece.id, op, effectiveHardwareScope).pending.length, 0);
  const applyHardware = () => {
    if (hardwarePreview.error) return setHardwareError(hardwarePreview.error);
    if (hardwarePending === 0) return setHardwareError("Todas as furações já existem nas peças selecionadas.");
    const codes = hardwareTargets.map((p) => p.code).join(", ");
    if (!window.confirm(`Confirmar ${hardwarePreview.operations.length} furações em ${hardwareTargets.length} peça(s), face ${hardwareFace === "TOP" ? "superior" : "inferior"}, para ${hardwareBrand} / ${hardwareModel}?\nCódigos: ${codes}\nInclusões previstas: ${hardwarePending}. Confira modelo, posição, diâmetro e profundidade antes da fabricação.`)) return;
    onAddMany(hardwarePreview.operations, effectiveHardwareScope);
    setHardwareOpen(false);
    setHardwareScope("selected");
    setHardwareError(null);
    toast.success(`Gabarito aplicado a ${hardwareTargets.length} peça(s). Refaça o nesting antes de exportar.`);
  };
  const [mode, setMode] = useState<"none" | "hole" | "groove">("none");
  const [dup, setDup] = useState<{ id: string; dx: number; dy: number; count: number } | null>(null);
  const [x, setX] = useState<number | null>(null);
  const [y, setY] = useState<number | null>(null);
  const [diameter, setDiameter] = useState<number | null>(8);
  const [depth, setDepth] = useState<number | null>(null);
  const [gw, setGw] = useState<number | null>(null);
  const [gh, setGh] = useState<number | null>(4);
  const [face, setFace] = useState<Face>("TOP");
  const [type, setType] = useState<OperationType>("HOLE");
  const [error, setError] = useState<string | null>(null);
  const [scope, setScope] = useState<OperationApplyScope>("selected");
  const canApplyAll = equalPieces.length > 1;
  const effectiveScope: OperationApplyScope = canApplyAll && scope === "equal" ? "equal" : "selected";
  const draft: CNCOperation = {
    id: "preview", pieceId: piece.id, type, x, y,
    width: mode === "groove" ? gw : null,
    height: mode === "groove" ? gh : null,
    diameter: mode === "hole" ? diameter : null,
    depth, angle: null, face, tool: null,
    metadata: { origem: "entrada manual" },
  };
  const preview = previewOperationApplication(pieces, piece.id, draft, effectiveScope);

  const open = (m: "hole" | "groove") => {
    setMode((cur) => (cur === m ? "none" : m));
    setError(null);
    setScope("selected");
    setType(m === "hole" ? "HOLE" : "SLOT");
  };

  const submit = () => {
    if (x === null || y === null || !Number.isFinite(x) || !Number.isFinite(y))
      return setError("Informe X e Y válidos (mm, origem inferior-esquerda).");
    if (depth === null || !Number.isFinite(depth) || depth <= 0)
      return setError("Informe uma profundidade positiva para a usinagem.");
    if (mode === "hole" && (!diameter || !Number.isFinite(diameter) || diameter <= 0))
      return setError("Informe o diâmetro do furo.");
    if (mode === "groove" && ((!gw || !Number.isFinite(gw) || gw <= 0) || (!gh || !Number.isFinite(gh) || gh <= 0)))
      return setError("Informe comprimento e largura do rasgo.");
    if (effectiveScope === "equal") {
      const codes = preview.targets.map((p) => p.code).join(", ");
      if (!window.confirm(`Aplicar esta operação às ${preview.targets.length} peças iguais?\nCódigos: ${codes}\nSerão incluídas: ${preview.pending.length}. Já existentes: ${preview.skipped.length}.\nConfirma?`))
        return;
    }
    if (preview.pending.length === 0) {
      setError("Esta mesma operação já existe na(s) peça(s) escolhida(s).");
      return;
    }
    onAdd({ ...draft, id: `manual_op_${Date.now()}` }, effectiveScope);
    setMode("none");
    setScope("selected");
    setError(null);
    toast.success(effectiveScope === "equal"
      ? `Operação aplicada a ${preview.pending.length} peça(s).${preview.skipped.length ? ` ${preview.skipped.length} já possuía(m) esta usinagem.` : ""}`
      : "Operação adicionada à peça selecionada.");
  };

  return (
    <section className="panel p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="tech-label">Operações ({piece.operations.length})</h2>
        <div className="flex flex-wrap gap-1.5">
          {onApplyPiecePatch && <DxfContourImport key={piece.id} piece={piece} onApply={onApplyPiecePatch} />}
          <button onClick={() => { setHardwareOpen((v) => !v); setHardwareError(null); }}
            className="rounded border border-accent bg-accent/10 px-2 py-1 text-[10px] font-medium text-accent hover:bg-accent/20">
            + Gabarito de ferragem
          </button>
          <button
            onClick={() => open("hole")}
            className="rounded border border-accent bg-accent/10 px-2 py-1 text-[10px] font-medium text-accent hover:bg-accent/20"
          >
            + Furo
          </button>
          <button
            onClick={() => open("groove")}
            className="rounded border border-accent bg-accent/10 px-2 py-1 text-[10px] font-medium text-accent hover:bg-accent/20"
          >
            + Rasgo
          </button>
        </div>
      </div>

      {hardwareOpen && (
        <div className="mb-3 space-y-3 rounded border border-accent/40 bg-accent/5 p-3">
          <p className="tech-label">Gabarito de ferragem — {recognizedKind ? (recognizedKind === "door" ? "porta detectada" : "frente de gaveta detectada") : "tipo não reconhecido (confirmar manualmente)"}</p>
          <p className="text-xs text-muted-foreground">Medidas específicas devem ser conferidas na ficha técnica do modelo. Nenhuma furação é aplicada automaticamente.</p>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs">Tipo de peça
              <select className="mt-1 w-full rounded border border-border bg-card p-2" value={hardwareKind} onChange={(e) => { setHardwareKind(e.target.value as HardwareKind); setHardwareModel(""); setHardwareError(null); }}>
                <option value="door">Porta</option><option value="drawer">Frente de gaveta</option>
              </select>
            </label>
            <label className="text-xs">Fabricante
              <select className="mt-1 w-full rounded border border-border bg-card p-2" value={hardwareBrand} onChange={(e) => { setHardwareBrand(e.target.value as HardwareBrand); setHardwareModel(""); setHardwareError(null); }}>
                {HARDWARE_BRANDS.map((b) => <option key={b} value={b}>{b}</option>)}
              </select>
            </label>
          </div>
          <div className="text-xs text-muted-foreground">Referência da biblioteca: {suggestedHardwareModel}</div>
          <label className="block text-xs">Modelo confirmado da ferragem
            <input className="mt-1 w-full rounded border border-border bg-card p-2" value={hardwareModel} placeholder="Informe o modelo exato após conferir a ficha técnica" onChange={(e) => setHardwareModel(e.target.value)} />
          </label>
          <label className="text-xs">Face para aplicar as furações
            <select aria-label="Face para aplicar as furações do gabarito" className="mt-1 w-full rounded border border-border bg-card p-2" value={hardwareFace} onChange={(e) => setHardwareFace(e.target.value as "TOP" | "BOTTOM")}>
              <option value="TOP">Face superior</option>
              <option value="BOTTOM">Face inferior</option>
            </select>
          </label>
          {hardwareKind === "door" ? (
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs">Borda das dobradiças
                <select className="mt-1 w-full rounded border border-border bg-card p-2" value={hardwareFaceEdge} onChange={(e) => setHardwareFaceEdge(e.target.value as typeof hardwareFaceEdge)}>
                  <option value="left">Esquerda</option><option value="right">Direita</option><option value="top">Superior</option><option value="bottom">Inferior</option>
                </select>
              </label>
              <label className="text-xs">Quantidade
                <input type="number" min={2} max={8} step={1} value={hardwareCount} onChange={(e) => setHardwareCount(Number(e.target.value))} className="mt-1 w-full rounded border border-border bg-card p-2" />
              </label>
              <Num label="Distância dos extremos (mm)" value={hardwareEnd} onChange={setHardwareEnd}/>
              <Num label="Eixo do furo até borda (mm)" value={hardwareEdge} onChange={setHardwareEdge}/>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <Num label="Eixo esquerdo até borda (mm)" value={hardwareLeft} onChange={setHardwareLeft}/>
              <Num label="Eixo direito até borda (mm)" value={hardwareRight} onChange={setHardwareRight}/>
              <Num label="Eixo até borda inferior (mm)" value={hardwareBottom} onChange={setHardwareBottom}/>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Num label="Diâmetro (mm)" value={hardwareDia} onChange={setHardwareDia}/>
            <Num label="Profundidade (mm)" value={hardwareDepth} onChange={setHardwareDepth}/>
          </div>
          <p className="text-xs">Face de usinagem: {hardwareFace === "TOP" ? "superior" : "inferior"}. {hardwarePreview.error ? hardwarePreview.error : `Prévia: ${hardwarePreview.operations.map((o) => `X ${o.x} / Y ${o.y} — Ø${o.diameter}, Z ${o.depth}`).join(" · ")}`}</p>
          <fieldset className="rounded border border-border p-2 text-xs">
            <legend className="px-1 font-semibold">Onde aplicar este gabarito?</legend>
            <label className="flex items-center gap-2">
              <input type="radio" name="hardware-scope" checked={effectiveHardwareScope === "selected"} onChange={() => setHardwareScope("selected")} />
              Somente nesta peça
            </label>
            <label className="mt-2 flex items-center gap-2">
              <input type="radio" name="hardware-scope" checked={effectiveHardwareScope === "equal"} disabled={equalPieces.length < 2} onChange={() => setHardwareScope("equal")} />
              Em todas as peças semelhantes ({equalPieces.length})
            </label>
            {effectiveHardwareScope === "equal" && <p className="mt-2 text-muted-foreground">Mesmas dimensões, espessura e material, mesmo com códigos diferentes. Confira: {hardwareTargets.map((p) => p.code).join(", ")}.</p>}
            {!hardwarePreview.error && <p className="mt-1 text-muted-foreground">{hardwarePending} inclusão(ões) prevista(s); operações existentes não são duplicadas.</p>}
            {hardwareFace === "BOTTOM" && <p className="mt-1 text-warning">A Face B será copiada, mas não é exportada no TAP CNC sem virar a chapa.</p>}
          </fieldset>
          {hardwareError && <p role="alert" className="text-xs text-critical">{hardwareError}</p>}
          <button type="button" disabled={!!hardwarePreview.error} onClick={applyHardware} className="rounded bg-accent px-3 py-2 text-xs font-semibold text-accent-foreground disabled:cursor-not-allowed disabled:opacity-50">Conferir e aplicar gabarito</button>
        </div>
      )}
      {mode !== "none" && (
        <div className="mb-3 rounded border border-accent/40 bg-accent/5 p-3">
          <p className="tech-label mb-2">{mode === "hole" ? "Novo furo" : "Novo rasgo"}</p>
          <div className="grid grid-cols-2 gap-2">
            <Num label="X (mm)" value={x} onChange={setX} />
            <Num label="Y (mm)" value={y} onChange={setY} />
            {mode === "hole" ? (
              <>
                <Num label="Diâmetro (mm)" value={diameter} onChange={setDiameter} />
                <Num label="Profundidade (mm)" value={depth} onChange={setDepth} />
              </>
            ) : (
              <>
                <Num label="Comprimento X (mm)" value={gw} onChange={setGw} />
                <Num label="Largura Y (mm)" value={gh} onChange={setGh} />
                <Num label="Profundidade (mm)" value={depth} onChange={setDepth} />
              </>
            )}
            <label className="block">
              <span className="tech-label">Tipo</span>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as OperationType)}
                className="mt-1 w-full rounded border border-input bg-card px-2 py-1 text-sm"
              >
                {(mode === "hole" ? HOLE_TYPES : GROOVE_TYPES).map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="tech-label">Face</span>
              <select
                value={face}
                onChange={(e) => setFace(e.target.value as Face)}
                className="mt-1 w-full rounded border border-input bg-card px-2 py-1 text-sm"
              >
                {["TOP", "BOTTOM", "unknown"].map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <fieldset className="mt-3 rounded border border-border p-3">
            <legend className="px-1 text-xs font-semibold">Onde aplicar esta operação?</legend>
            <label className="flex items-center gap-2 text-xs">
              <input type="radio" name="apply-operation-scope" checked={effectiveScope === "selected"}
                onChange={() => setScope("selected")} />
              Somente na peça selecionada
            </label>
            <label className="mt-2 flex items-center gap-2 text-xs">
              <input type="radio" name="apply-operation-scope" checked={effectiveScope === "equal"}
                disabled={!canApplyAll} onChange={() => setScope("equal")} />
              Em todas as peças semelhantes
            </label>
            {equalPieces.length > 1 && <p className="mt-2 text-[11px] text-muted-foreground">
              {equalPieces.length} peças com mesmas dimensões, espessura e material (códigos podem ser diferentes).
            </p>}
            {face !== "TOP" && <p className="mt-1 text-[11px] text-warning">
              Operações na Face B podem ser copiadas, mas não são incluídas no TAP CNC sem virar a chapa.
            </p>}
            {effectiveScope === "equal" && <details className="mt-2 text-xs">
              <summary className="cursor-pointer font-medium">
                Conferir peças: {preview.pending.length} receberão a operação; {preview.skipped.length} já possuem
              </summary>
              <p className="mt-1 break-words text-muted-foreground">
                {preview.targets.map((p) => p.code).join(", ")}
              </p>
            </details>}
          </fieldset>
          {error && <p className="mt-2 text-xs text-error">{error}</p>}
          <div className="mt-3 flex gap-2">
            <button
              onClick={submit}
              className="rounded border border-accent bg-accent/15 px-3 py-1.5 text-xs font-medium text-accent hover:bg-accent/25"
            >
              Adicionar
            </button>
            <button
              onClick={() => setMode("none")}
              className="rounded border border-border bg-card px-3 py-1.5 text-xs hover:bg-secondary"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {!!piece.rhexEdgeHoles?.length && (
        <details className="mb-3 rounded border border-border bg-secondary/25 p-2 text-xs">
          <summary className="cursor-pointer font-semibold">Furos de borda SMART ({piece.rhexEdgeHoles.length})</summary>
          <p className="my-2 text-muted-foreground">As coordenadas são da borda no SMART. A furação horizontal requer uma operação separada do plano de face.</p>
          <ul className="num space-y-1">
            {piece.rhexEdgeHoles.map((hole) => (
              <li key={hole.jobIndex}>
                {RHEX_EDGE_LABELS[hole.edge]} · X {fmt(hole.x)} · Y {fmt(hole.y)} · Ø{fmt(hole.diameter)} mm · P {fmt(hole.depth)} mm
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className="space-y-2">
        {piece.operations.map((op) => {
          const edge = rhexOperationEdge(op);
          return isRhexVBitBevel(op) ? (
          <div key={op.id} className="rounded border border-warning/40 bg-warning/10 p-2 text-xs"
            data-active-operation={selectedOperationId === op.id ? op.id : undefined}>
            <p className="font-semibold">{RHEX_VBIT_BEVEL_LABEL}</p>
            <p className="mt-1 num">{op.metadata["rhexRoute"]}</p>
            <label className="mt-2 block">
              <span className="tech-label">Profundidade do chanfro (mm a partir da face superior)</span>
              <input key={op.depth ?? "pending"} type="number" step="0.001" min="0.001"
                max={Math.min(16, (piece.thickness ?? 0) + 0.1)}
                defaultValue={op.depth ?? ""}
                className="num mt-1 w-full rounded border border-input bg-card p-1.5"
                onBlur={(event) => {
                  const depth = event.target.value === "" ? null : event.target.valueAsNumber;
                  if (depth !== null && !Number.isFinite(depth)) return;
                  if (depth !== op.depth) onUpdate(op.id, { depth });
                }} />
            </label>
            <p className="mt-1 text-muted-foreground">{op.depth === null ? RHEX_VBIT_BEVEL_PENDING
              : "Recalcule o Nesting para reservar a folga da T9. Use o pós Raizen embutido."}</p>
          </div>
        ) : (
          <div key={op.id}
            className={`rounded border p-2 transition-colors ${selectedOperationId === op.id
              ? "border-info bg-info/10 ring-2 ring-info/30"
              : "border-border bg-card"}`}
            data-active-operation={selectedOperationId === op.id ? op.id : undefined}>
            <div className="mb-1 flex items-center justify-between gap-2">
              <button type="button" aria-pressed={selectedOperationId === op.id}
                aria-label={`Destacar operação ${op.type} no visualizador`}
                title={selectedOperationId === op.id ? "Remover destaque do desenho" : "Destacar no desenho"}
                onClick={() => onSelectOperation(op.id)}
                className={`num min-w-0 rounded px-1 py-0.5 text-left text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-info ${selectedOperationId === op.id
                  ? "text-info" : "text-foreground hover:bg-secondary hover:text-info"}`}>
                {isHole(op.type) ? "⌀ " : "▬ "}{op.type}
              </button>
              <div className="flex items-center gap-2">
                <span className="tech-label">{edge ? `Borda ${RHEX_EDGE_LABELS[edge]}` : op.face}</span>
                {!isUnresolvedF4gCustom(op)&&<button
                  onClick={() => setDup(dup?.id === op.id ? null : { id: op.id, dx: 0, dy: 0, count: 1 })}
                  className="rounded border border-info/50 px-1.5 py-0.5 text-[10px] text-info hover:bg-info/10"
                >
                  duplicar
                </button>}
                {!isUnresolvedF4gCustom(op)&&<button
                  onClick={() => {
                    onRemove(op.id);
                    toast.success("Operação removida.");
                  }}
                  className="rounded border border-destructive/50 px-1.5 py-0.5 text-[10px] text-destructive hover:bg-destructive/10"
                >
                  excluir
                </button>}
              </div>
            </div>
            {dup?.id === op.id && (
              <div className="mb-2 rounded border border-info/40 bg-info/5 p-2">
                <div className="grid grid-cols-3 gap-1.5">
                  {([["dx", "Desloc. X (mm)"], ["dy", "Desloc. Y (mm)"], ["count", "Cópias"]] as const).map(([k, l]) => (
                    <label key={k} className="block">
                      <span className="tech-label">{l}</span>
                      <input type="number" step={k === "count" ? 1 : 0.01} value={dup[k]}
                        onChange={(e) => setDup({ ...dup, [k]: Number(e.target.value) })}
                        className="num w-full rounded border border-input bg-background px-1 py-0.5 text-xs" />
                    </label>
                  ))}
                </div>
                <div className="mt-2 flex gap-2">
                  <button type="button" onClick={() => {
                    const r = duplicateOperation(op, dup.dx, dup.dy, dup.count, piece);
                    if (r.error) { toast.error(r.error); return; }
                    onAddMany(r.ops, "selected");
                    setDup(null);
                    const last = r.ops[r.ops.length - 1];
                    if (last) onSelectOperation(last.id);
                    toast.success(r.ops.length > 1 ? `${r.ops.length} cópias criadas.` : "Operação duplicada.");
                  }} className="rounded border border-info bg-info/15 px-2 py-1 text-xs text-info hover:bg-info/25">Confirmar</button>
                  <button type="button" onClick={() => setDup(null)}
                    className="rounded border border-border bg-card px-2 py-1 text-xs hover:bg-secondary">Cancelar</button>
                </div>
              </div>
            )}
            {op.metadata?.["source"] === "f4g" && (op.type === "INNER_CUT" || (op.type === "OUTER_CUT" && op.metadata?.["manualOuter"] === true)) && (
              <label className="mb-2 block text-xs">
                <span className="tech-label">Tipo de contorno (F4G)</span>
                <select aria-label={`Tipo de contorno da operação ${op.id}`} value={op.type}
                  onChange={(e) => onSwitchContourRole(op.id, e.target.value as "INNER_CUT" | "OUTER_CUT")}
                  className="mt-1 w-full rounded border border-input bg-background p-1.5">
                  <option value="INNER_CUT">INNER_CUT — corte interno</option>
                  <option value="OUTER_CUT">OUTER_CUT — perfil externo da peça</option>
                </select>
                <span className="mt-1 block text-muted-foreground">O contorno externo substitui o corte automático, sem duplicar a trajetória.</span>
              </label>
            )}
            {isUnresolvedF4gCustom(op)
              ?<UninterpretedF4gOperation key={op.id} piece={piece} op={op}
                 onResolve={onResolveUninterpreted}/>
              : importedDxfContourPoints(op).length >= 3
              ? <DxfCutoutFields key={`${op.id}:${op.metadata["points"]}:${op.depth}`} piece={piece} op={op} onSave={(updated) => {
                onUpdate(op.id, updated);
                if (selectedOperationId !== op.id) onSelectOperation(op.id);
              }} />
              :<div className="grid grid-cols-3 gap-1.5">
              {(["x", "y", "width", "height", "diameter", "depth"] as const).map((f) => (
                <label key={f} className="block">
                  <span className="tech-label">{f}</span>
                  <input
                    type="number"
                    step="0.01"
                    value={op[f] ?? ""}
                    onChange={(e) =>
                      onUpdate(op.id, { [f]: e.target.value === "" ? null : Number(e.target.value) })
                    }
                    className="num w-full rounded border border-input bg-background px-1 py-0.5 text-xs"
                  />
                </label>
              ))}
            </div>}
          </div>
          );
        })}
        {!!piece.f4gManualResolutionHistory?.length&&(
          <details className="rounded border border-border bg-card p-2 text-xs">
            <summary className="cursor-pointer font-semibold">
              Histórico de decisões F4G ({piece.f4gManualResolutionHistory.length})
            </summary>
            <div className="mt-2 space-y-2">
              {piece.f4gManualResolutionHistory.map((h,i)=>(
                <div key={i} className="border-t border-border pt-2">
                  <p className="font-medium">
                    {h.action==="DISCARDED"?"Operação descartada":"Operação convertida para "+h.convertedType}
                    {" · "}{h.at}{" · "}{h.sourceFile}{h.sourceLine!==null?` (linha ${h.sourceLine})`:""}
                  </p>
                  <p className="text-muted-foreground">Operação: {h.operationId}</p>
                  <code className="break-all whitespace-pre-wrap">{h.originalCommand||"Comando original indisponível"}</code>
                </div>
              ))}
            </div>
          </details>
        )}
        {piece.operations.length === 0 && (
          <p className="text-xs text-muted-foreground">
            Nenhuma operação no plano de face. Use “+ Furo” ou “+ Rasgo” para adicionar manualmente.
          </p>
        )}
      </div>
    </section>
  );
}

export function StatusTag({ status }: { status: string }) {
  const map: Record<string, string> = {
    CRITICAL: "border-critical/40 bg-critical/10 text-critical",
    ERROR: "border-error/40 bg-error/10 text-error",
    WARNING: "border-warning/40 bg-warning/10 text-warning",
    VALID: "border-success/40 bg-success/10 text-success",
    INFO: "border-info/40 bg-info/10 text-info",
  };
  return <span className={`rounded border px-1.5 py-0.5 text-[10px] ${map[status] ?? map["INFO"]}`}>{status}</span>;
}

export function Inspector({
  piece,
  onChange,
  onRemove,
}: {
  piece: Piece;
  onChange: (patch: Partial<Piece>) => void;
  onRemove: () => void;
}) {
  return (
    <section className="panel p-4">
      <h2 className="tech-label mb-3">Edição — {piece.code}</h2>
      <div className="grid grid-cols-2 gap-2">
        <Inp label="Código" value={piece.code} onChange={(v) => onChange({ code: v })} />
        <Inp label="Nome" value={piece.name} onChange={(v) => onChange({ name: v })} />
        <Num label="Comprimento X" value={piece.width} onChange={(v) => onChange({ width: v })} />
        <Num label="Largura Y" value={piece.height} onChange={(v) => onChange({ height: v })} />
        <Num label="Espessura" value={piece.thickness} onChange={(v) => onChange({ thickness: v })} />
        <Num label="Quantidade" value={piece.quantity} onChange={(v) => onChange({ quantity: v ?? 1 })} />
        <Inp label="Material" value={piece.material} onChange={(v) => onChange({ material: v })} />
        <label className="block">
          <span className="tech-label">Veio</span>
          <select
            value={piece.grainDirection}
            onChange={(e) => onChange({ grainDirection: e.target.value as GrainDirection })}
            className="mt-1 w-full rounded border border-input bg-card px-2 py-1 text-sm"
          >
            {["horizontal", "vertical", "none", "unknown"].map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </label>
      </div>
      <button
        onClick={onRemove}
        className="mt-3 w-full rounded border border-destructive/50 bg-destructive/10 px-3 py-1.5 text-xs text-destructive hover:bg-destructive/20"
      >
        Excluir peça
      </button>
    </section>
  );
}

export function Inp({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="block">
      <span className="tech-label">{label}</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full rounded border border-input bg-card px-2 py-1 text-sm"
      />
    </label>
  );
}

export function Num({ label, value, onChange }: { label: string; value: number | null; onChange: (v: number | null) => void }) {
  return (
    <label className="block">
      <span className="tech-label">{label}</span>
      <input
        type="number"
        step="0.01"
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
        className="num mt-1 w-full rounded border border-input bg-card px-2 py-1 text-sm"
      />
    </label>
  );
}


/** Célula da tabela: arestas com fita, coloridas por fita distinta da peça. */
export function TapeCell({ piece }: { piece: Piece }) {
  const tapes = pieceTapes(piece);
  const reg = buildTapeRegistry([piece]);
  const multi = distinctTapes(piece).length > 1;
  const keys = (["top", "bottom", "left", "right"] as const).filter((k) => piece.edgeBanding[k]);
  if (!keys.length) return <span>—</span>;
  return (
    <span className="inline-flex items-center gap-1" title={keys.map((k) => `${EDGE_LABEL[k]}: ${tapes[k] ?? "fita"}`).join(" · ")}>
      {keys.map((k) => (
        <span
          key={k}
          className="font-semibold"
          style={{ color: multi ? reg.color(tapes[k]) : DEFAULT_TAPE_COLOR }}
        >
          {k === "top" ? "T" : k === "bottom" ? "B" : k === "left" ? "L" : "R"}
        </span>
      ))}
      {multi && <span className="text-[10px] text-muted-foreground">({distinctTapes(piece).length} fitas)</span>}
    </span>
  );
}
