import { describe, expect, it } from "vitest";
import { defaultProject } from "./demo";
import { applyImportedSheet } from "./import-sheet";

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