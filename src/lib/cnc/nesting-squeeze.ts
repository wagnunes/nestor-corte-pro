import { checkCollision, EPS, type Rect } from "./geometry";
import { gapForSheet } from "./import-sheet";
import { contourStripCover, outerContour, shapesClear, shapeWithinSheet } from "./nesting-shapes";
import type { NestedSheet, Piece, PlacedPiece, ProjectSettings } from "./types";

export function smallPieceEdgeSetback(gap: number): number {
  return Math.max(20, gap * 2);
}

type Axis = "x" | "y";
type Member = { item: PlacedPiece; piece: Piece; strips: Rect[] };

/** Mantém as posições relativas de grupos de veio e de tamanho. */
function movementGroups(
  members: Member[], sheet: NestedSheet, settings: ProjectSettings, gap: number,
  sizeBlockByInstance?: ReadonlyMap<string, string>,
): Member[][] {
  const inferSizeBlocks = !sizeBlockByInstance && (settings.groupSameSizeMaterials ?? []).some((name) =>
    name.trim().toUpperCase() === (sheet.material ?? "").trim().toUpperCase());
  const groups = new Map<string, Member[]>();
  for (const member of members) {
    const { item, piece } = member;
    const block = sizeBlockByInstance?.get(item.instanceId);
    const key = piece.grainGroup ? `grain:${piece.grainGroup.id}` : block ? `size:${block}` : `item:${item.instanceId}`;
    const group = groups.get(key);
    if (group) group.push(member); else groups.set(key, [member]);
  }
  const units = [...groups.values()];
  if (!inferSizeBlocks) return units;

  // Sem os blocos do empacotador (p. ex. sobras de estoque), conserva
  // as fileiras de peças iguais que já estão alinhadas com o GAP.
  const adjacent = (a: PlacedPiece, b: PlacedPiece, axis: Axis) => {
    const extent = axis === "x" ? "width" : "height";
    const cross = axis === "x" ? "y" : "x";
    return Math.abs(a[cross] - b[cross]) < 0.01 &&
      Math.abs(Math.max(a[axis] - (b[axis] + b[extent]), b[axis] - (a[axis] + a[extent])) - gap) < 0.05;
  };
  const parent = units.map((_, index) => index);
  const root = (index: number): number => {
    while (parent[index] !== index) index = parent[index]!;
    return index;
  };
  for (let i = 0; i < units.length; i++) {
    for (let j = i + 1; j < units.length; j++) {
      const join = units[i]!.some(({ item: a }) => units[j]!.some(({ item: b }) =>
        a.rotation === b.rotation && Math.abs(a.width - b.width) < 0.01 && Math.abs(a.height - b.height) < 0.01 &&
        (adjacent(a, b, "x") || adjacent(a, b, "y"))));
      if (join) parent[root(j)] = root(i);
    }
  }
  const combined = new Map<number, Member[]>();
  units.forEach((unit, index) => {
    const key = root(index);
    const members = combined.get(key);
    if (members) members.push(...unit); else combined.set(key, unit);
  });
  return [...combined.values()];
}

/** Fecha folgas livres em X e Y em direção à origem física da chapa. */
export function squeezeSheetTowardsOrigin(
  sheet: NestedSheet,
  byId: ReadonlyMap<string, Piece>,
  settings: ProjectSettings,
  isSmall: (width: number, height: number) => boolean,
  sizeBlockByInstance?: ReadonlyMap<string, string>,
): NestedSheet {
  const { margin } = settings.sheet;
  const gap = gapForSheet(settings.sheet, sheet.thickness);
  if (sheet.items.length < 2 || !Number.isFinite(margin) || margin < 0 || !Number.isFinite(gap) || gap < 0) return sheet;
  const origin = settings.cnc?.sheetOrigin ?? "bl";
  const usable = { x: margin, y: margin, width: sheet.width - 2 * margin, height: sheet.height - 2 * margin };
  const vacuumSetback = smallPieceEdgeSetback(gap);
  const members: Member[] = [];
  for (const item of sheet.items) {
    const piece = byId.get(item.pieceId);
    if (!piece || !shapeWithinSheet(item, piece, sheet.width, sheet.height, margin)) return sheet;
    const strips = (piece.contour?.length ?? 0) >= 3 ? contourStripCover(outerContour(piece, item)) : [item];
    members.push({ item, piece, strips });
  }
  const units = movementGroups(members, sheet, settings, gap, sizeBlockByInstance);

  const sweep = (axis: Axis, towardHigh: boolean): boolean => {
    const extent = axis === "x" ? "width" : "height";
    const cross = axis === "x" ? "y" : "x";
    const crossExtent = axis === "x" ? "height" : "width";
    // Coordenada crescente a partir da borda de referência em ambos os sentidos.
    const near = (r: Rect) => towardHigh ? -(r[axis] + r[extent]) : r[axis];
    const limit = near(usable);
    const ordered = units.map((unit) => ({ unit, start: Math.min(...unit.map(({ item }) => near(item))) }))
      .sort((a, b) => a.start - b.start);

    let moved = false;
    for (const { unit, start } of ordered) {
      let travel = start - limit;
      if (travel <= EPS) continue;
      const obstacles = units.filter((other) => other !== unit).flat();
      for (const member of unit) {
        const { item, strips } = member;
        if (isSmall(item.width, item.height)) travel = Math.min(travel, near(item) - limit - vacuumSetback);
        for (const strip of strips) {
          travel = Math.min(travel, near(strip) - limit);
          for (const other of obstacles) {
            if (travel <= EPS) break;
            // A projeção transversal é constante durante todo o deslizamento.
            for (const obstacle of other.strips) {
              if (obstacle[cross] >= strip[cross] + strip[crossExtent] + gap - EPS ||
                strip[cross] >= obstacle[cross] + obstacle[crossExtent] + gap - EPS) continue;
              const stripStart = near(strip), obstacleStart = near(obstacle);
              if (obstacleStart >= stripStart + strip[extent] + gap - EPS) continue;
              travel = Math.min(travel, stripStart - obstacleStart - obstacle[extent] - gap);
            }
          }
        }
      }
      if (travel <= EPS) continue;

      const delta = towardHigh ? travel : -travel;
      const trial = unit.map(({ item }) => ({ ...item, [axis]: item[axis] + delta }));
      const legal = trial.every((item, i) => {
        const member = unit[i]!;
        if (!shapeWithinSheet(item, member.piece, sheet.width, sheet.height, margin)) return false;
        return obstacles.every((other) => {
          if (!(member.piece.contour?.length || other.piece.contour?.length)) return !checkCollision(item, other.item, gap);
          return shapesClear(item, member.piece, other.item, other.piece, settings, gap);
        });
      });
      if (!legal) continue;
      unit.forEach((member, i) => {
        member.item = trial[i]!;
        member.strips = member.strips.map((strip) => ({ ...strip, [axis]: strip[axis] + delta }));
      });
      moved = true;
    }
    return moved;
  };

  // Repetir uma varredura pode liberar o eixo anterior; limitar o custo em chapas cheias.
  let moved = false;
  for (let pass = 0; pass < 12; pass++) {
    const movedX = sweep("x", origin === "br" || origin === "tr");
    const movedY = sweep("y", origin === "tl" || origin === "tr");
    if (!movedX && !movedY) break;
    moved = true;
  }
  return moved ? { ...sheet, items: members.map(({ item }) => item) } : sheet;
}
