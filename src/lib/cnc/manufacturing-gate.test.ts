import { describe, expect, it } from "vitest";
import { defaultProject } from "./demo";
import { evaluateManufacturingGate } from "./manufacturing-gate";
import type { NestingResult, Piece } from "./types";

const make = () => {
  const settings = defaultProject().settings;
  settings.sheet = { ...settings.sheet, width: 500, height: 500, margin: 15, gap: 7, thickness: 18 };
  const piece: Piece = {
    id: "p1", code: "P1", name: "PECA", width: 100, height: 100,
    thickness: 18, material: "MDF", quantity: 1, grainDirection: "none",
    rotationLocked: false, edgeBanding: { top: false, bottom: false, left: false, right: false },
    face: "TOP", origin: { file: "test", line: 1, jsonPath: null }, operations: [],
  };
  const nesting: NestingResult = {
    sheets: [{ index: 1, width: 500, height: 500, thickness: 18, material: "MDF",
      items: [{ instanceId: "p1#1", pieceId: "p1", code: "P1", x: 15, y: 15, width: 100, height: 100, rotation: 0, copyIndex: 1 }],
      usedArea: 10000, usableArea: 220900, utilization: 4.53 }],
    unplaced: [], totalPieces: 1, averageUtilization: 4.53, createdAt: "",
  };
  return { pieces: [piece], settings, nesting };
};

describe("manufacturing gate", () => {
  it("permite uma chapa válida", () => {
    expect(evaluateManufacturingGate(make()).canExport).toBe(true);
  });
  it("bloqueia nesting desatualizado", () => {
    const v = evaluateManufacturingGate({ ...make(), nestingStale: true });
    expect(v.blockers.some((b) => b.code === "NESTING_STALE")).toBe(true);
  });
  it("bloqueia ausência de instâncias da peça", () => {
    const data = make();
    data.pieces[0]!.quantity = 2;
    expect(evaluateManufacturingGate(data).blockers.some((b) => b.code === "QUANTITY_MISMATCH")).toBe(true);
  });
  it("bloqueia cópias duplicadas em chapas", () => {
    const data = make();
    data.nesting.sheets[0]!.items.push({ ...data.nesting.sheets[0]!.items[0]!, x: 200 });
    data.nesting.totalPieces = 2;
    expect(evaluateManufacturingGate(data).blockers.some((b) => b.code === "INSTANCE_DUPLICATED")).toBe(true);
  });
  it("permite furo Ø36 cego de 10 mm em chapa 18 mm (sem corte passante)", () => {
    const data = make();
    data.pieces[0]!.operations.push({
      id: "f36", pieceId: "p1", type: "BLIND_HOLE", x: 50, y: 50,
      width: null, height: null, diameter: 36, depth: 10,
      angle: null, face: "TOP", tool: null, metadata: {},
    });
    expect(evaluateManufacturingGate(data).canExport).toBe(true);
  });
  it("bloqueia furo passante com profundidade menor que a espessura", () => {
    const data = make();
    data.pieces[0]!.operations.push({
      id: "h1", pieceId: "p1", type: "THROUGH_HOLE", x: 50, y: 50,
      width: null, height: null, diameter: 8, depth: 10,
      angle: null, face: "TOP", tool: null, metadata: {},
    });
    expect(evaluateManufacturingGate(data).blockers.some((b) => b.code === "THROUGH_HOLE_TOO_SHALLOW")).toBe(true);
  });
  it("bloqueia furo genérico mais fundo que o material", () => {
    const data = make();
    data.pieces[0]!.operations.push({
      id: "h1", pieceId: "p1", type: "HOLE", x: 50, y: 50,
      width: null, height: null, diameter: 8, depth: 20,
      angle: null, face: "TOP", tool: null, metadata: {},
    });
    expect(evaluateManufacturingGate(data).blockers.some((b) => b.code === "HOLE_TOO_DEEP")).toBe(true);
  });
  it("bloqueia peça não encontrada na folha", () => {
    const data = make();
    data.nesting.sheets[0]!.items[0]!.pieceId = "missing";
    expect(evaluateManufacturingGate(data).blockers.some((b) => b.code === "PIECE_NOT_FOUND")).toBe(true);
  });
  it("bloqueia operação sem profundidade definida no DXF", () => {
    const data = make();
    data.pieces[0]!.operations.push({
      id: "f5", pieceId: "p1", type: "HOLE", x: 50, y: 50,
      width: null, height: null, diameter: 5, depth: null,
      angle: null, face: "TOP", tool: null, metadata: {},
    });
    const result = evaluateManufacturingGate({ ...data, requireDxfDepths: true });
    expect(result.blockers.some((b) => b.code === "OP_DEPTH_MISSING")).toBe(true);
  });
});
