import type { CNCOperation, Piece } from "./types";

type Pt = { x: number; y: number } | [number, number];

function shiftPoints(raw: unknown, dx: number, dy: number): unknown {
  if (!Array.isArray(raw)) return raw;
  return raw.map((p: Pt | unknown) => {
    if (Array.isArray(p) && typeof p[0] === "number") return [p[0] + dx, (p[1] as number) + dy, ...p.slice(2)];
    if (p && typeof p === "object" && "x" in p && "y" in p) {
      const o = p as { x: number; y: number };
      return { ...o, x: o.x + dx, y: o.y + dy };
    }
    return p;
  });
}

/** Cria `count` cópias de `op` na mesma peça, deslocando N × (dx, dy). Erro se alguma sair da peça. */
export function duplicateOperation(
  op: CNCOperation, dx: number, dy: number, count: number, piece: Piece,
  newId: () => string = () => crypto.randomUUID(),
): { ops: CNCOperation[]; error: string | null } {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return { ops: [], error: "Deslocamento inválido." };
  if (!Number.isInteger(count) || count < 1 || count > 100) return { ops: [], error: "Quantidade de cópias deve ser de 1 a 100." };
  const ops: CNCOperation[] = [];
  for (let n = 1; n <= count; n++) {
    const ox = n * dx, oy = n * dy;
    const x = op.x === null ? null : op.x + ox;
    const y = op.y === null ? null : op.y + oy;
    if (piece.width !== null && x !== null && (x < 0 || x > piece.width))
      return { ops: [], error: `Cópia ${n} fica fora da peça em X (${x} mm).` };
    if (piece.height !== null && y !== null && (y < 0 || y > piece.height))
      return { ops: [], error: `Cópia ${n} fica fora da peça em Y (${y} mm).` };
    const metadata: CNCOperation["metadata"] = { ...op.metadata, duplicatedFrom: op.id };
    for (const k of ["points", "path"]) {
      const v = metadata[k];
      if (typeof v === "string" && (ox || oy)) {
        try { metadata[k] = JSON.stringify(shiftPoints(JSON.parse(v), ox, oy)); } catch { /* mantém */ }
      }
    }
    ops.push({ ...op, id: newId(), pieceId: piece.id, x, y, metadata });
  }
  return { ops, error: null };
}
