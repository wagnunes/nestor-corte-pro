/**
 * Projeção única para o editor de peças.
 *
 * O contorno real é a referência física da vista. Furos, rasgos, recortes,
 * cotas e fitas usam exatamente a mesma transformação local (mm) -> SVG.
 * NÃO retifica, corta, oculta ou move operações fora da geometria original.
 */
import type { Piece } from "./types";
import type { Point } from "./geometry";

export type PieceEdge = "top" | "bottom" | "left" | "right";
export interface PieceViewerTransform {
  contour: Point[];
  realContour: boolean;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  scale: number;
  width: number;
  height: number;
  point: (p: Point) => Point;
  path: (points: Point[]) => string;
  /** Apenas trechos da fronteira REAL coincidentes com a aresta pedida. */
  edgeSegments: (side: PieceEdge, inset?: number) => [Point, Point][];
}

export function localOuterContour(piece: Piece): Point[] | null {
  const points = piece.contour;
  const w = piece.width, h = piece.height;
  if (!points || points.length < 3 || points.length > 2000 || !w || !h) return null;
  if (!points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))) return null;
  if (points.some((p) => p.x < -0.01 || p.y < -0.01 || p.x > w + 0.01 || p.y > h + 0.01)) return null;
  return points;
}

/** Recebe a peça já orientada em suas coordenadas locais, sem nova rotação. */
export function createPieceViewerTransform(piece: Piece, displayWidth = 1000): PieceViewerTransform | null {
  if (!piece.width || !piece.height || piece.width <= 0 || piece.height <= 0 ||
      !Number.isFinite(piece.width) || !Number.isFinite(piece.height) || !Number.isFinite(displayWidth) || displayWidth <= 0)
    return null;
  const real = localOuterContour(piece);
  const contour = real ?? [
    { x: 0, y: 0 }, { x: piece.width, y: 0 },
    { x: piece.width, y: piece.height }, { x: 0, y: piece.height },
  ];
  const minX = Math.min(...contour.map((p) => p.x));
  const maxX = Math.max(...contour.map((p) => p.x));
  const minY = Math.min(...contour.map((p) => p.y));
  const maxY = Math.max(...contour.map((p) => p.y));
  const dx = maxX - minX, dy = maxY - minY;
  if (!(dx > 0) || !(dy > 0)) return null;
  const scale = displayWidth / dx;
  const width = dx * scale, height = dy * scale;
  const point = (p: Point): Point => ({
    x: (p.x - minX) * scale,
    y: (maxY - p.y) * scale,
  });
  const path = (points: Point[]) =>
    points.map((p, i) => {
      const v = point(p);
      return `${i === 0 ? "M" : "L"}${v.x} ${v.y}`;
    }).join(" ") + " Z";
  const edgeSegments = (side: PieceEdge, inset = 0): [Point, Point][] => {
    const found: [Point, Point][] = [];
    const epsilon = 0.05;
    for (let i = 0; i < contour.length; i++) {
      const a = contour[i]!;
      const b = contour[(i + 1) % contour.length]!;
      const onSide = side === "top" ? Math.abs(a.y - maxY) <= epsilon && Math.abs(b.y - maxY) <= epsilon
        : side === "bottom" ? Math.abs(a.y - minY) <= epsilon && Math.abs(b.y - minY) <= epsilon
        : side === "left" ? Math.abs(a.x - minX) <= epsilon && Math.abs(b.x - minX) <= epsilon
        : Math.abs(a.x - maxX) <= epsilon && Math.abs(b.x - maxX) <= epsilon;
      if (!onSide || Math.hypot(b.x - a.x, b.y - a.y) <= epsilon) continue;
      const shift = inset / scale; // inset visual, sempre dirigido ao interior nominal
      const displacement = side === "top" ? { x: 0, y: -shift }
        : side === "bottom" ? { x: 0, y: shift }
        : side === "left" ? { x: shift, y: 0 } : { x: -shift, y: 0 };
      found.push([
        point({ x: a.x + displacement.x, y: a.y + displacement.y }),
        point({ x: b.x + displacement.x, y: b.y + displacement.y }),
      ]);
    }
    return found;
  };
  return { contour, realContour: !!real, minX, minY, maxX, maxY, scale, width, height, point, path, edgeSegments };
}

/** Centro do traço visual do canal/rasgo com largura real; não recorta contra o contorno. */
export function grooveCenterline(
  op: Pick<Piece["operations"][number], "x" | "y" | "width" | "height">,
  view: PieceViewerTransform,
): { from: Point; to: Point; strokeWidth: number } | null {
  if (op.x === null || op.y === null || op.width === null || op.height === null ||
      ![op.x, op.y, op.width, op.height].every(Number.isFinite) ||
      op.width <= 0 || op.height <= 0) return null;
  const horizontal = op.width >= op.height;
  const from = view.point(horizontal
    ? { x: op.x, y: op.y + op.height / 2 }
    : { x: op.x + op.width / 2, y: op.y });
  const to = view.point(horizontal
    ? { x: op.x + op.width, y: op.y + op.height / 2 }
    : { x: op.x + op.width / 2, y: op.y + op.height });
  return { from, to, strokeWidth: Math.max(Math.min(op.width, op.height) * view.scale, 2.5) };
}
