/**
 * Importa contornos de um DXF para uma peça JÁ existente (editor de peças).
 * Coordenadas em mm reais, origem no canto inferior esquerdo da peça.
 * A translação é explícita. Formas fora da peça ficam bloqueadas;
 * profundidade não comprovada fica null (nunca inventada).
 */
import Clipper from "clipper-lib";
import { readDxfShapes } from "./dxf-import";
import { decodePoints, encodePoints, type Point } from "./geometry";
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

export function dxfContourBounds(p: Point[]) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const q of p) { minX = Math.min(minX, q.x); minY = Math.min(minY, q.y); maxX = Math.max(maxX, q.x); maxY = Math.max(maxY, q.y); }
  return { minX, minY, maxX, maxY };
}

export function importedDxfContourPoints(op: CNCOperation): Point[] {
  if (op.type !== "INNER_CUT" || op.metadata["source"] !== "dxf-contour") return [];
  return decodePoints(op.metadata["points"]);
}

/** Os vértices são a fonte da geometria, inclusive em peças salvas antes da reedição. */
export function editDxfContourOperation(piece: Piece, op: CNCOperation, changes: {
  x?: number; y?: number; width?: number; height?: number; depth?: number | null;
}): CNCOperation {
  const points = importedDxfContourPoints(op);
  const b = dxfContourBounds(points);
  const originalWidth = b.maxX - b.minX, originalHeight = b.maxY - b.minY;
  if (points.length < 3 || !(originalWidth > 0) || !(originalHeight > 0))
    throw new Error("O recorte DXF não possui um contorno válido.");
  const { x = b.minX, y = b.minY, width = originalWidth, height = originalHeight, depth = op.depth } = changes;
  if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0)
    throw new Error("Informe coordenadas válidas e dimensões positivas para o recorte.");
  if (depth !== op.depth && depth !== null && (!Number.isFinite(depth) || depth <= 0))
    throw new Error("A profundidade deve ser positiva.");
  const scaleX = width / originalWidth, scaleY = height / originalHeight;
  const encoded = encodePoints(points.map((p) => ({
    x: x + (p.x - b.minX) * scaleX,
    y: y + (p.y - b.minY) * scaleY,
  })));
  const edited = decodePoints(encoded);
  const bounds = dxfContourBounds(edited);
  if (edited.length !== points.length || bounds.maxX <= bounds.minX || bounds.maxY <= bounds.minY)
    throw new Error("As dimensões deixaram o recorte sem área válida.");
  const issue = placementIssue(edited, piece);
  if (issue) throw new Error(issue);
  if (piece.contour && piece.contour.length >= 3 && !insideProfile(edited, piece.contour))
    throw new Error("O recorte deve ficar dentro do contorno externo da peça.");
  return {
    ...op, x: bounds.minX, y: bounds.minY, width: bounds.maxX - bounds.minX, height: bounds.maxY - bounds.minY,
    depth, diameter: op.diameter !== null && Math.abs(scaleX - scaleY) <= 1e-6 ? op.diameter * scaleX : null,
    metadata: { ...op.metadata, points: encoded },
  };
}

const ccw = (p: Point[]) => (signedArea(p) < 0 ? [...p].reverse() : [...p]);

function placementIssue(points: Point[], { width, height }: Pick<Piece, "width" | "height">): string | null {
  if (!points.every((q) => Number.isFinite(q.x) && Number.isFinite(q.y))) return "Coordenadas inválidas.";
  if (width === null || height === null || !(width > 0) || !(height > 0)) return "Peça sem dimensões válidas.";
  const bounds = dxfContourBounds(points);
  const t = DXF_CONTOUR_BOUNDS_TOL;
  if (bounds.minX < -t || bounds.minY < -t || bounds.maxX > width + t || bounds.maxY > height + t)
    return `Fora dos limites da peça ${width} × ${height} mm (tolerância ${t} mm). Reposicione o contorno.`;
  return null;
}

export function positionDxfContour(candidate: DxfContourCandidate, piece: Piece, offset: Point): DxfContourCandidate {
  const points = candidate.points.map(({ x, y }) => ({ x: x + offset.x, y: y + offset.y }));
  const issue = placementIssue(points, piece);
  const issues = issue ? [issue] : [];
  if (candidate.suggestedRole === "INNER_CUT" && candidate.depth === null)
    issues.push("Profundidade NÃO INFORMADA: informe antes de fabricar.");
  return { ...candidate, points, blocked: issue !== null, issues };
}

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
    const pts = ccw(r.points);
    const issue = placementIssue(pts, piece);
    const issues = issue ? [issue] : [];
    let suggestedRole: DxfContourRole = "INNER_CUT";
    if (i === largest && w && h) {
      const b = dxfContourBounds(pts);
      const t = DXF_CONTOUR_BOUNDS_TOL;
      if (Math.abs(b.minX) <= t && Math.abs(b.minY) <= t && Math.abs(b.maxX - w) <= t && Math.abs(b.maxY - h) <= t)
        suggestedRole = "OUTER_CUT";
    }
    const depth = THROUGH_LAYER.test(r.layer) && th !== null && th > 0 ? th : null;
    if (suggestedRole === "INNER_CUT" && depth === null) issues.push("Profundidade NÃO INFORMADA: informe antes de fabricar.");
    return { id: `dxf_${i}`, layer: r.layer, points: pts, area: areas[i]!, suggestedRole, depth,
      circleDiameter: r.circleDiameter, blocked: issue !== null, issues };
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
  for (const { candidate } of usable) {
    const issue = placementIssue(candidate.points, piece);
    if (issue) throw new Error(issue);
  }
  const outers = usable.filter((s) => s.role === "OUTER_CUT");
  if (outers.length > 1) throw new Error("Escolha apenas um contorno externo.");
  const outer = outers[0]?.candidate.points ?? null;
  const profile = outer ?? piece.contour;
  const ops: CNCOperation[] = usable.filter((s) => s.role === "INNER_CUT").map((s, k) => {
    const b = dxfContourBounds(s.candidate.points);
    if (profile && profile.length >= 3 && !insideProfile(s.candidate.points, profile))
      throw new Error(`Recorte da camada ${s.candidate.layer} não está dentro do contorno externo da peça.`);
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

function insideProfile(points: Point[], profile: Point[]): boolean {
  // Testa toda a área. Em peças côncavas, vértices internos podem ligar
  // através de um recuo que fica fora do painel.
  const path = (polygon: Point[]) => polygon.map(({ x, y }) => ({ X: Math.round(x * 1000), Y: Math.round(y * 1000) }));
  const clipper = new Clipper.Clipper();
  clipper.AddPath(path(points), Clipper.PolyType.ptSubject, true);
  clipper.AddPath(path(profile), Clipper.PolyType.ptClip, true);
  const outside: Clipper.Paths = [];
  return clipper.Execute(Clipper.ClipType.ctDifference, outside,
    Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero) && outside.length === 0;
}
