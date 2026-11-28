/**
 * Corte por linha única (Common Line Cutting): peças retangulares grandes
 * (área ≥ commonLineMinArea) que compartilham uma aresta inteira ficam
 * separadas exatamente pelo diâmetro da fresa de corte; a divisória é usinada
 * uma vez só (antes dos contornos) e cada peça fecha os demais lados.
 */
import type { NestedSheet, Piece, PlacedPiece, ProjectSettings } from "./types";
import type { CncSettings } from "./cnc/types";

export const DEFAULT_COMMON_LINE_MIN_AREA = 350_000;
const TOL = 0.05;

export interface CommonLine {
  a: string; // instanceId (esquerda / baixo)
  b: string; // instanceId (direita / cima)
  axis: "X" | "Y"; // X = divisória vertical (peças lado a lado em X)
  /** coordenada da linha central (x para eixo X, y para eixo Y) */
  at: number;
  from: number;
  to: number;
}

/** Diâmetro da fresa que cortará o contorno desta chapa; null = desconhecido. */
export function commonLineToolDiameter(cnc: CncSettings | undefined, thickness: number | null | undefined): number | null {
  if (!cnc) return null;
  const thick = cnc.thickCutTool != null && (thickness ?? 0) >= (cnc.thickCutMinThickness ?? 25) - 1e-6 ? cnc.thickCutTool : null;
  const n = thick ?? cnc.toolByLayer?.["01_CORTE"] ?? cnc.toolFor?.OUTER_CUT ?? null;
  const t = cnc.tools?.find((x) => x.number === n);
  return t && t.diameter > 0 ? t.diameter : null;
}

export function isCommonLineEligible(item: PlacedPiece, piece: Piece | undefined, cnc: CncSettings | undefined): boolean {
  if (!cnc?.commonLineEnabled || !piece) return false;
  // A compactação por linha comum não pode alterar a sequência de um grupo de veio.
  if (piece.grainGroup) return false;
  if ((piece.contour?.length ?? 0) >= 3) return false;
  return item.width * item.height >= (cnc.commonLineMinArea ?? DEFAULT_COMMON_LINE_MIN_AREA) - 1e-6;
}

/** Pares com aresta inteira idêntica e alinhada, a `spacing` mm (±tol). */
export function findCommonLines(
  items: PlacedPiece[],
  byId: Map<string, Piece>,
  cnc: CncSettings | undefined,
  spacing: number,
  tol = TOL,
): CommonLine[] {
  const el = items.filter((i) => isCommonLineEligible(i, byId.get(i.pieceId), cnc));
  const out: CommonLine[] = [];
  const used = new Set<string>(); // cada aresta só em uma linha
  for (const a of el) {
    for (const b of el) {
      if (a === b) continue;
      if (Math.abs(a.y - b.y) <= tol && Math.abs(a.height - b.height) <= tol && Math.abs(b.x - (a.x + a.width) - spacing) <= tol) {
        const ka = `${a.instanceId}:R`, kb = `${b.instanceId}:L`;
        if (used.has(ka) || used.has(kb)) continue;
        used.add(ka); used.add(kb);
        out.push({ a: a.instanceId, b: b.instanceId, axis: "X", at: a.x + a.width + spacing / 2, from: a.y, to: a.y + a.height });
      } else if (Math.abs(a.x - b.x) <= tol && Math.abs(a.width - b.width) <= tol && Math.abs(b.y - (a.y + a.height) - spacing) <= tol) {
        const ka = `${a.instanceId}:T`, kb = `${b.instanceId}:B`;
        if (used.has(ka) || used.has(kb)) continue;
        used.add(ka); used.add(kb);
        out.push({ a: a.instanceId, b: b.instanceId, axis: "Y", at: a.y + a.height + spacing / 2, from: a.x, to: a.x + a.width });
      }
    }
  }
  return out;
}

function overlapsWithGap(r: PlacedPiece, o: PlacedPiece, gap: number) {
  return r.x < o.x + o.width + gap - 1e-6 && o.x < r.x + r.width + gap - 1e-6 &&
    r.y < o.y + o.height + gap - 1e-6 && o.y < r.y + r.height + gap - 1e-6;
}

/**
 * Aproxima pares elegíveis separados pelo GAP até o diâmetro da fresa.
 * Só move se a nova posição respeita o GAP com todas as outras peças.
 */
export function compactCommonLines(
  sheet: NestedSheet,
  byId: Map<string, Piece>,
  settings: ProjectSettings,
  sizeBlockByInstance?: ReadonlyMap<string, string>,
): NestedSheet {
  const cnc = settings.cnc;
  if (!cnc?.commonLineEnabled) return sheet;
  const d = commonLineToolDiameter(cnc, sheet.thickness);
  const gap = settings.sheet.gap;
  if (d === null || !(d < gap)) return sheet;
  const origin = cnc.sheetOrigin ?? "bl";
  const items = sheet.items.map((i) => ({ ...i }));
  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    for (const pair of findCommonLines(items, byId, cnc, gap, 0.5)) {
      const a = items.find((i) => i.instanceId === pair.a)!;
      const b = items.find((i) => i.instanceId === pair.b)!;
      const axis = pair.axis === "X" ? "x" : "y";
      const extent = pair.axis === "X" ? "width" : "height";
      const towardHigh = pair.axis === "X" ? origin === "br" || origin === "tr" : origin === "tl" || origin === "tr";
      const moving = towardHigh ? a : b;
      if (sizeBlockByInstance?.has(moving.instanceId)) continue;
      const target = towardHigh ? b[axis] - a[extent] - d : a[axis] + a[extent] + d;
      if (towardHigh ? target <= moving[axis] + 1e-6 : target >= moving[axis] - 1e-6) continue;
      const cand = { ...moving, [axis]: target };
      // Após mover, toda vizinha deve respeitar o GAP ou formar uma linha
      // única válida (alinhada, a 1 diâmetro) — nunca quebrar uma já formada.
      const trial = items.map((o) => (o === moving ? cand : o));
      const lines = new Set(findCommonLines(trial, byId, cnc, d).map((c) => [c.a, c.b].sort().join("|")));
      const clash = trial.some((o) => o !== cand && overlapsWithGap(cand, o, gap - 1e-3) &&
        !lines.has([o.instanceId, cand.instanceId].sort().join("|")));
      if (clash) continue;
      Object.assign(moving, { x: cand.x, y: cand.y });
      moved = true;
    }
    if (!moved) break;
  }
  return { ...sheet, items };
}

/** Pares de linha única válidos nesta chapa (espaçamento = diâmetro da fresa). */
export function sheetCommonLines(sheet: NestedSheet, byId: Map<string, Piece>, cnc: CncSettings | undefined): CommonLine[] {
  if (!cnc?.commonLineEnabled) return [];
  const d = commonLineToolDiameter(cnc, sheet.thickness);
  return d === null ? [] : findCommonLines(sheet.items, byId, cnc, d);
}
