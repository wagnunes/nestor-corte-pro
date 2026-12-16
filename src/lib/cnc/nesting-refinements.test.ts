import { describe, expect, it } from "vitest";
import { defaultProject } from "./demo";
import { runNesting, smallEdgePenalty } from "./nesting";
import { validateNestingClearances } from "./nesting-validation";
import { detectOffcuts } from "./offcuts";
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
  it("reserva uma sobra inteira maior para as 30 peças retangulares da chapa Branca TX", () => {
    // Dimensões nominais dos 30 perfis de corte exportados no DXF da chapa 02.
    const dimensions = [
      [726.5, 117], [726.5, 117], [230, 334], [334, 230], [230, 334], [334, 230],
      [70, 940], [940, 70], [70, 800], [769, 70], [70, 769], [769, 70], [110.5, 450],
      [110.5, 450], [110.5, 450], [141, 300], [141, 300], [300, 141], [141, 300],
      [86.5, 396.5], [396.5, 86.5], [396.5, 86.5], [396.5, 86.5], [469, 70], [70, 469],
      [439, 70], [439, 70], [439, 70], [439, 70], [70, 179],
    ] as const;
    const settings = defaultProject().settings;
    settings.sheet = { ...settings.sheet, width: 1840, height: 2750, gap: 7, margin: 15, material: "BRANCO_TX_15MM", thickness: 15.5 };
    settings.cnc = { ...settings.cnc!, sheetOrigin: "tr" };
    const pieces = dimensions.map(([width, height], i) => ({
      ...part(String(i), width, height), material: "BRANCO_TX_15MM", thickness: 15.5,
      rotationLocked: true,
    }));

    const result = runNesting(pieces, settings, undefined, [], { advanced: true, timeLimitMs: 500 });
    expect(result.unplaced).toHaveLength(0);
    expect(result.sheets).toHaveLength(1);
    const sheet = result.sheets[0]!;
    expect(new Set(sheet.items.map((item) => item.instanceId)).size).toBe(30);
    expect(sheet.items.every((item) => item.rotation === 0)).toBe(true);
    expect(sheet.items.every((item) => smallEdgePenalty(
      item.x, item.y, item.width, item.height, { x: 15, y: 15, width: 1810, height: 2720 }, 7,
    ) === 0)).toBe(true);
    expect(validateNestingClearances(result, settings.sheet, pieces, settings).issues).toHaveLength(0);

    const largest = detectOffcuts(result.sheets, settings.sheet)[0]!;
    expect(largest).toMatchObject({ x: 0, y: 0, width: 1840 });
    expect(largest.height).toBeGreaterThanOrEqual(1650);
  });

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
