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
function freeRects(sheet: NestedSheet, spec: SheetSpec): R[] {
  let free: R[] = [{ x: 0, y: 0, width: sheet.width, height: sheet.height }];
  const g = 2 * spec.gap;
  for (const p of sheet.items) {
    const used: R = { x: p.x - g, y: p.y - g, width: p.width + 2 * g, height: p.height + 2 * g };
    free = subtractRect(free, used);
  }
  return free;
}

/**
 * Planos concorrentes de recuperação: o algoritmo anterior escolhia só o maior
 * retângulo disponível e descartava todas as alternativas que o cruzavam.
 * Avaliamos também sementes alternativas e dividimos o espaço residual após
 * cada escolha. A seleção só substitui o plano anterior se recuperar MAIS área.
 * Isso protege projetos existentes de regressões e mantém o custo limitado.
 */
function chooseOffcutRects(free: R[], minArea: number): R[] {
  const area = (r: R) => r.width * r.height;
  const candidates = (rects: R[]) => rects
    .map((r) => ({ ...r, width: Math.floor(r.width), height: Math.floor(r.height) }))
    .filter((r) => isOffcutSizeValid(r.width, r.height, minArea))
    .sort((a, b) => area(b) - area(a) || b.width - a.width || a.y - b.y || a.x - b.x);

  const original = candidates(free);
  // Referência: comportamento da versão anterior, preservado como fallback.
  const baseline: R[] = [];
  for (const candidate of [...original].sort((a, b) => area(b) - area(a))) {
    if (!baseline.some((chosen) => inter(chosen, candidate))) baseline.push(candidate);
  }

  let best = baseline;
  let bestArea = baseline.reduce((sum, r) => sum + area(r), 0);
  // Limites determinísticos evitam travar a interface em chapas muito densas.
  if (free.length > 80) return best;
  for (const seed of original.slice(0, 12)) {
    const chosen: R[] = [seed];
    let remaining = subtractRect(free, seed);
    while (chosen.length < 20) {
      const next = candidates(remaining)[0];
      if (!next) break;
      chosen.push(next);
      remaining = subtractRect(remaining, next);
    }
    const recovered = chosen.reduce((sum, r) => sum + area(r), 0);
    if (recovered > bestArea + 1e-6) {
      best = chosen;
      bestArea = recovered;
    }
  }
  return best;
}

/**
 * Sobras aproveitáveis por chapa, sem sobreposição entre si e com 2× GAP
 * reservado ao redor das peças. Retângulos arredondados para baixo em mm.
 */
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
