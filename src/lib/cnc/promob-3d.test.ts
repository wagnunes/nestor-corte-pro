import { describe, expect, it } from "vitest";
import { isFloorOrCeiling } from "./promob-3d";

describe("isFloorOrCeiling", () => {
  it("identifica piso, teto e pisoteto", () => {
    expect(isFloorOrCeiling("PISO")).toBe(true);
    expect(isFloorOrCeiling("TETO")).toBe(true);
    expect(isFloorOrCeiling("PISOTETO")).toBe(true);
    expect(isFloorOrCeiling("pisoteto_1")).toBe(true);
  });
  it("não classifica paredes nem painéis como piso/teto", () => {
    expect(isFloorOrCeiling("PAREDE")).toBe(false);
    expect(isFloorOrCeiling("PAREDE_2")).toBe(false);
    expect(isFloorOrCeiling("AMBIENTE")).toBe(false);
    expect(isFloorOrCeiling("MODULO_1")).toBe(false);
    expect(isFloorOrCeiling("")).toBe(false);
  });
});

import { triangulatePolygon } from "./promob-3d";

describe("triangulatePolygon", () => {
  // Contorno real da PAREDE de CLOSET_JOIVILE_CAPELINI.promob (região superior, mundo em mm).
  const base: [number, number] = [24.48, 1185.379];
  const rel: [number, number][] = [[0, 0], [-600, 0], [-600, 2970], [2910, 2970], [2910, 480], [750, 480], [750, -2412.857], [900, -2412.857],
    [900, 330], [3060, 330], [3060, 3120], [-750, 3120], [-750, -150], [0, -150]];
  const outline = rel.map(([x, y]) => [base[0] + x, base[1] + y] as [number, number]);
  const area = (p: [number, number][]) => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]!; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;
  it("cobre exatamente a área do contorno côncavo da parede", () => {
    const tris = triangulatePolygon(outline);
    expect(tris).toHaveLength(outline.length - 2);
    const sum = tris.reduce((s, t) => s + area(t.map((k) => outline[k]!)), 0);
    expect(sum).toBeCloseTo(area(outline), 3);
    const xs = outline.map((p) => p[0]), ys = outline.map((p) => p[1]);
    expect(Math.min(...xs)).toBeCloseTo(-725.52, 3); expect(Math.max(...xs)).toBeCloseTo(3084.48, 3);
    expect(Math.min(...ys)).toBeCloseTo(-1227.478, 3); expect(Math.max(...ys)).toBeCloseTo(4305.379, 3);
  });
});
