import { describe, expect, it } from "vitest";
import { analyzeFullPlanDxfDepth, isLargeHoleCut, layerNameForOperation, layerUsesMachiningDepth } from "./dxf";
import { defaultProject } from "./demo";
import type { CNCOperation, NestedSheet, Piece } from "./types";

const op = (diameter: number, depth = 13, type: CNCOperation["type"] = "HOLE"): CNCOperation =>
  ({ id: "o", pieceId: "p", type, x: 100, y: 100, width: null, height: null,
     diameter, depth, angle: null, face: "TOP", tool: null, metadata: {} });

describe("Ø maior que 35 — só passante quando atravessa a espessura", () => {
  it("recorte em profundidade total continua na camada 05_RECORTES", () => {
    for (const d of [36, 60]) {
      const hole = op(d, 18, "THROUGH_HOLE");
      expect(isLargeHoleCut(hole, 18)).toBe(true);
      expect(layerNameForOperation(hole, undefined, 18)).toBe("05_RECORTES");
    }
  });
  it("furo Ø40 cego 10 mm em MDF de 18 mm fica em 10_POCKETS com profundidade", () => {
    for (const type of ["HOLE", "BLIND_HOLE"] as const) {
      const hole = op(40, 10, type);
      expect(isLargeHoleCut(hole, 18)).toBe(false);
      expect(layerNameForOperation(hole, undefined, 18)).toBe("10_POCKETS");
    }
    expect(layerUsesMachiningDepth("05_RECORTES")).toBe(true);
    expect(layerUsesMachiningDepth("10_POCKETS")).toBe(true);
  });
  it("não inventa passagem se a espessura ou profundidade não existem", () => {
    expect(isLargeHoleCut(op(60, 18))).toBe(false);
    expect(isLargeHoleCut(op(60, 18), null)).toBe(false);
    expect(isLargeHoleCut({ ...op(60), depth: null }, 18)).toBe(false);
    expect(isLargeHoleCut(op(60, 18, "BLIND_HOLE"), 18)).toBe(false);
  });
  it("Ø35 e Ø8 continuam furos", () => {
    for (const d of [35, 8]) {
      expect(isLargeHoleCut(op(d, 18), 18)).toBe(false);
      expect(layerNameForOperation(op(d, 13), undefined, 18)).toContain("FUROS");
    }
  });
  it("o DXF efetivo guarda Z-10 no furo cego e Z-18 no passante", () => {
    const p: Piece = {
      id: "p", code: "P001", name: "PAINEL", material: "MDF", width: 400,
      height: 300, thickness: 18, quantity: 1, grainDirection: "none",
      rotationLocked: false,
      edgeBanding: { top: false, bottom: false, left: false, right: false },
      face: "TOP",
      origin: { file: "test", line: null, jsonPath: null },
      operations: [
        { ...op(40, 10, "BLIND_HOLE"), id: "blind", x: 100, y: 100 },
        { ...op(40, 18, "THROUGH_HOLE"), id: "through", x: 220, y: 100 },
      ],
    };
    const sheet: NestedSheet = {
      index: 1, width: 2740, height: 1840, thickness: 18, material: "MDF",
      usedArea: 0, usableArea: 0, utilization: 0,
      items: [{ instanceId: "p:0", pieceId: "p", code: "P001", x: 100, y: 100,
        width: 400, height: 300, rotation: 0, copyIndex: 0 }],
    };
    const preview = analyzeFullPlanDxfDepth([sheet], [p], defaultProject().settings);
    expect(preview.layers.find((x) => x.layer === "10_POCKETS")?.zValues).toEqual([-10]);
    expect(preview.layers.find((x) => x.layer === "05_RECORTES")?.zValues).toEqual([-18]);
  });
});
