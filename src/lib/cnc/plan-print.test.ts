import { describe, expect, it } from "vitest";
import { defaultProject } from "./demo";
import { planHtml, sheetPlanSvg } from "./plan-sheet";
import { printMaterialGroups, printMaterialKey, sheetsForPrint } from "./plan-print";
import type { NestedSheet, NestingResult } from "./types";

const sheet = (index: number, material: string | null, thickness: number | null): NestedSheet => ({
  index, materialIndex: index, material, thickness, width: 1840, height: 2740,
  items: [], usedArea: 0, usableArea: 5000000, utilization: 0,
});
const sheets = [sheet(1, "Branco TX", 15), sheet(2, "Carvalho", 18), sheet(3, "Branco TX", 15), sheet(4, "Branco TX", 25)];
const nesting: NestingResult = { sheets, unplaced: [], totalPieces: 0, averageUtilization: 0, createdAt: "2026-12-27" };

describe("Impressão do plano por materiais", () => {
  it("agrupa materiais e separa espessuras com a contagem de páginas", () => {
    expect(printMaterialGroups(sheets).map(group => [group.label, group.count])).toEqual([
      ["Branco TX · 15 mm", 2], ["Carvalho · 18 mm", 1], ["Branco TX · 25 mm", 1],
    ]);
  });
  it("seleciona todas as páginas de um material mantendo a ordem e os índices", () => {
    expect(sheetsForPrint(sheets, [printMaterialKey(sheets[0]!)]).map(s => s.index)).toEqual([1, 3]);
  });
  it("permite selecionar mais de um material", () => {
    expect(sheetsForPrint(sheets, [printMaterialKey(sheets[0]!), printMaterialKey(sheets[1]!)]).map(s => s.index)).toEqual([1, 2, 3]);
  });
  it("sem seleção não imprime páginas nem trata uma chave removida como todos", () => {
    expect(sheetsForPrint(sheets, [])).toEqual([]);
    expect(sheetsForPrint(sheets, ["removido"])).toEqual([]);
  });
  it("não inventa material ou espessura e distingue null de texto literal", () => {
    const missing = sheet(5, null, null);
    expect(printMaterialGroups([missing])[0]?.label).toBe("NÃO INFORMADO · Espessura NÃO INFORMADA");
    expect(printMaterialKey(missing)).not.toBe(printMaterialKey(sheet(6, "NÃO INFORMADO", null)));
  });
  it("gera só os SVGs selecionados sem regravar plano ou mudar cabeçalhos", () => {
    const before = JSON.stringify(nesting);
    const project = defaultProject();
    const selected = sheetsForPrint(sheets, [printMaterialKey(sheets[0]!)]);
    const html = planHtml(project, [], nesting, {}, selected);
    expect(html.match(/<section class="page">/g)).toHaveLength(2);
    for (const s of selected) expect(html).toContain(sheetPlanSvg(project, [], s, sheets.length));
    expect(html).not.toContain(sheetPlanSvg(project, [], sheets[1]!, sheets.length));
    expect(JSON.stringify(nesting)).toBe(before);
  });
  it("a opção padrão continua imprimindo todas as chapas", () => {
    expect(planHtml(defaultProject(), [], nesting).match(/<section class="page">/g)).toHaveLength(4);
  });
});