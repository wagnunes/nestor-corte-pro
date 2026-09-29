import { describe, expect, it } from "vitest";
import { analyzeFullPlanDxfDepth } from "./dxf";
import { defaultProject } from "./demo";
import type { CNCOperation, NestedSheet, Piece } from "./types";

const operation = (id: string, type: CNCOperation["type"], depth: number | null): CNCOperation => ({
  id,
  pieceId: "piece-1",
  type,
  x: 40,
  y: 40,
  width: type === "SLOT" ? 80 : null,
  height: type === "SLOT" ? 8 : null,
  diameter: type === "HOLE" ? 10 : null,
  depth,
  angle: null,
  face: "TOP",
  tool: null,
  metadata: {},
});

const piece: Piece = {
  id: "piece-1",
  code: "P01",
  name: "Peça teste",
  material: "MDF",
  thickness: 18,
  width: 300,
  height: 200,
  quantity: 1,
  grainDirection: "none",
  rotationLocked: false,
  edgeBanding: { top: false, bottom: false, left: false, right: false },
  face: "TOP",
  operations: [operation("hole", "HOLE", 10), operation("slot", "SLOT", null)],
  origin: { file: "teste.json", line: 1, jsonPath: null },
};

const sheet: NestedSheet = {
  index: 1,
  width: 2740,
  height: 1840,
  thickness: 18,
  material: "MDF",
  items: [{
    instanceId: "piece-1#1",
    pieceId: "piece-1",
    code: "P01",
    x: 15,
    y: 15,
    rotation: 0,
    width: 300,
    height: 200,
    copyIndex: 1,
  }],
  usedArea: 60000,
  usableArea: 1,
  utilization: 1,
};

describe("analyzeFullPlanDxfDepth", () => {
  it("mostra Z por camada e destaca operação sem profundidade", () => {
    const preview = analyzeFullPlanDxfDepth([sheet], [piece], defaultProject().settings);
    expect(preview.layers.find((row) => row.layer === "00_CHAPA")?.zValues).toEqual([0]);
    expect(preview.layers.find((row) => row.layer === "01_CORTE")?.zValues).toEqual([-18]);
    expect(preview.layers.find((row) => row.layer === "02_FUROS_D10_P10")?.zValues).toEqual([-10]);
    expect(preview.layers.find((row) => row.layer === "03_RASGOS")?.zValues).toEqual([0]);
    expect(preview.missingDepthOperations).toEqual([
      expect.objectContaining({ operationId: "slot", pieceCode: "P01", layer: "03_RASGOS", affectedCopies: 1 }),
    ]);
  });

  it("numera as camadas de furo em sequência a partir de 02 por diâmetro/profundidade", () => {
    const multi: Piece = {
      ...piece,
      operations: [
        { ...operation("h1", "HOLE", 13), diameter: 35 },
        { ...operation("h2", "HOLE", 13), diameter: 15 },
        { ...operation("h3", "HOLE", 5), diameter: 8 },
      ],
    };
    const preview = analyzeFullPlanDxfDepth([sheet], [multi], defaultProject().settings);
    const names = preview.layers.map((row) => row.layer);
    expect(names).toContain("02_FUROS_D8_P5");
    expect(names).toContain("03_FUROS_D15_P13");
    expect(names).toContain("04_FUROS_D35_P13");
    expect(preview.layers.find((row) => row.layer === "04_FUROS_D35_P13")?.zValues).toEqual([-13]);
  });
});