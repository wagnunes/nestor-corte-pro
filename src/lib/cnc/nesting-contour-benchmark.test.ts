import { describe, expect, it } from "vitest";
import { defaultProject } from "./demo";
import { runNesting } from "./nesting";
import { detectOffcuts } from "./offcuts";
import { validateNestingClearances } from "./nesting-validation";
import type { Piece } from "./types";

/**
 * Grupo geométrico 0 de um lote real anonimizado anteriormente avaliado:
 * 15 instâncias, com 3 peças de contorno L. Nenhum identificador original,
 * nome de cliente, módulo, etiqueta ou informação de produção.
 */
const demand: Array<[number, number, number, number]> = [
  [120, 520, 0, 1],
  [662.5, 558, 0, 2],
  [978, 538, 0, 1],
  [1344, 558, 0, 1],
  [1349, 558, 0, 2],
  [1349, 580, 0, 1],
  [1500, 1143, 1, 1],
  [1530, 1570, 2, 2],
  [1849, 580, 0, 1],
  [2429, 558, 0, 1],
  [2480, 580, 0, 2],
];
const contours: Record<number, { x: number; y: number }[]> = {
  1: [
    { x: 0, y: 0 }, { x: 0, y: 540 }, { x: 960, y: 540 },
    { x: 960, y: 1143 }, { x: 1500, y: 1143 }, { x: 1500, y: 0 },
  ],
  2: [
    { x: 0, y: 0 }, { x: 0, y: 570 }, { x: 960, y: 570 },
    { x: 960, y: 1570 }, { x: 1530, y: 1570 }, { x: 1530, y: 0 },
  ],
};
const pieces = (): Piece[] => demand.map(([width, height, kind, quantity], i) => ({
  id: `anon-${i}`, code: `P${i + 1}`, name: `P${i + 1}`,
  width, height, quantity, thickness: 25, material: "GRUPO_0",
  grainDirection: "none", rotationLocked: false,
  edgeBanding: { top: false, bottom: false, left: false, right: false },
  face: "TOP", operations: [], contour: contours[kind] ?? null,
  origin: { file: "lote-anonimizado", line: null, jsonPath: null },
}));
describe("benchmark de contornos com lote real anonimizado", () => {
  it("não piora as quatro chapas e mantém todas as 15 instâncias com GAP", () => {
    const batch = pieces();
    const settings = defaultProject().settings;
    settings.sheet = { ...settings.sheet, width: 1840, height: 2740,
      gap: 7, margin: 15, material: "GRUPO_0", thickness: 25 };
    const baseline = runNesting(batch, settings, undefined, [], { contourMultiStart: false });
    const optimized = runNesting(batch, settings, undefined, [], { contourMultiStart: true });
    const recovered = (result: typeof optimized) =>
      detectOffcuts(result.sheets, settings.sheet).reduce((sum, offcut) => sum + offcut.width * offcut.height, 0);
    console.info("benchmark grupo 0", {
      originalSheets: baseline.sheets.length, optimizedSheets: optimized.sheets.length,
      recoveredOldM2: (recovered(baseline) / 1e6).toFixed(3),
      recoveredNewM2: (recovered(optimized) / 1e6).toFixed(3),
      total: optimized.totalPieces, issues: validateNestingClearances(optimized, settings.sheet, batch, settings).issues.length,
    });
    expect(baseline.sheets).toHaveLength(4);
    expect(optimized.sheets.length).toBeLessThanOrEqual(baseline.sheets.length);
    if (optimized.sheets.length === baseline.sheets.length) {
      expect(recovered(optimized)).toBeGreaterThanOrEqual(recovered(baseline));
    }
    expect(optimized.totalPieces).toBe(15);
    expect(optimized.unplaced).toHaveLength(0);
    expect(new Set(optimized.sheets.flatMap((s) => s.items.map((p) => p.instanceId))).size).toBe(15);
    expect(validateNestingClearances(optimized, settings.sheet, batch, settings).issues).toHaveLength(0);
  }, 45000);
});
