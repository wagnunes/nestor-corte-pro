import { describe, expect, it } from "vitest";
import { detectOffcuts, OFFCUT_MIN } from "./offcuts";
import { runNesting } from "./nesting";
import type { Piece, ProjectSettings } from "./types";

const settings = {
  sheet: { width: 1840, height: 2740, margin: 10, gap: 12, material: "MDF", thickness: 18 },
  allowRotation: true,
} as unknown as ProjectSettings;

const piece = (id: string, w: number, h: number, q = 1): Piece =>
  ({
    id, code: id, name: id, material: "MDF", thickness: 18, width: w, height: h, quantity: q,
    grainDirection: "none", rotationLocked: false,
    edgeBanding: { top: false, bottom: false, left: false, right: false },
    face: "TOP", operations: [], origin: { file: "t", line: 1, jsonPath: null },
  }) as Piece;

describe("sobras", () => {
  it("usa sobra compatível antes da chapa inteira", () => {
    const r = runNesting([piece("A", 500, 500)], settings, undefined, [
      { id: "oc1", material: "mdf", thickness: 18, width: 1000, height: 1000 },
    ]);
    expect(r.sheets).toHaveLength(1);
    expect(r.sheets[0]!.offcutId).toBe("oc1");
    expect(r.sheets[0]!.width).toBe(1000);
  });

  it("ignora sobra de outra espessura", () => {
    const r = runNesting([piece("A", 500, 500)], settings, undefined, [
      { id: "oc1", material: "MDF", thickness: 15, width: 1000, height: 1000 },
    ]);
    expect(r.sheets[0]!.offcutId).toBeUndefined();
  });

  it("detecta áreas livres ≥ OFFCUT_MIN × OFFCUT_MIN mm", () => {
    const r = runNesting([piece("A", 800, 800)], settings);
    const d = detectOffcuts(r.sheets, settings.sheet);
    expect(d.length).toBeGreaterThan(0);
    for (const o of d) expect(Math.min(o.width, o.height)).toBeGreaterThanOrEqual(OFFCUT_MIN);
  });
});
