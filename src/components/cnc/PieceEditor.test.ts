import { describe, expect, it } from "vitest";
import { localOuterContour } from "./PieceEditor";
import type { Piece } from "@/lib/cnc/types";

const base: Piece = {
  id: "p1",
  code: "P1",
  name: "Peça",
  material: "MDF",
  thickness: 18,
  width: 600,
  height: 400,
  quantity: 1,
  grainDirection: "none",
  rotationLocked: false,
  edgeBanding: { top: false, bottom: false, left: false, right: false },
  face: "TOP",
  operations: [],
  origin: { file: "manual", line: null, jsonPath: null },
};

describe("localOuterContour", () => {
  it("retorna null (fallback retângulo) quando não há contorno", () => {
    expect(localOuterContour(base)).toBeNull();
    expect(localOuterContour({ ...base, contour: null })).toBeNull();
  });

  it("retorna null para contorno inválido ou fora dos limites", () => {
    expect(localOuterContour({ ...base, contour: [{ x: 0, y: 0 }, { x: 10, y: 0 }] })).toBeNull();
    expect(
      localOuterContour({ ...base, contour: [{ x: 0, y: 0 }, { x: 700, y: 0 }, { x: 700, y: 400 }, { x: 0, y: 400 }] }),
    ).toBeNull();
  });

  it("retorna o contorno real quando válido", () => {
    const contour = [
      { x: 0, y: 0 },
      { x: 600, y: 0 },
      { x: 600, y: 300 },
      { x: 300, y: 400 },
      { x: 0, y: 400 },
    ];
    expect(localOuterContour({ ...base, contour })).toEqual(contour);
  });
});
