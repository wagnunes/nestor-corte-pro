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
  ])("preserva %s como evidência e aplica marcação autorizada de 2 mm", (command,rawZ,zNumber)=>{
    const g81=parseF4gG81Line(command);
    expect(g81).toMatchObject({modifier:1,zExpression:rawZ,algebraicZ:zNumber,simpleBlindZ:false});
    const {piece,warnings}=parseF4g(head+command,"gabster.f4g");
    expect(piece.operations).toHaveLength(1);
    expect(piece.operations[0]).toMatchObject({
      type:"BLIND_HOLE",depth:2,face:"TOP",
      metadata:{format4G81Modifier:1,format4ZExpression:rawZ,format4ZAlgebraic:zNumber,format4G81Unverified:false},
    });
    expect(piece.operations[0]!.metadata["format4RawG81"]).toBe(command);
    expect(warnings).toHaveLength(1);
    const operation = piece.operations[0];
    if (!operation) throw new Error("Marcação não importada");
    expect(explainF4gOperation(operation,416,425,15)).toBeNull();
  });

  it("reconhece a ordem original alternativa do subroutine_demo.f4g, sem modificar D5",()=>{
    const command="G90G81X100Y0Z-5D5;0U0";
    const fields=parseF4gG81Line(command);
    expect(fields).toMatchObject({diameterMm:5,modifier:0,xMm:100,yMm:0,
      xExpression:"100",yExpression:"0",zExpression:"-5",simpleBlindZ:true});
    const original=parseF4g(head+command,"subroutine_demo.f4g");
    expect(original.piece.operations[0]).toMatchObject({
      type:"BLIND_HOLE",diameter:5,depth:5,x:100,y:0,face:"TOP",
    });
  });
  it("preserva expressões do while_demo e parametrical_programming_demo sem resolver coordenadas",()=>{
    for(const command of [
      "G90G81X(i)Y(y/2)Z-5D5;0U0",
      "G90G81D5;0X(x-10)Y(y-10)Z-5U0",
    ]){
      const fields=parseF4gG81Line(command);
      expect(fields).toMatchObject({diameterMm:5,modifier:0,algebraicZ:-5,
        xMm:null,yMm:null,simpleBlindZ:false});
      const parsed=parseF4g(head+command,"example.f4g");
      expect(parsed.piece.operations[0]).toMatchObject({
        type:"HOLE",diameter:5,depth:null,face:"unknown",
        metadata:{format4G81Unverified:true},
      });
      expect(parsed.piece.operations[0]?.metadata["format4RawG81"]).toBe(command);
    }
  });
  it("lê o G91 relativo do do until sem convertê-lo em furo absoluto",()=>{
    const command="G91G81D5;0X10Y10Z-5U0";
    const fields=parseF4gG81Line(command);
    expect(fields).toMatchObject({relativeCoordinates:true,diameterMm:5,
      xMm:10,yMm:10,zExpression:"-5",simpleBlindZ:false});
    const imported=parseF4g(head+command,"do_until_demo.f4g");
    expect(imported.piece.operations[0]).toMatchObject({type:"HOLE",depth:null,
      face:"unknown",metadata:{format4G81Unverified:true}});
  });
  it("mantém diâmetro Ø3 sem conversão ao aplicar marcação",()=>{
    const alt="G90G81X100Y20Z-15+5D3;1U0";
    expect(parseF4gG81Line(alt)).toMatchObject({diameterMm:3,modifier:1,
      simpleBlindZ:false,zExpression:"-15+5"});
    const imported=parseF4g(head+alt,"exemplo.f4g");
    expect(imported.piece.operations[0]).toMatchObject({diameter:3,
      type:"BLIND_HOLE",depth:2,face:"TOP"});
  });
  it("não trata Z composto em ;0 como profundidade de usinagem",()=>{
    const {piece}=parseF4g(head+"G90G81D4;0X15Y15Z-10+5F2000U0S6000","x.f4g");
    expect(piece.operations[0]).toMatchObject({type:"BLIND_HOLE",depth:2,metadata:{format4ZExpression:"-10+5"}});
  });

  it("preserva G81 incompleto como CUSTOM bloqueável e não descarta operação ativa",()=>{
    const {piece,warnings}=parseF4g(head+"G90G81D4;1X15Y15Z(t-1)F2000U0S6000","x.f4g");
    expect(piece.operations[0]).toMatchObject({type:"BLIND_HOLE",depth:2,metadata:{format4ZExpression:"(t-1)"}});
    expect(warnings).toHaveLength(1);
    const broken=parseF4g(head+"G90G81D4;1X15Y15F2000U0S6000","x.f4g");
    expect(broken.piece.operations[0]).toMatchObject({type:"BLIND_HOLE",depth:2,metadata:{format4ZExpression:null}});
    expect(broken.warnings).toHaveLength(1);
  });
});
