import { describe, expect, it } from "vitest";
import { defaultProject } from "./demo";
import { calculateNestingAreaBounds } from "./nesting-lower-bound";
import type { Piece } from "./types";

function mk(id: string, width: number | null, height: number | null,
            quantity = 1, material = "MDF", thickness = 15): Piece {
  return {
    id, code: id, name: id, material, thickness, width, height, quantity,
    grainDirection: "none", rotationLocked: false,
    edgeBanding: { top: false, bottom: false, left: false, right: false },
    face: "TOP", origin: { file: "teste", line: null, jsonPath: null }, operations: [],
  };
}
const settings = () => {
  const s = defaultProject().settings;
  s.sheet = { ...s.sheet, width: 1000, height: 1000, margin: 15, gap: 12, material: "MDF", thickness: 15 };
  return s;
};

describe("limite inferior matemático de chapas", () => {
  it("calcula o mínimo por área física sem presumir um encaixe viável", () => {
    const result = calculateNestingAreaBounds([mk("A", 600, 600, 3)], settings());
    expect(result).toMatchObject([{
      material: "MDF", thickness: 15, pieceCount: 3, requiredAreaMm2: 1_080_000,
      usableSheetAreaMm2: 940_900, minimumFullSheets: 2, incomplete: false,
    }]);
  });

  it("não superestima a área ao ignorar recortes passantes válidos", () => {
    const s = settings();
    const frame = mk("FRAME", 900, 900, 2);
    frame.operations = [{
      id: "inner", pieceId: frame.id, type: "INNER_CUT",
      x: 100, y: 100, width: 700, height: 700,
      diameter: null, depth: 15, angle: null, face: "TOP", tool: null, metadata: {},
    }];
    expect(calculateNestingAreaBounds([frame], s)[0]).toMatchObject({
      pieceCount: 2, requiredAreaMm2: 640_000, minimumFullSheets: 1,
    });
    frame.operations[0]!.depth = 10;
    expect(calculateNestingAreaBounds([frame], s)[0]).toMatchObject({
      requiredAreaMm2: 1_620_000, minimumFullSheets: 2,
    });
  });

  it("agrupa por material e espessura; não inventa mínimo para medidas ausentes", () => {
    const s = settings();
    const results = calculateNestingAreaBounds([
      mk("A", 200, 100, 2, "Branco TX", 15),
      mk("B", 300, 100, 1, "branco tx", 15),
      mk("C", null, 100, 1, "MDF", 18),
    ], s);
    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({
      material: "Branco TX", thickness: 15, pieceCount: 3, requiredAreaMm2: 70_000,
      minimumFullSheets: 1, incomplete: false,
    });
    expect(results[1]).toMatchObject({
      material: "MDF", thickness: 18, pieceCount: 1,
      minimumFullSheets: null, incomplete: true,
    });
  });
});
