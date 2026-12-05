/**
 * Importa contornos de um DXF para uma peça JÁ existente (editor de peças).
 * Coordenadas em mm reais, origem no canto inferior esquerdo da peça.
 * A translação é explícita. Formas fora da peça ficam bloqueadas;
 * profundidade não comprovada fica null (nunca inventada).
 */
import Clipper from "clipper-lib";
import { detectDxfUnit, DXF_UNITS, readDxfShapes, type DxfUnit } from "./dxf-import";
import { decodePoints, encodePoints, type Point } from "./geometry";
import type { CNCOperation, Piece } from "./types";

export type DxfContourRole = "INNER_CUT" | "OUTER_CUT" | "HOLE";

export interface DxfContourCandidate {
  id: string;
  layer: string;
  points: Point[];
  /** Área absoluta em mm². */
  area: number;
  suggestedRole: DxfContourRole;
  /** Profundidade comprovada pela camada (passante = espessura); null = NÃO INFORMADO. */
  depth: number | null;
  depthSource: "layer" | "ambiguous" | "missing";
  /** Diâmetro, quando a forma veio de um CÍRCULO. */
  circleDiameter: number | null;
  geometryError: string | null;
  blocked: boolean;
  issues: string[];
}

export interface DxfContourParseResult {
  candidates: DxfContourCandidate[];
  warnings: string[];
  unit: DxfUnit;
  detectedUnit: DxfUnit | null;
}

export const DXF_CONTOUR_BOUNDS_TOL = 0.5;
const DEFAULT_CURVE_TOLERANCE = 0.02;
// 05_RECORTES can also contain shallow profiles exported by the editor.
const THROUGH_LAYER = /^(?:PASSANTE|RECORTE_PASSANTE|CORTE_PASSANTE|THROUGH|THROUGH_CUT)$/i;
const DEPTH_LAYER = /RECORTE|PASSANTE|THROUGH|INNER_CUT/i;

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
  const depthIssue = dxfDepthIssue(piece, depth);
  if (depthIssue) throw new Error(depthIssue);
  const scaleX = width / originalWidth, scaleY = height / originalHeight;
  const encoded = encodePoints(points.map((p) => ({
    x: x + (p.x - b.minX) * scaleX,
    y: y + (p.y - b.minY) * scaleY,
  })));
  const edited = decodePoints(encoded);
  const bounds = dxfContourBounds(edited);
  if (edited.length !== points.length || bounds.maxX <= bounds.minX || bounds.maxY <= bounds.minY)
    throw new Error("As dimensões deixaram o recorte sem área válida.");
  const issue = geometryIssue(edited) ?? placementIssue(edited, piece);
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

export function dxfDepthIssue(piece: Piece, depth: number | null): string | null {
  if (depth === null) return null;
  if (!Number.isFinite(depth) || depth <= 0) return "Informe uma profundidade positiva.";
  if (piece.thickness != null && Number.isFinite(piece.thickness) && depth > piece.thickness)
    return `A profundidade excede a espessura da peça (${piece.thickness} mm).`;
  return null;
}

function geometryIssue(points: Point[]): string | null {
  if (points.length < 3 || !points.every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y) && Math.abs(x) <= 1e8 && Math.abs(y) <= 1e8))
    return "O contorno não possui vértices válidos.";
  const path = clipPath(points);
  const area = Math.abs(Clipper.Clipper.Area(path));
  const simplified = Clipper.Clipper.SimplifyPolygon(path, Clipper.PolyFillType.pftNonZero);
  if (area < 1 || simplified.length !== 1 || Math.abs(Math.abs(Clipper.Clipper.Area(simplified[0]!)) - area) > 1)
    return "Contorno cruzado ou sem área.";
  return null;
}

export function positionDxfContour(candidate: DxfContourCandidate, piece: Piece, offset: Point): DxfContourCandidate {
  const points = candidate.points.map(({ x, y }) => ({ x: x + offset.x, y: y + offset.y }));
  const issue = candidate.geometryError ?? placementIssue(points, piece);
  const issues = issue ? [issue] : [];
  if (candidate.suggestedRole === "INNER_CUT" && candidate.depth === null)
    issues.push("Profundidade NÃO INFORMADA: informe antes de fabricar.");
  return { ...candidate, points, blocked: issue !== null, issues };
}

export function parseDxfContoursForPiece(text: string, piece: Piece, options: {
  unit?: DxfUnit; curveTolerance?: number;
} = {}): DxfContourParseResult {
  const detectedUnit = detectDxfUnit(text);
  const unit = options.unit ?? detectedUnit ?? "mm";
  const factor = DXF_UNITS[unit].factor;
  const tolerance = options.curveTolerance ?? DEFAULT_CURVE_TOLERANCE;
  if (!Number.isFinite(tolerance) || tolerance < 0.001 || tolerance > 1)
    throw new Error("Informe uma tolerância de curva entre 0,001 e 1 mm.");
  const { shapes, circles, warnings } = readDxfShapes(text, 0.5 / factor, { factor, curveTolerance: tolerance });
  if (detectedUnit === null && options.unit === undefined)
    warnings.unshift("Unidade ausente ou desconhecida. Confira se milímetros é a unidade correta.");
  const w = piece.width, h = piece.height, th = piece.thickness;
  const raw: { layer: string; points: Point[]; circleDiameter: number | null }[] = [];
  for (const s of shapes) {
    if (!s.closed || s.pts.length < 3) continue;
    raw.push({ layer: s.layer, points: s.pts.map((q) => ({ x: q.x, y: q.y })), circleDiameter: null });
  }
  let totalVertices = raw.reduce((total,shape) => total + shape.points.length, 0);
  for (const c of circles) {
    if (!(c.r > 0) || !Number.isFinite(c.c.x) || !Number.isFinite(c.c.y)) continue;
    const d = c.r * 2;
    const segments = Math.ceil(Math.PI / Math.acos(Math.max(-1, 1 - tolerance / c.r)));
    if (segments > 4096) { warnings.push(`Círculo na camada ${c.layer} excede o limite de pontos na tolerância escolhida.`); continue; }
    const pts: Point[] = [];
    const count = 4 * Math.ceil(Math.max(12, segments) / 4);
    totalVertices += count;
    if (totalVertices > 250_000) throw new Error("O DXF excede o limite de vértices.");
    for (let i = 0; i < count; i++) {
      const t = (2 * Math.PI * i) / count;
      pts.push({ x: c.c.x + c.r * Math.cos(t), y: c.c.y + c.r * Math.sin(t) });
    }
    raw.push({ layer: c.layer, points: pts, circleDiameter: d });
  }

  const areas = raw.map((r) => Math.abs(signedArea(r.points)));
  const largest = areas.reduce((best, area, i) => best < 0 || area > areas[best]! ? i : best, -1);

  const candidates = raw.map((r, i): DxfContourCandidate => {
    const pts = ccw(r.points);
    const geometryError = geometryIssue(pts);
    const issue = geometryError ?? placementIssue(pts, piece);
    const issues = issue ? [issue] : [];
    let suggestedRole: DxfContourRole = r.circleDiameter !== null && r.circleDiameter <= 35 + 1e-6 ? "HOLE" : "INNER_CUT";
    if (suggestedRole === "INNER_CUT" && i === largest && w && h) {
      const b = dxfContourBounds(pts);
      const t = DXF_CONTOUR_BOUNDS_TOL;
      if (Math.abs(b.minX) <= t && Math.abs(b.minY) <= t && Math.abs(b.maxX - w) <= t && Math.abs(b.maxY - h) <= t)
        suggestedRole = "OUTER_CUT";
    }
    const depth = THROUGH_LAYER.test(r.layer.trim()) && th !== null && th > 0 ? th : null;
    const depthSource = depth !== null ? "layer" : DEPTH_LAYER.test(r.layer) ? "ambiguous" : "missing";
    if (suggestedRole === "INNER_CUT" && depth === null) issues.push("Profundidade NÃO INFORMADA: informe antes de fabricar.");
    return { id: `dxf_${i}`, layer: r.layer, points: pts, area: areas[i]!, suggestedRole, depth, depthSource,
      circleDiameter: r.circleDiameter, geometryError, blocked: issue !== null, issues };
  });
  return { candidates, warnings, unit, detectedUnit };
}

export interface DxfContourSelection {
  candidate: DxfContourCandidate;
  role: DxfContourRole;
  depth: number | null;
  replace?: boolean;
}

function clipPath(points: Point[]) {
  return points.map(({x,y}) => ({X:Math.round(x*1000),Y:Math.round(y*1000)}));
}

function contourKey(points: Point[], diameter: number | null): string {
  if (diameter !== null) {
    const b = dxfContourBounds(points);
    return `C:${Math.round((b.minX + b.maxX)*500)},${Math.round((b.minY + b.maxY)*500)},${Math.round(diameter*1000)}`;
  }
  const path = Clipper.Clipper.CleanPolygon(clipPath(points), 1);
  return path.map((a,i) => {
    const b = path[(i+1)%path.length]!;
    return [`${a.X},${a.Y}`,`${b.X},${b.Y}`].sort().join(":");
  }).sort().join("|");
}

function operationFootprint(op: CNCOperation): Point[] {
  const points = decodePoints(op.metadata["points"]);
  if (points.length >= 3) return points;
  if (op.x === null || op.y === null) return [];
  const {x,y,width,height,diameter} = op;
  if (diameter !== null && diameter > 0) return Array.from({length:64}, (_,i) => ({
    x:x+diameter/2*Math.cos(2*Math.PI*i/64), y:y+diameter/2*Math.sin(2*Math.PI*i/64),
  }));
  if (width !== null && height !== null && width > 0 && height > 0)
    return [{x,y},{x:x+width,y},{x:x+width,y:y+height},{x,y:y+height}];
  return [{x,y}];
}

export function existingDxfContourIds(piece: Piece, candidate: DxfContourCandidate): string[] {
  if (candidate.blocked) return [];
  const key = contourKey(candidate.points, candidate.circleDiameter);
  return piece.operations.filter((op) => op.face === "TOP" && ["INNER_CUT","HOLE","DRILLING","THROUGH_HOLE","BLIND_HOLE"].includes(op.type))
    .filter((op) => {
      const points = operationFootprint(op);
      return points.length >= 3 && contourKey(points, op.diameter) === key;
    }).map((op) => op.id);
}

export function duplicateDxfSelectionIds(selections: DxfContourSelection[]): Set<string> {
  const duplicates = new Set<string>(), first = new Map<string,string>();
  for (const {candidate,role} of selections) {
    if (candidate.blocked || role === "OUTER_CUT") continue;
    const key = contourKey(candidate.points,candidate.circleDiameter);
    const same = first.get(key);
    if (same !== undefined) { duplicates.add(same); duplicates.add(candidate.id); }
    else first.set(key,candidate.id);
  }
  return duplicates;
}

export function transformDxfGroup(candidates: DxfContourCandidate[], offset: Point, angle: number): DxfContourCandidate[] {
  if (![offset.x,offset.y,angle].every(Number.isFinite)) throw new Error("Informe um deslocamento e um ângulo válidos.");
  if (!candidates.length) return [];
  const bounds = dxfContourBounds(candidates.flatMap((candidate) => candidate.points));
  if (!Object.values(bounds).every(Number.isFinite)) throw new Error("O grupo contém coordenadas inválidas.");
  const pivot = {x:(bounds.minX+bounds.maxX)/2,y:(bounds.minY+bounds.maxY)/2};
  const radians = angle * Math.PI / 180;
  const cos = Math.cos(radians), sin = Math.sin(radians);
  return candidates.map((candidate) => ({...candidate, points:candidate.points.map((p) => {
    const x=p.x-pivot.x, y=p.y-pivot.y;
    return {x:pivot.x+x*cos-y*sin+offset.x,y:pivot.y+x*sin+y*cos+offset.y};
  })}));
}

/** Gera o patch da peça (sem mutar a original). Lança erro em seleção inválida. */
export function applyDxfContours(piece: Piece, selections: DxfContourSelection[], sourceFile: string,
  idPrefix = `dxf_contour_${Date.now()}`): Pick<Piece, "operations" | "contour"> {
  const usable = selections.filter((s) => !s.candidate.blocked).map((s) => {
    const points = decodePoints(encodePoints(s.candidate.points));
    if (points.length !== s.candidate.points.length) throw new Error("O contorno não possui vértices válidos.");
    return {...s,candidate:{...s.candidate,points}};
  });
  for (const { candidate } of usable) {
    const issue = geometryIssue(candidate.points) ?? placementIssue(candidate.points, piece);
    if (issue) throw new Error(issue);
  }
  const outers = usable.filter((s) => s.role === "OUTER_CUT");
  if (outers.length > 1) throw new Error("Escolha apenas um contorno externo.");
  const outer = outers[0]?.candidate.points ?? null;
  const profile = outer ?? piece.contour;
  if (duplicateDxfSelectionIds(usable).size) throw new Error("Contornos duplicados na seleção. Desmarque uma ocorrência.");
  const replaced = new Set<string>();
  const ops: CNCOperation[] = usable.filter((s) => s.role !== "OUTER_CUT").map((s, k) => {
    const depthIssue = dxfDepthIssue(piece, s.depth);
    if (depthIssue) throw new Error(`${s.candidate.layer}: ${depthIssue}`);
    if (s.depth === null && s.candidate.depthSource === "ambiguous")
      throw new Error(`Informe a profundidade da camada ${s.candidate.layer}. O nome da camada é ambíguo.`);
    const existing = existingDxfContourIds(piece,s.candidate);
    if (existing.length && !s.replace) throw new Error(`O contorno da camada ${s.candidate.layer} já existe. Deselecione-o ou escolha Substituir.`);
    for (const id of existing) replaced.add(id);
    const b = dxfContourBounds(s.candidate.points);
    if (profile && profile.length >= 3 && !insideProfile(s.candidate.points, profile))
      throw new Error(`Recorte da camada ${s.candidate.layer} não está dentro do contorno externo da peça.`);
    const hole = s.role === "HOLE";
    if (hole && (s.candidate.circleDiameter === null || s.candidate.circleDiameter > 35 + 1e-6))
      throw new Error("Furação exige um círculo de até Ø35 mm.");
    return {
      id: existing[0] ?? `${idPrefix}_${k}`, pieceId: piece.id, type: hole ? "HOLE" : "INNER_CUT",
      x: hole ? (b.minX + b.maxX) / 2 : b.minX, y: hole ? (b.minY + b.maxY) / 2 : b.minY,
      width: hole ? null : b.maxX - b.minX, height: hole ? null : b.maxY - b.minY,
      diameter: s.candidate.circleDiameter, depth: s.depth, angle: null, face: "TOP", tool: null,
      metadata: { source: "dxf-contour", sourceFile, layer: s.candidate.layer,
        ...(hole ? {} : {points: encodePoints(s.candidate.points)}) },
    };
  });
  const remaining = piece.operations.filter((op) => !replaced.has(op.id));
  if (outer) {
    const outside = remaining.filter((op) => op.type !== "OUTER_CUT").filter((op) => {
      const points = operationFootprint(op);
      if (!points.length) return false;
      return !insideProfile(points, outer);
    });
    if (outside.length) throw new Error(`O novo contorno deixaria operações fora da peça: ${outside.map((op) => op.id).join(", ")}.`);
  }
  return {
    operations: [...remaining, ...ops],
    contour: outer ? outer.map((q) => ({ x: q.x, y: q.y })) : (piece.contour ?? null),
  };
}

function insideProfile(points: Point[], profile: Point[]): boolean {
  // Testa toda a área. Em peças côncavas, vértices internos podem ligar
  // através de um recuo que fica fora do painel.
  if (points.length === 1) return Clipper.Clipper.PointInPolygon(clipPath(points)[0]!, clipPath(profile)) !== 0;
  const clipper = new Clipper.Clipper();
  clipper.AddPath(clipPath(points), Clipper.PolyType.ptSubject, true);
  clipper.AddPath(clipPath(profile), Clipper.PolyType.ptClip, true);
  const outside: Clipper.Paths = [];
  return clipper.Execute(Clipper.ClipType.ctDifference, outside,
    Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero) && outside.length === 0;
}
