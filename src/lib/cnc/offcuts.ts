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
function freeRects(sheet: NestedSheet, spec: SheetSpec): R[] {
  let free: R[] = [{ x: 0, y: 0, width: sheet.width, height: sheet.height }];
  const g = 2 * spec.gap;
  for (const p of sheet.items) {
    const used: R = { x: p.x - g, y: p.y - g, width: p.width + 2 * g, height: p.height + 2 * g };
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

/**
 * Prioridade de fabricação: preservar a MAIOR sobra retangular INTEIRA.
 *
 * freeRects já retorna retângulos máximos livres, considerando peças e 2 × GAP.
 * Dividi-los em metades ou em regiões residuais cria cortes desnecessários e
 * fragmenta o estoque. Mantemos o maior retângulo e só aceitamos outro
 * retângulo máximo originalmente livre quando não sobrepõe os já escolhidos.
 * O desempate é determinístico, evitando oscilações visuais entre execuções.
 */
function chooseOffcutRects(free: R[], minArea: number): R[] {
  const candidates = free
    .map((r) => ({ ...r, width: Math.floor(r.width), height: Math.floor(r.height) }))
    .filter((r) => isOffcutSizeValid(r.width, r.height, minArea))
    .sort((a, b) =>
      b.width * b.height - a.width * a.height ||
      Math.max(b.width, b.height) - Math.max(a.width, a.height) ||
      a.y - b.y || a.x - b.x,
    );
  const chosen: R[] = [];
  for (const candidate of candidates) {
    if (chosen.some((r) => inter(r, candidate))) continue;
    chosen.push(candidate);
  }
  return chosen;
}

/** Sobras válidas e disjuntas por chapa, com seleção combinatória limitada. */
export function detectOffcuts(sheets: NestedSheet[], spec: SheetSpec): DetectedOffcut[] {
  const out: DetectedOffcut[] = [];
  for (const sheet of sheets) {
    const chosen = chooseOffcutRects(freeRects(sheet, spec), offcutMinArea(spec));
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
