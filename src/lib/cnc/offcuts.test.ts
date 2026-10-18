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

  it("detecta áreas livres com a área mínima", () => {
    const r = runNesting([piece("A", 800, 800)], settings);
    const d = detectOffcuts(r.sheets, settings.sheet);
    expect(d.length).toBeGreaterThan(0);
    for (const o of d) expect(o.width * o.height).toBeGreaterThanOrEqual(OFFCUT_MIN * OFFCUT_MIN);
  });

  it("gera várias sobras na mesma chapa, sem sobreposição e com GAP entre elas", () => {
    const sheet = { index: 1, width: 1840, height: 2740, material: "MDF", thickness: 18,
      items: [{ x: 700, y: 1100, width: 400, height: 400 }] } as never;
    const d = detectOffcuts([sheet], settings.sheet);
    expect(d.length).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < d.length; i++) for (let j = i + 1; j < d.length; j++) {
      const a = d[i]!, b = d[j]!;
      const sepX = Math.max(b.x - (a.x + a.width), a.x - (b.x + b.width));
      const sepY = Math.max(b.y - (a.y + a.height), a.y - (b.y + b.height));
      expect(Math.max(sepX, sepY)).toBeGreaterThanOrEqual(12);
    }
  });

  it("chapa vazia gera uma única sobra inteira", () => {
    const sheet = { index: 1, width: 1840, height: 2740, material: "MDF", thickness: 18, items: [] } as never;
    expect(detectOffcuts([sheet], settings.sheet)).toHaveLength(1);
  });
});
