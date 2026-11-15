import {describe,expect,it} from "vitest";
import {inspectFelderDxfDrillLayer,parseDxfPieces} from "./dxf-import";
import {buildFormat4ProfitH100} from "./format4-f4g";
import {defaultProject} from "./demo";

const dx=(pairs:(string|number)[])=>pairs.join("\n")+"\n";
const sample=dx([
  0,"SECTION",2,"ENTITIES",
  0,"LWPOLYLINE",8,"0",90,4,70,1,
  10,0,20,0,10,100,20,0,10,100,20,100,10,0,20,100,
  0,"CIRCLE",8,"D%Z#-8%T%R",10,25,20,25,40,1.5,
  0,"CIRCLE",8,"D%T#1125%Z#-8%R#",10,50,20,50,40,4,
  0,"CIRCLE",8,"0",10,75,20,75,40,2,
  0,"ENDSEC",0,"EOF",
]);

describe("DXF Felder: parametros documentais de furação por camadas",()=>{
  it("interpreta literalmente os parâmetros Z/T/R dos exemplos sem atribuir ferramenta",()=>{
    expect(inspectFelderDxfDrillLayer("D%Z#-8%T%R")).toEqual({
      rawLayer:"D%Z#-8%T%R",rawZ:"-8",rawToolCode:null,hasRMarker:true,
    });
    expect(inspectFelderDxfDrillLayer("D%T#1125%Z#-8%R#")).toEqual({
      rawLayer:"D%T#1125%Z#-8%R#",rawZ:"-8",rawToolCode:"1125",hasRMarker:true,
    });
    expect(inspectFelderDxfDrillLayer("D%Z#-15.2%T%R")?.rawZ).toBe("-15.2");
    expect(inspectFelderDxfDrillLayer("FF%T%R%S%A")).toBeNull();
  });
  it("importa os círculos preservando Ø3 e Ø8, sem adivinhar Z ou cego/passante",()=>{
    const {pieces,warnings}=parseDxfPieces(sample,"DRILL_15mm.dxf");
    expect(pieces).toHaveLength(1);
    const ops=pieces[0]!.operations;
    expect(ops.map(o=>o.diameter)).toEqual([3,8,4]);
    expect(ops[0]).toMatchObject({type:"HOLE",face:"unknown",depth:null,
      metadata:{format4DxfLayerZRaw:"-8",format4DxfLayerUnverified:true}});
    expect(ops[1]).toMatchObject({type:"HOLE",depth:null,
      metadata:{format4DxfLayerToolCode:"1125"}});
    // Círculos sem convenção Felder permanecem como eram no importador DXF.
    expect(ops[2]).toMatchObject({type:"THROUGH_HOLE",diameter:4,depth:15});
    expect(warnings.filter(w=>w.includes("camada Felder"))).toHaveLength(2);
    expect(warnings.join(" ")).toContain("sem interpretar profundidade");
  });
  it("não usa parâmetros Z não homologados para liberar comandos Ø3 no F4G",()=>{
    const parsed=parseDxfPieces(sample,"DRILL_15mm.dxf");
    const result=buildFormat4ProfitH100(defaultProject(),parsed.pieces);
    expect(result.programs).toHaveLength(0);
    expect(result.blocked.length).toBeGreaterThan(0);
    expect(result.programs.every(p=>!p.text.includes("G90G81D3"))).toBe(true);
    expect(parsed.pieces[0]!.operations[0]?.diameter).toBe(3);
  });
});
