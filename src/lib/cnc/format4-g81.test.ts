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

  it("227438: classifica os quatro furos Ø4 como passantes nominais sem homologar comando de máquina",()=>{
    const header = ["[header]", "l=1203", "h=600", "t=15", "isinch=0", "offsetz=0", "[/header]", ""].join("\n");
    const commands = [
      "G90G81D4;1X7.75Y50Z-15.5+5.5F2000U0S6000",
      "G90G81D4;1X7.75Y550Z-15.5+5.5F2000U0S6000",
      "G90G81D4;1X1195.25Y50Z-15.5+5.5F2000U0S6000",
      "G90G81D4;1X1195.25Y550Z-15.5+5.5F2000U0S6000",
    ];
    const originalChannel = "G90G231T1004X-3Y582Z-8U1K1209P7R3O0W1S0;20";
    const {piece,warnings}=parseF4g(header+[originalChannel,...commands].join("\n"),"227438.f4g");
    expect(piece).toMatchObject({width:1203,height:600,thickness:15});
    const holes=piece.operations.filter(op=>op.type==="THROUGH_HOLE");
    expect(holes).toHaveLength(4);
    expect(piece.operations.filter(op=>op.type==="BLIND_HOLE")).toHaveLength(0);
    const xy=[[7.75,50],[7.75,550],[1195.25,50],[1195.25,550]];
    holes.forEach((op,i)=>{
      expect(op).toMatchObject({diameter:4,depth:15,x:xy[i]![0],y:xy[i]![1],face:"TOP",
        metadata:{format4G81Modifier:1,format4ZExpression:"-15.5+5.5",format4ZAlgebraic:-10,
          format4G81Unverified:true,format4ThroughImportReference:"227438.f4g",format4ThroughNominalDepth:true}});
      expect(op.metadata["format4RawG81"]).toBe(commands[i]);
      expect(op.metadata["format4MarkingDepthDefault"]).toBeUndefined();
      expect(explainF4gOperation(op,1203,600,15)).not.toBeNull();
    });
    expect(piece.operations.find(op=>op.type==="CHANNEL")).toMatchObject({depth:8});
    expect(warnings.filter(w=>w.includes("identificado como passante"))).toHaveLength(4);
  });

  it("limita a exceção à variante Ø4;1, métrica, 15 mm e Z correspondente",()=>{
    const command="G90G81D4;1X25Y25Z-15.5+5.5F2000U0S6000";
    expect(parseF4g(head+command,"outro.f4g").piece.operations[0]).toMatchObject({type:"THROUGH_HOLE",depth:15});
    for(const [h,cmd] of [
      [head.replace("t=15","t=18"),command],
      [head,command.replace("D4;1","D3;1")],
      [head,command.replace("Z-15.5+5.5","Z+5")],
      [head.replace("isinch=0","isinch=0\noffsetz=1"),command],
    ] as const){
      expect(parseF4g(h+cmd,"outra-marcacao.f4g").piece.operations[0]).toMatchObject({type:"BLIND_HOLE",depth:2});
    }
    expect(parseF4g(head+command.replace("G90","G91"),"relativo.f4g").piece.operations[0]).toMatchObject({type:"HOLE",depth:null});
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
