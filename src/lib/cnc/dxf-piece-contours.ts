/**
 * Importa contornos de um DXF para uma peça JÁ existente (editor de peças).
 * Coordenadas em mm reais, origem no canto inferior esquerdo da peça: nada é
 * escalado, centralizado ou deslocado. Formas fora da peça ficam bloqueadas;
 * profundidade não comprovada fica null (nunca inventada).
 */
import { readDxfShapes } from "./dxf-import";
import { encodePoints, type Point } from "./geometry";
import type { CNCOperation, Piece } from "./types";

export type DxfContourRole = "INNER_CUT" | "OUTER_CUT";

export interface DxfContourCandidate {
  id: string;
  layer: string;
  points: Point[];
  /** Área absoluta em mm². */
  area: number;
  suggestedRole: DxfContourRole;
  /** Profundidade comprovada pela camada (passante = espessura); null = NÃO INFORMADO. */
  depth: number | null;
  /** Diâmetro, quando a forma veio de um CÍRCULO. */
  circleDiameter: number | null;
  blocked: boolean;
  issues: string[];
}

export interface DxfContourParseResult {
  candidates: DxfContourCandidate[];
  warnings: string[];
}

export const DXF_CONTOUR_BOUNDS_TOL = 0.5;
const ARC_STEP = 0.5;
const CIRCLE_SEGMENTS = 96;
const THROUGH_LAYER = /RECORTE|PASSANTE|THROUGH|INNER_CUT/i;

const signedArea = (p: Point[]) =>
  p.reduce((s, a, k) => { const b = p[(k + 1) % p.length]!; return s + a.x * b.y - b.x * a.y; }, 0) / 2;

function bbox(p: Point[]) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const q of p) { minX = Math.min(minX, q.x); minY = Math.min(minY, q.y); maxX = Math.max(maxX, q.x); maxY = Math.max(maxY, q.y); }
  return { minX, minY, maxX, maxY };
}

const ccw = (p: Point[]) => (signedArea(p) < 0 ? [...p].reverse() : [...p]);

export function parseDxfContoursForPiece(text: string, piece: Piece): DxfContourParseResult {
  const { shapes, circles, warnings } = readDxfShapes(text, ARC_STEP);
  const w = piece.width, h = piece.height, th = piece.thickness;
  const raw: { layer: string; points: Point[]; circleDiameter: number | null }[] = [];
  for (const s of shapes) {
    if (!s.closed || s.pts.length < 3) continue;
    raw.push({ layer: s.layer, points: s.pts.map((q) => ({ x: q.x, y: q.y })), circleDiameter: null });
  }
  for (const c of circles) {
    if (!(c.r > 0) || !Number.isFinite(c.c.x) || !Number.isFinite(c.c.y)) continue;
    const d = c.r * 2;
    if (d <= 35 + 1e-6) {
      warnings.push(`Círculo Ø${+d.toFixed(2)} mm na camada ${c.layer} ignorado: furos até Ø35 seguem como furação, não contorno.`);
      continue;
    }
    const pts: Point[] = [];
    for (let i = 0; i < CIRCLE_SEGMENTS; i++) {
      const t = (2 * Math.PI * i) / CIRCLE_SEGMENTS;
      pts.push({ x: c.c.x + c.r * Math.cos(t), y: c.c.y + c.r * Math.sin(t) });
    }
    raw.push({ layer: c.layer, points: pts, circleDiameter: d });
  }

  const areas = raw.map((r) => Math.abs(signedArea(r.points)));
  const largest = areas.length ? areas.indexOf(Math.max(...areas)) : -1;

  const candidates = raw.map((r, i): DxfContourCandidate => {
    const issues: string[] = [];
    const pts = ccw(r.points);
    let blocked = false;
    if (!pts.every((q) => Number.isFinite(q.x) && Number.isFinite(q.y))) { blocked = true; issues.push("Coordenadas inválidas."); }
    if (w === null || h === null || !(w > 0) || !(h > 0)) { blocked = true; issues.push("Peça sem dimensões válidas."); }
    else {
      const b = bbox(pts);
      const t = DXF_CONTOUR_BOUNDS_TOL;
      if (b.minX < -t || b.minY < -t || b.maxX > w + t || b.maxY > h + t) {
        blocked = true;
        issues.push(`Fora dos limites da peça ${w} × ${h} mm (tolerância ${t} mm). Confira o ponto zero do DXF.`);
      }
    }
    let suggestedRole: DxfContourRole = "INNER_CUT";
    if (i === largest && w && h) {
      const b = bbox(pts);
      const t = DXF_CONTOUR_BOUNDS_TOL;
      if (Math.abs(b.minX) <= t && Math.abs(b.minY) <= t && Math.abs(b.maxX - w) <= t && Math.abs(b.maxY - h) <= t)
        suggestedRole = "OUTER_CUT";
    }
    const depth = THROUGH_LAYER.test(r.layer) && th !== null && th > 0 ? th : null;
    if (suggestedRole === "INNER_CUT" && depth === null) issues.push("Profundidade NÃO INFORMADA: informe antes de fabricar.");
    return { id: `dxf_${i}`, layer: r.layer, points: pts, area: areas[i]!, suggestedRole, depth,
      circleDiameter: r.circleDiameter, blocked, issues };
  });
  return { candidates, warnings };
}

export interface DxfContourSelection {
  candidate: DxfContourCandidate;
  role: DxfContourRole;
  depth: number | null;
}

/** Gera o patch da peça (sem mutar a original). Lança erro em seleção inválida. */
export function applyDxfContours(piece: Piece, selections: DxfContourSelection[], sourceFile: string,
  idPrefix = `dxf_contour_${Date.now()}`): Pick<Piece, "operations" | "contour"> {
  const usable = selections.filter((s) => !s.candidate.blocked);
  const outers = usable.filter((s) => s.role === "OUTER_CUT");
  if (outers.length > 1) throw new Error("Escolha apenas um contorno externo.");
  const outer = outers[0]?.candidate.points ?? null;
  const ops: CNCOperation[] = usable.filter((s) => s.role === "INNER_CUT").map((s, k) => {
    const b = bbox(s.candidate.points);
    if (outer && !s.candidate.points.every((q) => pointInPolygon(q, outer)))
      throw new Error(`Recorte da camada ${s.candidate.layer} não está dentro do contorno externo escolhido.`);
    return {
      id: `${idPrefix}_${k}`, pieceId: piece.id, type: "INNER_CUT",
      x: b.minX, y: b.minY, width: b.maxX - b.minX, height: b.maxY - b.minY,
      diameter: s.candidate.circleDiameter, depth: s.depth, angle: null, face: "TOP", tool: null,
      metadata: { source: "dxf-contour", sourceFile, layer: s.candidate.layer, points: encodePoints(s.candidate.points) },
    };
  });
  return {
    operations: [...piece.operations, ...ops],
    contour: outer ? outer.map((q) => ({ x: q.x, y: q.y })) : (piece.contour ?? null),
  };
}

function pointInPolygon(pt: Point, poly: Point[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!, b = poly[j]!;
    if ((a.y > pt.y) !== (b.y > pt.y) && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  // pontos sobre a borda contam como dentro
  return c || poly.some((a, i) => { const b = poly[(i + 1) % poly.length]!; const cross = (b.x - a.x) * (pt.y - a.y) - (b.y - a.y) * (pt.x - a.x);
    return Math.abs(cross) < 1e-6 * Math.hypot(b.x - a.x, b.y - a.y) + 1e-9 && pt.x >= Math.min(a.x, b.x) - 1e-6 && pt.x <= Math.max(a.x, b.x) + 1e-6 && pt.y >= Math.min(a.y, b.y) - 1e-6 && pt.y <= Math.max(a.y, b.y) + 1e-6; });
}
