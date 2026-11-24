import { describe, expect, it } from "vitest";
import { defaultProject } from "./demo";
import { applyImportedSheet, gapForSheet } from "./import-sheet";

describe("orientação da chapa importada", () => {
  it("coloca o lado menor na largura X e o maior na altura Y, independentemente da ordem", () => {
    const settings = defaultProject().settings;
    for (const { width, height } of [{ width: 2740, height: 1840 }, { width: 1840, height: 2740 }]) {
      expect(applyImportedSheet(settings, { width, height, thickness: 15 }).sheet).toMatchObject({
        width: 1840, height: 2740, thickness: 15,
      });
    }
  });

  it("não inventa dimensões quando falta um lado", () => {
    const settings = defaultProject().settings;
    expect(applyImportedSheet(settings, { width: 3000, height: null, thickness: null }).sheet).toMatchObject({
      width: 1840, height: 2740,
    });
  });
});

describe("GAP automático por espessura", () => {
  it("chapa ≥ 25 mm usa o GAP de chapa grossa (padrão 9 mm), configurável", () => {
    const sheet = defaultProject().settings.sheet;
    expect(gapForSheet(sheet, 25)).toBe(9);
    expect(gapForSheet(sheet, 24.98)).toBe(9);
    expect(gapForSheet(sheet, 30)).toBe(9);
    expect(gapForSheet(sheet, 18)).toBe(sheet.gap);
    expect(gapForSheet({ ...sheet, thickGap: 10, thickGapMinThickness: 20 }, 22)).toBe(10);
  });

  it("importação mantém o GAP normal mesmo em 25 mm", () => {
    const settings = defaultProject().settings;
    expect(applyImportedSheet(settings, { width: 1840, height: 2740, thickness: 25 }).sheet.gap).toBe(7);
  });

  it("demais espessuras usam GAP 7 mm", () => {
    const settings = defaultProject().settings;
    for (const thickness of [15, 18, 22]) {
      expect(applyImportedSheet(settings, { width: 1840, height: 2740, thickness }).sheet.gap).toBe(7);
    }
  });

  it("importação sem espessura preserva o GAP atual", () => {
    const settings = defaultProject().settings;
    const custom = { ...settings, sheet: { ...settings.sheet, gap: 10 } };
    expect(applyImportedSheet(custom, { width: 1840, height: 2740, thickness: null }).sheet.gap).toBe(10);
  });
});