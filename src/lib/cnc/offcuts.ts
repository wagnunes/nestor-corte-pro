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
 * Escolhe uma composição de sobras disjuntas. Em vez de descartar retângulos
 * máximos que se sobrepõem, divide o espaço remanescente após cada escolha.
 * Testa sementes alternativas (inclusive cortes horizontais/verticais) e
 * mantém a composição com maior área total válida.
 * Não altera peças, layout do nesting ou percursos CNC.
 */
function chooseOffcutRects(free: R[], minArea: number): R[] {
  const valid = (r: R) => isOffcutSizeValid(Math.floor(r.width), Math.floor(r.height), minArea);
  const area = (r: R) => Math.floor(r.width) * Math.floor(r.height);
  const rectId = (r: R) => `${r.x}|${r.y}|${r.width}|${r.height}`;
  const prune = (rects: R[]): R[] => {
    const unique = [...new Map(rects.filter(valid).map((r) => [rectId(r), r])).values()];
    return unique.filter((r, i) => !unique.some((o, j) => i !== j && cont(o, r) && (area(o) > area(r) || (area(o) === area(r) && j < i))));
  };
  const subtract = (r: R, used: R): R[] => {
    if (!inter(r, used)) return [r];
    const result: R[] = [];
    // Retângulos residuais maximais, que podem se sobrepor entre si;
    // a próxima iteração resolverá isso ao escolher outra sobra.
    if (used.x > r.x) result.push({ x: r.x, y: r.y, width: used.x - r.x, height: r.height });
    const right = used.x + used.width;
    if (right < r.x + r.width) result.push({ x: right, y: r.y, width: r.x + r.width - right, height: r.height });
    if (used.y > r.y) result.push({ x: r.x, y: r.y, width: r.width, height: used.y - r.y });
    const top = used.y + used.height;
    if (top < r.y + r.height) result.push({ x: r.x, y: top, width: r.width, height: r.y + r.height - top });
    return result;
  };
  const ordered = prune(free).sort((a, b) => area(b) - area(a));
  if (!ordered.length) return [];
  const seeds: R[] = [...ordered];
  // Bisseções tornam possível selecionar duas sobras onde uma região livre
  // ampla era escolhida integralmente pela estratégia anterior.
  for (const r of ordered.slice(0, 16)) {
    for (const horizontal of [true, false]) {
      const half = (horizontal ? r.height : r.width) / 2;
      const candidate: R = horizontal
        ? { ...r, height: half }
        : { ...r, width: half };
      if (valid(candidate)) seeds.push(candidate);
    }
  }
  let best: R[] = [];
  let bestArea = -1;
  for (const seed of seeds.slice(0, 64)) {
    let available = prune(ordered.flatMap((r) => subtract(r, seed)));
    const chosen = [seed];
    for (let step = 0; available.length && step < 100; step++) {
      available.sort((a, b) => area(b) - area(a));
      const next = available[0]!;
      chosen.push(next);
      available = prune(available.flatMap((r) => subtract(r, next)));
    }
    const total = chosen.reduce((sum, r) => sum + area(r), 0);
    if (total > bestArea || (total === bestArea && chosen.length > best.length)) {
      best = chosen;
      bestArea = total;
    }
  }
  // Dimensões inteiras sem ampliar limites: evita sobreposição após arredondar.
  return best.map((r) => ({ ...r, width: Math.floor(r.width), height: Math.floor(r.height) }));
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
