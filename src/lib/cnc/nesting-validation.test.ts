import { describe, expect, it } from "vitest";
import { validateNestingClearances } from "./nesting-validation";
import type { NestingResult, SheetSpec } from "./types";

const spec: SheetSpec = { width: 2740, height: 1840, margin: 15, gap: 7, material: "MDF", thickness: 18 };

function result(x2 = 122): NestingResult {
  return {
    sheets: [{
      index: 1,
      width: 2740,
      height: 1840,
      thickness: 18,
      material: "MDF",
      items: [
        { instanceId: "a#1", pieceId: "a", code: "A", x: 15, y: 15, width: 100, height: 100, rotation: 0, copyIndex: 1 },
        { instanceId: "b#1", pieceId: "b", code: "B", x: x2, y: 15, width: 100, height: 100, rotation: 0, copyIndex: 1 },
      ],
      usedArea: 20000,
      usableArea: 1,
      utilization: 1,
    }],
    unplaced: [], totalPieces: 2, averageUtilization: 1, createdAt: "",
  };
}

describe("validateNestingClearances", () => {
  it("aceita GAP 7 mm e margem 15 mm exatos", () => {
    expect(validateNestingClearances(result(), spec).issues).toHaveLength(0);
  });

  it("detecta GAP menor que 7 mm e identifica as duas peças", () => {
    const validation = validateNestingClearances(result(121.99), spec);
    expect(validation.issues.some((issue) => issue.code === "PIECE_GAP_CONFLICT")).toBe(true);
    expect([...validation.conflictingInstanceIds]).toEqual(expect.arrayContaining(["a#1", "b#1"]));
  });

  it("detecta peça dentro da margem configurada de 15 mm", () => {
    const nesting = result();
    const first = nesting.sheets[0]?.items[0];
    if (first) first.x = 14.99;
    expect(validateNestingClearances(nesting, spec).issues.some((issue) => issue.code === "SHEET_MARGIN_CONFLICT")).toBe(true);
  });

  it.each([10, 0])("aceita margem escolhida de %s mm sem exigir 15 mm", (margin) => {
    const nesting = result();
    for (const sheet of nesting.sheets) for (const item of sheet.items) {
      item.x += margin - 15;
      item.y = margin;
    }
    expect(validateNestingClearances(nesting, { ...spec, margin }).status).toBe("VALID");
  });

  it("ainda rejeita peça que invade a margem escolhida de 10 mm", () => {
    const nesting = result();
    const first = nesting.sheets[0]?.items[0];
    if (!first) throw new Error("Peça de teste ausente");
    first.x = 9;
    expect(validateNestingClearances(nesting, { ...spec, margin: 10 }).issues.map(i => i.code)).toContain("SHEET_MARGIN_CONFLICT");
  });

  it.each([-1, NaN, Infinity])("rejeita margem inválida %s", (margin) => {
    expect(validateNestingClearances(null, { ...spec, margin }).issues.map(i => i.code)).toContain("MARGIN_CONFIG");
  });
  it("usa 9 mm de GAP em chapa de 25 mm mesmo quando o GAP base é 7 mm", () => {
    const r = result(123);
    r.sheets[0]!.thickness = 25;
    const thick = { ...spec, thickness: 25, thickGap: 9, thickGapMinThickness: 25 };
    expect(validateNestingClearances(r, thick).issues.map((issue) => issue.code))
      .toContain("PIECE_GAP_CONFLICT"); // Apenas 8 mm de distância.
    r.sheets[0]!.items[1]!.x = 124; // 9 mm exatos.
    expect(validateNestingClearances(r, thick).issues).toHaveLength(0);
  });

});