/**
 * Sobras de chapa: tamanho mínimo, compatibilidade e detecção de áreas livres
 * retangulares após o nesting. Coordenadas em mm, origem inferior-esquerda.
 */
import { gapForSheet } from "./import-sheet";
import { contourStripCover, outerContour } from "./nesting-shapes";
import { isRhexVBitBevel, VBIT_EDGE_CLEARANCE } from "./rhex-vbit-bevel";
import type { NestedSheet, Piece, ProjectSettings, SheetSpec } from "./types";

/** Área mínima padrão de sobra (mm²) = 500 × 500. */
export const DEFAULT_OFFCUT_MIN_AREA = 250_000;
/** Limites físicos de cada lado do retalho, em mm. */
export const OFFCUT_MIN_SIDE = 100;
export const OFFCUT_MAX_SIDE = 10_000;

interface OffcutSizeSettings {
  offcutMinArea?: number | undefined;
  offcutMinSide?: number | undefined;
}

export function offcutMinArea(spec?: OffcutSizeSettings): number {
  const v = spec?.offcutMinArea;
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : DEFAULT_OFFCUT_MIN_AREA;
}

export function offcutMinSide(spec?: OffcutSizeSettings): number {
  const v = spec?.offcutMinSide;
  return typeof v === "number" && Number.isFinite(v)
    ? Math.min(OFFCUT_MAX_SIDE, Math.max(OFFCUT_MIN_SIDE, v))
    : OFFCUT_MIN_SIDE;
}

export function offcutSizeRequirement(spec?: OffcutSizeSettings): string {
  return `Cada lado deve ter entre ${offcutMinSide(spec).toLocaleString("pt-BR")} e ${OFFCUT_MAX_SIDE.toLocaleString("pt-BR")} mm, com área mínima de ${offcutMinArea(spec).toLocaleString("pt-BR")} mm².`;
}

export interface Offcut {
  id: string;
  material: string;
  thickness: number;
  /** largura física no eixo X, mm */
  width: number;
  /** altura física no eixo Y, mm */
  height: number;
}

export interface DetectedOffcut {
  key: string;
  sheetIndex: number;
  material: string | null;
  thickness: number | null;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface R {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function offcutKey(material: string | null | undefined, thickness: number | null | undefined): string {
  return `${thickness === null || thickness === undefined ? "NA" : Number(thickness).toFixed(2)}|${(material ?? "").trim().toUpperCase()}`;
}

export function isOffcutSizeValid(width: number, height: number, spec?: OffcutSizeSettings): boolean {
  const minSide = offcutMinSide(spec);
  return width >= minSide && width <= OFFCUT_MAX_SIDE &&
    height >= minSide && height <= OFFCUT_MAX_SIDE && width * height >= offcutMinArea(spec);
}

const inter = (a: R, b: R) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
const cont = (a: R, b: R) => a.x <= b.x && a.y <= b.y && a.x + a.width >= b.x + b.width && a.y + a.height >= b.y + b.height;

/**
 * Subtrai um retângulo de todas as áreas livres máximas. A divisão nas
 * direções horizontal e vertical mantém apenas regiões geometricamente
 * livres; os retângulos resultantes podem se cruzar, mas os escolhidos não.
 */
function subtractRect(free: R[], used: R): R[] {
  const next: R[] = [];
  for (const f of free) {
    if (!inter(f, used)) {
      next.push(f);
      continue;
    }
    if (used.x > f.x) next.push({ x: f.x, y: f.y, width: used.x - f.x, height: f.height });
    const rx = used.x + used.width;
    if (rx < f.x + f.width) next.push({ x: rx, y: f.y, width: f.x + f.width - rx, height: f.height });
    if (used.y > f.y) next.push({ x: f.x, y: f.y, width: f.width, height: used.y - f.y });
    const ty = used.y + used.height;
    if (ty < f.y + f.height) next.push({ x: f.x, y: ty, width: f.width, height: f.y + f.height - ty });
  }
  const valid = next.filter((r) => r.width > 1e-6 && r.height > 1e-6);
  return valid.filter((r, i) => !valid.some((o, j) => j !== i && cont(o, r) && !(j > i && cont(r, o))));
}

/**
 * Retângulos livres máximos da chapa. Cada peça reserva 2× GAP em volta: o GAP
 * normal entre cortes mais um GAP padrão de segurança para o corte da sobra,
 * para que a fresa da sobra nunca encoste no corte das peças vizinhas.
 */
export interface OffcutGeometry {
  pieces: ReadonlyMap<string, Piece>;
  settings: ProjectSettings;
}

function freeRects(sheet: NestedSheet, spec: SheetSpec, geometry?: OffcutGeometry): R[] {
  let free: R[] = [{ x: 0, y: 0, width: sheet.width, height: sheet.height }];
  const g = 2 * gapForSheet(spec, sheet.thickness);
  // A fresa de cada um dos dois cortes externos alcança até um diâmetro
  // além do perfil nominal. O intervalo protege os dois percursos.
  const diameter = geometry ? Math.max(0, ...[geometry.settings.defaultToolDiameter,
    ...(geometry.settings.cnc?.tools ?? []).map((tool) => tool.diameter)].filter(Number.isFinite)) : 0;
  for (const p of sheet.items) {
    const piece = geometry?.pieces.get(p.pieceId);
    // Outros percursos podem avançar sobre um recorte aberto. Só libere esse
    // espaço quando o corte do perímetro é a única usinagem da peça.
    const strips = piece?.contour?.length && !piece.operations.length
      ? contourStripCover(outerContour(piece, p)) : null;
    const vBit = piece?.operations.some((op) => isRhexVBitBevel(op) && (op.depth ?? 0) > 0);
    const clearance = vBit ? Math.max(g, VBIT_EDGE_CLEARANCE + diameter)
      : strips?.length ? Math.max(g, 2 * diameter) + 0.001 : g;
    for (const r of strips?.length ? strips : [p]) {
      free = subtractRect(free, {
        x: r.x - clearance, y: r.y - clearance,
        width: r.width + 2 * clearance, height: r.height + 2 * clearance,
      });
    }
  }
  return free;
}

/**
 * Prioridade de recuperação de material:
 * 1. A MAIOR sobra retangular livre possível permanece inteira.
 * 2. Somente depois, aproveitar sobras menores que não reduzam essa primeira.
 *
 * Antes, um plano com várias sobras menores podia vencer pela soma das áreas,
 * dividindo ao meio uma região que deveria permanecer em uma única sobra
 * (ex.: faixa inferior inteira + metade superior à esquerda).
 *
 * Ambas as estratégias secundárias são obrigadas a preservar o retângulo
 * máximo. Comparar a área total só DEPOIS de fixar a sobra principal impede
 * que o algoritmo troque a maior sobra por várias menores.
 */
function chooseOffcutRects(free: R[], spec: OffcutSizeSettings): R[] {
  const area = (r: R) => r.width * r.height;
  const candidates = (rects: R[]) => rects
    .map((r) => ({ ...r, width: Math.floor(r.width), height: Math.floor(r.height) }))
    .filter((r) => isOffcutSizeValid(r.width, r.height, spec))
    .sort((a, b) => area(b) - area(a) || b.width - a.width || a.y - b.y || a.x - b.x);

  const original = candidates(free);
  const largest = original[0];
  if (!largest) return [];

  // Alternativa conservadora: retângulos maximais já encontrados,
  // sempre começando pela maior sobra da chapa.
  const baseline: R[] = [largest];
  for (const candidate of original.slice(1)) {
    if (!baseline.some((chosen) => inter(chosen, candidate))) baseline.push(candidate);
  }

  // Acima de 80 regiões livres, usar o plano conservador para evitar
  // custo elevado em chapas densas (mantendo sempre a maior sobra).
  if (free.length > 80) return baseline;

  // Alternativa com aproveitamento residual: congelar a MAIOR sobra e
  // subdividir apenas o espaço que efetivamente sobrou depois dela.
  const recovered: R[] = [largest];
  let remaining = subtractRect(free, largest);
  while (recovered.length < 20) {
    const next = candidates(remaining)[0];
    if (!next) break;
    recovered.push(next);
    remaining = subtractRect(remaining, next);
  }

  const baseArea = baseline.reduce((sum, r) => sum + area(r), 0);
  const recoveredArea = recovered.reduce((sum, r) => sum + area(r), 0);
  return recoveredArea > baseArea + 1e-6 ? recovered : baseline;
}

/**
 * Sobras aproveitáveis por chapa, sem sobreposição entre si e com 2× GAP
 * reservado ao redor das peças. Retângulos arredondados para baixo em mm.
 */
export function detectOffcuts(sheets: NestedSheet[], spec: SheetSpec, geometry?: OffcutGeometry): DetectedOffcut[] {
  const out: DetectedOffcut[] = [];
  for (const sheet of sheets) {
    const chosen = chooseOffcutRects(freeRects(sheet, spec, geometry), spec);
    for (const c of chosen) {
      out.push({
        key: `${sheet.index}:${c.x}:${c.y}`,
        sheetIndex: sheet.index,
        material: sheet.material,
        thickness: sheet.thickness,
        x: c.x,
        y: c.y,
        width: c.width,
        height: c.height,
      });
    }
  }
  return out;
}
