/**
 * Compactação pós-nesting para o ponto zero físico (bl/br/tl/tr).
 * Somente translação XY: nunca gira peças, modifica geometria local, IDs ou exportadores.
 * Todos os candidatos passam pela margem, GAP, verificação real de contorno e
 * proteção de peças pequenas; nenhuma translação pode atravessar outra peça.
 */
import { checkCollision, type Rect } from "./geometry";
import { gapForSheet } from "./import-sheet";
import { shapesClear, shapeWithinSheet } from "./nesting-shapes";
import type { NestedSheet, Piece, PlacedPiece, ProjectSettings } from "./types";

type Axis = "x" | "y";
const EPS = 0.001;
const mm = (v: number) => Math.round(v * 1000) / 1000;
const clr = (item: PlacedPiece, sheet: NestedSheet, margin: number) => [
  item.x - margin, sheet.width - margin - item.x - item.width,
  item.y - margin, sheet.height - margin - item.y - item.height,
];

/** Retorna a chapa original caso não seja possível compactar com segurança.
 * Útil tanto no motor automático quanto para um eventual comando manual. */
export function squeezeSheetTowardsOrigin(
  sheet: NestedSheet, byId: ReadonlyMap<string, Piece>, settings: ProjectSettings,
  isSmall: (width: number, height: number) => boolean,
): NestedSheet {
  const n = sheet.items.length, margin = settings.sheet.margin;
  if (n < 2 || n > 110 || !Number.isFinite(margin) || margin < 0) return sheet;
  const gap = gapForSheet(settings.sheet, sheet.thickness);
  if (!Number.isFinite(gap) || gap < 0) return sheet;
  const origin = settings.cnc?.sheetOrigin ?? "bl";
  const right = origin === "br" || origin === "tr";
  const top = origin === "tl" || origin === "tr";
  const items: PlacedPiece[] = sheet.items.map(item => ({ ...item }));
  if (items.some(item => {
    const piece = byId.get(item.pieceId);
    return !piece || !shapeWithinSheet(item, piece, sheet.width, sheet.height, margin);
  })) return sheet;

  // Grupos de continuidade do veio permanecem rígidos. A opção "Agrupar
  // peças iguais" conserva blocos já vizinhos (incluindo peças de IDs distintos).
  const groupMaterial = (settings.groupSameSizeMaterials ?? []).some(name =>
    name.trim().toUpperCase() === (sheet.material ?? "").trim().toUpperCase());
  const parent = Array.from({ length: n }, (_, i) => i);
  const root = (i: number): number => {
    while (parent[i] !== i) i = parent[i]!;
    return i;
  };
  const union = (i: number, j: number) => { parent[root(j)] = root(i); };
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const a = items[i]!, b = items[j]!;
    const pa = byId.get(a.pieceId)!, pb = byId.get(b.pieceId)!;
    const grain = Boolean(pa.grainGroup?.id && pa.grainGroup.id === pb.grainGroup?.id);
    const equal = groupMaterial && a.rotation === b.rotation &&
      Math.abs(a.width - b.width) < 0.01 && Math.abs(a.height - b.height) < 0.01 &&
      ((Math.abs(a.y - b.y) < 0.01 &&
        (Math.abs(a.x + a.width + gap - b.x) < 0.05 ||
         Math.abs(b.x + b.width + gap - a.x) < 0.05)) ||
       (Math.abs(a.x - b.x) < 0.01 &&
        (Math.abs(a.y + a.height + gap - b.y) < 0.05 ||
         Math.abs(b.y + b.height + gap - a.y) < 0.05)));
    if (grain || equal) union(i, j);
  }
  const bundles = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const k = root(i), indices = bundles.get(k) ?? [];
    indices.push(i); bundles.set(k, indices);
  }

  // Reserva adicional de 20 mm (ou 2 GAP) para pequenas peças que já tinham
  // essa folga. As que estavam perto da borda NUNCA podem piorar sua folga.
  const thresholds = new Map<string, number[]>();
  const protection = Math.max(20, 2 * gap);
  for (const item of items) if (isSmall(item.width, item.height))
    thresholds.set(item.instanceId, clr(item, sheet, margin).map(v => Math.min(v, protection)));

  const move = (indices: number[], axis: Axis, direction: -1 | 1): boolean => {
    const selected = new Set(indices);
    const possible: number[] = [];
    for (const index of indices) {
      const p = items[index]!;
      const size = axis === "x" ? p.width : p.height;
      const extent = axis === "x" ? sheet.width : sheet.height;
      possible.push(direction < 0 ? margin - p[axis] : extent - margin - p[axis] - size);
      for (let j = 0; j < n; j++) {
        if (selected.has(j)) continue;
        const other = items[j]!, span = axis === "x" ? other.width : other.height;
        possible.push(direction < 0
          ? other[axis] + span + gap - p[axis] : other[axis] - gap - p[axis] - size);
      }
    }
    const steps = [...new Set(possible.map(mm))]
      .filter(d => d * direction > EPS)
      .sort((a, b) => (b - a) * direction)
      .slice(0, 110);
    for (const step of steps) {
      const candidates = indices.map(index => ({
        ...items[index]!, [axis]: mm(items[index]![axis] + step),
      }));
      if (candidates.some(item => {
        const piece = byId.get(item.pieceId)!;
        if (!shapeWithinSheet(item, piece, sheet.width, sheet.height, margin)) return true;
        const limits = thresholds.get(item.instanceId);
        return limits?.some((minClear, k) => clr(item, sheet, margin)[k]! < minClear - EPS) ?? false;
      })) continue;
      const unsafe = candidates.some((candidate, j) => {
        const current = items[indices[j]!]!;
        const path: Rect = {
          x: Math.min(current.x, candidate.x), y: Math.min(current.y, candidate.y),
          width: Math.max(current.x + current.width, candidate.x + candidate.width) -
            Math.min(current.x, candidate.x),
          height: Math.max(current.y + current.height, candidate.y + candidate.height) -
            Math.min(current.y, candidate.y),
        };
        return items.some((other, k) => !selected.has(k) && (
          // Não atravessa peças no caminho: preserva a ordem física.
          checkCollision(path, other, Math.max(0, gap - EPS)) ||
          !shapesClear(candidate, byId.get(candidate.pieceId)!, other, byId.get(other.pieceId)!,
            settings, Math.max(0, gap - EPS))
        ));
      });
      if (unsafe) continue;
      for (let k = 0; k < indices.length; k++) items[indices[k]!] = candidates[k]!;
      return true;
    }
    return false;
  };

  let moved = false;
  for (let pass = 0; pass < 4; pass++) {
    let improved = false;
    for (const axis of (pass % 2 ? ["y", "x"] : ["x", "y"]) as Axis[]) {
      const dir: -1 | 1 = axis === "x" ? (right ? 1 : -1) : (top ? 1 : -1);
      const distance = (indices: number[]) => Math.min(...indices.map(i => {
        const p = items[i]!;
        return dir < 0 ? p[axis] : (axis === "x"
          ? sheet.width - p.x - p.width : sheet.height - p.y - p.height);
      }));
      const sorted = [...bundles.values()].sort((a, b) =>
        distance(a) - distance(b) ||
        items[a[0]!]!.instanceId.localeCompare(items[b[0]!]!.instanceId));
      for (const indices of sorted) if (move(indices, axis, dir)) improved = true;
    }
    if (!improved) break;
    moved = true;
  }
  return moved ? { ...sheet, items } : sheet;
}
