import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Crosshair, Gauge, Maximize, Pause, Play, RotateCcw, Ruler, SkipForward, Wrench, X, ZoomIn, ZoomOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CoordinateAxes } from "@/components/cnc/CoordinateAxes";
import { fromMachineXY, sheetPathToSvgPath, sheetPointToSvg, sheetRectToSvg, svgPointToSheet, toMachineXY, type SheetOrigin } from "@/lib/cnc/coordinates";
import { toSheet } from "@/lib/cnc/dxf";
import type { Piece } from "@/lib/cnc/types";
import type { SheetTapResult } from "@/lib/cnc/cnc/cnc-exporter";
import { CNC_OP_LABELS, type CncMove, type CncOpKind, type CncOperation, type CncPath, type CncTool } from "@/lib/cnc/cnc/types";

type Point = { x: number; y: number };
type ViewBox = { x: number; y: number; w: number; h: number };
type Motion = { points: Point[]; rapid: boolean; tool: number; kind: CncOpKind | undefined; operationId?: string | undefined; pass?: number | undefined; fromZ: number | null; z: number | null; g: CncMove["g"]; start: number; end: number; distance: number };
type Segment = { a: Point; b: Point };

export type MotionCategory = "rapid" | "hole" | "cut";
export function motionCategory(motion: Pick<Motion, "rapid" | "kind">): MotionCategory {
  if (motion.rapid) return "rapid";
  if (motion.kind === "DRILL" || motion.kind === "BORE") return "hole";
  return "cut";
}

/** Order is taken from emitted movements, not the unexecuted operation list. */
export function simulationSequence(motions: Motion[], ops: CncOperation[]) {
  const byId = new Map(ops.map((op) => [op.id, op]));
  const seen = new Set<string>();
  return motions.flatMap((motion) => {
    const id = motion.operationId;
    if (!id || seen.has(id)) return [];
    seen.add(id);
    const op = byId.get(id);
    if (!op) return [];
    return [{ id, kind: op.kind, code: op.pieceCode, tool: motion.tool, start: motion.start }];
  });
}

/** Read the same ordered motions as the .TAP, including vertical plunges and circular interpolation. */
export function simulationMotions(moves: CncMove[], tools: CncTool[], sheet?: { width: number; height: number; origin: SheetOrigin; negative?: boolean }): Motion[] {
  const result: Motion[] = [];
  // .TAP movements use the selected machine origin; the sheet and operation outlines
  // always use physical bottom-left coordinates. Only the drawn movements change basis.
  const physical = (point: Point): Point => sheet
    ? fromMachineXY(point.x, point.y, sheet.width, sheet.height, sheet.origin, sheet.negative) : point;
  let from: Point = physical({ x: 0, y: 0 });
  let z: number | null = null;
  let feed = 600;
  let elapsed = 0;
  for (const move of moves) {
    const end = physical({ x: move.x, y: move.y });
    let points: Point[] = [from, end];
    let distance = Math.hypot(end.x - from.x, end.y - from.y);
    if (move.g === "G2" || move.g === "G3") {
      const center = physical({ x: move.fromX + move.i, y: move.fromY + move.j });
      const radius = Math.hypot(from.x - center.x, from.y - center.y);
      const a0 = Math.atan2(from.y - center.y, from.x - center.x);
      const a1 = Math.atan2(end.y - center.y, end.x - center.x);
      const ccw = sheet && (sheet.origin === "br" || sheet.origin === "tl") ? move.g === "G2" : move.g === "G3";
      let sweep = ccw ? a1 - a0 : a0 - a1;
      while (sweep <= 0) sweep += 2 * Math.PI;
      const steps = Math.max(8, Math.ceil(sweep / (Math.PI / 36)));
      points = Array.from({ length: steps + 1 }, (_, i) => {
        if (i === 0) return from;
        if (i === steps) return end;
        const a = a0 + (ccw ? 1 : -1) * sweep * i / steps;
        return { x: center.x + radius * Math.cos(a), y: center.y + radius * Math.sin(a) };
      });
      distance = radius * sweep;
    }
    if (move.f !== undefined) feed = move.f;
    const nextZ: number | null = "z" in move ? move.z ?? z : z;
    const vertical = z !== null && nextZ !== null ? Math.abs(nextZ - z) : 0;
    const rate = move.g === "G00" ? 12000 : (move.g === "G1" && vertical > 0 ? tools.find((t) => t.number === move.tool)?.plungeFeed : feed) || 600;
    // Rapid speed is illustrative; no machine rapid rate is encoded in the TAP.
    const duration = Math.max(0.04, Math.hypot(distance, vertical) * 60 / rate);
    result.push({ points, rapid: move.g === "G00", tool: move.tool, kind: move.kind, operationId: move.operationId, pass: move.pass, fromZ: z, z: nextZ, g: move.g, start: elapsed, end: elapsed + duration, distance });
    elapsed += duration;
    from = end;
    z = nextZ;
  }
  return result;
}

/** Primeira movimentação de corte de cada nível explícito; usa identidade da instância, nunca o código da peça. */
export function smallPiecePasses(ops: CncOperation[], motions: Motion[]) {
  return ops.flatMap((op) => {
    if (op.kind !== "OUTER_CUT" || !op.small || !op.instanceId || op.levels?.length !== 2) return [];
    const [first, second] = op.levels;
    if (first === undefined || second === undefined || first <= second) return [];
    const firstMotion = motions.find((m) => m.operationId === op.id && m.pass === 1 && !m.rapid);
    const secondMotion = motions.find((m) => m.operationId === op.id && m.pass === 2 && !m.rapid);
    if (!firstMotion || !secondMotion) return [];
    return [
      { instanceId: op.instanceId, operationId: op.id, pieceCode: op.pieceCode, pass: 1, z: first, start: firstMotion.start },
      { instanceId: op.instanceId, operationId: op.id, pieceCode: op.pieceCode, pass: 2, z: second, start: secondMotion.start },
    ];
  });
}

function at(m: Motion, fraction: number): Point {
  const t = Math.max(0, Math.min(1, fraction));
  const first = m.points[0];
  const last = m.points[m.points.length - 1];
  if (!first || !last) return { x: 0, y: 0 };
  if (m.points.length === 2) {
    return { x: first.x + (last.x - first.x) * t, y: first.y + (last.y - first.y) * t };
  }
  // Interpolate along the arc's sampled angular span (not the straight chord).
  const index = t * (m.points.length - 1);
  const lower = Math.min(Math.floor(index), m.points.length - 2);
  const local = index - lower;
  const start = m.points[lower] ?? first;
  const end = m.points[lower + 1] ?? last;
  return {
    x: start.x + (end.x - start.x) * local,
    y: start.y + (end.y - start.y) * local,
  };
}

function pathOf(points: Point[], height: number): string {
  return sheetPathToSvgPath(points, height);
}

function cncPathPoints(path: CncPath): Point[] {
  const points: Point[] = [path.start];
  let from = path.start;
  for (const seg of path.segs) {
    if (seg.kind === "line") points.push({ x: seg.x, y: seg.y });
    else {
      const radius = Math.hypot(from.x - seg.cx, from.y - seg.cy);
      const a0 = Math.atan2(from.y - seg.cy, from.x - seg.cx);
      const a1 = Math.atan2(seg.y - seg.cy, seg.x - seg.cx);
      let sweep = seg.cw ? a0 - a1 : a1 - a0;
      while (sweep <= 0) sweep += 2 * Math.PI;
      const steps = Math.max(12, Math.ceil(sweep / (Math.PI / 72)));
      for (let i = 1; i <= steps; i++) {
        const angle = a0 + (seg.cw ? -1 : 1) * sweep * i / steps;
        points.push(i === steps ? { x: seg.x, y: seg.y } : { x: seg.cx + radius * Math.cos(angle), y: seg.cy + radius * Math.sin(angle) });
      }
    }
    from = { x: seg.x, y: seg.y };
  }
  return points;
}

export function measurementReadout(a: Point, b: Point) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return { distance: Math.hypot(dx, dy), dx, dy, angle: Math.atan2(dy, dx) * 180 / Math.PI };
}

/** Encaixa em vértices ou na projeção ortogonal mais próxima de qualquer segmento. */
export function snapMeasurementPoint(point: Point, segments: Segment[], tolerance: number): { point: Point; snapped: boolean } {
  // Vértices têm prioridade: cantos e extremos são os pontos de medição mais exatos.
  let vertex: Point | null = null;
  let vertexDistance = tolerance;
  for (const { a, b } of segments) {
    for (const v of [a, b]) {
      const d = Math.hypot(point.x - v.x, point.y - v.y);
      if (d <= vertexDistance) { vertex = v; vertexDistance = d; }
    }
  }
  if (vertex) return { point: { x: vertex.x, y: vertex.y }, snapped: true };
  let best = point;
  let bestDistance = tolerance;
  for (const { a, b } of segments) {
    const vx = b.x - a.x, vy = b.y - a.y;
    const length2 = vx * vx + vy * vy;
    const t = length2 > 0 ? Math.max(0, Math.min(1, ((point.x - a.x) * vx + (point.y - a.y) * vy) / length2)) : 0;
    const candidate = { x: a.x + vx * t, y: a.y + vy * t };
    const distance = Math.hypot(point.x - candidate.x, point.y - candidate.y);
    if (distance <= bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return { point: best, snapped: best !== point };
}

export type AxisLock = "free" | "h" | "v";

/** Trava o ponto no eixo escolhido a partir da âncora (mesmo Y na horizontal, mesmo X na vertical). */
export function applyAxisLock(anchor: Point, point: Point, lock: AxisLock): Point {
  if (lock === "h") return { x: point.x, y: anchor.y };
  if (lock === "v") return { x: anchor.x, y: point.y };
  return point;
}

/** Atrai o ponto para o mesmo X ou Y da âncora quando está dentro da tolerância. */
export function snapAxisAlignment(anchor: Point, point: Point, tolerance: number): { point: Point; axis: "h" | "v" | null } {
  const dx = Math.abs(point.x - anchor.x);
  const dy = Math.abs(point.y - anchor.y);
  if (dy <= tolerance && dy <= dx) return { point: { x: point.x, y: anchor.y }, axis: "h" };
  if (dx <= tolerance) return { point: { x: anchor.x, y: point.y }, axis: "v" };
  return { point, axis: null };
}

export interface InnerCutComparison {
  id: string;
  nominal: Point[];
  compensated: Point[];
  dimension: { nominal: Point; compensated: Point } | null;
}

/** Pares usados pela sobreposição: a cota liga o centro do primeiro segmento nominal ao compensado. */
export function innerCutComparisons(result: SheetTapResult): InnerCutComparison[] {
  return result.ops.flatMap((op) => {
    if (op.kind !== "INNER_CUT" || !op.nominalPaths?.length) return [];
    return op.nominalPaths.flatMap((nominalPath, index) => {
      const compensatedPath = op.paths[index];
      if (!compensatedPath) return [];
      const nominal = cncPathPoints(nominalPath);
      const compensated = cncPathPoints(compensatedPath);
      const n1 = nominal[0], n2 = nominal[1], c1 = compensated[0], c2 = compensated[1];
      const dimension = n1 && n2 && c1 && c2 ? {
        nominal: { x: (n1.x + n2.x) / 2, y: (n1.y + n2.y) / 2 },
        compensated: { x: (c1.x + c2.x) / 2, y: (c1.y + c2.y) / 2 },
      } : null;
      return [{ id: `${op.id}-${index}`, nominal, compensated, dimension }];
    });
  });
}

/** Material removed by each tool, in sheet millimeters. Rapids and movements above the stock leave no mark. */
export function simulationFootprints(motions: Motion[], tools: CncTool[], thickness: number | null, time: number) {
  if (thickness === null || !Number.isFinite(thickness)) return [];
  const diameters = new Map(tools.map((tool) => [tool.number, tool.diameter]));
  return motions.flatMap((motion) => {
    const diameter = diameters.get(motion.tool);
    if (motion.rapid || motion.z === null || motion.z >= thickness || !diameter || !Number.isFinite(diameter) || diameter <= 0 || time <= motion.start) return [];
    const fraction = Math.min(1, (time - motion.start) / (motion.end - motion.start));
    // A vertical plunge only starts removing material once the tip reaches the top surface.
    const entry = motion.fromZ !== null && motion.fromZ > thickness && motion.z < motion.fromZ
      ? Math.max(0, Math.min(1, (motion.fromZ - thickness) / (motion.fromZ - motion.z))) : 0;
    if (fraction <= entry) return [];
    const start = at(motion, entry);
    const end = at(motion, fraction);
    const lastIndex = Math.floor(fraction * (motion.points.length - 1));
    const firstIndex = Math.ceil(entry * (motion.points.length - 1));
    const points = [start, ...motion.points.slice(firstIndex, lastIndex + 1), end];
    return [{ points, diameter, point: motion.distance < 0.001, category: motionCategory(motion) }];
  });
}

const MIN_VIEW_W = 25; // mm — closest zoom (tool-level detail)

/** Redimensiona a vista em torno de um ponto SVG, mantendo esse ponto imóvel na tela. */
export function zoomViewAt(view: ViewBox, baseView: ViewBox, factor: number, anchor: Point): ViewBox {
  const maxW = baseView.w / 0.2; // afastamento mínimo de 20%
  const newW = Math.max(MIN_VIEW_W, Math.min(maxW, view.w / factor));
  const ratio = newW / view.w;
  return {
    x: anchor.x - (anchor.x - view.x) * ratio,
    y: anchor.y - (anchor.y - view.y) * ratio,
    w: newW,
    h: view.h * ratio,
  };
}

export type SimulationMachine = { name: string; logo: string | null };

export function ToolpathSimulation({ result, pieces, tools, summary, machine }: { result: SheetTapResult; pieces: Piece[]; tools: CncTool[]; summary?: ReactNode; machine?: SimulationMachine }) {
  const { sheet } = result;
  const motions = useMemo(() => simulationMotions(result.moves, tools, { width: sheet.width, height: sheet.height, origin: result.sheetOrigin ?? "bl", negative: result.negativeCoords }), [result.moves, tools, sheet.width, sheet.height, result.sheetOrigin, result.negativeCoords]);
  const sequence = useMemo(() => simulationSequence(motions, result.ops), [motions, result.ops]);
  const smallPasses = useMemo(() => smallPiecePasses(result.ops, motions), [result.ops, motions]);
  const duration = motions.at(-1)?.end ?? 0;
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(5);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [focus, setFocus] = useState("");
  const [measureEnabled, setMeasureEnabled] = useState(false);
  const [measureStart, setMeasureStart] = useState<Point | null>(null);
  const [measurement, setMeasurement] = useState<{ a: Point; b: Point } | null>(null);
  const [measureHover, setMeasureHover] = useState<{ point: Point; snapped: boolean } | null>(null);
  const [draggingMeasure, setDraggingMeasure] = useState<"a" | "b" | null>(null);
  const [measureLock, setMeasureLock] = useState<AxisLock>("free");
  const [measureAxis, setMeasureAxis] = useState<"h" | "v" | null>(null);
  useEffect(() => { setTime(0); setPlaying(false); }, [result]);
  useEffect(() => { setFocus(""); }, [sheet]);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => { setReducedMotion(query.matches); if (query.matches) setPlaying(false); };
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    if (!playing || !duration) return;
    let frame = 0;
    let last = 0;
    const tick = (timestamp: number) => {
      if (last) {
        setTime((t) => {
          const next = Math.min(duration, t + (timestamp - last) / 1000 * speed);
          if (next >= duration) setPlaying(false);
          return next;
        });
      }
      last = timestamp;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, duration, speed]);

  const currentIndex = motions.findIndex((m) => time < m.end);
  const activeIndex = currentIndex < 0 ? motions.length - 1 : currentIndex;
  const active = motions[activeIndex];
  const activePass = smallPasses.find((step) => step.operationId === active?.operationId && step.pass === active?.pass);
  const fraction = active ? Math.max(0, Math.min(1, (time - active.start) / (active.end - active.start))) : 0;
  const tip = active ? at(active, fraction) : { x: 0, y: 0 };
  const machineTip = toMachineXY(tip.x, tip.y, sheet.width, sheet.height, result.sheetOrigin ?? "bl", result.negativeCoords);
  const tool = tools.find((t) => t.number === active?.tool);
  const code = active?.g ?? "—";
  const category = active ? motionCategory(active) : null;
  const sequenceIndex = sequence.findIndex((step) => step.id === active?.operationId);
  const currentStep = sequence[sequenceIndex];
  const finishedRapid: string[] = [];
  const remaining: Record<MotionCategory, string[]> = { rapid: [], hole: [], cut: [] };
  motions.forEach((m, i) => {
    if (m.distance < 0.001) return;
    const future = remaining[motionCategory(m)];
    const d = pathOf(m.points, sheet.height);
    if (i < activeIndex || time >= duration) { if (m.rapid) finishedRapid.push(d); }
    else if (i > activeIndex) future.push(d);
    else {
      const end = at(m, fraction);
      const count = Math.floor(fraction * (m.points.length - 1));
      if (m.rapid) finishedRapid.push(pathOf([...m.points.slice(0, count + 1), end], sheet.height));
      future.push(pathOf([end, ...m.points.slice(count + 1)], sheet.height));
    }
  });
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const diameter = tool && Number.isFinite(tool.diameter) && tool.diameter > 0 ? tool.diameter : null;
  const footprints = simulationFootprints(motions, tools, sheet.thickness, time);
  const innerCuts = useMemo(() => innerCutComparisons(result), [result]);
  const innerOffset = innerCuts[0]?.dimension
    ? Math.hypot(
      innerCuts[0].dimension.compensated.x - innerCuts[0].dimension.nominal.x,
      innerCuts[0].dimension.compensated.y - innerCuts[0].dimension.nominal.y,
    ) : null;
  const snapSegments = useMemo<Segment[]>(() => {
    const paths: Point[][] = [
      [{ x: 0, y: 0 }, { x: sheet.width, y: 0 }, { x: sheet.width, y: sheet.height }, { x: 0, y: sheet.height }, { x: 0, y: 0 }],
    ];
    for (const item of sheet.items) {
      const piece = pieces.find((candidate) => candidate.id === item.pieceId);
      const contour = piece?.contour && piece.contour.length >= 3
        ? piece.contour.map((p) => toSheet(item, piece, p.x, p.y))
        : [{ x: item.x, y: item.y }, { x: item.x + item.width, y: item.y }, { x: item.x + item.width, y: item.y + item.height }, { x: item.x, y: item.y + item.height }];
      paths.push([...contour, contour[0] ?? contour[contour.length - 1]!]);
    }
    for (const op of result.ops) {
      for (const path of op.paths) paths.push(cncPathPoints(path));
      for (const path of op.nominalPaths ?? []) paths.push(cncPathPoints(path));
      if (op.point) paths.push([op.point, op.point]);
    }
    return paths.flatMap((points) => points.slice(1).map((b, index) => ({ a: points[index]!, b })));
  }, [pieces, result.ops, sheet]);
  const displayedMeasurement = measurement ?? (measureStart && measureHover ? { a: measureStart, b: measureHover.point } : null);
  const measurementValues = displayedMeasurement ? measurementReadout(displayedMeasurement.a, displayedMeasurement.b) : null;
  const measurementNormal = measurementValues && measurementValues.distance > 0
    ? { x: -measurementValues.dy / measurementValues.distance, y: measurementValues.dx / measurementValues.distance }
    : { x: 0, y: 1 };
  const currentZ = active?.z !== null && active?.z !== undefined
    ? active.fromZ === null ? active.z : active.fromZ + (active.z - active.fromZ) * fraction : null;
  const isCutting = active && !active.rapid && currentZ !== null && sheet.thickness !== null && currentZ < sheet.thickness;
  const nextStep = () => {
    setPlaying(false);
    const next = motions.find((m) => m.end > time + 0.001);
    setTime(next?.end ?? duration);
  };

  // ---- User-controlled zoom & pan (wheel + drag) ----
  const selected = sheet.items.find((item) => item.instanceId === focus);
  const selectedPasses = smallPasses.filter((step) => step.instanceId === focus);
  const selectedPass = selectedPasses.find((step) => step.operationId === active?.operationId && step.pass === active?.pass);
  const selectedPassMotions = selectedPasses.length ? motions.filter((m) => m.operationId === selectedPasses[0]?.operationId && m.pass && !m.rapid && m.distance > 0) : [];
  const margin = selected ? Math.max(40, (tool?.diameter ?? 0) * 2) : 35;
  const baseView: ViewBox = useMemo(() => selected
    ? { x: selected.x - margin, y: sheetRectToSvg(selected.x, selected.y, selected.width, selected.height, sheet.height).y - margin, w: selected.width + 2 * margin, h: selected.height + 2 * margin }
    : { x: -35, y: -35, w: sheet.width + 70, h: sheet.height + 70 },
    [selected, sheet, margin]);
  // Enquadramento inicial: chapa inteira com a folga definida no visor.
  const initialView: ViewBox = useMemo(() => {
    return baseView;
  }, [baseView]);
  const [view, setView] = useState<ViewBox>(initialView);
  const svgRef = useRef<SVGSVGElement>(null);
  const [canvasPx, setCanvasPx] = useState(1000);
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setCanvasPx(Math.max(1, el.getBoundingClientRect().width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // 1 pixel de tela em mm: a cota mantém tamanho fixo na tela em qualquer zoom.
  const px = view.w / canvasPx;
  const measureUi = px * 14;
  const zoomPercent = Math.round(baseView.w / view.w * 100);
  useEffect(() => { setView(initialView); }, [initialView]);
  // Atalhos de teclado: H trava na horizontal, V na vertical, L libera.
  useEffect(() => {
    if (!measureEnabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) return;
      const key = e.key.toLowerCase();
      if (key === "h") setMeasureLock((lock) => lock === "h" ? "free" : "h");
      else if (key === "v") setMeasureLock((lock) => lock === "v" ? "free" : "v");
      else if (key === "l") setMeasureLock("free");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [measureEnabled]);
  const viewRef = useRef(view);
  viewRef.current = view;
  const baseViewRef = useRef(baseView);
  baseViewRef.current = baseView;
  const containerRef = useRef<HTMLDivElement>(null);

  // Non-passive wheel listener so preventDefault works (React onWheel is passive).
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const v = viewRef.current;
      const svg = svgRef.current;
      const matrix = svg?.getScreenCTM();
      if (!svg || !matrix) return;
      const cursor = svg.createSVGPoint();
      cursor.x = e.clientX;
      cursor.y = e.clientY;
      const anchor = cursor.matrixTransform(matrix.inverse());
      const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1);
      const factor = Math.exp(-Math.max(-240, Math.min(240, dy)) * 0.0015);
      setView(zoomViewAt(v, baseViewRef.current, factor, anchor));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // Drag to pan.
  const dragRef = useRef<{ cx: number; cy: number; v: ViewBox } | null>(null);
  const pointerPoint = (e: React.PointerEvent, anchor: Point | null): { point: Point; snapped: boolean } | null => {
    const svg = svgRef.current;
    const matrix = svg?.getScreenCTM();
    if (!svg || !matrix) return null;
    const svgPoint = svg.createSVGPoint();
    svgPoint.x = e.clientX;
    svgPoint.y = e.clientY;
    const local = svgPoint.matrixTransform(matrix.inverse());
    const tolerance = viewRef.current.w / Math.max(1, svg.getBoundingClientRect().width) * 12;
    const raw = svgPointToSheet({ x: local.x, y: local.y }, sheet.height);
    // Travamento explícito tem prioridade total: o ponto desliza apenas sobre o eixo.
    if (anchor && measureLock !== "free") {
      setMeasureAxis(measureLock);
      return { point: applyAxisLock(anchor, raw, measureLock), snapped: false };
    }
    const hit = snapMeasurementPoint(raw, snapSegments, tolerance);
    // Encaixe geométrico tem prioridade sobre a atração de alinhamento.
    if (hit.snapped || !anchor) { setMeasureAxis(null); return hit; }
    const aligned = snapAxisAlignment(anchor, hit.point, tolerance);
    setMeasureAxis(aligned.axis);
    return { point: aligned.point, snapped: false };
  };
  const onPointerDown = (e: React.PointerEvent) => {
    const el = containerRef.current;
    if (!el || e.button !== 0) return;
    if (measureEnabled) {
      const endpointTolerance = viewRef.current.w / Math.max(1, el.getBoundingClientRect().width) * 16;
      const hit = pointerPoint(e, measureStart ?? null);
      if (!hit) return;
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      if (measurement && Math.hypot(hit.point.x - measurement.a.x, hit.point.y - measurement.a.y) <= endpointTolerance) setDraggingMeasure("a");
      else if (measurement && Math.hypot(hit.point.x - measurement.b.x, hit.point.y - measurement.b.y) <= endpointTolerance) setDraggingMeasure("b");
      else if (!measureStart) { setMeasureStart(hit.point); setMeasurement(null); setMeasureHover(hit); }
      else { setMeasurement({ a: measureStart, b: hit.point }); setMeasureStart(null); setMeasureHover(hit); }
      return;
    }
    el.setPointerCapture(e.pointerId);
    dragRef.current = { cx: e.clientX, cy: e.clientY, v: viewRef.current };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (measureEnabled) {
      const anchor = draggingMeasure && measurement ? measurement[draggingMeasure === "a" ? "b" : "a"] : measureStart;
      const hit = pointerPoint(e, anchor);
      if (!hit) return;
      setMeasureHover(hit);
      if (draggingMeasure) setMeasurement((current) => current ? { ...current, [draggingMeasure]: hit.point } : current);
      return;
    }
    const el = containerRef.current;
    const drag = dragRef.current;
    if (!drag || !el) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width) return;
    const dx = (e.clientX - drag.cx) * (drag.v.w / rect.width);
    const dy = (e.clientY - drag.cy) * (drag.v.h / rect.height);
    setView({ ...drag.v, x: drag.v.x - dx, y: drag.v.y - dy });
  };
  const endDrag = (e: React.PointerEvent) => {
    const el = containerRef.current;
    if (el && e.pointerId !== undefined) { try { el.releasePointerCapture(e.pointerId); } catch { /* noop */ } }
    dragRef.current = null;
    setDraggingMeasure(null);
  };

  const zoomBy = (factor: number) => {
    const v = viewRef.current;
    const anchor = { x: v.x + v.w / 2, y: v.y + v.h / 2 };
    setView(zoomViewAt(v, baseViewRef.current, factor, anchor));
  };

  const progress = duration > 0 ? Math.min(100, time / duration * 100) : 0;

  return (
    <div className="technical-viewer flex min-h-0 flex-1 flex-col">
      <div className="technical-viewer__bar px-3 py-3 sm:px-4">
        <div className="flex items-center gap-2.5">
          <span className={category === "hole" && isCutting ? "size-2.5 rounded-full bg-op-hole" : isCutting ? "size-2.5 rounded-full bg-op-cut" : "size-2.5 rounded-full bg-warning"} />
          <div>
            <h3 className="font-display text-sm font-semibold">Simular trajetória CNC</h3>
            <p className="text-xs text-muted-foreground">Percurso real do arquivo .TAP</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <Button type="button" size="icon" variant="outline" aria-label="Reiniciar simulação" title="Reiniciar simulação" onClick={() => { setPlaying(false); setTime(0); }}><RotateCcw /></Button>
          <Button type="button" size="icon" aria-label={playing ? "Pausar simulação" : "Reproduzir simulação"} title={reducedMotion ? "Use a sequência ou a linha do tempo para conferir" : playing ? "Pausar" : "Reproduzir"} disabled={!motions.length || reducedMotion} onClick={() => { if (time >= duration) setTime(0); setPlaying(!playing); }}>{playing ? <Pause /> : <Play />}</Button>
          <Button type="button" size="icon" variant="outline" aria-label="Próximo movimento" title="Próximo movimento" disabled={!motions.length || time >= duration} onClick={nextStep}><SkipForward /></Button>
          <select aria-label="Velocidade da prévia" value={speed} onChange={(e) => setSpeed(Number(e.target.value))} className="h-9 rounded border border-input bg-background px-2 text-xs">
            <option value={1}>1×</option><option value={5}>5×</option><option value={20}>20×</option><option value={100}>100×</option>
          </select>
          <span className="mx-1 h-5 w-px bg-border" />
          <Button type="button" size="icon" variant="outline" aria-label="Aproximar" title="Aproximar" onClick={() => zoomBy(1.25)}><ZoomIn /></Button>
          <Button type="button" size="icon" variant="outline" aria-label="Afastar" title="Afastar" onClick={() => zoomBy(1 / 1.25)}><ZoomOut /></Button>
          <span aria-live="polite" className="num min-w-12 text-center text-xs font-semibold text-muted-foreground">{zoomPercent}%</span>
          <Button type="button" size="icon" variant="outline" aria-label="Reajustar à chapa" title="Reajustar à chapa" onClick={() => setView(initialView)}><Maximize /></Button>
          <span className="mx-1 h-5 w-px bg-border" />
          <Button type="button" size="icon" variant={measureEnabled ? "default" : "outline"} aria-pressed={measureEnabled} aria-label="Ferramenta de medição" title="Medir na chapa" onClick={() => { setMeasureEnabled((enabled) => !enabled); setMeasureStart(null); setMeasureHover(null); }}><Ruler /></Button>
          <Button type="button" size="icon" variant="outline" aria-label="Limpar medição" title="Limpar medição" disabled={!measurement && !measureStart} onClick={() => { setMeasurement(null); setMeasureStart(null); setMeasureHover(null); }}><X /></Button>
          {measureEnabled && (
            <div role="group" aria-label="Travamento do eixo da medição" className="flex items-center gap-1">
              <Button type="button" size="sm" variant={measureLock === "free" ? "default" : "outline"} aria-pressed={measureLock === "free"} title="Medição livre (tecla L)" onClick={() => setMeasureLock("free")}>Livre</Button>
              <Button type="button" size="sm" variant={measureLock === "h" ? "default" : "outline"} aria-pressed={measureLock === "h"} title="Travar na horizontal (tecla H)" onClick={() => setMeasureLock(measureLock === "h" ? "free" : "h")}>H</Button>
              <Button type="button" size="sm" variant={measureLock === "v" ? "default" : "outline"} aria-pressed={measureLock === "v"} title="Travar na vertical (tecla V)" onClick={() => setMeasureLock(measureLock === "v" ? "free" : "v")}>V</Button>
            </div>
          )}
        </div>
      </div>

      <div className="grid min-h-0 min-w-0 flex-1 lg:grid-cols-[minmax(190px,215px)_minmax(0,1fr)_minmax(200px,225px)]">
        <aside className="sheet-workspace-side min-w-0 space-y-4 overflow-y-auto border-b border-border bg-muted/45 p-3 lg:border-b-0 lg:border-r" aria-label="Informações da simulação">
          <div>
            <label htmlFor="simulation-focus" className="tech-label mb-1.5 block">Enquadramento</label>
            <select id="simulation-focus" aria-label="Enquadrar simulação" className="w-full rounded border border-input bg-card px-2 py-2 text-xs" value={focus} onChange={(e) => setFocus(e.target.value)}>
              <option value="">Chapa inteira</option>
              {sheet.items.map((item) => <option key={item.instanceId} value={item.instanceId}>Peça {item.code} · {item.width} × {item.height} mm</option>)}
            </select>
          </div>

          <div className="border-t border-border pt-3" aria-label="Sequência de operações">
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="tech-label">Sequência de operações</p>
              <span className="num text-xs text-muted-foreground">{sequenceIndex < 0 ? 0 : sequenceIndex + 1}/{sequence.length}</span>
            </div>
            <div className="max-h-44 space-y-1 overflow-y-auto pr-1 lg:max-h-56">
              {sequence.map((step, index) => (
                <Button key={step.id} type="button" size="sm" variant={sequenceIndex === index ? "secondary" : "ghost"} aria-label={`Ir à operação ${index + 1}: ${CNC_OP_LABELS[step.kind]}, peça ${step.code}, ferramenta T${step.tool}`} aria-current={sequenceIndex === index ? "step" : undefined} className="h-auto min-h-8 w-full justify-start gap-2 whitespace-normal px-2 py-1 text-left text-xs" onClick={() => { setPlaying(false); setTime(step.start + 0.00001); }}>
                  <span className="num w-6 shrink-0 text-muted-foreground">{index + 1}.</span>
                  <span className={`size-2 shrink-0 rounded-full ${step.kind === "DRILL" || step.kind === "BORE" ? "bg-op-hole" : "bg-op-cut"}`} />
                  <span className="min-w-0 flex-1 break-words">{CNC_OP_LABELS[step.kind]} · {step.code}</span>
                  <span className="num shrink-0 text-muted-foreground">T{step.tool}</span>
                </Button>
              ))}
              {!sequence.length && <p className="text-xs text-muted-foreground">Nenhuma operação disponível.</p>}
            </div>
          </div>

          {smallPasses.length > 0 && (
            <div className="border-t border-border pt-3" aria-label="Passadas das peças pequenas">
              <label htmlFor="small-piece-focus" className="tech-label mb-1.5 block">Peça pequena · duas passadas</label>
              <select id="small-piece-focus" aria-label="Selecionar peça pequena" className="w-full rounded border border-input bg-card px-2 py-2 text-xs" value={selectedPasses.length ? focus : ""} onChange={(e) => setFocus(e.target.value)}>
                <option value="">Selecionar peça</option>
                {sheet.items.filter((item) => smallPasses.some((step) => step.instanceId === item.instanceId)).map((item) =>
                  <option key={item.instanceId} value={item.instanceId}>Peça {item.code} · cópia {item.copyIndex + 1}</option>)}
              </select>
              {selectedPasses.length > 0 && <div className="mt-2 grid gap-2">
                {selectedPasses.map((step) => <Button key={`${step.operationId}-${step.pass}`} type="button" size="sm" variant={selectedPass?.pass === step.pass ? "default" : "outline"} aria-label={`Ir à ${step.pass}ª passada da peça ${step.pieceCode}`} aria-pressed={selectedPass?.pass === step.pass} className="h-auto min-h-9 w-full justify-start whitespace-normal py-2 text-left text-xs" onClick={() => { setPlaying(false); setTime(step.start + 0.0001); }}>
                  {step.pass}ª passada · Z {step.z.toFixed(3)} mm
                </Button>)}
              </div>}
              {activePass && <p aria-live="polite" className="num mt-2 text-xs font-semibold text-primary">Em execução: peça {activePass.pieceCode} · {activePass.pass}ª passada · Z {activePass.z.toFixed(3)} mm</p>}
            </div>
          )}

          <div aria-live="polite" aria-atomic="true" className="rounded-md border border-primary/25 bg-card p-3">
            <div className="mb-2 flex items-center gap-2 text-primary">
              <Wrench aria-hidden="true" className="size-4" />
              <p className="tech-label text-primary">Ferramenta em uso</p>
            </div>
            <p className="text-sm font-semibold text-foreground">
              {active ? <>T{active.tool} · {tool?.description || "NÃO INFORMADO"}</> : "Nenhuma ferramenta em uso"}
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Readout label="Diâmetro" value={diameter === null ? "NÃO INFORMADO" : `${diameter} mm`} />
              <Readout label="Código" value={code} />
              <Readout label="X" value={`${machineTip.x.toFixed(3)} mm`} />
              <Readout label="Y" value={`${machineTip.y.toFixed(3)} mm`} />
              <Readout label="Z" value={`${currentZ?.toFixed(3) ?? "—"} mm`} emphasis />
              <Readout label="Movimento" value={`${motions.length ? Math.min(activeIndex + 1, motions.length) : 0}/${motions.length}`} />
            </div>
            <p aria-live="polite" className={`mt-2 text-xs font-semibold ${category === "hole" ? "text-op-hole" : category === "rapid" ? "text-warning" : "text-op-cut"}`}>
              {category === "rapid" ? "Deslocamento sem corte" : category === "hole" ? "Furação" : category === "cut" ? "Corte" : "—"}
              {currentStep ? ` · ${CNC_OP_LABELS[currentStep.kind]} · peça ${currentStep.code} · ${sequenceIndex + 1}/${sequence.length}` : ""}
            </p>
            {activePass && <p className="num mt-2 text-xs font-semibold text-primary">Peça {activePass.pieceCode} · {activePass.pass}ª de 2 · alvo Z {activePass.z.toFixed(3)} mm</p>}
          </div>

          {innerCuts.length > 0 && (
            <div className="rounded-md border border-op-pocket/30 bg-card p-3 text-xs">
              <p className="font-semibold text-foreground">Comparação do recorte</p>
              <p className="num mt-1 text-op-pocket">Offset interno {innerOffset?.toFixed(1).replace(".0", "") ?? "NÃO INFORMADO"} mm</p>
            </div>
          )}

          {measureEnabled && (
            <div aria-live="polite" className="rounded-md border border-info/30 bg-card p-3">
              <div className="mb-2 flex items-center gap-2 text-info"><Crosshair className="size-4" /><p className="tech-label text-info">Medição na chapa</p></div>
              {displayedMeasurement && measurementValues ? (
                <div className="space-y-1 num text-xs">
                  <p className="text-base font-semibold text-info">{measurementValues.distance.toFixed(3)} mm</p>
                  <p>ΔX {measurementValues.dx >= 0 ? "+" : ""}{measurementValues.dx.toFixed(3)} mm</p>
                  <p>ΔY {measurementValues.dy >= 0 ? "+" : ""}{measurementValues.dy.toFixed(3)} mm</p>
                  <p>Ângulo {measurementValues.angle.toFixed(3)}°</p>
                  <p className="pt-1 text-muted-foreground">{measureHover?.snapped ? "Encaixe geométrico ativo" : measureLock === "h" ? "Travado na horizontal" : measureLock === "v" ? "Travado na vertical" : measureAxis === "h" ? "Alinhamento horizontal atraído" : measureAxis === "v" ? "Alinhamento vertical atraído" : "Posição livre"}</p>
                  <p className="text-muted-foreground">A: X {displayedMeasurement.a.x.toFixed(3)} · Y {displayedMeasurement.a.y.toFixed(3)}</p>
                  <p className="text-muted-foreground">B: X {displayedMeasurement.b.x.toFixed(3)} · Y {displayedMeasurement.b.y.toFixed(3)}</p>
                </div>
              ) : <p className="text-xs text-muted-foreground">Clique no ponto inicial e depois no ponto final.</p>}
            </div>
          )}

          <div className="border-t border-border pt-3">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 font-medium"><Gauge className="size-3.5 text-primary" /> Progresso</span>
              <span className="num font-semibold">{progress.toFixed(0)}%</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-secondary"><div className="h-full bg-primary transition-[width]" style={{ width: `${progress}%` }} /></div>
          </div>
        </aside>

        <div className="sheet-workspace-center flex min-h-0 min-w-0 flex-col bg-card p-2">
          <div
            ref={containerRef}
            className={`technical-viewer__canvas cnc-canvas min-h-[400px] flex-1 rounded-md border border-border lg:min-h-0 ${measureEnabled ? "cursor-crosshair" : "cursor-grab active:cursor-grabbing"}`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onPointerLeave={endDrag}
          >
            <CoordinateAxes className="bottom-3 left-3" />
            {machine && (
              <div className="pointer-events-none absolute bottom-3 right-3 z-10 flex max-w-[60%] items-center gap-2.5 rounded border border-border bg-card/90 px-3 py-1.5 shadow-sm" aria-label={`Máquina usada para exportar: ${machine.name}`}>
                {machine.logo && <img src={machine.logo} alt="" className="max-h-7 w-auto max-w-24 shrink-0 object-contain" />}
                <div className="min-w-0 text-right">
                  <p className="tech-label">Máquina da exportação</p>
                  <p className="num truncate text-xs font-semibold">{machine.name}</p>
                </div>
              </div>
            )}
            <div className="pointer-events-none absolute left-3 top-3 z-10 rounded border border-border bg-card/90 px-2 py-1 num text-[10px] text-muted-foreground shadow-sm">
              VISTA SUPERIOR · {zoomPercent}%
            </div>
            <div className="pointer-events-none absolute right-3 top-3 z-10 rounded border border-border bg-card/90 px-3 py-2 text-right shadow-sm">
              <p className="tech-label">Coordenadas atuais</p>
              <p className="num text-xs font-semibold text-primary">X {machineTip.x.toFixed(3)} · Y {machineTip.y.toFixed(3)}</p>
              <p className="num text-xs font-semibold text-warning">Z {currentZ?.toFixed(3) ?? "—"}</p>
              {activePass && <p className="num text-xs font-semibold text-primary">{activePass.pass}ª passada · alvo Z {activePass.z.toFixed(3)} mm</p>}
            </div>
            <svg ref={svgRef} viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`} className="block h-full w-full select-none touch-none" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Chapa com peças posicionadas, percurso da ferramenta CNC e medição técnica">
              <defs>
                <marker id="inner-offset-arrow" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
                  <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--color-op-pocket)" />
                </marker>
                <marker id="measure-arrow" viewBox="0 0 10 10" refX="10" refY="5" markerUnits="userSpaceOnUse" markerWidth={px * 10} markerHeight={px * 10} orient="auto-start-reverse">
                  <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--color-info)" />
                </marker>
              </defs>
              <rect x={0} y={0} width={sheet.width} height={sheet.height} fill="var(--color-card)" stroke="var(--color-muted-foreground)" strokeWidth={3} />
              {sheet.items.map((item) => {
                const piece = byId.get(item.pieceId);
                const contour = piece?.contour && piece.contour.length >= 3 ? piece.contour.map((p) => toSheet(item, piece, p.x, p.y)) : null;
                const screenRect = sheetRectToSvg(item.x, item.y, item.width, item.height, sheet.height);
                return (
                  <g key={item.instanceId}>
                    {contour ? <path d={`${pathOf(contour, sheet.height)} Z`} fill="var(--color-secondary)" stroke="var(--color-foreground)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" /> : <rect {...screenRect} fill="var(--color-secondary)" stroke="var(--color-foreground)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />}
                    <text x={screenRect.x + 12} y={screenRect.y + 30} fill="var(--color-foreground)" fontSize={24} fontFamily="var(--font-mono)">{item.code}</text>
                  </g>
                );
              })}
              {innerCuts.map((cut) => (
                <g key={cut.id}>
                  <path d={`${pathOf(cut.nominal, sheet.height)} Z`} fill="none" stroke="var(--color-warning)" strokeWidth={2} strokeDasharray="8 5" vectorEffect="non-scaling-stroke" />
                  <path d={`${pathOf(cut.compensated, sheet.height)} Z`} fill="none" stroke="var(--color-op-pocket)" strokeWidth={2.5} vectorEffect="non-scaling-stroke" />
                  {cut.dimension && (() => {
                    const nominal = sheetPointToSvg(cut.dimension.nominal, sheet.height);
                    const compensated = sheetPointToSvg(cut.dimension.compensated, sheet.height);
                    return <line x1={nominal.x} y1={nominal.y} x2={compensated.x} y2={compensated.y} stroke="var(--color-op-pocket)" strokeWidth={1.5} markerStart="url(#inner-offset-arrow)" markerEnd="url(#inner-offset-arrow)" vectorEffect="non-scaling-stroke" />;
                  })()}
                </g>
              ))}
              <path d={remaining.rapid.join(" ")} fill="none" stroke="var(--color-warning)" strokeWidth={1.5} strokeDasharray="5 4" vectorEffect="non-scaling-stroke" opacity={0.35} />
              <path d={remaining.cut.join(" ")} fill="none" stroke="var(--color-op-cut)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" opacity={0.45} />
              <path d={remaining.hole.join(" ")} fill="none" stroke="var(--color-op-hole)" strokeWidth={2} vectorEffect="non-scaling-stroke" opacity={0.55} />
              <path d={finishedRapid.join(" ")} fill="none" stroke="var(--color-warning)" strokeWidth={1.5} strokeDasharray="5 4" vectorEffect="non-scaling-stroke" opacity={0.85} />
              {selectedPasses.length > 0 && <g aria-label={`Trajetórias das duas passadas da peça ${selectedPasses[0]?.pieceCode}`}>
                {selectedPassMotions.map((m, i) => {
                  const completed = time >= m.end;
                  const underway = time > m.start && time < m.end;
                  const progress = underway ? (time - m.start) / (m.end - m.start) : 0;
                  const cutAt = Math.floor(progress * (m.points.length - 1));
                  const traveled = underway ? [...m.points.slice(0, cutAt + 1), at(m, progress)] : m.points;
                  const color = m.pass === 1 ? "var(--color-warning)" : "var(--color-info)";
                  return <g key={i}>
                    <path d={pathOf(m.points, sheet.height)} fill="none" stroke={color} strokeWidth={2.5} strokeDasharray={m.pass === 1 ? "9 6" : undefined} vectorEffect="non-scaling-stroke" opacity={completed ? 0.65 : 0.3} />
                    {(completed || underway) && <path d={pathOf(traveled, sheet.height)} fill="none" stroke={color} strokeWidth={3.5} strokeDasharray={m.pass === 1 ? "9 6" : undefined} vectorEffect="non-scaling-stroke" opacity={1} />}
                  </g>;
                })}
              </g>}
              {footprints.map((footprint, i) => footprint.point
                ? (() => { const point = sheetPointToSvg(footprint.points[0] ?? { x: 0, y: 0 }, sheet.height); return <circle key={i} cx={point.x} cy={point.y} r={footprint.diameter / 2} fill={footprint.category === "hole" ? "var(--color-op-hole)" : "var(--color-op-cut)"} fillOpacity={0.75} />; })()
                : <path key={i} d={pathOf(footprint.points, sheet.height)} fill="none" stroke={footprint.category === "hole" ? "var(--color-op-hole)" : "var(--color-op-cut)"} strokeWidth={footprint.diameter} strokeLinecap="round" strokeLinejoin="round" opacity={0.7} />)}
              {active && <g transform={`translate(${sheetPointToSvg(tip, sheet.height).x} ${sheetPointToSvg(tip, sheet.height).y})`}>
                {category === "hole" && isCutting && <circle r={Math.max(10, (diameter ?? 0) / 2 + 5)} fill="none" stroke="var(--color-op-hole)" strokeWidth={2.5} vectorEffect="non-scaling-stroke" />}
                {diameter !== null && <circle aria-label={`Ferramenta T${active.tool}, diâmetro ${diameter} mm`} r={diameter / 2} fill={isCutting ? category === "hole" ? "var(--color-op-hole)" : "var(--color-op-cut)" : "var(--color-warning)"} fillOpacity={0.35} stroke={isCutting ? category === "hole" ? "var(--color-op-hole)" : "var(--color-op-cut)" : "var(--color-warning)"} strokeWidth={1} vectorEffect="non-scaling-stroke" />}
                <circle r={diameter === null ? 1 : Math.min(0.6, diameter / 8)} fill="var(--color-foreground)" />
              </g>}
              {displayedMeasurement && (measureAxis || measureLock !== "free") && (
                <g aria-hidden="true" stroke="var(--color-info)" strokeWidth={1} strokeDasharray={`${measureUi / 4} ${measureUi / 4}`} opacity={0.55} vectorEffect="non-scaling-stroke">
                  {(measureAxis ?? measureLock) === "h" && <line x1={view.x} y1={sheetPointToSvg(displayedMeasurement.a, sheet.height).y} x2={view.x + view.w} y2={sheetPointToSvg(displayedMeasurement.a, sheet.height).y} />}
                  {(measureAxis ?? measureLock) === "v" && <line x1={displayedMeasurement.a.x} y1={view.y} x2={displayedMeasurement.a.x} y2={view.y + view.h} />}
                </g>
              )}
              {displayedMeasurement && measurementValues && (
                (() => {
                  const a = sheetPointToSvg(displayedMeasurement.a, sheet.height);
                  const b = sheetPointToSvg(displayedMeasurement.b, sheet.height);
                  return <g aria-label={`Medição ${measurementValues.distance.toFixed(3)} milímetros`}>
                    <line x1={a.x - measurementNormal.x * measureUi} y1={a.y + measurementNormal.y * measureUi} x2={a.x + measurementNormal.x * measureUi} y2={a.y - measurementNormal.y * measureUi} stroke="var(--color-info)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
                    <line x1={b.x - measurementNormal.x * measureUi} y1={b.y + measurementNormal.y * measureUi} x2={b.x + measurementNormal.x * measureUi} y2={b.y - measurementNormal.y * measureUi} stroke="var(--color-info)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
                    <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="var(--color-info)" strokeWidth={1.5} markerStart={measurementValues.distance > px * 24 ? "url(#measure-arrow)" : undefined} markerEnd={measurementValues.distance > px * 24 ? "url(#measure-arrow)" : undefined} vectorEffect="non-scaling-stroke" />
                    <circle cx={a.x} cy={a.y} r={px * 3} fill="var(--color-background)" stroke="var(--color-info)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
                    <circle cx={b.x} cy={b.y} r={px * 3} fill="var(--color-background)" stroke="var(--color-info)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
                    {(() => {
                      const label = `${measurementValues.distance.toFixed(2)} mm`;
                      const fs = px * 20;
                      const w = label.length * fs * 0.62 + px * 16;
                      const h = fs + px * 10;
                      const cx = (a.x + b.x) / 2 + measurementNormal.x * px * 28;
                      const cy = (a.y + b.y) / 2 - measurementNormal.y * px * 28;
                      return <g>
                        <rect x={cx - w / 2} y={cy - h / 2} width={w} height={h} rx={px * 4} fill="var(--color-background)" stroke="var(--color-info)" strokeWidth={1} vectorEffect="non-scaling-stroke" opacity={0.95} />
                        <text x={cx} y={cy} textAnchor="middle" dominantBaseline="central" fill="var(--color-info)" fontSize={fs} fontFamily="var(--font-mono)" fontWeight={700}>{label}</text>
                      </g>;
                    })()}
                  </g>;
                })()
              )}
            </svg>
          </div>

          <div className="mt-3 overflow-hidden rounded-md border border-border bg-muted/35">
            <div className="p-3">
            <input type="range" aria-label="Posição da simulação" className="block w-full accent-primary" min={0} max={duration || 1} step="any" value={time} onChange={(e) => { setPlaying(false); setTime(Number(e.target.value)); }} disabled={!motions.length} />
            <div className="mt-2 flex flex-wrap justify-between gap-x-3 gap-y-1 num text-xs">
              <span className="font-medium">Movimento {motions.length ? Math.min(activeIndex + 1, motions.length) : 0}/{motions.length} · {active?.kind ? `${CNC_OP_LABELS[active.kind]} · ` : ""}{code} · T{active?.tool ?? "—"}</span>
              <span className="text-muted-foreground">X {machineTip.x.toFixed(3)} · Y {machineTip.y.toFixed(3)} · Z {currentZ?.toFixed(3) ?? "—"} mm</span>
            </div>
            </div>
            <div className="technical-viewer__legend">
              {innerCuts.length > 0 && <><span className="technical-viewer__legend-item text-warning">┄┄ Recorte original</span><span className="technical-viewer__legend-item text-op-pocket">━━ Trajetória compensada</span></>}
              <span className="technical-viewer__legend-item text-op-cut">━━ Cortes</span><span className="technical-viewer__legend-item text-op-hole">● Furos</span><span className="technical-viewer__legend-item text-warning">┄┄ Sem corte</span><span>Contorno = peça · círculo = diâmetro real</span>
              {selectedPasses.length > 0 && <><span className="technical-viewer__legend-item text-warning">┄┄ 1ª · película</span><span className="technical-viewer__legend-item text-info">━━ 2ª · corte total</span><span>Forte = percorrido · suave = pendente</span></>}
            </div>
          </div>
        </div>
        {summary && <aside className="sheet-workspace-side min-w-0 overflow-y-auto border-t border-border bg-muted/45 lg:border-l lg:border-t-0" aria-label="Resumo e validação do arquivo">{summary}</aside>}
      </div>
    </div>
  );
}

function Readout({ label, value, emphasis = false }: { label: string; value: string; emphasis?: boolean }) {
  return (
    <div className="rounded border border-border bg-muted/45 px-2 py-1.5">
      <p className="tech-label text-[9px]">{label}</p>
      <p className={emphasis ? "num truncate text-xs font-semibold text-warning" : "num truncate text-xs font-semibold"}>{value}</p>
    </div>
  );
}
