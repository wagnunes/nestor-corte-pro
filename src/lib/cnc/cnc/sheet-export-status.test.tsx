import {describe,expect,it} from "vitest";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {SheetExportStatusSelect} from "@/components/cnc/SheetExportStatusSelect";
import {sheetExportStatus,SHEET_EXPORT_STATUS_LABELS} from "./sheet-export-status";

const sheets=[
  {filename:"BRANCO_TX_15MM_01.tap",text:"G90\nG1..."},
  {filename:"BRANCO_TX_15MM_02.tap",text:null},
  {filename:"BEIGE_MATT_18MM_01.tap",text:"G90\nG1..."},
];

describe("Simulação e exportação — status de cada chapa no seletor TAP",()=>{
  it("verde somente se o TAP é válido e a liberação geral está aprovada",()=>{
    expect(sheetExportStatus(sheets[0]!,true)).toBe("released");
    expect(sheetExportStatus(sheets[2]!,true)).toBe("released");
    expect(SHEET_EXPORT_STATUS_LABELS.released).toContain("Liberada");
  });
  it("TAP inválido é vermelho, mesmo com projeto liberado",()=>{
    expect(sheetExportStatus(sheets[1]!,true)).toBe("blocked-tap");
    expect(SHEET_EXPORT_STATUS_LABELS["blocked-tap"]).toContain("Bloqueada");
  });
  it("bloqueio global mantém todas as chapas vermelhas, mesmo com TAP gerado",()=>{
    expect(sheets.map(s=>sheetExportStatus(s,false))).toEqual([
      "blocked-project","blocked-tap","blocked-project",
    ]);
    expect(SHEET_EXPORT_STATUS_LABELS["blocked-project"]).toContain("projeto");
  });
  it("cabeçalho do seletor tem fundo verde esmaecido e nome acessível quando liberado",()=>{
    const html=renderToStaticMarkup(createElement(SheetExportStatusSelect,{
      results:sheets,selectedIndex:0,onSelectedIndexChange:()=>{},projectCanExport:true,
    }));
    expect(html).toContain('aria-label="Selecionar chapa"');
    expect(html).toContain("bg-success/10");
    expect(html).toContain("border-success/45");
    expect(html).toContain("2 de 3 chapas liberadas");
  });
  it("selecionada inválida usa fundo vermelho esmaecido, independente das outras chapas",()=>{
    const html=renderToStaticMarkup(createElement(SheetExportStatusSelect,{
      results:sheets,selectedIndex:1,onSelectedIndexChange:()=>{},projectCanExport:true,
    }));
    expect(html).toContain("bg-critical/10");
    expect(html).toContain("border-critical/45");
    expect(html).toContain("2 de 3 chapas liberadas");
  });
  it("com gate geral bloqueado até a chapa com TAP gerado fica vermelha",()=>{
    const html=renderToStaticMarkup(createElement(SheetExportStatusSelect,{
      results:sheets,selectedIndex:0,onSelectedIndexChange:()=>{},projectCanExport:false,
    }));
    expect(html).toContain("bg-critical/10");
    expect(html).toContain("0 de 3 chapas liberadas");
  });
  it("sem chapas, não renderiza seletor, sem confundir estado vazio com liberado",()=>{
    expect(renderToStaticMarkup(createElement(SheetExportStatusSelect,{
      results:[],selectedIndex:0,onSelectedIndexChange:()=>{},projectCanExport:true,
    }))).toBe("");
  });
});
