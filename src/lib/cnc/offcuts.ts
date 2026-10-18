/**
 * Sobras de chapa: tamanho mínimo, compatibilidade e detecção de áreas livres
 * retangulares após o nesting. Coordenadas em mm, origem inferior-esquerda.
 */
import type { NestedSheet, SheetSpec } from "./types";

/** Menor sobra que vale guardar (X × Y, mm). */
export const OFFCUT_MIN = 500;
/** Área mínima padrão de sobra (mm²) = 500 × 500. */
export const DEFAULT_OFFCUT_MIN_AREA = 250_000;
/** Menor lado aceito, evita filetes compridos sem uso (mm). */
export const OFFCUT_MIN_SIDE = 100;

export function offcutMinArea(spec?: { offcutMinArea?: number } | null): number {
  const v = spec?.offcutMinArea;
  return typeof v === "number" && v > 0 ? v : DEFAULT_OFFCUT_MIN_AREA;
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

export function isOffcutSizeValid(width: number, height: number, minArea: number = DEFAULT_OFFCUT_MIN_AREA): boolean {
  return width >= OFFCUT_MIN_SIDE && height >= OFFCUT_MIN_SIDE && width * height >= minArea;
}

const inter = (a: R, b: R) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
const cont = (a: R, b: R) => a.x <= b.x && a.y <= b.y && a.x + a.width >= b.x + b.width && a.y + a.height >= b.y + b.height;

/**
 * Retângulos livres máximos da chapa. Cada peça reserva 2× GAP em volta: o GAP
 * normal entre cortes mais um GAP padrão de segurança para o corte da sobra,
 * para que a fresa da sobra nunca encoste no corte das peças vizinhas.
 */
function freeRects(sheet: NestedSheet, obstacles: R[]): R[] {
  let free: R[] = [{ x: 0, y: 0, width: sheet.width, height: sheet.height }];
  for (const used of obstacles) {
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
    free = valid.filter((r, i) => !valid.some((o, j) => j !== i && cont(o, r) && !(j > i && cont(r, o))));
  }
  return free;
}

const MAX_OFFCUTS_PER_SHEET = 20;

/** Pontuação: área, penalizando faixas finas (menor lado / maior lado). */
const score = (r: R) => r.width * r.height * (0.5 + 0.5 * Math.min(r.width, r.height) / Math.max(r.width, r.height));

/**
 * Sobras aproveitáveis de cada chapa, várias por chapa e sem sobreposição.
 * Laço guloso: escolhe a melhor área livre, reserva-a (com GAP para o corte) e
 * procura de novo no espaço restante. Dimensões arredondadas para baixo em mm.
 */
export function detectOffcuts(sheets: NestedSheet[], spec: SheetSpec): DetectedOffcut[] {
  const out: DetectedOffcut[] = [];
  const minArea = offcutMinArea(spec);
  for (const sheet of sheets) {
    const g = 2 * spec.gap;
    const obstacles: R[] = sheet.items.map((p) => ({ x: p.x - g, y: p.y - g, width: p.width + 2 * g, height: p.height + 2 * g }));
    for (let n = 0; n < MAX_OFFCUTS_PER_SHEET; n++) {
      const best = freeRects(sheet, obstacles)
        .map((r) => ({ ...r, width: Math.floor(r.width), height: Math.floor(r.height) }))
        .filter((r) => isOffcutSizeValid(r.width, r.height, minArea))
        .sort((a, b) => score(b) - score(a))[0];
      if (!best) break;
      obstacles.push({ x: best.x - spec.gap, y: best.y - spec.gap, width: best.width + 2 * spec.gap, height: best.height + 2 * spec.gap });
      out.push({
        key: `${sheet.index}:${best.x}:${best.y}`,
        sheetIndex: sheet.index,
        material: sheet.material,
        thickness: sheet.thickness,
        x: best.x,
        y: best.y,
        width: best.width,
        height: best.height,
      });
    }
  }
  return out;
}
