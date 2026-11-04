import { describe, expect, it } from "vitest";
import { defaultProject } from "./demo";
import { runNesting } from "./nesting";
import { validateNestingClearances } from "./nesting-validation";
import type { Piece } from "./types";

function part(id: string, width: number, height: number, quantity = 1): Piece {
  return {
    id, code: id, name: id, material: "MDF", thickness: 15,
    width, height, quantity, grainDirection: "none", rotationLocked: false,
    edgeBanding: { top: false, bottom: false, left: false, right: false },
    face: "TOP", origin: { file: "test", line: 1, jsonPath: null }, operations: [],
  };
}

describe("refinamentos do otimizador MaxRects", () => {
  it("mantém as réguas estreitas válidas e compactadas junto à origem", () => {
    const settings = defaultProject().settings;
    settings.sheet = { ...settings.sheet, width: 1400, height: 1000, gap: 8, margin: 15, material: "MDF", thickness: 15 };
    const pieces = [part("REGUA", 450, 145, 6), part("TRAVESSA", 900, 120, 2)];
    const result = runNesting(pieces, settings);
    expect(result.unplaced).toHaveLength(0);
    expect(validateNestingClearances(result, settings.sheet, pieces, settings).issues).toHaveLength(0);
    for(const sheet of result.sheets) {
      expect(Math.min(...sheet.items.map(p => p.x))).toBeGreaterThanOrEqual(settings.sheet.margin);
      expect(Math.min(...sheet.items.map(p => p.y))).toBeGreaterThanOrEqual(settings.sheet.margin);
    }
  });

  it("preserva todas as instâncias e as distâncias de segurança no conjunto misto", () => {
    const settings = defaultProject().settings;
    settings.sheet = { ...settings.sheet, width: 1600, height: 1000, gap: 10, margin: 15, material: "MDF", thickness: 15 };
    const pieces = [part("PAINEL", 700, 400, 2), part("REGUA", 450, 145, 4), part("LATERAL", 900, 210, 2)];
    const result = runNesting(pieces, settings);
    expect(result.totalPieces).toBe(8);
    expect(result.unplaced).toHaveLength(0);
    expect(validateNestingClearances(result, settings.sheet, pieces, settings).issues).toHaveLength(0);
    expect(new Set(result.sheets.flatMap(s=>s.items.map(p=>p.instanceId))).size).toBe(8);
  });

  it.each([10, 0])("gera nesting válido com margem escolhida de %s mm", (margin) => {
    const settings = defaultProject().settings;
    settings.sheet = { ...settings.sheet, width: 1400, height: 1000, gap: 8, margin, material: "MDF", thickness: 15 };
    const pieces = [part("REGUA", 450, 145, 2)];
    const result = runNesting(pieces, settings);
    expect(result.unplaced).toHaveLength(0);
    expect(validateNestingClearances(result, settings.sheet, pieces, settings).issues).toHaveLength(0);
    expect(Math.min(...result.sheets.flatMap(s => s.items.map(p => Math.min(p.x, p.y))))).toBe(margin);
  });
});
