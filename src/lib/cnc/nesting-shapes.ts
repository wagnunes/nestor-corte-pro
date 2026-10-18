import * as Clipper from "clipper-lib";
import { decodePoints, hasSelfIntersection, type Point } from "./geometry";
import { isLargeHoleCut, toSheet } from "./dxf";
import type { Piece, PlacedPiece, ProjectSettings } from "./types";

const SCALE = 1000;
const path = (points: Point[]): Clipper.Path => points.map(({ x, y }) => ({ X: Math.round(x * SCALE), Y: Math.round(y * SCALE) }));
const area = (paths: Clipper.Paths) => paths.reduce((sum, p) => sum + Math.abs(Clipper.Clipper.Area(p)), 0);
const rect = (x: number, y: number, w: number, h: number): Point[] => [
  { x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h },
];
const finite = (points: Point[]) => points.length >= 3 && points.length <= 2000 && points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y));

function validPolygon(points: Point[]): boolean {
  if (!finite(points) || hasSelfIntersection({ kind: "polyline", points, closed: true })) return false;
  const p = path(points);
  if (Math.abs(Clipper.Clipper.Area(p)) < SCALE * SCALE) return false;
  const simple = Clipper.Clipper.SimplifyPolygon(p, Clipper.PolyFillType.pftNonZero);
  return simple.length === 1 && Math.abs(area(simple) - Math.abs(Clipper.Clipper.Area(p))) < SCALE * SCALE;
}

/** Validação do próprio contorno real; nunca substitui geometria inválida por retângulo para fabricação. */
export function pieceContourProblem(piece: Piece): { code: string; message: string } | null {
  if (piece.contour == null) return null; // ausência explícita significa peça retangular
  const points = piece.contour;
  if (!finite(points))
    return { code: "CONTOUR_INVALID_POINTS", message: "Contorno real com menos de três vértices, coordenadas não finitas ou pontos demais." };
  if (hasSelfIntersection({ kind: "polyline", points, closed: true }))
    return { code: "CONTOUR_SELF_INTERSECT", message: "Contorno real apresenta auto-interseção." };
  if (!validPolygon(points))
    return { code: "CONTOUR_INVALID_AREA", message: "Contorno real degenerado, sobreposto ou com área inválida." };
  if (piece.width === null || piece.height === null ||
      points.some((p) => p.x < -0.01 || p.y < -0.01 || p.x > piece.width! + 0.01 || p.y > piece.height! + 0.01))
    return { code: "CONTOUR_OUT_OF_BOUNDS", message: "Contorno real ultrapassa os limites dimensionais da peça." };
  return null;
}

/** A valid full-depth, fully enclosed cutout is the only place another part may occupy. */
export function throughCutouts(piece: Piece, settings: ProjectSettings): Point[][] {
  // Vazio físico depende da espessura da peça, não do Z escolhido para o corte externo.
  const depth = piece.thickness;
  if (!depth || depth <= 0) return [];
  return piece.operations.flatMap((op) => {
    if (op.face === "BOTTOM") return []; // Face B descartada não cria vazio físico para nesting.
    let points: Point[] = [];
    if (isLargeHoleCut(op) && op.x !== null && op.y !== null && op.diameter !== null) {
      // Um furo cego nunca produz um vazio disponível para encaixar outra peça.
      if (op.depth === null || !Number.isFinite(op.depth) || op.depth < depth - 0.01) return [];
      const r = op.diameter / 2, cx = op.x, cy = op.y;
      points = Array.from({ length: 48 }, (_, i) => ({ x: cx + r * Math.cos((i / 48) * 2 * Math.PI), y: cy + r * Math.sin((i / 48) * 2 * Math.PI) }));
    } else {
    if (op.type !== "INNER_CUT" && op.type !== "RECESS") return [];
    if (op.depth === null || op.depth < depth - 0.01) return [];
    }
    if (!points.length) points = decodePoints(op.metadata?.["points"]);
    if (!points.length && op.x !== null && op.y !== null && op.width !== null && op.height !== null && op.width > 0 && op.height > 0)
      points = rect(op.x, op.y, op.width, op.height);
    const w = piece.width, h = piece.height;
    if (!validPolygon(points) || w === null || h === null || points.some((p) => p.x <= 0 || p.y <= 0 || p.x >= w || p.y >= h)) return [];
    return [points];
  });
}

/** DXF/CNC and nesting all use the same local-to-sheet rotation. */
export function outerContour(piece: Piece, item: PlacedPiece): Point[] {
  const points = piece.contour;
  const w = piece.width ?? item.width, h = piece.height ?? item.height;
  const valid = points && !pieceContourProblem(piece) && validPolygon(points) && points.every((p) => p.x >= -0.01 && p.y >= -0.01 && p.x <= w + 0.01 && p.y <= h + 0.01);
  return (valid ? points : rect(0, 0, w, h)).map((p) => toSheet(item, piece, p.x, p.y));
}

export function cutoutContours(piece: Piece, item: PlacedPiece, settings: ProjectSettings): Point[][] {
  return throughCutouts(piece, settings).map((points) => points.map((p) => toSheet(item, piece, p.x, p.y)));
}

/**
 * Área física real: contorno externo menos vazios passantes válidos.
 * Sem settings preserva o cálculo legado (área do contorno), para chamadas
 * que ainda não possuem os parâmetros de fabricação.
 * Não desconta cavidades cegas nem operações da Face B.
 */
export function actualArea(piece: Piece, settings?: ProjectSettings): number {
  const w = piece.width ?? 0, h = piece.height ?? 0;
  if (!(w > 0 && h > 0)) return 0;
  const outer = piece.contour && validPolygon(piece.contour)
    ? piece.contour : rect(0, 0, w, h);
  const exteriorArea = Math.abs(Clipper.Clipper.Area(path(outer))) / (SCALE * SCALE);
  if (!settings) return Math.min(w * h, exteriorArea);
  const holes = throughCutouts(piece, settings);
  if (!holes.length) return Math.min(w * h, exteriorArea);
  const c = new Clipper.Clipper();
  c.AddPath(path(outer), Clipper.PolyType.ptSubject, true);
  c.AddPaths(holes.map(path), Clipper.PolyType.ptClip, true);
  const result: Clipper.Paths = [];
  c.Execute(Clipper.ClipType.ctDifference, result, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
  // Área assinada: polígonos internos possuem orientação oposta. Somar
  // valores absolutos individualmente contabilizaria os furos como material!
  const solidArea = Math.abs(result.reduce((sum, p) => sum + Clipper.Clipper.Area(p), 0)) / (SCALE * SCALE);
  return Math.max(0, Math.min(w * h, solidArea));
}

type Shape = { outer: Clipper.Path; holes: Clipper.Paths };
function shape(piece: Piece, item: PlacedPiece, settings: ProjectSettings): Shape {
  return { outer: path(outerContour(piece, item)), holes: cutoutContours(piece, item, settings).map(path) };
}

function inflated(paths: Clipper.Paths, gap: number): Clipper.Paths {
  if (gap === 0) return paths;
  const offset = new Clipper.ClipperOffset(2, SCALE / 10);
  offset.AddPaths(paths, Clipper.JoinType.jtMiter, Clipper.EndType.etClosedPolygon);
  const result: Clipper.Paths = [];
  offset.Execute(result, gap * SCALE);
  return result;
}

function intersection(a: Clipper.Paths, b: Clipper.Paths): number {
  const c = new Clipper.Clipper();
  c.AddPaths(a, Clipper.PolyType.ptSubject, true);
  c.AddPaths(b, Clipper.PolyType.ptClip, true);
  const result: Clipper.Paths = [];
  c.Execute(Clipper.ClipType.ctIntersection, result, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
  return area(result);
}

/** Tests solid regions, not their bounding boxes; hollow cuts need clearance on both edges. */
export function shapesClear(a: PlacedPiece, pa: Piece, b: PlacedPiece, pb: Piece, settings: ProjectSettings, gap: number): boolean {
  if (a.x > b.x + b.width + gap || b.x > a.x + a.width + gap || a.y > b.y + b.height + gap || b.y > a.y + a.height + gap) return true;
  const aa = shape(pa, a, settings), bb = shape(pb, b, settings);
  // Expanded solid minus contracted holes: the gap is reserved both outside
  // each part and along the wall of each genuinely through-cut void.
  const solid = (s: Shape): Clipper.Paths => {
    const c = new Clipper.Clipper();
    c.AddPaths(inflated([s.outer], gap / 2), Clipper.PolyType.ptSubject, true);
    const holes = s.holes.flatMap((hole) => inflated([hole], -gap / 2));
    if (holes.length) c.AddPaths(holes, Clipper.PolyType.ptClip, true);
    const result: Clipper.Paths = [];
    c.Execute(Clipper.ClipType.ctDifference, result, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
    return result;
  };
  return intersection(solid(aa), solid(bb)) < 1;
}

export function shapeWithinSheet(item: PlacedPiece, piece: Piece, width: number, height: number, margin: number): boolean {
  return outerContour(piece, item).every((p) => p.x >= margin - 0.001 && p.y >= margin - 0.001 && p.x <= width - margin + 0.001 && p.y <= height - margin + 0.001);
}