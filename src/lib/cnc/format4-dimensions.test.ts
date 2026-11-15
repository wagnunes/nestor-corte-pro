import {describe,expect,it} from "vitest";
import JSZip from "jszip";
import {defaultProject} from "./demo";
import {buildFormat4ProfitH100,buildFormat4ProfitH100Complete,
  format4ProfitH100Zip} from "./format4-f4g";
import {validateFormat4Export} from "./format4-validator";
import {format4XlsxDimensions,format4XlsxDimensionMode} from "./format4-dimensions";
import type {Piece,Project} from "./types";

const piece=(code:string,length:number,width:number):Piece=>({
  id:"id-"+code,code,name:code,material:"MDF",width:length,height:width,
  thickness:15,quantity:1,grainDirection:"none",rotationLocked:false,face:"TOP",
  edgeBanding:{top:false,bottom:false,left:false,right:false},
  origin:{file:"lote (5)",line:1,jsonPath:null},operations:[],
});
const project=(legacy=false):Project=>{
  const p=defaultProject();
  p.settings.felderXlsxDimensionMode=legacy?"LEGACY_INTEGER":"EXACT_MM";
  return p;
};
const audit=async(p:Project,pieces:Piece[])=>{
  const result=buildFormat4ProfitH100Complete(p,pieces);
  const blob=await format4ProfitH100Zip(result);
  const zip=await JSZip.loadAsync(await blob.arrayBuffer());
  const XLSX=await import("xlsx");
  const bytes=await zip.file("F4G/Lista de pecas Felder.xlsx")!.async("uint8array");
  const book=XLSX.read(bytes,{type:"array"});
  const rows=XLSX.utils.sheet_to_json<Record<string,string|number>>(
    book.Sheets[book.SheetNames[0]!]!,
  );
  const dimensional=await zip.file("F4G_CONFRONTO_DIMENSOES_F4G_XLSX.csv")!.async("string");
  const summary=await zip.file("F4G_RESUMO_PRECISAO_DIMENSIONAL.csv")!.async("string");
  return {result,zip,rows,dimensional,summary};
};
describe("F4Integrate - sincronismo dimensional F4G/XLSX",()=>{
  it("usa medidas físicas e decimais como padrão, sem modificar G241/G81 nem a geometria",async()=>{
    const p=defaultProject();
    expect(format4XlsxDimensionMode(p)).toBe("EXACT_MM");
    const {result,rows,dimensional,summary}=await audit(p,[
      piece("9532",683,741.5),piece("11184",997.5,415),
      piece("A3",645.8,360.125),
    ]);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({ProgramName:"9532.f4g",Length:683,Width:741.5});
    expect(rows[1]).toMatchObject({ProgramName:"11184.f4g",Length:997.5,Width:415});
    expect(rows[2]).toMatchObject({Length:645.8,Width:360.125});
    expect(result.programs[0]?.text).toContain("l=683\r\nh=741.5\r\n");
    expect(result.programs[0]?.sheetRow[6]).toBe(683);
    expect(result.programs[0]?.sheetRow[7]).toBe(741.5);
    expect(result.programs[0]?.xlsxDimensionMode).toBe("EXACT_MM");
    expect(result.blocked).toHaveLength(0);
    expect(validateFormat4Export(result).hasBlockingErrors).toBe(false);
    expect(dimensional).toContain('"9532.f4g";"683";"741.5";"683";"741.5";"0";"0";"EXACT_MM";"DIMENSOES_IDENTICAS"');
    expect(summary).toContain('"dimensoes_identicas";"3"');
    expect(summary).toContain('"erros_dimensionais";"0"');
  });
  it("modo legado não silencia truncamentos, mantém padrões originais 19 colunas",async()=>{
    const {result,rows,dimensional,summary}=await audit(project(true),[
      piece("9532",683,741.5),piece("11184",997.5,415),
    ]);
    expect(rows[0]).toMatchObject({Length:683,Width:741});
    expect(rows[1]).toMatchObject({Length:997,Width:415});
    expect(result.programs[0]?.sheetRow).toHaveLength(19);
    expect(result.programs[0]?.text).toContain("h=741.5\r\n");
    const findings=validateFormat4Export(result);
    expect(findings.hasBlockingErrors).toBe(false);
    expect(findings.issues.filter(i=>i.code==="XLSX_LEGACY_DIMENSION_LOSS")).toHaveLength(2);
    expect(dimensional).toContain('"LEGACY_INTEGER";"TRUNCAMENTO_LEGADO_EXPLICITO"');
    expect(summary).toContain('"divergencia_legada_declarada";"2"');
    expect(summary).toContain('"erros_dimensionais";"0"');
  });
  it("validador rejeita XLSX diferente do F4G no modo exato, mesmo que o rótulo esteja certo",()=>{
    const result=buildFormat4ProfitH100(defaultProject(),[piece("9532",683,741.5)]);
    result.programs[0]!.sheetRow[7]=741;
    const report=validateFormat4Export(result);
    expect(report.hasBlockingErrors).toBe(true);
    expect(report.issues.map(issue=>issue.code)).toContain("XLSX_DIMENSIONS");
  });
  it("validador rejeita modo legado com dimensões que não correspondam ao truncamento declarado",()=>{
    const result=buildFormat4ProfitH100(project(true),[piece("9532",683,741.5)]);
    result.programs[0]!.sheetRow[7]=739;
    const report=validateFormat4Export(result);
    expect(report.hasBlockingErrors).toBe(true);
    expect(report.issues.map(issue=>issue.code)).toContain("XLSX_DIMENSIONS");
  });
  it("em lote de 69 programas reduz 31 divergências numéricas a zero no modo exato",async()=>{
    const list=Array.from({length:69},(_,i)=>piece(String(9000+i),
      i<31?683+(i%5)*0.5:683,
      i<31?741.5:741,
    ));
    const exact=await audit(project(false),list);
    expect(exact.result.programs).toHaveLength(69);
    expect(exact.summary).toContain('"dimensoes_identicas";"69"');
    expect(exact.summary).toContain('"divergencia_legada_declarada";"0"');
    const legacy=await audit(project(true),list);
    expect(legacy.result.programs).toHaveLength(69);
    expect(legacy.summary).toContain('"divergencia_legada_declarada";"31"');
    expect(legacy.summary).toContain('"dimensoes_identicas";"38"');
  });
  it("planilha de rascunhos segue a mesma precisão sem gerar comandos CNC",async()=>{
    const p=piece("PENDENTE",683,741.5);
    p.operations=[{
      id:"ch",pieceId:p.id,type:"CHANNEL",face:"TOP",x:40,y:50,
      width:100,height:7,diameter:null,depth:8,angle:0,tool:null,metadata:{},
    }];
    const result=buildFormat4ProfitH100Complete(project(false),[p]);
    expect(result.programs).toHaveLength(0);
    expect(result.reviewDrafts).toHaveLength(1);
    expect(result.reviewDrafts?.[0]?.sheetRow?.slice(6,8)).toEqual([683,741.5]);
    const legacy=buildFormat4ProfitH100Complete(project(true),[p]);
    expect(legacy.reviewDrafts?.[0]?.sheetRow?.slice(6,8)).toEqual([683,741]);
  });
  it("round-trip 3 casas: o mesmo valor numérico aparece no XLSX e no F4G",()=>{
    const [l,w]=format4XlsxDimensions(1234.5678,456.0001,"EXACT_MM");
    expect([l,w]).toEqual([1234.568,456]);
    const result=buildFormat4ProfitH100(defaultProject(),[piece("R",1234.5678,456.0001)]);
    expect(result.programs[0]?.text).toContain("l=1234.568\r\nh=456\r\n");
    expect(result.programs[0]?.sheetRow.slice(6,8)).toEqual([1234.568,456]);
  });
});
