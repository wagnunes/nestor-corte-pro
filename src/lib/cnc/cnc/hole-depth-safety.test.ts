import { describe, expect, it } from "vitest";
import { defaultProject } from "../demo";
import type { CNCOperation, NestedSheet, Piece } from "../types";
import { TEST_CNC_SETTINGS } from "./test-tools";
import { exportSheetTap } from "./cnc-exporter";

const base: CNCOperation = {
  id: "h1", pieceId: "p", type: "BLIND_HOLE", x: 100, y: 100,
  width: null, height: null, diameter: 40, depth: 10,
  angle: null, face: "TOP", tool: null, metadata: {},
};
const piece = (op: CNCOperation): Piece => ({
  id: "p", code: "P001", name: "PAINEL", material: "MDF", width: 400, height: 300, thickness: 18,
  quantity: 1, grainDirection: "none", rotationLocked: false,
  edgeBanding: { top: false, bottom: false, left: false, right: false }, face: "TOP",
  origin: { file: "test", line: null, jsonPath: null }, operations: [op],
});
const sheet: NestedSheet = {
  index: 1, width: 2740, height: 1840, material: "MDF", thickness: 18,
  usedArea: 0, usableArea: 0, utilization: 0,
  items: [{ instanceId: "p:0", pieceId: "p", code: "P001", x: 200, y: 200, width: 400,
    height: 300, copyIndex: 0, rotation: 0 }],
};
const settings = { ...defaultProject().settings, cnc: TEST_CNC_SETTINGS };
const run = (patch: Partial<CNCOperation>) => exportSheetTap(sheet, [piece({ ...base, ...patch })], settings);
const errors = (r: ReturnType<typeof run>) => r.issues.filter((x) => x.level === "ERROR");

describe("CNC: profundidade física dos furos cegos e passantes", () => {
  it("Ø40 × 10 cego deixa 8 mm de fundo e não vira recorte passante", () => {
    for (const type of ["BLIND_HOLE", "HOLE"] as const) {
      const r = run({ type });
      expect(errors(r)).toEqual([]);
      const op = r.ops.find((x) => x.operationId === "h1");
      expect(op?.kind).toBe("POCKET");
      expect(op?.layer).toBe("10_POCKETS");
      expect(op?.depth).toBe(10);
      expect(op?.zCut).toBeCloseTo(8);
      expect(op?.paths.length).toBeGreaterThan(0);
      expect(r.moves.filter((m) => m.operationId === op?.id && m.g !== "G00").every((m) => (m.z ?? 18) >= 8 - 0.001)).toBe(true);
      expect(r.text).not.toBeNull();
    }
  });

  it("Ø40 × 18 declarado passante continua recorte; overcut apenas nele", () => {
    const r = run({ type: "THROUGH_HOLE", depth: 18 });
    expect(errors(r)).toEqual([]);
    const op = r.ops.find((x) => x.operationId === "h1");
    expect(op?.kind).toBe("INNER_CUT");
    expect(op?.layer).toBe("05_RECORTES");
    expect(op?.zCut).toBeCloseTo(-TEST_CNC_SETTINGS.throughOvercut);
    expect(r.text).not.toBeNull();
  });

  it("override do corte externo não altera Z de um furo Ø40 passante", () => {
    const custom = {
      ...settings,
      cutDepthMode: "OPERATOR" as const,
      operatorCutDepth: 19,
    };
    const result = exportSheetTap(sheet, [piece({ ...base, type: "THROUGH_HOLE", depth: 18 })], custom);
    expect(errors(result)).toEqual([]);
    const hole = result.ops.find((x) => x.operationId === "h1");
    expect(hole?.depth).toBe(18);
    expect(hole?.zCut).toBeCloseTo(-TEST_CNC_SETTINGS.throughOvercut);
    // O corte externo pode usar outro ajuste, nunca o furo.
    expect(result.text).not.toBeNull();
  });

  it("Ø8 cego usa broca/interpolação sem atravessar; Ø8 passante usa profundidade integral", () => {
    const blind = run({ diameter: 8, depth: 10, type: "BLIND_HOLE" });
    const through = run({ diameter: 8, depth: 18, type: "THROUGH_HOLE" });
    expect(errors(blind)).toEqual([]);
    expect(errors(through)).toEqual([]);
    expect(blind.ops.find((x) => x.operationId === "h1")?.zCut).toBeCloseTo(8);
    expect(through.ops.find((x) => x.operationId === "h1")?.zCut).toBeCloseTo(-TEST_CNC_SETTINGS.throughOvercut);
  });

  it("bloqueia furos explicitamente cegos ou passantes com profundidade contraditória", () => {
    for (const patch of [
      { type: "BLIND_HOLE" as const, depth: 18 },
      { type: "THROUGH_HOLE" as const, depth: 10 },
      { type: "HOLE" as const, depth: 20 },
    ]) {
      const result = run(patch);
      expect(errors(result).some((x) => x.operationId === "h1")).toBe(true);
      expect(result.text).toBeNull();
    }
  });

  it("impede usar BROCA em movimento lateral de esvaziamento do furo Ø40", () => {
    const cfg = {
      ...settings,
      cnc: {
        ...TEST_CNC_SETTINGS,
        toolByLayer: { ...TEST_CNC_SETTINGS.toolByLayer, "10_POCKETS": 1 },
      },
    };
    const result = exportSheetTap(sheet, [piece({ ...base })], cfg);
    expect(result.text).toBeNull();
    expect(result.issues.some((x) => x.operationId === "h1" && /requer FRESA/.test(x.message))).toBe(true);
  });

  it("recusa furo grande com profundidade desconhecida em vez de cortar passante", () => {
    const r = run({ type: "HOLE", depth: null, diameter: 45 });
    expect(errors(r).some((x) => x.operationId === "h1")).toBe(true);
    expect(r.text).toBeNull();
  });
});
