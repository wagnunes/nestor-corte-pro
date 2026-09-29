import { describe, expect, it } from "vitest";
import { assignSheetMaterialIndexes, sheetFileBase, sheetName } from "./sheet-naming";
import type { NestedSheet } from "./types";

function sheet(index: number, material: string, thickness: number): NestedSheet {
  return { index, width: 1840, height: 2740, material, thickness, items: [], usedArea: 0, usableArea: 1, utilization: 0 };
}

describe("nomenclatura importada das chapas", () => {
  it("preserva o material e numera cada material/espessura separadamente", () => {
    const named = assignSheetMaterialIndexes([
      sheet(1, "Madeiras Bold Carvalho Mel 15mm", 15),
      sheet(2, "Madeiras Bold Carvalho Mel 15mm", 15),
      sheet(3, "Branco TX Ultra 15mm", 15),
      sheet(4, "Branco TX Ultra 15mm", 15),
      sheet(5, "Madeiras Bold Carvalho Mel 18mm", 18),
    ]);

    expect(named.map(sheetName)).toEqual([
      "Madeiras Bold Carvalho Mel 15mm 01",
      "Madeiras Bold Carvalho Mel 15mm 02",
      "Branco TX Ultra 15mm 01",
      "Branco TX Ultra 15mm 02",
      "Madeiras Bold Carvalho Mel 18mm 01",
    ]);
  });

  it("sanitiza somente caracteres proibidos no nome do arquivo", () => {
    expect(sheetFileBase({ ...sheet(1, "Carvalho Mel: Lote/A", 15), materialIndex: 1 }))
      .toBe("Carvalho Mel- Lote-A 01");
  });

  it("mantém compatibilidade com plano antigo sem sequência própria", () => {
    expect(sheetName(sheet(3, "Branco TX Ultra 15mm", 15))).toBe("Branco TX Ultra 15mm 03");
  });
});