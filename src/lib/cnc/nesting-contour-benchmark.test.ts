import { describe, expect, it } from "vitest";
import { defaultProject } from "./demo";
import { runNesting } from "./nesting";
import { detectOffcuts } from "./offcuts";
import { calculateNestingAreaBounds } from "./nesting-lower-bound";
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
  it("compara outras geometrias mistas sem piorar chapas nem folgas", () => {
    const specs: Array<[number, number, number, number, number, number, number]> = [
      // L (largura, altura, perna), quantidade L, quadrado, qtd. quadrados, altura da chapa.
      [660, 620, 190, 3, 300, 3, 1500],
      [660, 620, 190, 3, 380, 3, 1500],
      [720, 700, 200, 3, 350, 2, 1400],
      [720, 700, 250, 3, 400, 2, 1400],
      [800, 700, 150, 3, 300, 4, 1500],
      [800, 700, 210, 3, 320, 3, 1500],
      [850, 800, 250, 2, 450, 3, 1500],
      [900, 900, 250, 2, 400, 3, 1500],
    ];
    let gain = 0;
    for (const [w, h, leg, qtyL, size, qtyR, sheetHeight] of specs) {
      const settings = defaultProject().settings;
      settings.sheet = { ...settings.sheet, width: 1000, height: sheetHeight, margin: 15, gap: 12, thickness: 15, material: "MDF" };
      const cont = [
        { x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: leg },
        { x: leg, y: leg }, { x: leg, y: h }, { x: 0, y: h },
      ];
      const mk = (id: string, width: number, height: number, quantity: number, contour?: typeof cont): Piece => ({
        id, code: id, name: id, material: "MDF", thickness: 15, width, height, quantity,
        grainDirection: "none", rotationLocked: false,
        edgeBanding: { top: false, bottom: false, left: false, right: false },
        face: "TOP", origin: { file: "geometria sintética", line: null, jsonPath: null },
        operations: [], ...(contour ? { contour } : {}),
      });
      const batch = [mk("L", w, h, qtyL, cont), mk("R", size, size, qtyR)];
      const old = runNesting(batch, settings, undefined, [], { contourMultiStart: false });
      const newer = runNesting(batch, settings, undefined, [], { contourMultiStart: true });
      expect(newer.sheets.length).toBeLessThanOrEqual(old.sheets.length);
      expect(newer.totalPieces).toBe(qtyL + qtyR);
      expect(newer.unplaced).toHaveLength(0);
      expect(validateNestingClearances(newer, settings.sheet, batch, settings).issues).toHaveLength(0);
      const recover = (result: typeof newer) => detectOffcuts(result.sheets, settings.sheet)
        .reduce((sum, offcut) => sum + offcut.width * offcut.height, 0);
      const oldArea = recover(old), newArea = recover(newer);
      if (w === 800 && h === 700 && leg === 210 && size === 320) {
        // Regressão mensurável: mesma quantidade de chapas, mais sobras úteis.
        expect(old.sheets).toHaveLength(2);
        expect(newer.sheets).toHaveLength(2);
        expect(newArea - oldArea).toBeGreaterThan(150_000);
        const repeat = runNesting(batch, settings, undefined, [], { contourMultiStart: true });
        expect(repeat.sheets.map((sh) => sh.items.map((p) =>
          [p.instanceId, p.x, p.y, p.rotation]))).toEqual(newer.sheets.map((sh) => sh.items.map((p) =>
          [p.instanceId, p.x, p.y, p.rotation])));
      }
      if (newer.sheets.length < old.sheets.length ||
          (newer.sheets.length === old.sheets.length && newArea > oldArea)) gain++;
    }
    expect(gain).toBeGreaterThan(0);
  }, 45000);

  it("avalia busca combinatória de 3 chapas com comparação ao layout validado", () => {
    const batch = pieces();
    const settings = defaultProject().settings;
    settings.sheet = { ...settings.sheet, width: 1840, height: 2740, gap: 7, margin: 15,
      material: "GRUPO_0", thickness: 25 };
    const baseline = runNesting(batch, settings, undefined, [], { contourBeamSearch: false });
    const optimized = runNesting(batch, settings, undefined, [], { contourBeamSearch: true });
    const all = optimized.sheets.flatMap((sh) => sh.items);
    console.info("three-sheet combinatorial experiment", {
      before: baseline.sheets.length, after: optimized.sheets.length,
      placed: all.length, unplaced: optimized.unplaced.length,
      violations: validateNestingClearances(optimized, settings.sheet, batch, settings).issues.length,
    });
    expect(optimized.sheets.length).toBeLessThanOrEqual(baseline.sheets.length);
    expect(all).toHaveLength(15);
    expect(new Set(all.map((p) => p.instanceId)).size).toBe(15);
    expect(optimized.unplaced).toHaveLength(0);
    expect(validateNestingClearances(optimized, settings.sheet, batch, settings).issues).toHaveLength(0);
  }, 45000);

  it("não piora as quatro chapas e mantém todas as 15 instâncias com GAP", () => {
    const batch = pieces();
    const settings = defaultProject().settings;
    settings.sheet = { ...settings.sheet, width: 1840, height: 2740,
      gap: 7, margin: 15, material: "GRUPO_0", thickness: 25 };
    const bounds = calculateNestingAreaBounds(batch, settings);
    expect(bounds).toHaveLength(1);
    expect(bounds[0]).toMatchObject({
      material: "GRUPO_0", thickness: 25, pieceCount: 15,
      usableSheetAreaMm2: 4_905_100, requiredAreaMm2: 13_690_192,
      minimumFullSheets: 3, incomplete: false,
    });
    // Em três chapas sobra 1.025.108 mm² antes das folgas; é condição necessária,
    // não prova que as peças cabem com a geometria e o GAP.
    expect(3 * bounds[0]!.usableSheetAreaMm2 - bounds[0]!.requiredAreaMm2).toBe(1_025_108);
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
