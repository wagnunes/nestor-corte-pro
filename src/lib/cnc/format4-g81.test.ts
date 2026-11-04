import { describe, expect, it } from "vitest";
import { parseF4gG81Line } from "./format4-g81";
import { parseF4g } from "./f4g-import";
import { explainF4gOperation } from "./format4-operation-proof";

const head = ["[header]", "l=416", "h=425", "t=15", "isinch=0", "[/header]", ""].join(String.fromCharCode(10));

describe("Gabster/F4Integrate: G81 preservado sem inferência não homologada",()=>{
  it("interpreta literalmente apenas ;0 Z negativo simples, sem escolher ferramenta",()=>{
    const s = parseF4gG81Line("G90G81D35;0X100Y22Z-13F2000U0S6000");
    expect(s).toMatchObject({diameterMm:35,modifier:0,xMm:100,yMm:22,zExpression:"-13",algebraicZ:-13,simpleBlindZ:true});
    const piece = parseF4g(head+"G90G81D35;0X100Y22Z-13F2000U0S6000","gabster.f4g").piece;
    expect(piece.operations[0]).toMatchObject({type:"BLIND_HOLE",depth:13,face:"TOP"});
  });

  it.each([
    ["G90G81D4;1X7.25Y25Z-15.5+5.5F2000U0S6000","-15.5+5.5",-10],
    ["G90G81D4;1X7.25Y25Z+5F2000U0S6000","+5",5],
    ["G90G81D4;1X7.25Y25Z5F2000U0S6000","5",5],
    ["G90G81D4;1X7,25Y25Z-3+5,5F2000U0S6000","-3+5.5",2.5],
  ])("preserva %s sem atribuir profundidade física", (command,rawZ,zNumber)=>{
    const g81=parseF4gG81Line(command);
    expect(g81).toMatchObject({modifier:1,zExpression:rawZ,algebraicZ:zNumber,simpleBlindZ:false});
    const {piece,warnings}=parseF4g(head+command,"gabster.f4g");
    expect(piece.operations).toHaveLength(1);
    expect(piece.operations[0]).toMatchObject({
      type:"HOLE",depth:null,face:"unknown",
      metadata:{format4G81Modifier:1,format4ZExpression:rawZ,format4ZAlgebraic:zNumber,format4G81Unverified:true},
    });
    expect(piece.operations[0]!.metadata["format4RawG81"]).toBe(command);
    expect(warnings.some(w=>w.includes("G81")&&w.includes("homologada"))).toBe(true);
    expect(explainF4gOperation(piece.operations[0]!,416,425,15)).toContain("não");
  });

  it("não trata Z composto em ;0 como profundidade de usinagem",()=>{
    const {piece}=parseF4g(head+"G90G81D4;0X15Y15Z-10+5F2000U0S6000","x.f4g");
    expect(piece.operations[0]).toMatchObject({type:"HOLE",depth:null,metadata:{format4ZExpression:"-10+5"}});
  });

  it("preserva G81 incompleto como CUSTOM bloqueável e não descarta operação ativa",()=>{
    const {piece,warnings}=parseF4g(head+"G90G81D4;1X15Y15Z(t-1)F2000U0S6000","x.f4g");
    expect(piece.operations[0]).toMatchObject({type:"HOLE",depth:null,metadata:{format4ZExpression:"(t-1)"}});
    expect(warnings).toHaveLength(1);
    const broken=parseF4g(head+"G90G81D4;1X15Y15F2000U0S6000","x.f4g");
    expect(broken.piece.operations[0]).toMatchObject({type:"CUSTOM",metadata:{format4UnsupportedCommand:"G81"}});
    expect(broken.warnings).toHaveLength(1);
  });
});
