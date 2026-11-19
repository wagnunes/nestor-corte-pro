import { describe, expect, it } from "vitest";
import { parseDxf } from "./dxf-parse";
import { generateSheetDxf, toSheet } from "./dxf";
import { defaultProject } from "./demo";
import type { NestedSheet, Piece, PlacedPiece } from "./types";
import { sheetPointToSvg, sheetRectToSvg, svgPointToSheet } from "./coordinates";
import { exportSheetTap } from "./cnc/cnc-exporter";
import { TEST_CNC_SETTINGS } from "./cnc/test-tools";

const basePiece: Piece = {
  id: "p", code: "P", name: "Teste", material: "MDF", thickness: 15, width: 100, height: 60, quantity: 1,
  grainDirection: "none", rotationLocked: false, edgeBanding: { top: false, bottom: false, left: false, right: false },
  face: "TOP", origin: { file: "teste", line: 1, jsonPath: null },
  operations: [{ id: "h", pieceId: "p", type: "HOLE", x: 10, y: 20, width: null, height: null, diameter: 5, depth: 5, angle: null, face: "TOP", tool: null, metadata: {} }],
};

const placed = (rotation: PlacedPiece["rotation"]): PlacedPiece => ({
  instanceId: `p-${rotation}`, pieceId: "p", code: "P", x: 200, y: 300, rotation,
  width: rotation === 90 || rotation === 270 ? 60 : 100,
  height: rotation === 90 || rotation === 270 ? 100 : 60,
  copyIndex: 1,
});

describe("convenção cartesiana da chapa", () => {
  it("converte entre a chapa Y+ para cima e o SVG Y+ para baixo sem perder coordenadas", () => {
    expect(defaultProject().settings.sheet).toMatchObject({ width: 1840, height: 2740 });
    expect(sheetPointToSvg({ x: 25, y: 40 }, 2740)).toEqual({ x: 25, y: 2700 });
    expect(sheetRectToSvg(25, 40, 100, 60, 2740)).toEqual({ x: 25, y: 2640, width: 100, height: 60 });
    expect(svgPointToSheet({ x: 25, y: 2700 }, 2740)).toEqual({ x: 25, y: 40 });
    expect(sheetPointToSvg({ x: 0, y: 2740 }, 2740)).toEqual({ x: 0, y: 0 });
    expect(svgPointToSheet({ x: 1840, y: 2740 }, 2740)).toEqual({ x: 1840, y: 0 });
  });

  it("mapeia os quatro giros a partir do canto inferior esquerdo", () => {
    expect(toSheet(placed(0), basePiece, 10, 20)).toEqual({ x: 210, y: 320 });
    expect(toSheet(placed(90), basePiece, 10, 20)).toEqual({ x: 240, y: 310 });
    expect(toSheet(placed(180), basePiece, 10, 20)).toEqual({ x: 290, y: 340 });
    expect(toSheet(placed(270), basePiece, 10, 20)).toEqual({ x: 220, y: 390 });
  });

  it("mantém a mesma coordenada física no DXF e no TAP", () => {
    const item = placed(0);
    const sheet: NestedSheet = { index: 1, width: 1840, height: 2740, thickness: 15, material: "MDF", items: [item], usedArea: 6000, usableArea: 1, utilization: 1 };
    const expected = toSheet(item, basePiece, 10, 20);
    const dxf = parseDxf(generateSheetDxf(sheet, [basePiece], defaultProject().settings));
    const hole = dxf.entities.find((entity) => entity.type === "CIRCLE" && entity.layer.includes("FUROS"));
    expect(hole?.points[0]).toEqual(expected);
    const tap = exportSheetTap(sheet, [basePiece], { ...defaultProject().settings, cnc: TEST_CNC_SETTINGS });
    const drill = tap.ops.find((operation) => operation.operationId === "h");
    expect(drill?.point).toEqual(expected);
    expect(tap.text).toContain(`X${expected.x.toFixed(3)}Y${expected.y.toFixed(3)}`);
  });
});
import { pieceOriginCoordinate as poc } from "./coordinates";
describe("coordenada da peça pelo ponto zero", () => {
  const sheet = { width: 2740, height: 1840 };
  const it500 = { x: 100, y: 200, width: 500, height: 300 };
  it("inferior esquerdo", () => expect(poc(it500, sheet, "bl")).toEqual({ x: 100, y: 200 }));
  it("superior direito", () => expect(poc(it500, sheet, "tr")).toEqual({ x: 2140, y: 1340 }));
  it("inferior direito", () => expect(poc(it500, sheet, "br")).toEqual({ x: 2140, y: 200 }));
  it("superior esquerdo", () => expect(poc(it500, sheet, "tl")).toEqual({ x: 100, y: 1340 }));
});
