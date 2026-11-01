/**
 * Limite inferior físico de chapas por área. É uma condição NECESSÁRIA,
 * não uma promessa de encaixe: não considera GAP, veio nem fragmentação.
 * Nunca modifica o plano de corte ou a geometria.
 */
import { actualArea, throughCutouts } from "./nesting-shapes";
import type { Piece, ProjectSettings } from "./types";

export interface NestingAreaBound {
  material: string;
  thickness: number | null;
  pieceCount: number;
  /** Área mínima de material das peças, em mm², sem contar vazios passantes. */
  requiredAreaMm2: number;
  /** Área disponível numa chapa inteira, descontando somente as margens. */
  usableSheetAreaMm2: number;
  /** null se alguma dimensão for desconhecida ou a chapa for inválida. */
  minimumFullSheets: number | null;
  /** Informe explicitamente quando a estimativa não puder ser concluída. */
  incomplete: boolean;
}

const polygonArea = (points: Array<{ x: number; y: number }>): number => {
  let twice = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!, b = points[(i + 1) % points.length]!;
    twice += a.x * b.y - a.y * b.x;
  }
  return Math.abs(twice) / 2;
};

/**
 * Agrupa do mesmo modo que o motor: material normalizado e espessura efetiva.
 * Um vazio passante válido é subtraído para que o limite jamais descarte um
 * encaixe que poderia ocupar o interior da peça. Vazios sobrepostos podem
 * subestimar a área, o que é conservador para um limite inferior.
 */
export function calculateNestingAreaBounds(pieces: Piece[], settings: ProjectSettings): NestingAreaBound[] {
  const sh = settings.sheet;
  const usableSheetAreaMm2 = Math.max(0, sh.width - 2 * sh.margin) *
    Math.max(0, sh.height - 2 * sh.margin);
  const groups = new Map<string, NestingAreaBound>();
  for (const piece of pieces) {
    const material = (piece.material || sh.material || "NÃO INFORMADO").trim() || "NÃO INFORMADO";
    const thickness = piece.thickness ?? sh.thickness;
    const key = `${thickness === null ? "NA" : thickness.toFixed(2)}|${material.toUpperCase()}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        material, thickness, pieceCount: 0, requiredAreaMm2: 0,
        usableSheetAreaMm2, minimumFullSheets: null, incomplete: false,
      };
      groups.set(key, group);
    }
    if (!Number.isFinite(piece.quantity)) { group.incomplete = true; continue; }
    const quantity = Math.max(1, Math.floor(piece.quantity));
    group.pieceCount += quantity;
    if (piece.width === null || piece.height === null ||
        !Number.isFinite(piece.width) || !Number.isFinite(piece.height) ||
        piece.width <= 0 || piece.height <= 0) {
      group.incomplete = true;
      continue;
    }
    // Se existir vazio efetivamente passante, o cálculo de área
    // deve permitir que outra peça seja posicionada nele.
    const voidArea = throughCutouts(piece, settings)
      .reduce((sum, points) => sum + polygonArea(points), 0);
    const netArea = Math.max(0, actualArea(piece) - voidArea);
    group.requiredAreaMm2 += netArea * quantity;
  }
  for (const group of groups.values()) {
    if (group.incomplete || !Number.isFinite(usableSheetAreaMm2) || usableSheetAreaMm2 <= 0) {
      group.incomplete = true;
      continue;
    }
    // Subtrair tolerância submilimétrica evita erro de arredondamento no inteiro.
    group.minimumFullSheets = Math.ceil(
      Math.max(0, group.requiredAreaMm2 - 1e-6) / usableSheetAreaMm2,
    );
  }
  return [...groups.values()];
}
