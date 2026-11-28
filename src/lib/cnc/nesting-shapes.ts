import * as Clipper from "clipper-lib";
import { decodePoints, type Point, type Rect } from "./geometry";
import { isLargeHoleCut, toSheet, throughCutDepth } from "./dxf";
import type { Piece, PlacedPiece, ProjectSettings } from "./types";

const SCALE = 1000;
const path = (points: Point[]): Clipper.Path => points.map(({ x, y }) => ({ X: Math.round(x * SCALE), Y: Math.round(y * SCALE) }));
const area = (paths: Clipper.Paths) => paths.reduce((sum, p) => sum + Math.abs(Clipper.Clipper.Area(p)), 0);
const rect = (x: number, y: number, w: number, h: number): Point[] => [
  { x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h },
];
const finite = (points: Point[]) => points.length >= 3 && points.length <= 2000 && points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y));

function validPolygon(points: Point[]): boolean {
  if (!finite(points)) return false;
  const p = path(points);
  if (Math.abs(Clipper.Clipper.Area(p)) < SCALE * SCALE) return false;
  const simple = Clipper.Clipper.SimplifyPolygon(p, Clipper.PolyFillType.pftNonZero);
  return simple.length === 1 && Math.abs(area(simple) - Math.abs(Clipper.Clipper.Area(p))) < SCALE * SCALE;
}

/** A valid full-depth, fully enclosed cutout is the only place another part may occupy. */
export function throughCutouts(piece: Piece, settings: ProjectSettings): Point[][] {
  const depth = throughCutDepth(piece, settings);
  if (!depth || depth <= 0) return [];
  return piece.operations.flatMap((op) => {
    let points: Point[] = [];
    if (isLargeHoleCut(op) && op.x !== null && op.y !== null && op.diameter !== null) {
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
  const valid = points && validPolygon(points) && points.every((p) => p.x >= -0.01 && p.y >= -0.01 && p.x <= w + 0.01 && p.y <= h + 0.01);
  return (valid ? points : rect(0, 0, w, h)).map((p) => toSheet(item, piece, p.x, p.y));
}

export function cutoutContours(piece: Piece, item: PlacedPiece, settings: ProjectSettings): Point[][] {
  return throughCutouts(piece, settings).map((points) => points.map((p) => toSheet(item, piece, p.x, p.y)));
}

/** Divide um perfil ortogonal em faixas sólidas para rejeitar colisões antes do Clipper. */
export function orthogonalStrips(outline: Point[]): Rect[] | null {
  const edges = outline.map((point, index) => [point, outline[(index + 1) % outline.length]!] as const);
  if (edges.some(([a, b]) => a.x !== b.x && a.y !== b.y)) return null;
  const xs = [...new Set(outline.map(({ x }) => x))].sort((a, b) => a - b);
  const strips: Rect[] = [];
  for (let index = 1; index < xs.length; index++) {
    const x = xs[index - 1]!;
    const width = xs[index]! - x;
    const mid = x + width / 2;
    const crossings = edges.flatMap(([a, b]) => mid > Math.min(a.x, b.x) && mid < Math.max(a.x, b.x) ? [a.y] : []).sort((a, b) => a - b);
    if (crossings.length % 2) return null;
    for (let i = 0; i < crossings.length; i += 2) {
      const y = crossings[i]!;
      const height = crossings[i + 1]! - y;
      if (height > 0) strips.push({ x, y, width, height });
    }
  }
  return strips.length ? strips : null;
}

export function actualArea(piece: Piece): number {
  const w = piece.width ?? 0, h = piece.height ?? 0;
  const outer = piece.contour && validPolygon(piece.contour) ? Math.abs(Clipper.Clipper.Area(path(piece.contour))) / (SCALE * SCALE) : w * h;
  return Math.min(w * h, outer);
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
