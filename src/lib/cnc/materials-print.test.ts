import { describe, expect, it } from "vitest";
import { materialsListHtml } from "./materials-print";
import type { SheetSummary, TapeSummary } from "./materials-summary";

const sheets: SheetSummary = {
  estimated: false,
  totalSheets: 3,
  totalAreaM2: 15.1208,
  groups: [
    { material: "BRANCO TX", thickness: 15, sheetCount: 2, areaPerSheetM2: 5.0403, totalAreaM2: 10.0806 },
    { material: "CARVALHO", thickness: 18, sheetCount: 1, areaPerSheetM2: 5.0402, totalAreaM2: 5.0402 },
  ],
};
const tapes: TapeSummary = {
  totalMeters: 12.5,
  groups: [
    { tape: "FITA BRANCO 0,45", material: "BRANCO TX", thickness: 15, meters: 8.25 },
    { tape: "FITA CARVALHO 1 mm", material: "CARVALHO", thickness: 18, meters: 4.25 },
  ],
};

describe("lista de materiais para impressão / PDF", () => {
  const info = {
    projectName: "Obra Residencial",
    client: "Cliente Teste",
    projectRef: "2026-11",
    issuedAt: new Date("2026-11-03T15:00:00.000Z"),
  };

  it("reproduz exatamente os grupos e totais de chapas e fitas usados pela aba Materiais", () => {
    const html = materialsListHtml(sheets, tapes, info);
    expect(html).toContain("Lista de materiais");
    expect(html).toContain("Obra Residencial");
    expect(html).toContain("Cliente Teste");
    expect(html).toContain("2026-11");
    expect(html).toContain("Chapas por material e espessura");
    expect(html).toContain("Fitas de borda por material e espessura");
    expect(html).toContain("<th>Chapas</th>");
    expect(html).toContain("<th>Área/chapa (m²)</th>");
    expect(html).toContain('<td class="num">3</td>');
    expect(html).toContain('<td class="num">15,12</td>');
    expect(html).toContain('<td class="num">12,50</td>');
    expect(html).toContain("FITA BRANCO 0,45");
    expect(html).toContain("FITA CARVALHO 1 mm");
    expect(html).toContain("8,25");
    expect(html).toContain("4,25");
    expect(html).not.toContain("Nesting não gerado");
    expect(html).toContain("@page { size: A4 portrait;");
    expect(html).toContain("window.print()");
  });

  it("sem nesting distingue área estimada de quantidade física de chapas", () => {
    const estimated: SheetSummary = {
      estimated: true,
      totalSheets: 0,
      totalAreaM2: 4.5,
      groups: [{ material: "MDF CRU", thickness: 15, sheetCount: 0, areaPerSheetM2: null, totalAreaM2: 4.5 }],
    };
    const html = materialsListHtml(estimated, tapes, info);
    expect(html).toContain("Nesting não gerado");
    expect(html).toContain("A quantidade de chapas não foi calculada");
    expect(html).toContain("<th>Área das peças (m²)</th>");
    expect(html).toContain("Total estimado");
    expect(html).toContain("4,50");
    expect(html).not.toContain("<th>Chapas</th>");
    expect(html).not.toContain("<th>Área/chapa (m²)</th>");
  });

  it("protege dados editáveis contra HTML não confiável", () => {
    const html = materialsListHtml(
      { ...sheets, groups: [{ ...sheets.groups[0]!, material: '<img src=x onerror=alert(1)>' }] },
      { ...tapes, groups: [{ ...tapes.groups[0]!, tape: "<script>alert('tape')</script>" }] },
      { ...info, projectName: '<script>alert("project")</script>', client: 'Cliente & Cia <A>', projectRef: '"001"' },
    );
    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain("<script>alert");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(html).toContain("&lt;script&gt;alert(&#39;tape&#39;)&lt;/script&gt;");
    expect(html).toContain("Cliente &amp; Cia &lt;A&gt;");
    expect(html).toContain("&quot;001&quot;");
  });

  it("quando uma categoria está vazia, não inventa consumo ou dados", () => {
    const html = materialsListHtml(
      { groups: [], totalSheets: 0, totalAreaM2: 0, estimated: true },
      { groups: [], totalMeters: 0 },
      { projectName: "" },
    );
    expect(html).toContain("NÃO INFORMADO");
    expect(html).toContain("Nenhuma chapa ou peça com dimensão válida.");
    expect(html).toContain("Nenhuma fita de borda marcada nas peças.");
    expect(html).not.toContain("Nenhum material cadastrado: 1");
  });
});
