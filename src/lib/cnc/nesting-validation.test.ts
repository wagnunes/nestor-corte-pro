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

  it("detecta margem menor que 15 mm", () => {
    const nesting = result();
    const first = nesting.sheets[0]?.items[0];
    if (first) first.x = 14.99;
    expect(validateNestingClearances(nesting, spec).issues.some((issue) => issue.code === "SHEET_MARGIN_CONFLICT")).toBe(true);
  });
  it("respeita GAP maior configurado pelo operador, não apenas o mínimo de 7 mm", () => {
    const custom = { ...spec, gap: 12 };
    const validation = validateNestingClearances(result(122), custom);
    expect(validation.issues.some((issue) =>
      issue.code === "PIECE_GAP_CONFLICT" && issue.message.includes("12 mm"),
    )).toBe(true);
    expect(validateNestingClearances(result(127), custom).issues).toHaveLength(0);
  });

  it("usa GAP de chapa grossa (thickGap) conforme a espessura efetiva", () => {
    const thick = { ...spec, gap: 7, thickGap: 10, thickGapMinThickness: 25 };
    const nested = result(122);
    nested.sheets[0]!.thickness = 25;
    expect(validateNestingClearances(nested, thick).issues.some((issue) =>
      issue.code === "PIECE_GAP_CONFLICT" && issue.message.includes("10 mm"),
    )).toBe(true);
    nested.sheets[0]!.thickness = 18;
    expect(validateNestingClearances(nested, thick).issues).toHaveLength(0);
  });

  it("respeita margem configurada maior que o mínimo fixo", () => {
    const custom = { ...spec, margin: 25 };
    expect(validateNestingClearances(result(), custom).issues.some((issue) =>
      issue.code === "SHEET_MARGIN_CONFLICT" && issue.message.includes("25 mm"),
    )).toBe(true);
  });

});