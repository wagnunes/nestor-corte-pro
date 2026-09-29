import { useCallback, useEffect, useRef, useState } from "react";
import { CoordinateAxes } from "@/components/cnc/CoordinateAxes";
import { sheetRectToSvg, svgPointToSheet } from "@/lib/cnc/coordinates";
import { round } from "@/lib/cnc/geometry";
import type { NestedSheet, Piece, PlacedPiece, ProjectSettings } from "@/lib/cnc/types";
import type { OperationColors } from "@/lib/cnc/store";
import { layerForOperation } from "@/lib/cnc/dxf";
import { validateNestingClearances } from "@/lib/cnc/nesting-validation";
import { sheetName } from "@/lib/cnc/sheet-naming";
import { Button } from "@/components/ui/button";
import { Maximize2, Minus, Plus } from "lucide-react";

interface Props {
  sheet: NestedSheet;
  pieces: Piece[];
  settings: ProjectSettings;
  colors: OperationColors;
  selected: string | null;
  onSelect: (instanceId: string | null) => void;
  onMove: (instanceId: string, x: number, y: number) => boolean;
  /** Chamado uma vez ao iniciar o arraste de uma peça. */
  onDragStart?: () => void;
  /** Quando falso, sobreposições são permitidas e destacadas. */
  collisionEnabled?: boolean;
}

/** IDs das peças que se sobrepõem a alguma outra na chapa. */
function overlappingIds(items: PlacedPiece[]): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i]!;
      const b = items[j]!;
      if (a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height) {
        out.add(a.instanceId);
        out.add(b.instanceId);
      }
    }
  }
  return out;
}

function colorFor(colors: OperationColors, layer: string): string {
  if (/^\d+_FUROS/.test(layer)) return colors.FURO;
  if (layer === "03_RASGOS" || layer === "04_CANAIS") return colors.RASGO;
  if (layer === "10_POCKETS" || layer === "05_RECORTES") return colors.POCKET;
  if (layer === "06_MARCACOES") return colors.MARCACAO;
  return colors.CORTE;
}

/** Visualizador CAD 2D com zoom, pan, seleção e arraste validado. */
export function NestingCanvas({
  sheet,
  pieces,
  settings,
  colors,
  selected,
  onSelect,
  onMove,
  onDragStart,
  collisionEnabled = true,
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ scale: 0.28, tx: 20, ty: 20 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const [drag, setDrag] = useState<
    | { mode: "pan"; startX: number; startY: number; tx: number; ty: number }
    | { mode: "piece"; id: string; offX: number; offY: number; ok: boolean }
    | null
  >(null);
  const [cursor, setCursor] = useState({ x: 0, y: 0 });

  const fit = useCallback(() => {
    const w = wrapRef.current?.clientWidth ?? 800;
    const h = wrapRef.current?.clientHeight ?? 560;
    const scale = Math.min((w - 40) / sheet.width, (h - 40) / sheet.height);
    setView({ scale, tx: (w - sheet.width * scale) / 2, ty: (h - sheet.height * scale) / 2 });
  }, [sheet.index, sheet.width, sheet.height]);

  useEffect(() => {
    fit();
    const el = wrapRef.current;
    if (!el) return;
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [fit]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1);
      const current = viewRef.current;
      const scale = Math.min(2, Math.max(0.03, current.scale * Math.exp(-dy * 0.0015)));
      setView({ scale, tx: mx - (mx - current.tx) * scale / current.scale, ty: my - (my - current.ty) * scale / current.scale });
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);

  const zoom = (factor: number) => {
    const el = wrapRef.current;
    if (!el) return;
    const mx = el.clientWidth / 2;
    const my = el.clientHeight / 2;
    setView((v) => {
      const scale = Math.min(2, Math.max(0.03, v.scale * factor));
      return { scale, tx: mx - (mx - v.tx) * scale / v.scale, ty: my - (my - v.ty) * scale / v.scale };
    });
  };

  const toSheetCoords = (clientX: number, clientY: number) => {
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    const px = clientX - rect.left - view.tx;
    const py = clientY - rect.top - view.ty;
    return svgPointToSheet({ x: px / view.scale, y: py / view.scale }, sheet.height);
  };

  const byId = new Map(pieces.map((p) => [p.id, p]));
  const overlaps = overlappingIds(sheet.items);
  const clearanceConflicts = validateNestingClearances(
    {
      sheets: [sheet],
      unplaced: [],
      totalPieces: sheet.items.length,
      averageUtilization: sheet.utilization,
      createdAt: "",
    },
    settings.sheet,
  ).conflictingInstanceIds;

  const onPointerDown = (e: React.PointerEvent, item?: PlacedPiece) => {
    wrapRef.current?.setPointerCapture?.(e.pointerId);
    if (item) {
      const c = toSheetCoords(e.clientX, e.clientY);
      onSelect(item.instanceId);
      onDragStart?.();
      setDrag({ mode: "piece", id: item.instanceId, offX: c.x - item.x, offY: c.y - item.y, ok: true });
    } else {
      onSelect(null);
      setDrag({ mode: "pan", startX: e.clientX, startY: e.clientY, tx: view.tx, ty: view.ty });
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const c = toSheetCoords(e.clientX, e.clientY);
    setCursor(c);
    if (!drag) return;
    if (drag.mode === "pan") {
      setView((v) => ({ ...v, tx: drag.tx + (e.clientX - drag.startX), ty: drag.ty + (e.clientY - drag.startY) }));
    } else {
      const ok = onMove(drag.id, c.x - drag.offX, c.y - drag.offY);
      if (ok !== drag.ok) setDrag({ ...drag, ok });
    }
  };

  const px = (mm: number) => mm * view.scale;
  const flipY = (y: number, h: number) => sheetRectToSvg(0, y, 0, h, sheet.height).y * view.scale;

  return (
    <div className="technical-viewer flex min-h-0 flex-1 flex-col">
      <div className="technical-viewer__bar">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="tech-label">{sheetName(sheet)}</span>
          <span className="num text-muted-foreground">
            {sheet.width} × {sheet.height} mm
          </span>
          <span className="num text-muted-foreground">· {sheet.items.length} peças</span>
          <span className="num text-success">· {round(sheet.utilization, 2)}%</span>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className="num text-muted-foreground">
            X {round(cursor.x, 2)} / Y {round(cursor.y, 2)} mm
          </span>
          <Button variant="outline" size="icon" className="size-7" onClick={fit} title="Ajustar chapa" aria-label="Ajustar chapa"><Maximize2 className="size-3.5" /></Button>
          <Button variant="outline" size="icon" className="size-7" onClick={() => zoom(1.2)} title="Ampliar" aria-label="Ampliar"><Plus className="size-3.5" /></Button>
          <Button variant="outline" size="icon" className="size-7" onClick={() => zoom(1 / 1.2)} title="Reduzir" aria-label="Reduzir"><Minus className="size-3.5" /></Button>
        </div>
      </div>
      <div
        ref={wrapRef}
        className="technical-viewer__canvas min-h-0 flex-1 touch-none select-none"
        onPointerDown={(e) => onPointerDown(e)}
        onPointerMove={onPointerMove}
        onPointerUp={() => setDrag(null)}
        onPointerCancel={() => setDrag(null)}
      >
        <CoordinateAxes className="bottom-3 left-3" />
        <svg
          className="absolute left-0 top-0"
          width={px(sheet.width)}
          height={px(sheet.height)}
          style={{ transform: `translate(${view.tx}px, ${view.ty}px)` }}
        >
          <rect
            x={0}
            y={0}
            width={px(sheet.width)}
            height={px(sheet.height)}
            fill="var(--color-card)"
            stroke="var(--color-foreground)"
            strokeWidth={1}
          />
          <rect
            x={px(settings.sheet.margin)}
            y={px(settings.sheet.margin)}
            width={px(sheet.width - 2 * settings.sheet.margin)}
            height={px(sheet.height - 2 * settings.sheet.margin)}
            fill="none"
            stroke="var(--color-muted-foreground)"
            strokeDasharray="4 4"
            strokeWidth={0.7}
          />
          {sheet.items.map((item) => {
            const piece = byId.get(item.pieceId);
            const isSel = selected === item.instanceId;
            const x = px(item.x);
            const y = flipY(item.y, item.height);
            const w = px(item.width);
            const h = px(item.height);
            const rotated = item.rotation === 90 || item.rotation === 270;
            const over = overlaps.has(item.instanceId) || clearanceConflicts.has(item.instanceId);
            return (
              <g key={item.instanceId} onPointerDown={(e) => (e.stopPropagation(), onPointerDown(e, item))}>
                <rect
                  x={x}
                  y={y}
                  width={w}
                  height={h}
                  fill={
                    over
                      ? "color-mix(in oklab, var(--color-critical) 18%, transparent)"
                      : isSel
                        ? "color-mix(in oklab, var(--color-accent) 22%, transparent)"
                        : "color-mix(in oklab, var(--color-op-cut) 10%, transparent)"
                  }
                  stroke={over ? "var(--color-critical)" : isSel ? "var(--color-primary)" : colors.CORTE}
                  strokeWidth={over || isSel ? 2 : 1}
                  strokeDasharray={over ? "5 3" : undefined}
                  className="cursor-move"
                />
                {piece && <PieceOperations piece={piece} item={item} px={px} flipY={flipY} colors={colors} />}
                {piece && (piece.grainDirection === "horizontal" || piece.grainDirection === "vertical") && (
                  <GrainArrow
                    x={x}
                    y={y}
                    w={w}
                    h={h}
                    horizontal={(piece.grainDirection === "horizontal") !== rotated}
                    color={colors.VEIO}
                  />
                )}
                {w > 46 && h > 22 && (
                  <text x={x + 5} y={y + 13} fontSize={10} fill="var(--color-foreground)" className="num pointer-events-none">
                    {item.code}
                  </text>
                )}
                {w > 70 && h > 36 && (
                  <text x={x + 5} y={y + 25} fontSize={9} fill="var(--color-muted-foreground)" className="num pointer-events-none">
                    {round(item.width, 0)}×{round(item.height, 0)} {item.rotation}°
                  </text>
                )}
              </g>
            );
          })}
        </svg>
        {collisionEnabled && drag?.mode === "piece" && !drag.ok && (
          <div className="absolute bottom-2 left-2 rounded border border-critical/50 bg-critical/15 px-2 py-1 text-xs text-critical">
            Posição inválida: colisão ou fora da área útil
          </div>
        )}
        {!collisionEnabled && (
          <div className="absolute bottom-2 left-2 rounded border border-warning/50 bg-warning/15 px-2 py-1 text-xs text-warning">
            Colisão desligada — movimentação livre; sobreposições em vermelho
          </div>
        )}
      </div>
      <div className="technical-viewer__legend" aria-label="Legenda da visualização">
        <span className="technical-viewer__legend-item" style={{ color: colors.CORTE }}><i className="technical-viewer__swatch" /> corte</span>
        <span className="technical-viewer__legend-item" style={{ color: colors.FURO }}><i className="technical-viewer__swatch" /> furos</span>
        <span className="technical-viewer__legend-item" style={{ color: colors.RASGO }}><i className="technical-viewer__swatch" /> rasgos</span>
        <span className="technical-viewer__legend-item" style={{ color: colors.POCKET }}><i className="technical-viewer__swatch" /> recortes</span>
        <span className="technical-viewer__legend-item" style={{ color: colors.VEIO }}><i className="technical-viewer__swatch" /> veio</span>
      </div>
    </div>
  );
}

function GrainArrow({
  x,
  y,
  w,
  h,
  horizontal,
  color,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  horizontal: boolean;
  color: string;
}) {
  const cx = x + w / 2;
  const cy = y + h / 2;
  const len = Math.min(w, h) * 0.3;
  if (len < 6) return null;
  return horizontal ? (
    <g pointerEvents="none">
      <line x1={cx - len} y1={cy} x2={cx + len} y2={cy} stroke={color} strokeWidth={1} />
      <polyline points={`${cx + len - 4},${cy - 3} ${cx + len},${cy} ${cx + len - 4},${cy + 3}`} fill="none" stroke={color} />
    </g>
  ) : (
    <g pointerEvents="none">
      <line x1={cx} y1={cy - len} x2={cx} y2={cy + len} stroke={color} strokeWidth={1} />
      <polyline points={`${cx - 3},${cy - len + 4} ${cx},${cy - len} ${cx + 3},${cy - len + 4}`} fill="none" stroke={color} />
    </g>
  );
}

function PieceOperations({
  piece,
  item,
  px,
  flipY,
  colors,
}: {
  piece: Piece;
  item: PlacedPiece;
  px: (mm: number) => number;
  flipY: (y: number, h: number) => number;
  colors: OperationColors;
}) {
  const pw = piece.width ?? 0;
  const ph = piece.height ?? 0;
  const map = (lx: number, ly: number) => {
    switch (item.rotation) {
      case 90:
        return { x: item.x + (ph - ly), y: item.y + lx };
      case 180:
        return { x: item.x + (pw - lx), y: item.y + (ph - ly) };
      case 270:
        return { x: item.x + ly, y: item.y + (pw - lx) };
      default:
        return { x: item.x + lx, y: item.y + ly };
    }
  };
  return (
    <g pointerEvents="none">
      {piece.operations.map((op) => {
        const stroke = colorFor(colors, layerForOperation(op.type));
        if (op.diameter !== null && op.x !== null && op.y !== null) {
          const c = map(op.x, op.y);
          const r = px(op.diameter / 2);
          return (
            <circle
              key={op.id}
              cx={px(c.x)}
              cy={flipY(c.y, 0)}
              r={Math.max(0.8, r)}
              fill="none"
              stroke={stroke}
              strokeWidth={1}
            />
          );
        }
        if (op.x === null || op.y === null || op.width === null || op.height === null) return null;
        const pts = [
          map(op.x, op.y),
          map(op.x + op.width, op.y),
          map(op.x + op.width, op.y + op.height),
          map(op.x, op.y + op.height),
        ].map((p) => `${px(p.x)},${flipY(p.y, 0)}`);
        if (op.type === "MARK" || op.type === "REFERENCE")
          return (
            <line
              key={op.id}
              x1={pts[0]!.split(",")[0]}
              y1={pts[0]!.split(",")[1]}
              x2={pts[1]!.split(",")[0]}
              y2={pts[1]!.split(",")[1]}
              stroke={stroke}
              strokeWidth={1}
            />
          );
        return <polygon key={op.id} points={pts.join(" ")} fill="none" stroke={stroke} strokeWidth={1} />;
      })}
    </g>
  );
}
