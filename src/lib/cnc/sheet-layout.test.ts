import { describe, expect, it } from "vitest";
import { layoutSheetsByMaterial } from "./sheet-layout";
import type { NestedSheet } from "./types";

const sh = (index: number, material: string, thickness: number): NestedSheet =>
  ({ index, material, thickness, width: 2740, height: 1840, items: [], utilization: 0 }) as unknown as NestedSheet;

describe("layoutSheetsByMaterial", () => {
  it("separa material/espessura em linhas e mantém o índice original", () => {
    const sheets = [sh(1, "Savana", 18), sh(2, "Branco TX", 15), sh(3, "Savana", 15), sh(4, "Branco TX", 15)];
    const l = layoutSheetsByMaterial(sheets, 2000, 2000);
    expect(l.groups.map((g) => g.title.split(" —")[0])).toEqual(["Branco TX · 15 mm", "Savana · 15 mm", "Savana · 18 mm"]);
    expect(l.slots.map((s) => s.index)).toEqual([0, 1, 2, 3]);
    const ys = (i: number) => l.slots[i]!.y;
    expect(ys(1)).toBeLessThan(ys(2));
    expect(ys(2)).toBeLessThan(ys(0));
    expect(ys(2)).not.toBe(ys(0));
  });
});
