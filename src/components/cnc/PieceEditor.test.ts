import { describe, expect, it } from "vitest";
import { holeDepthStatus, localOuterContour } from "./PieceEditor";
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

describe("indicação da profundidade dos furos no editor", () => {
  const hole = (depth: number | null, type: "HOLE" | "BLIND_HOLE" | "THROUGH_HOLE" = "HOLE") => ({
    id: "h1", pieceId: "p1", type, x: 50, y: 50, width: null, height: null,
    diameter: 8, depth, angle: null, face: "TOP" as const, tool: null, metadata: {},
  });

  it("distingue furo cego de passante usando a espessura real", () => {
    expect(holeDepthStatus(hole(10), 18)).toBe("cego");
    expect(holeDepthStatus(hole(18), 18)).toBe("passante");
    expect(holeDepthStatus(hole(13, "BLIND_HOLE"), 18)).toBe("cego");
    expect(holeDepthStatus(hole(18, "THROUGH_HOLE"), 18)).toBe("passante");
  });

  it("alerta quando o tipo contradiz a profundidade", () => {
    expect(holeDepthStatus(hole(18, "BLIND_HOLE"), 18)).toBe("inconsistente");
    expect(holeDepthStatus(hole(10, "THROUGH_HOLE"), 18)).toBe("inconsistente");
    expect(holeDepthStatus(hole(20), 18)).toBe("inconsistente");
  });

  it("não inventa profundidade quando falta dado", () => {
    expect(holeDepthStatus(hole(null), 18)).toBe("indefinido");
    expect(holeDepthStatus(hole(10), null)).toBe("indefinido");
    expect(holeDepthStatus(hole(0), 18)).toBe("indefinido");
  });
});
