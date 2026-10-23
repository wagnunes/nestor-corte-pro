import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CoordinateAxes } from "@/components/cnc/CoordinateAxes";
import { sheetRectToSvg, svgPointToSheet, transformForOrigin, type SheetOrigin } from "@/lib/cnc/coordinates";
import { round } from "@/lib/cnc/geometry";
import type { NestedSheet, Piece, PlacedPiece, ProjectSettings } from "@/lib/cnc/types";
import type { OperationColors } from "@/lib/cnc/store";
import { layerForOperation } from "@/lib/cnc/dxf";
import { validateNestingClearances } from "@/lib/cnc/nesting-validation";
import { sheetName } from "@/lib/cnc/sheet-naming";
import { fetchNestingTextures, materialKey } from "@/lib/cnc/material-textures";
import { Button } from "@/components/ui/button";
import { Images, Maximize2, Minus, Plus } from "lucide-react";
import { cutoutContours, outerContour, shapesClear } from "@/lib/cnc/nesting-shapes";
import { gapForSheet } from "@/lib/cnc/import-sheet";
import { effectiveGrainAxis } from "@/lib/cnc/material-grain";
import { toSheet } from "@/lib/cnc/dxf";
import { decodePoints } from "@/lib/cnc/geometry";

interface Props {
  sheets: NestedSheet[];
  activeIndex: number;
  focusRequest: number;
  onActiveIndexChange: (index: number) => void;
  pieces: Piece[];
  settings: ProjectSettings;
  colors: OperationColors;
  selected: string | null;
  onSelect: (instanceId: string | null) => void;
  onMove: (instanceId: string, x: number, y: number) => boolean;
  onDragStart?: () => void;
  onEditPiece?: (pieceId: string) => void;
  /** Soltar a peça em outra chapa do lote. */
  onDropToSheet?: (instanceId: string, sheetIndex: number) => void;
  collisionEnabled?: boolean;
  /** Agrupa somente na visão 2D "Todas as chapas". */
  showAll?: boolean;
}

type Slot = { sheet: NestedSheet; index: number; x: number; y: number };
const GAP = 170;
const LABEL_HEIGHT = 120;
const PAD = 60;
const MIN_SCALE = 0.001;
const SNAP_MM = 15;

function layoutSheets(sheets: NestedSheet[], width: number, height: number) {
  if (!sheets.length) return { slots: [] as Slot[], width: 0, height: 0 };
  let best: { slots: Slot[]; width: number; height: number; fit: number } | null = null;
  for (let columns = 1; columns <= Math.min(sheets.length, 6); columns++) {
    const rows = Math.ceil(sheets.length / columns);
    const colWidths = Array.from({ length: columns }, (_, c) => Math.max(...sheets.filter((_, i) => i % columns === c).map((s) => s.width)));
    const rowHeights = Array.from({ length: rows }, (_, r) => Math.max(...sheets.filter((_, i) => Math.floor(i / columns) === r).map((s) => s.height + LABEL_HEIGHT)));
    const w = colWidths.reduce((a, b) => a + b, 0) + GAP * (columns - 1) + PAD * 2;
    const h = rowHeights.reduce((a, b) => a + b, 0) + GAP * (rows - 1) + PAD * 2;
    const xOffsets = colWidths.map((_, c) => PAD + colWidths.slice(0, c).reduce((a, b) => a + b, 0) + GAP * c);
    const yOffsets = rowHeights.map((_, r) => PAD + rowHeights.slice(0, r).reduce((a, b) => a + b, 0) + GAP * r);
    const slots = sheets.map((sheet, index) => ({ sheet, index, x: (xOffsets[index % columns] ?? PAD) + ((colWidths[index % columns] ?? sheet.width) - sheet.width) / 2, y: (yOffsets[Math.floor(index / columns)] ?? PAD) + LABEL_HEIGHT }));
    const fit = Math.min((width - 24) / w, (height - 24) / h);
    if (!best || fit > best.fit) best = { slots, width: w, height: h, fit };
  }
  return best ?? { slots: [], width: 0, height: 0 };
}

type GroupHeader = { title: string; x: number; y: number; width: number };

/** Mantém índices e coordenadas das chapas; modifica somente posições do painel 2D. */
function layoutSheetsByMaterial(sheets: NestedSheet[], width: number, height: number) {
  const groups = new Map<string, { material: string; thickness: number | null; sheets: { sheet: NestedSheet; index: number }[] }>();
  sheets.forEach((sheet, index) => {
    const material = sheet.material?.trim() || "NÃO INFORMADO";
    const thickness = typeof sheet.thickness === "number" && Number.isFinite(sheet.thickness) && sheet.thickness > 0 ? sheet.thickness : null;
    const key = JSON.stringify([material.toLocaleLowerCase("pt-BR"), thickness]);
    const group = groups.get(key) ?? { material, thickness, sheets: [] };
    group.sheets.push({ sheet, index });
    groups.set(key, group);
  });
  if (groups.size <= 1) return { ...layoutSheets(sheets, width, height), headers: [] as GroupHeader[] };
  const ordered = [...groups.values()].sort((a, b) =>
    a.material.localeCompare(b.material, "pt-BR", { sensitivity: "base" }) ||
    (a.thickness === null ? 1 : b.thickness === null ? -1 : a.thickness - b.thickness),
  );
  // Colunas por grupo, nunca compartilhando a mesma linha com outro material.
  // A melhor quantidade de colunas é escolhida para aproveitar a área disponível.
  let best: { slots: Slot[]; headers: GroupHeader[]; width: number; height: number; fit: number } | null = null;
  const HEADER_HEIGHT = 110;
  for (let columns = 1; columns <= Math.min(Math.max(...ordered.map((g) => g.sheets.length)), 6); columns++) {
    const slots: Slot[] = [];
    const headers: GroupHeader[] = [];
    let y = PAD;
    let maxWidth = 0;
    for (const group of ordered) {
      const rows = Math.ceil(group.sheets.length / columns);
      const colWidths = Array.from({ length: columns }, (_, col) =>
        Math.max(0, ...group.sheets.filter((_, i) => i % columns === col).map(({ sheet }) => sheet.width)));
      const rowHeights = Array.from({ length: rows }, (_, row) =>
        Math.max(...group.sheets.filter((_, i) => Math.floor(i / columns) === row).map(({ sheet }) => sheet.height + LABEL_HEIGHT)));
      const groupWidth = colWidths.reduce((a, b) => a + b, 0) + GAP * (columns - 1);
      maxWidth = Math.max(maxWidth, groupWidth);
      headers.push({
        title: `${group.material} · ${group.thickness === null ? "NÃO INFORMADO" : `${group.thickness} mm`} — ${group.sheets.length} chapa(s)`,
        x: PAD, y, width: groupWidth,
      });
      y += HEADER_HEIGHT;
      const colOffsets = colWidths.map((_, col) => PAD + colWidths.slice(0, col).reduce((a, b) => a + b, 0) + GAP * col);
      const rowOffsets = rowHeights.map((_, row) => y + rowHeights.slice(0, row).reduce((a, b) => a + b, 0) + GAP * row);
      for (const [i, { sheet, index }] of group.sheets.entries()) {
        const col = i % columns;
        const row = Math.floor(i / columns);
        slots.push({ sheet, index, x: colOffsets[col]! + (colWidths[col]! - sheet.width) / 2, y: rowOffsets[row]! + LABEL_HEIGHT });
      }
      y += rowHeights.reduce((a, b) => a + b, 0) + GAP * (rows - 1) + GAP;
    }
    const totalWidth = maxWidth + PAD * 2;
    const totalHeight = y - GAP + PAD;
    const fit = Math.min((width - 24) / totalWidth, (height - 24) / totalHeight);
    if (!best || fit > best.fit) best = { slots, headers, width: totalWidth, height: totalHeight, fit };
  }
  return best ?? { ...layoutSheets(sheets, width, height), headers: [] as GroupHeader[] };
}

function overlappingIds(items: PlacedPiece[], pieces: Map<string, Piece>, settings: ProjectSettings, gap: number): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i]!;
      const b = items[j]!;
      const pa = pieces.get(a.pieceId), pb = pieces.get(b.pieceId);
      if (pa && pb && !shapesClear(a, pa, b, pb, settings, gap)) {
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

/** Um único plano visual para o lote; cada peça mantém as coordenadas locais da sua chapa. */
export function NestingCanvas({ sheets, activeIndex, focusRequest, onActiveIndexChange, pieces, settings, colors, selected, onSelect, onMove, onDragStart, onEditPiece, onDropToSheet, collisionEnabled = true, showAll = false }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [showTextures, setShowTextures] = useState(true);
  const { data: textures = [], isError: texturesError } = useQuery({
    queryKey: ["nesting-textures"],
    queryFn: fetchNestingTextures,
    enabled: showTextures,
    staleTime: 45 * 60 * 1000,
    refetchInterval: 45 * 60 * 1000,
  });
  const texturesByName = useMemo(() => {
    const matches = new Map<string, (typeof textures)[number] | null>();
    const ambiguous = new Set<string>();
    for (const texture of textures) {
      const key = materialKey(texture.name);
      // Never guess between catalog entries with the same material name.
      if (matches.has(key)) ambiguous.add(key);
      matches.set(key, ambiguous.has(key) ? null : texture);
    }
    return matches;
  }, [textures]);
  const [viewport, setViewport] = useState({ width: 800, height: 560 });
  const layout = useMemo(() => showAll ? layoutSheetsByMaterial(sheets, viewport.width, viewport.height) : { ...layoutSheets(sheets, viewport.width, viewport.height), headers: [] as GroupHeader[] }, [sheets, viewport.width, viewport.height, showAll]);
  const [view, setView] = useState({ scale: 0.28, tx: 20, ty: 20 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const [drag, setDrag] = useState<
    | { mode: "pan"; startX: number; startY: number; tx: number; ty: number }
    | { mode: "piece"; id: string; slot: Slot; offX: number; offY: number; ok: boolean }
    | null
  >(null);
  const [cursor, setCursor] = useState<{ x: number; y: number; sheet: string } | null>(null);

  const fit = useCallback(() => {
    const w = wrapRef.current?.clientWidth ?? viewport.width;
    const h = wrapRef.current?.clientHeight ?? viewport.height;
    if (!layout.width || !layout.height) return;
    const scale = Math.max(MIN_SCALE, Math.min((w - 24) / layout.width, (h - 24) / layout.height));
    setView({ scale, tx: (w - layout.width * scale) / 2, ty: (h - layout.height * scale) / 2 });
  }, [layout.width, layout.height, viewport.width, viewport.height]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const measure = () => setViewport((prev) => {
      const width = el.clientWidth, height = el.clientHeight;
      return prev.width === width && prev.height === height ? prev : { width, height };
    });
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, []);
  useEffect(() => { fit(); }, [fit]);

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
      const scale = Math.min(4, Math.max(MIN_SCALE, current.scale * Math.exp(-dy * 0.0015)));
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
      const scale = Math.min(4, Math.max(MIN_SCALE, v.scale * factor));
      return { scale, tx: mx - (mx - v.tx) * scale / v.scale, ty: my - (my - v.ty) * scale / v.scale };
    });
  };

  const focusSheet = useCallback((index: number) => {
    const slot = layout.slots[index];
    const el = wrapRef.current;
    if (!slot || !el) return;
    const scale = Math.max(MIN_SCALE, Math.min(2, (el.clientWidth - 48) / slot.sheet.width, (el.clientHeight - 72) / (slot.sheet.height + LABEL_HEIGHT)));
    setView({ scale, tx: el.clientWidth / 2 - (slot.x + slot.sheet.width / 2) * scale, ty: el.clientHeight / 2 - (slot.y + (slot.sheet.height - LABEL_HEIGHT) / 2) * scale });
  }, [layout.slots]);
  const focusRef = useRef(focusSheet);
  focusRef.current = focusSheet;
  const previousRequest = useRef(focusRequest);
  useEffect(() => {
    if (previousRequest.current !== focusRequest) focusRef.current(activeIndex);
    previousRequest.current = focusRequest;
  }, [focusRequest, activeIndex]);

  const toSheetCoords = (clientX: number, clientY: number, slot: Slot, current = viewRef.current) => {
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return svgPointToSheet({ x: (clientX - rect.left - current.tx) / current.scale - slot.x, y: (clientY - rect.top - current.ty) / current.scale - slot.y }, slot.sheet.height);
  };
  const locate = (clientX: number, clientY: number) => {
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect) return undefined;
    const x = (clientX - rect.left - viewRef.current.tx) / viewRef.current.scale;
    const y = (clientY - rect.top - viewRef.current.ty) / viewRef.current.scale;
    return layout.slots.find((slot) => x >= slot.x && x <= slot.x + slot.sheet.width && y >= slot.y && y <= slot.y + slot.sheet.height);
  };

  const lastTapRef = useRef<{ id: string; t: number } | null>(null);
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const conflicts = validateNestingClearances({ sheets, unplaced: [], totalPieces: 0, averageUtilization: 0, createdAt: "" }, settings.sheet, pieces, settings).conflictingInstanceIds;
  const onPointerDown = (e: React.PointerEvent, slot?: Slot, item?: PlacedPiece) => {
    if (e.button !== 0) return;
    if (item) {
      const now = performance.now();
      const last = lastTapRef.current;
      lastTapRef.current = { id: item.instanceId, t: now };
      if (e.detail >= 2 || (last && last.id === item.instanceId && now - last.t < 350)) {
        lastTapRef.current = null;
        setDrag(null);
        onSelect(item.instanceId);
        onEditPiece?.(item.pieceId);
        return;
      }
    }
    wrapRef.current?.setPointerCapture(e.pointerId);
    if (slot && slot.index !== activeIndex) onActiveIndexChange(slot.index);
    if (item && slot) {
      const c = toSheetCoords(e.clientX, e.clientY, slot);
      onSelect(item.instanceId);
      onDragStart?.();
      setDrag({ mode: "piece", id: item.instanceId, slot, offX: c.x - item.x, offY: c.y - item.y, ok: true });
    } else {
      onSelect(null);
      setDrag({ mode: "pan", startX: e.clientX, startY: e.clientY, tx: viewRef.current.tx, ty: viewRef.current.ty });
    }
  };
  const sheetOrigin: SheetOrigin = settings.cnc?.sheetOrigin ?? "bl";
  /** Atração magnética às margens e às arestas vizinhas respeitando o GAP (Alt desliga). */
  const snapPosition = (id: string, slot: Slot, x: number, y: number, disabled: boolean) => {
    const sheet = sheets.find((q) => q.index === slot.sheet.index) ?? slot.sheet;
    const item = sheet.items.find((i) => i.instanceId === id);
    if (!item || disabled) return { x, y };
    const gap = gapForSheet(settings.sheet, sheet.thickness);
    const m = settings.sheet.margin;
    const tol = Math.max(SNAP_MM, 8 / viewRef.current.scale);
    const xs = [m, sheet.width - m - item.width];
    const ys = [m, sheet.height - m - item.height];
    for (const o of sheet.items) {
      if (o.instanceId === id) continue;
      xs.push(o.x + o.width + gap, o.x - gap - item.width, o.x);
      ys.push(o.y + o.height + gap, o.y - gap - item.height, o.y);
    }
    const pick = (v: number, list: number[]) => {
      let best = v, d = tol;
      for (const c of list) if (Math.abs(c - v) < d) { d = Math.abs(c - v); best = c; }
      return best;
    };
    return { x: pick(x, xs), y: pick(y, ys) };
  };
  const onPointerUp = (e: React.PointerEvent) => {
    if (drag?.mode === "piece") {
      const over = locate(e.clientX, e.clientY);
      if (over && over.sheet.index !== drag.slot.sheet.index) {
        onDropToSheet?.(drag.id, over.sheet.index);
        onActiveIndexChange(over.index);
      }
    }
    setDrag(null);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const hovered = locate(e.clientX, e.clientY);
    if (hovered) {
      const c = toSheetCoords(e.clientX, e.clientY, hovered);
      const shown = transformForOrigin(c.x, c.y, hovered.sheet.width, hovered.sheet.height, sheetOrigin);
      setCursor({ ...shown, sheet: sheetName(hovered.sheet) });
    } else setCursor(null);
    if (!drag) return;
    if (drag.mode === "pan") {
      setView((v) => ({ ...v, tx: drag.tx + (e.clientX - drag.startX), ty: drag.ty + (e.clientY - drag.startY) }));
    } else {
      const over = locate(e.clientX, e.clientY);
      if (over && over.sheet.index !== drag.slot.sheet.index) {
        if (drag.ok) setDrag({ ...drag, ok: false });
        return;
      }
      const c = toSheetCoords(e.clientX, e.clientY, drag.slot);
      const p = snapPosition(drag.id, drag.slot, c.x - drag.offX, c.y - drag.offY, e.altKey);
      const ok = onMove(drag.id, p.x, p.y);
      if (ok !== drag.ok) setDrag({ ...drag, ok });
    }
  };

  return (
    <div className="technical-viewer flex min-h-0 flex-1 flex-col">
      <div className="technical-viewer__bar">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="tech-label">Lote completo</span>
          <span className="num text-muted-foreground">{sheets.length} chapas · {sheets.reduce((count, sheet) => count + sheet.items.length, 0)} peças</span>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className="num text-muted-foreground hidden sm:inline">{cursor ? `${cursor.sheet} · X ${round(cursor.x, 2)} / Y ${round(cursor.y, 2)} mm` : "X — / Y — mm"}</span>
          <Button variant={showTextures ? "secondary" : "outline"} size="icon" className="size-7" onClick={() => setShowTextures((value) => !value)} aria-pressed={showTextures} title={showTextures ? "Ocultar texturas" : "Mostrar texturas"} aria-label={showTextures ? "Ocultar texturas" : "Mostrar texturas"}><Images className="size-3.5" /></Button>
          <Button variant="outline" size="icon" className="size-7" onClick={fit} title="Ajustar lote" aria-label="Ajustar lote"><Maximize2 className="size-3.5" /></Button>
          <Button variant="outline" size="icon" className="size-7" onClick={() => zoom(1.2)} title="Ampliar" aria-label="Ampliar"><Plus className="size-3.5" /></Button>
          <Button variant="outline" size="icon" className="size-7" onClick={() => zoom(1 / 1.2)} title="Reduzir" aria-label="Reduzir"><Minus className="size-3.5" /></Button>
        </div>
      </div>
      <div ref={wrapRef} className="technical-viewer__canvas min-h-0 flex-1 touch-none select-none" onPointerDown={(e) => onPointerDown(e)} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={() => setDrag(null)}>
        <CoordinateAxes className="bottom-3 left-3" origin={sheetOrigin} />
        <div className="absolute left-0 top-0" style={{ width: layout.width, height: layout.height, transform: `translate(${view.tx}px, ${view.ty}px) scale(${view.scale})`, transformOrigin: "0 0" }}>
          {layout.headers.map((header) => (
            <div key={header.title} className="absolute font-semibold text-foreground" style={{ left: header.x, top: header.y, width: header.width, fontSize: 52, lineHeight: 1.3 }}>
              {header.title}
            </div>
          ))}
          {layout.slots.map((slot) => {
            const sheet = slot.sheet;
            const overlaps = overlappingIds(sheet.items, byId, settings, gapForSheet(settings.sheet, sheet.thickness));
            const flipY = (y: number, h: number) => sheetRectToSvg(0, y, 0, h, sheet.height).y;
            const sheetTextures = new Map<string, (typeof textures)[number]>();
            if (showTextures) {
              for (const item of sheet.items) {
                const texture = texturesByName.get(materialKey(byId.get(item.pieceId)?.material ?? sheet.material ?? ""));
                if (texture?.url) sheetTextures.set(texture.id, texture);
              }
            }
            return (
              <div key={sheet.index} className="absolute" style={{ left: slot.x, top: slot.y, width: sheet.width, height: sheet.height }}>
                <div className="absolute left-0 flex w-full flex-col justify-end overflow-hidden" style={{ bottom: sheet.height + 12, height: LABEL_HEIGHT - 16 }}>
                  <span className="truncate font-semibold text-foreground" style={{ fontSize: 48 }}>{sheetName(sheet)}</span>
                  <span className="num text-muted-foreground" style={{ fontSize: 33 }}>{sheet.width} × {sheet.height} mm · {sheet.items.length} peças · {round(sheet.utilization, 1)}%</span>
                </div>
                <svg width={sheet.width} height={sheet.height} onPointerDown={(e) => { e.stopPropagation(); onPointerDown(e, slot); }} aria-label={`${sheetName(sheet)}, ${sheet.width} × ${sheet.height} mm, ${sheet.items.length} peças`}>
                  {showTextures && <defs>
                    {[...sheetTextures.values()].map((texture) => (
                      <pattern key={texture.id} id={`nesting-texture-${slot.index}-${texture.id}`} patternUnits="userSpaceOnUse" width="420" height="420" patternTransform={texture.grain_direction === "horizontal" ? "rotate(90)" : undefined}>
                        <image href={texture.url ?? undefined} width="420" height="420" preserveAspectRatio="xMidYMid slice" />
                      </pattern>
                    ))}
                  </defs>}
                  <rect x={0} y={0} width={sheet.width} height={sheet.height} fill="var(--color-card)" stroke={slot.index === activeIndex ? "var(--color-primary)" : "var(--color-foreground)"} strokeWidth={slot.index === activeIndex ? 9 : 3} />
                  {sheet.items.some((item) => { const piece = byId.get(item.pieceId); return piece && effectiveGrainAxis(piece, settings) !== null; }) && (
                    <g pointerEvents="none" opacity={0.75}>
                      <line x1={sheet.width - 70} y1={sheet.height - 130} x2={sheet.width - 70} y2={sheet.height - 45} stroke={colors.VEIO} strokeWidth={7}/>
                      <path d={`M ${sheet.width - 95} ${sheet.height - 105} L ${sheet.width - 70} ${sheet.height - 135} L ${sheet.width - 45} ${sheet.height - 105}`} fill="none" stroke={colors.VEIO} strokeWidth={7}/>
                    </g>
                  )}
                  <rect x={settings.sheet.margin} y={settings.sheet.margin} width={Math.max(0, sheet.width - 2 * settings.sheet.margin)} height={Math.max(0, sheet.height - 2 * settings.sheet.margin)} fill="none" stroke="var(--color-muted-foreground)" strokeDasharray="24 24" strokeWidth={3} />
                  <circle cx={sheetOrigin === "br" || sheetOrigin === "tr" ? sheet.width : 0} cy={sheetOrigin === "tl" || sheetOrigin === "tr" ? 0 : sheet.height} r={18} fill="var(--color-primary)" stroke="var(--color-card)" strokeWidth={4} pointerEvents="none" />
                  {sheet.items.map((item) => {
                    const piece = byId.get(item.pieceId);
                    const isSel = selected === item.instanceId;
                    const x = item.x;
                    const y = flipY(item.y, item.height);
                    const w = item.width;
                    const h = item.height;
                    const rotated = item.rotation === 90 || item.rotation === 270;
                    const over = overlaps.has(item.instanceId) || conflicts.has(item.instanceId);
                    const texture = showTextures ? texturesByName.get(materialKey(piece?.material ?? sheet.material ?? "")) : null;
                    const textureColor = texture && /^#[0-9a-fA-F]{6}$/.test(texture.color_hex) ? texture.color_hex : null;
                    const inscriptionRotation = sheetOrigin === "tr" && piece && !piece.rotationLocked ? `rotate(180 ${x + w / 2} ${y + h / 2})` : undefined;
                    const outline = piece ? outerContour(piece, item).map((p) => `${p.x},${flipY(p.y, 0)}`).join(" ") : undefined;
                    const holes = piece ? cutoutContours(piece, item, settings).map((hole) => hole.map((p) => `${p.x},${flipY(p.y, 0)}`).join(" ")) : [];
                    const form = outline ? { points: outline } : { points: `${x},${y} ${x + w},${y} ${x + w},${y + h} ${x},${y + h}` };
                    return (
                      <g key={item.instanceId} onPointerDown={(e) => { e.stopPropagation(); onPointerDown(e, slot, item); }} onDoubleClick={(e) => { e.stopPropagation(); if (onEditPiece && piece) onEditPiece(piece.id); }}>
                        {piece?.contour && piece.contour.length >= 3 && <rect x={x} y={y} width={w} height={h} fill="none" stroke="var(--color-muted-foreground)" strokeWidth={1} strokeDasharray="12 12" pointerEvents="none" />}
                        <polygon {...form} fill={textureColor ?? (over ? "color-mix(in oklab, var(--color-critical) 18%, transparent)" : isSel ? "color-mix(in oklab, var(--color-accent) 22%, transparent)" : "color-mix(in oklab, var(--color-op-cut) 10%, transparent)")} stroke={over ? "var(--color-critical)" : isSel ? "var(--color-primary)" : colors.CORTE} strokeWidth={over || isSel ? 7 : 4} strokeDasharray={over ? "20 12" : undefined} className="cursor-move" />
                        {texture?.url && <polygon {...form} fill={`url(#nesting-texture-${slot.index}-${texture.id})`} pointerEvents="none" />}
                        {texture && (over || isSel) && <polygon {...form} fill={over ? "var(--color-critical)" : "var(--color-accent)"} opacity="0.22" pointerEvents="none" />}
                        {holes.map((points, idx) => <polygon key={idx} points={points} fill="var(--color-card)" stroke={colors.POCKET} strokeWidth={2} pointerEvents="none" />)}
                        {piece && <PieceOperations piece={piece} item={item} px={(mm) => mm} flipY={flipY} colors={colors} />}
                        {piece && effectiveGrainAxis(piece, settings) !== null && <GrainArrow x={x} y={y} w={w} h={h} horizontal={(effectiveGrainAxis(piece, settings) === "COMP") !== rotated} color={colors.VEIO} />}
                        {w > 130 && h > 70 && <text x={x + 14} y={y + 40} transform={inscriptionRotation} fontSize={32} fill="var(--color-foreground)" stroke={texture ? "var(--color-card)" : undefined} strokeWidth={texture ? 8 : undefined} paintOrder={texture ? "stroke" : undefined} className="num pointer-events-none">{item.code}</text>}
                        {w > 220 && h > 125 && <text x={x + 14} y={y + 80} transform={inscriptionRotation} fontSize={26} fill="var(--color-muted-foreground)" stroke={texture ? "var(--color-card)" : undefined} strokeWidth={texture ? 7 : undefined} paintOrder={texture ? "stroke" : undefined} className="num pointer-events-none">{round(w, 0)}×{round(h, 0)} {item.rotation}°</text>}
                      </g>
                    );
                  })}
                </svg>
              </div>
            );
          })}
        </div>
        {collisionEnabled && drag?.mode === "piece" && !drag.ok && <div className="absolute bottom-2 left-2 rounded border border-critical/50 bg-critical/15 px-2 py-1 text-xs text-critical">Posição inválida: colisão ou fora da área útil</div>}
        {!collisionEnabled && <div className="absolute bottom-2 left-2 rounded border border-warning/50 bg-warning/15 px-2 py-1 text-xs text-warning">Colisão desligada — movimentação livre; sobreposições em vermelho</div>}
        {showTextures && texturesError && <div className="absolute bottom-2 right-2 border border-warning/50 bg-card px-2 py-1 text-xs text-warning">Não foi possível carregar as texturas.</div>}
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
  const map = (lx: number, ly: number) => toSheet(item, piece, lx, ly);
  return (
    <g pointerEvents="none">
      {piece.operations.map((op) => {
        const stroke = colorFor(colors, layerForOperation(op.type));
        const poly = decodePoints(op.metadata?.["points"]);
        if (poly.length >= 3) return <polygon key={op.id} points={poly.map((p) => { const m = map(p.x, p.y); return `${px(m.x)},${flipY(m.y, 0)}`; }).join(" ")} fill="none" stroke={stroke} strokeWidth={2} />;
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
