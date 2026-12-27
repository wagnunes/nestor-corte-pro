import { describe, expect, it } from "vitest";
import { defaultProject } from "../demo";
import { runNesting } from "../nesting";
import { RAIZEN_VBIT, VBIT_EDGE_CLEARANCE } from "../rhex-vbit-bevel";
import { parseRhex } from "../rhex";
import type { NestedSheet, PlacedPiece } from "../types";
import { exportSheetTap } from "./cnc-exporter";
import { TEST_CNC_SETTINGS } from "./test-tools";

function example(thickness: number, depth: number) {
  const result = parseRhex({
    Materials: [{ Code: "7002", Description: "BRANCO_TX_15MM", XLength: 2750, YLength: 1840, Thickness: thickness }],
    Parts: [{
      Description: "Painel", MaterialCode: "7002", XLength: 1000, YLength: 70,
      LabelData: { smart_04: { Description: "Roteiro", Value: "Lam4L-45GINF(0)" } },
      Jobs: [{
        Depth: 0, ToolDiameter: 0, Face: "Upper", Strategy: "Center", Cross: true,
        Vertices: [{ X: 0, Y: 0 }, { X: 1000, Y: 0 }],
      }],
    }],
  }, "mao-amiga.rhex");
  const piece = result.pieces[0]!;
  piece.operations[0]!.depth = depth;
  const settings = defaultProject().settings;
  settings.sheet = { ...settings.sheet, height: 2750, width: 1840, gap: 7, margin: 15 };
  settings.cnc = { ...TEST_CNC_SETTINGS, tools: [...TEST_CNC_SETTINGS.tools, { ...RAIZEN_VBIT }] };
  const placement: PlacedPiece = {
    instanceId: `${piece.id}#1`, pieceId: piece.id, code: piece.code, copyIndex: 1,
    x: 35.153, y: 91.366, rotation: 90, width: 70, height: 1000,
  };
  const sheet: NestedSheet = {
    index: 1, material: piece.material, thickness, width: 1840, height: 2750,
    items: [placement], usedArea: 70000, usableArea: 4923200, utilization: 1.42,
  };
  return { piece, sheet, settings, placement };
}

describe("chanfro SMART no Raizen", () => {
  it("reproduz as quatro linhas de usinagem da T9 do TAP de referência e corta o perímetro depois", () => {
    const { piece, sheet, settings } = example(15, 15.1);
    const tap = exportSheetTap(sheet, [piece], settings);
    expect(tap.issues.filter((issue) => issue.level === "ERROR")).toEqual([]);
    expect(tap.ops.map((op) => op.kind)).toContain("BEVEL");
    expect(tap.ops.findIndex((op) => op.kind === "BEVEL")).toBeLessThan(tap.ops.findIndex((op) => op.kind === "OUTER_CUT"));
    expect(tap.text?.split(/\r?\n/).map((line) => line.replace(/^N\d+/, "")).filter((line) => line.startsWith("G1")).slice(0, 4)).toEqual([
      "G1X105.153Y91.366Z7.450F2000.0",
      "G1X105.153Y1091.366Z7.450F4000.0",
      "G1X105.153Y1091.366Z-0.100F2000.0",
      "G1X105.153Y91.366Z-0.100F4000.0",
    ]);
  });

  it("bloqueia a exportação se uma peça vizinha invadir o espaço da T9", () => {
    const { piece, sheet, settings, placement } = example(15.5, 15.6);
    const neighbor = { ...piece, id: "vizinha", code: "vizinha", operations: [] };
    sheet.items.push({ ...placement, instanceId: "vizinha#1", pieceId: neighbor.id, code: neighbor.code, x: placement.x + placement.width + 7 });
    const tap = exportSheetTap(sheet, [piece, neighbor], settings);
    expect(tap.text).toBeNull();
    expect(tap.issues).toContainEqual(expect.objectContaining({ pieceId: piece.id, message: expect.stringContaining("invade a peça vizinha") }));
  });

  it("exige a geometria confirmada da T9 e impede uma profundidade acima do limite", () => {
    const { piece, sheet, settings } = example(15.5, 15.6);
    const unconfirmedCnc = { ...settings.cnc!, tools: [...TEST_CNC_SETTINGS.tools, { ...RAIZEN_VBIT, vBitAngle: 60 }] };
    const wrongTool = exportSheetTap(sheet, [piece], { ...settings, cnc: unconfirmedCnc });
    expect(wrongTool.text).toBeNull();
    expect(wrongTool.issues.some((issue) => issue.message.includes("Cadastre ou confirme a T9"))).toBe(true);

    piece.operations[0]!.depth = 15.8;
    const deep = exportSheetTap(sheet, [piece], settings);
    expect(deep.text).toBeNull();
    expect(deep.issues.some((issue) => issue.message.includes("0,10 mm além da espessura"))).toBe(true);
  });

  it("reserva margem no Nesting e recalcula as duas passadas para chapa de 15,5 mm", () => {
    const { piece, settings } = example(15.5, 15.6);
    piece.quantity = 2;
    const result = runNesting([piece], settings);
    expect(result.totalPieces).toBe(2);
    const sheet = result.sheets[0]!;
    expect(sheet.items.every(({ x, y }) => x >= VBIT_EDGE_CLEARANCE && y >= VBIT_EDGE_CLEARANCE)).toBe(true);
    const tap = exportSheetTap(sheet, [piece], settings);
    expect(tap.issues.filter((issue) => issue.level === "ERROR")).toEqual([]);
    expect(tap.ops.filter((op) => op.kind === "BEVEL").map((op) => op.levels?.map((z) => +z.toFixed(3)))).toEqual([
      [7.7, -0.1], [7.7, -0.1],
    ]);
  });
});
