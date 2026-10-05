import { describe, expect, it } from "vitest";
import { orientPieceToGrainY } from "./parser";
import type { Piece } from "./types";

describe("orientPieceToGrainY — fitas", () => {
  it("fita acompanha o giro dos furos", () => {
    const piece = {
      id: "p", name: "p", width: 600, height: 300, thickness: 18, quantity: 1,
      material: "MDF", grainDirection: "horizontal",
      edgeBanding: { top: false, bottom: true, left: false, right: false },
      edgeTapes: { top: null, bottom: "FITA X", left: null, right: null },
      operations: [{ id: "o", type: "BLIND_HOLE", face: "TOP", x: 100, y: 5, width: null, height: null, angle: null }],
    } as unknown as Piece;
    const r = orientPieceToGrainY(piece);
    const hole = r.operations[0]!;
    expect(hole.x).toBeCloseTo(295); // furo junto à antiga borda de baixo agora fica à direita
    expect(r.edgeBanding).toEqual({ top: false, bottom: false, left: false, right: true });
    expect(r.edgeTapes?.right).toBe("FITA X");
  });
});
