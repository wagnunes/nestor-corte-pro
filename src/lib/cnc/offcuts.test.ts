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

  it("preserva a maior sobra como retângulo único, sem dividir uma chapa livre", () => {
    const sheet = {
      index: 1, material: "MDF", thickness: 18, width: 1600, height: 1000,
      items: [], usedArea: 0, usableArea: 1600000, utilization: 0,
    } as ReturnType<typeof runNesting>["sheets"][number];
    const spec = { ...settings.sheet, gap: 12 };
    const result = detectOffcuts([sheet], spec);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ x: 0, y: 0, width: 1600, height: 1000 });
    const area = result.reduce((sum, r) => sum + r.width * r.height, 0);
    expect(area).toBe(1600 * 1000);
    for (let i = 0; i < result.length; i++) {
      for (let j = i + 1; j < result.length; j++) {
        const a = result[i]!, b = result[j]!;
        expect(a.x < b.x + b.width && a.x + a.width > b.x &&
          a.y < b.y + b.height && a.y + a.height > b.y).toBe(false);
      }
    }
  });

  it("preserva afastamento GAP e não inclui áreas ocupadas", () => {
    const spec = { ...settings.sheet, gap: 12 };
    const sheet = {
      index: 2, material: "MDF", thickness: 18, width: 1800, height: 1200,
      items: [{ x: 700, y: 400, width: 400, height: 400 }],
      usedArea: 160000, usableArea: 2160000, utilization: 7.4,
    } as unknown as ReturnType<typeof runNesting>["sheets"][number];
    const result = detectOffcuts([sheet], spec);
    expect(result.length).toBeGreaterThanOrEqual(2);
    for (const r of result) {
      expect(r.width * r.height).toBeGreaterThanOrEqual(250000);
      expect(r.x + r.width <= 676 || r.x >= 1124 ||
        r.y + r.height <= 376 || r.y >= 824).toBe(true);
    }
  });

  it("reconhece duas sobras independentes sem subdividir nenhuma delas", () => {
    const sheet = {
      index: 4, material: "MDF", thickness: 18, width: 1800, height: 1200,
      items: [{ x: 700, y: 0, width: 400, height: 1200 }],
      usedArea: 480000, usableArea: 2160000, utilization: 22.22,
    } as unknown as ReturnType<typeof runNesting>["sheets"][number];
    const results = detectOffcuts([sheet], settings.sheet);
    expect(results).toHaveLength(2);
    expect(results.map((r) => r.width * r.height)).toEqual([676 * 1200, 676 * 1200]);
    expect(results.every((r) => r.height === 1200)).toBe(true);
  });

  it("não produz sobras menores do que o limiar configurado", () => {
    const sheet = {
      index: 3, material: "MDF", thickness: 18, width: 600, height: 600,
      items: [], usedArea: 0, usableArea: 360000, utilization: 0,
    } as ReturnType<typeof runNesting>["sheets"][number];
    expect(detectOffcuts([sheet], { ...settings.sheet, offcutMinArea: 400000 })).toHaveLength(0);
  });

  it("detecta áreas livres ≥ OFFCUT_MIN × OFFCUT_MIN mm", () => {
    const r = runNesting([piece("A", 800, 800)], settings);
    const d = detectOffcuts(r.sheets, settings.sheet);
    expect(d.length).toBeGreaterThan(0);
    for (const o of d) expect(Math.min(o.width, o.height)).toBeGreaterThanOrEqual(OFFCUT_MIN);
  });
});
