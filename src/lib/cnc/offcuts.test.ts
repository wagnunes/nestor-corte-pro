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

  it("recupera mais área em retângulos disjuntos quando o maior isolado não é ótimo", () => {
    // Layout geométrico fixo: a seleção antiga recuperava 822.728 mm²
    // em dois retângulos; sementes alternativas permitem três sobras úteis.
    const items = [
      { x: 500, y: 200, width: 600, height: 100 },
      { x: 1300, y: 550, width: 350, height: 250 },
      { x: 250, y: 950, width: 250, height: 200 },
      { x: 800, y: 550, width: 400, height: 250 },
      { x: 1250, y: 800, width: 250, height: 250 },
    ];
    const sheet = {
      index: 1, material: "MDF", thickness: 18, width: 1800, height: 1200,
      items, usedArea: 0, usableArea: 1800 * 1200, utilization: 0,
    } as unknown as ReturnType<typeof runNesting>["sheets"][number];
    const spec = { ...settings.sheet, gap: 12 };
    const results = detectOffcuts([sheet], spec);
    const recovered = results.reduce((sum, r) => sum + r.width * r.height, 0);
    expect(recovered).toBeGreaterThan(1_000_000);
    expect(recovered).toBeGreaterThan(822_728);
    expect(results.length).toBeGreaterThanOrEqual(3);
    expect(detectOffcuts([sheet], spec)).toEqual(results);

    // As sobras não invadem peças (incluindo 2 × GAP) nem se sobrepõem.
    const intersects = (a: { x: number; y: number; width: number; height: number },
                        b: { x: number; y: number; width: number; height: number }) =>
      a.x < b.x + b.width && a.x + a.width > b.x &&
      a.y < b.y + b.height && a.y + a.height > b.y;
    for (let i = 0; i < results.length; i++) {
      const r = results[i]!;
      expect(r).toMatchObject({ material: "MDF", thickness: 18, sheetIndex: 1 });
      expect(r.width * r.height).toBeGreaterThanOrEqual(250_000);
      expect(Math.min(r.width, r.height)).toBeGreaterThanOrEqual(100);
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.width).toBeLessThanOrEqual(sheet.width);
      expect(r.y + r.height).toBeLessThanOrEqual(sheet.height);
      for (const p of items) {
        const gap = 2 * spec.gap;
        expect(intersects(r, { x: p.x - gap, y: p.y - gap,
          width: p.width + gap * 2, height: p.height + gap * 2 })).toBe(false);
      }
      for (let j = i + 1; j < results.length; j++) {
        expect(intersects(r, results[j]!)).toBe(false);
      }
    }
  });

  it("não fragmenta chapa vazia nem inventa sobras abaixo do limiar", () => {
    const sheet = {
      index: 2, material: "MDF", thickness: 18, width: 1600, height: 1000,
      items: [], usedArea: 0, usableArea: 1_600_000, utilization: 0,
    } as ReturnType<typeof runNesting>["sheets"][number];
    expect(detectOffcuts([sheet], settings.sheet)).toMatchObject([
      { x: 0, y: 0, width: 1600, height: 1000, material: "MDF", thickness: 18 },
    ]);
    expect(detectOffcuts([sheet], { ...settings.sheet, offcutMinArea: 1_700_000 })).toHaveLength(0);
  });

  it("detecta áreas livres ≥ OFFCUT_MIN × OFFCUT_MIN mm", () => {
    const r = runNesting([piece("A", 800, 800)], settings);
    const d = detectOffcuts(r.sheets, settings.sheet);
    expect(d.length).toBeGreaterThan(0);
    for (const o of d) expect(Math.min(o.width, o.height)).toBeGreaterThanOrEqual(OFFCUT_MIN);
  });
});
