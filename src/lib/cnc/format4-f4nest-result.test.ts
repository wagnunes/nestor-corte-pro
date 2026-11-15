import {describe,expect,it} from "vitest";
import JSZip from "jszip";
import type {Piece} from "./types";
import {defaultProject} from "./demo";
import {buildFormat4ProfitH100,buildFormat4ProfitH100Complete,format4ProfitH100Zip} from "./format4-f4g";
import {parseFormat4F4NestResult,auditFormat4F4NestResult,
  format4F4NestResultCsv,format4F4NestResultSummary} from "./format4-f4nest-result";

const piece=(code:string,l:number,h:number):Piece=>({
  id:code,code,name:code,material:"AREIA_18MM",width:l,height:h,
  thickness:18.5,quantity:1,grainDirection:"none",rotationLocked:false,
  face:"TOP",edgeBanding:{top:false,bottom:false,left:false,right:false},
  origin:{file:"test",line:1,jsonPath:null},operations:[],
});
const xml=(secondY=1039)=>
  '<?xml version="1.0" encoding="utf-8"?>'+
  '<ResultProject xmlns:F4Nest="UserProject">'+
  '<NameNoExt>AREIA_18MM</NameNoExt>'+
  '<NesterSettings><Spacing>3.5</Spacing></NesterSettings>'+
  '<PrjParameters><DistanceFromEdges>15</DistanceFromEdges>'+
  '<DistanceBetweenToolpath>7</DistanceBetweenToolpath></PrjParameters>'+
  '<Bins><ResultProjectBin><PanelCode>AREIA_18MM</PanelCode><BinIndex>1</BinIndex>'+
  '<L>2740</L><H>1840</H><T>18</T><Placements>'+
  '<ResultProjectPlacement><ID>1</ID><Rotation>0</Rotation><Mirror>false</Mirror>'+
  '<L>2470</L><H>650</H><T>18</T>'+
  '<Vector><X>1242</X><Y>332</Y></Vector>'+
  '<Filename>C:\\F4G\\P1.f4g</Filename>'+
  '<FileConfigured><ShortName>P1.f4g</ShortName><GridRow>1</GridRow>'+
  '<Rotation>2</Rotation><Lm>2470</Lm><Hm>650</Hm><Sm>18</Sm>'+
  '<ToolId>1004</ToolId><ToolDia>6</ToolDia></FileConfigured>'+
  '</ResultProjectPlacement>'+
  '<ResultProjectPlacement><ID>2</ID><Rotation>1.5707963267948966</Rotation>'+
  '<L>750</L><H>610</H><T>18</T>'+
  '<Vector><X>312</X><Y>'+secondY+'</Y></Vector>'+
  '<Filename>C:\\F4G\\P2.f4g</Filename>'+
  '<FileConfigured><ShortName>P2.f4g</ShortName><GridRow>2</GridRow>'+
  '<Rotation>2</Rotation><Lm>750</Lm><Hm>610</Hm><Sm>18</Sm>'+
  '<ToolId>1004</ToolId><ToolDia>6</ToolDia></FileConfigured>'+
  '</ResultProjectPlacement></Placements></ResultProjectBin></Bins>'+
  '<NotPlaced/><Measure>false</Measure></ResultProject>';
const input=[piece("P1",2470,650),piece("P2",750,610)];
describe("Retorno real F4Nest .F4Nres",()=>{
  it("lê posições, centros e rotação em radianos sem confundir com Angle 2",()=>{
    const r=parseFormat4F4NestResult(xml());
    expect(r).toMatchObject({projectCode:"AREIA_18MM",binCount:1,placementCount:2,
      spacingMm:3.5,distanceFromEdgesMm:15,distanceBetweenToolpathMm:7});
    expect(r.placements[0]).toMatchObject({filename:"P1.f4g",l:2470,h:650,t:18,
      centerX:1242,centerY:332,configuredAngle:2,gridRow:1,toolId:"1004",toolDia:6,
      bounds:[7,7,2477,657]});
    expect(r.placements[1]?.bounds).toEqual([7,664,617,1414]);
  });
  it("detecta -0.5 mm em todas as espessuras sem alterar F4G",()=>{
    const programs=buildFormat4ProfitH100(defaultProject(),input).programs;
    const before=JSON.stringify(programs);
    const checks=auditFormat4F4NestResult(parseFormat4F4NestResult(xml()),programs);
    expect(checks).toHaveLength(2);
    for(const item of checks)expect(item).toMatchObject({
      thicknessF4Nest:18,thicknessF4g:18.5,thicknessDifferenceMm:-0.5,
      status:"ESPESSURA_DIVERGENTE",
      notices:["ESPESSURA_F4G_DIFERE_RESULTADO_F4NEST"],
      configuredAngle:2,
    });
    expect(checks[0]?.rotationDegrees).toBe(0);
    expect(checks[1]?.rotationDegrees).toBe(90);
    expect(JSON.stringify(programs)).toBe(before);
  });
  it("não inventa dados quando não há F4G correspondente",()=>{
    const checks=auditFormat4F4NestResult(parseFormat4F4NestResult(xml()),[]);
    expect(checks.map(f=>f.status)).toEqual([
      "F4G_SEM_CORRESPONDENCIA","F4G_SEM_CORRESPONDENCIA",
    ]);
    expect(checks.every(f=>f.thicknessF4g===null)).toBe(true);
    expect(format4F4NestResultCsv(checks)).toContain("F4G_SEM_CORRESPONDENCIA");
  });
  it("identifica sobreposição de retângulos calculados após girar 90 graus",()=>{
    const checks=auditFormat4F4NestResult(parseFormat4F4NestResult(xml(400)),
      buildFormat4ProfitH100(defaultProject(),input).programs);
    expect(checks.map(f=>f.status)).toEqual([
      "SOBREPOSICAO_POTENCIAL","SOBREPOSICAO_POTENCIAL",
    ]);
    expect(checks[0]?.notices.join("|")).toContain("SOBREPOSICAO_RETANGULAR_COM_P2.f4g");
  });
  it("rejeita raiz diferente, DTD e documentos incompletos",()=>{
    for(const source of [
      "<other/>",
      "<!DOCTYPE ResultProject><ResultProject><Bins/></ResultProject>",
      "<ResultProject><Bins/>",
    ])expect(()=>parseFormat4F4NestResult(source)).toThrow();
  });
  it("ZIP inclui comparação sem modificar F4G, planilha ou peças",async()=>{
    const before=JSON.stringify(input);
    const result=buildFormat4ProfitH100Complete(defaultProject(),input);
    result.f4nestResultXml=xml();
    const zip=await JSZip.loadAsync(await (await format4ProfitH100Zip(result)).arrayBuffer());
    const csv=await zip.file("F4NEST_RETORNO_COMPARACAO_F4G.csv")!.async("string");
    expect(csv).toContain('"P1.f4g"');
    expect(csv).toContain('"P2.f4g"');
    expect(csv).toContain('"2470";"650";"18";"2470";"650";"18.5";"-0.5"');
    const readme=await zip.file("F4NEST_RETORNO_RESUMO.txt")!.async("string");
    expect(readme).toContain("Divergencia de espessura: 2");
    expect(zip.file("F4G/P1.f4g")).not.toBeNull();
    expect(zip.file("F4G/Lista de pecas Felder.xlsx")).not.toBeNull();
    expect(JSON.stringify(input)).toBe(before);
  });
});
