import {describe,expect,it} from "vitest";
import JSZip from "jszip";
import {defaultProject} from "./demo";
import type {Piece} from "./types";
import {buildFormat4ProfitH100,buildFormat4ProfitH100Complete,format4ProfitH100Zip} from "./format4-f4g";
import {auditFormat4F4NestImport,format4F4NestImportCsv,format4F4NestImportReadme} from "./format4-f4nest-compat";

const p=(code:string,width:number,height:number):Piece=>({
  id:code,code,name:"PECA "+code,material:"MDF",width,height,thickness:15,
  quantity:2,grainDirection:"none",rotationLocked:false,face:"TOP",
  edgeBanding:{top:false,bottom:false,left:false,right:false},
  origin:{file:"test",line:1,jsonPath:null},operations:[],
});
describe("Auditoria estática de importação F4Nest a partir do exportador F4G",()=>{
  it("confere nome, espessura, dimensão exata, etiquetas e Angle",()=>{
    const result=buildFormat4ProfitH100(defaultProject(),[p("TESTE",645.8,39.47)]);
    const checks=auditFormat4F4NestImport(result.programs);
    expect(checks).toHaveLength(1);
    expect(checks[0]).toMatchObject({
      filename:"TESTE.f4g",programName:"TESTE.f4g",
      lengthF4gMm:645.8,widthF4gMm:39.47,thicknessF4gMm:15,
      lengthXlsxMm:645.8,widthXlsxMm:39.47,
      angle:2,quantity:2,labelMismatches:0,
      xlsxMode:"EXACT_MM",status:"APTO_A_TESTE_DE_IMPORTACAO",issues:[],
    });
    expect(checks[0]?.g241Commands).toBe(1);
    expect(checks[0]?.g81Commands).toBe(0);
  });
  it("truncamento só no modo legado é revisão explícita, não aceitação silenciosa",()=>{
    const proj=defaultProject();proj.settings.felderXlsxDimensionMode="LEGACY_INTEGER";
    const result=buildFormat4ProfitH100(proj,[p("TRUNC",645.8,39.47)]);
    const checks=auditFormat4F4NestImport(result.programs);
    expect(checks[0]).toMatchObject({
      lengthF4gMm:645.8,widthF4gMm:39.47,
      lengthXlsxMm:645,widthXlsxMm:39,
      status:"REVISAR_PRECISAO_LEGADA",
    });
    expect(checks[0]?.issues).toEqual(["PRECISAO_TRUNCADA_MODO_LEGADO"]);
  });
  it("detecta corrupção de nome e rótulos, sem alterar o programa",()=>{
    const result=buildFormat4ProfitH100(defaultProject(),[p("A",500,200)]);
    const prog=result.programs[0]!;
    const original=prog.text;
    const bad={...prog,sheetRow:[...prog.sheetRow]};
    bad.sheetRow[1]="OUTRO.f4g";
    bad.sheetRow[10]='id="OUTRO"';
    const check=auditFormat4F4NestImport([bad])[0]!;
    expect(check.status).toBe("CORRIGIR_ESTRUTURA");
    expect(check.issues).toContain("PROGRAMNAME_NAO_COINCIDE_F4G");
    expect(check.issues).toContain("ROTULO_F4G_XLSX_DIVERGENTE_ID");
    expect(prog.text).toBe(original);
  });
  it("mesmo sem peça há relatório legível e aviso de teste real de formato Excel",()=>{
    const checks=auditFormat4F4NestImport([]);
    expect(format4F4NestImportCsv(checks).split("\r\n")).toHaveLength(1);
    const readme=format4F4NestImportReadme(checks,2);
    expect(readme).toContain("HSSFWorkbook");
    expect(readme).toContain(".xlsx");
    expect(readme).toContain("NAO prova");
    expect(readme).toContain("Pecas sem F4G operacional completo (revisao separada): 2");
  });
  it("inclui a pré-auditoria em cada ZIP, sem mover programas, alterar XLSX ou G81",async()=>{
    const piece=p("PI",645.8,39.47);
    const snapshot=JSON.stringify(piece);
    const project=defaultProject();
    const result=buildFormat4ProfitH100Complete(project,[piece]);
    const z=await JSZip.loadAsync(await (await format4ProfitH100Zip(result)).arrayBuffer());
    const csv=await z.file("F4NEST_COMPATIBILIDADE_F4G_EXCEL.csv")!.async("string");
    expect(csv).toContain('"PI.f4g"');
    expect(csv).toContain("APTO_A_TESTE_DE_IMPORTACAO");
    expect((await z.file("F4NEST_COMPATIBILIDADE_LEIA.txt")!.async("string")))
      .toContain("config usa rbImport");
    expect(z.file("F4G/PI.f4g")).not.toBeNull();
    expect(z.file("F4G/Lista de pecas Felder.xlsx")).not.toBeNull();
    expect(z.file("F4G/Lista de pecas Felder.xls")).toBeNull();
    expect(JSON.stringify(piece)).toBe(snapshot);
  });
});
