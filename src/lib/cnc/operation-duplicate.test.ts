import { describe, expect, it } from "vitest";
import { duplicateOperation } from "./operation-duplicate";
import type { CNCOperation, Piece } from "./types";

const piece = { id: "p1", width: 600, height: 400 } as Piece;
const op: CNCOperation = {
  id: "o1", pieceId: "p1", type: "BLIND_HOLE", x: 100, y: 50, width: null, height: null,
  diameter: 8, depth: 12, angle: null, face: "TOP", tool: null, metadata: {},
};

describe("duplicateOperation", () => {
  it("cria cópias com ids únicos e deslocamento acumulado", () => {
    const r = duplicateOperation(op, 32, 0, 3, piece);
    expect(r.error).toBeNull();
    expect(r.ops.map((o) => o.x)).toEqual([132, 164, 196]);
    expect(new Set(r.ops.map((o) => o.id)).size).toBe(3);
    expect(r.ops[0]!.diameter).toBe(8);
    expect(r.ops[0]!.metadata["duplicatedFrom"]).toBe("o1");
  });
  it("recusa cópia fora da peça", () => {
    const r = duplicateOperation(op, 0, 200, 2, piece);
    expect(r.ops).toHaveLength(0);
    expect(r.error).toMatch(/fora da peça/);
  });
});
