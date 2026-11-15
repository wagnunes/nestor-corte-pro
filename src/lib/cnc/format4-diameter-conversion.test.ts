import {describe,expect,it} from "vitest";
import JSZip from "jszip";
import {defaultProject} from "./demo";
import {convertFormat4Drills3To4} from "./format4-diameter-conversion";
import {buildFormat4ProfitH100,format4ProfitH100Zip} from "./format4-f4g";
import type {CNCOperation,Piece} from "./types";

const op=(id:string,type:CNCOperation["type"]="BLIND_HOLE",
  patch:Partial<CNCOperation>={}):CNCOperation=>({
  id,pieceId:"p1",type,face:"TOP",x:30,y:25,
  diameter:3,depth:8,width:null,height:null,angle:null,tool:null,
  metadata:{source:"rhex",rhexRawFace:"Upper"},...patch,
});
const piece=(ops:CNCOperation[]):Piece=>({
  id:"p1",code:"TESTE_3_4",name:"TESTE",material:"MDF",width:300,height:200,
  thickness:15,quantity:1,grainDirection:"none",rotationLocked:false,face:"TOP",
  edgeBanding:{top:false,bottom:false,left:false,right:false},
  origin:{file:"original.rhex",line:null,jsonPath:null},operations:ops,
});

describe("F4Integrate — conversão exclusiva Ø3 para Ø4",()=>{
  it("converte os quatro tipos de furo TOP sem mudar centro, face, profundidade nem tipo",()=>{
    const types=["HOLE","DRILLING","BLIND_HOLE","THROUGH_HOLE"] as const;
    const source=piece(types.map((type,i)=>op(`o${i}`,type)));
    const before=JSON.stringify(source);
    const {pieces,conversions}=convertFormat4Drills3To4([source]);
    expect(conversions).toHaveLength(4);
    expect(conversions.map(c=>[c.originalDiameterMm,c.exportDiameterMm])).toEqual(
      types.map(()=>[3,4]));
    expect(pieces[0]?.operations.map(o=>o.diameter)).toEqual([4,4,4,4]);
    expect(pieces[0]?.operations.map(o=>o.type)).toEqual(types);
    expect(pieces[0]?.operations.map(o=>o.depth)).toEqual([8,8,8,8]);
    expect(pieces[0]?.operations.map(o=>o.face)).toEqual(["TOP","TOP","TOP","TOP"]);
    expect(pieces[0]?.operations.map(o=>[o.x,o.y])).toEqual(types.map(()=>[30,25]));
    expect(JSON.stringify(source)).toBe(before);
    expect(pieces[0]).not.toBe(source);
    expect(pieces[0]?.operations[0]).not.toBe(source.operations[0]);
  });

  it("não converte outras faces, canais, furos Ø4 existentes ou diâmetros diferentes",()=>{
    const source=piece([
      op("lower","BLIND_HOLE",{face:"BOTTOM"}),
      op("side","DRILLING",{face:"unknown",metadata:{source:"rhex",rhexRawFace:"Left"}}),
      op("channel","CHANNEL",{width:80,height:3}),
      op("already4","BLIND_HOLE",{diameter:4}),
      op("other","BLIND_HOLE",{diameter:3.02}),
      op("null","BLIND_HOLE",{diameter:null}),
    ]);
    const result=convertFormat4Drills3To4([source]);
    expect(result.conversions).toHaveLength(0);
    expect(result.pieces[0]).toBe(source);
    expect(source.operations.map(o=>o.diameter)).toEqual([3,3,3,4,3.02,null]);
  });

  it("aplica o filtro da face A antes da conversão e não afeta o objeto do projeto",async()=>{
    const original=piece([
      op("upper"),op("lower","BLIND_HOLE",{face:"BOTTOM",metadata:{source:"rhex",rhexRawFace:"Lower"}}),
      op("lateral","BLIND_HOLE",{face:"unknown",metadata:{source:"rhex",rhexRawFace:"Left"}}),
    ]);
    const before=JSON.stringify(original);
    const result=buildFormat4ProfitH100(defaultProject(),[original]);
    expect(result.diameterConversions?.map(c=>c.operationId)).toEqual(["upper"]);
    expect(result.ignoredFaceAHoles?.map(c=>c.operationId)).toEqual(["lower","lateral"]);
    expect(result.programs).toHaveLength(0); // Ø4 cego ainda sem posição no Outfit
    expect(result.blocked[0]?.reason).toContain("NO_OUTFIT_SLOT");
    const zip=await JSZip.loadAsync(await (await format4ProfitH100Zip(result)).arrayBuffer());
    const csv=await zip.file("F4G_CONVERSAO_3_PARA_4.csv")!.async("string");
    expect(csv).toContain('"upper";"BLIND_HOLE";"TOP";"3";"4"');
    expect(csv).not.toContain('"lower";');
    expect(csv).not.toContain('"lateral";');
    expect(JSON.stringify(original)).toBe(before);
  });

  it("mantém furo passante bloqueado, e seu relatório original Ø3 mesmo após preparar Ø4",async()=>{
    const original=piece([op("through","THROUGH_HOLE",{depth:15})]);
    const result=buildFormat4ProfitH100(defaultProject(),[original]);
    expect(result.diameterConversions).toHaveLength(1);
    expect(result.diameterConversions?.[0]).toMatchObject({operationType:"THROUGH_HOLE",
      originalDiameterMm:3,exportDiameterMm:4});
    expect(result.drillFindings?.some(f=>f.code==="THROUGH_NOT_IMPLEMENTED"&&f.diameterMm===4)).toBe(true);
    expect(result.through3mmEvidence).toHaveLength(1);
    expect(result.through3mmEvidence?.[0]?.diameterMm).toBe(3);
    expect(result.blocked).toHaveLength(1);
    expect(result.programs).toHaveLength(0);
    const zip=await JSZip.loadAsync(await (await format4ProfitH100Zip(result)).arrayBuffer());
    const historic=await zip.file("F4G_PASSANTES_3MM_HOMOLOGACAO.csv")!.async("string");
    expect(historic).toContain('"through";"TOP";"3";"15";"NAO_HOMOLOGADO"');
    expect(historic).not.toContain('"through";"TOP";"4"');
    expect(original.operations[0]?.diameter).toBe(3);
  });

  it("gera CSV de conversão mesmo sem peças aptas e nunca produz G81D3",async()=>{
    const result=buildFormat4ProfitH100(defaultProject(),[piece([op("a")])]);
    expect(result.programs).toHaveLength(0);
    const zip=await JSZip.loadAsync(await (await format4ProfitH100Zip(result)).arrayBuffer());
    expect(zip.file(/\.f4g$/i)).toHaveLength(0);
    const readme=await zip.file("LEIA_ANTES_DE_USAR.txt")!.async("string");
    expect(readme).toContain("CONVERSAO F4INTEGRATE");
    const report=await zip.file("F4G_CONVERSAO_3_PARA_4.csv")!.async("string");
    expect(report).toContain("diametro_projeto_mm;diametro_preparado_f4_mm");
    expect(report).toContain('"3";"4"');
  });
});
