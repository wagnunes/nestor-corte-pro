import { describe, expect, it } from "vitest";
import { importerFolderForFile, TEXTURE_FOLDERS } from "./material-textures";

describe("importerFolderForFile", () => {
  it("programas e planilhas Felder vão para a pasta Felder F4G", () => {
    expect(importerFolderForFile("210420.f4g")).toBe("f4g");
    expect(importerFolderForFile("PARTE_II_GAEL_E_LAURA.xlsx")).toBe("f4g");
    expect(importerFolderForFile("lote.xls")).toBe("f4g");
    expect(importerFolderForFile("lote.tsv")).toBe("f4g");
  });

  it("arquivos SMART/Gabster vão para a pasta .rhex", () => {
    expect(importerFolderForFile("smart-gourmet.rhex")).toBe("rhex");
    expect(importerFolderForFile("COZINHA.RHEX".toLowerCase())).toBe("rhex");
  });

  it("demais importadores têm pasta própria", () => {
    expect(importerFolderForFile("pecas.json")).toBe("json");
    expect(importerFolderForFile("cortecloud.json")).toBe("json");
    expect(importerFolderForFile("planilha.csv")).toBe("csv");
    expect(importerFolderForFile("planilha.txt")).toBe("csv");
    expect(importerFolderForFile("contorno.dxf")).toBe("dxf");
    expect(importerFolderForFile("sketchcut.pdf")).toBe("pdf");
  });

  it("origem desconhecida cai em Outras texturas", () => {
    expect(importerFolderForFile(null)).toBe("outras");
    expect(importerFolderForFile("")).toBe("outras");
    expect(importerFolderForFile("manual")).toBe("outras");
  });

  it("toda pasta mapeada existe no catálogo de pastas", () => {
    const ids = new Set(TEXTURE_FOLDERS.map((f) => f.id));
    for (const file of ["a.f4g", "a.rhex", "a.json", "a.csv", "a.dxf", "a.pdf", "a"]) {
      expect(ids.has(importerFolderForFile(file))).toBe(true);
    }
  });
});
