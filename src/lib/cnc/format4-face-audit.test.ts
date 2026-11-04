import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { defaultProject } from "./demo";
import { auditFormat4UnconfirmedFaces } from "./format4-face-audit";
import { buildFormat4ProfitH100,format4ProfitH100Zip } from "./format4-f4g";
import type { Piece,CNCOperation } from "./types";

const operation=(patch:Partial<CNCOperation>):CNCOperation=>({
 id:"op-1",pieceId:"p1",type:"HOLE",x:12,y:40,width:null,height:null,
 diameter:3,depth:null,angle:null,face:"unknown",tool:null,
 metadata:{source:"f4g",line:12,format4RawG81:"G90G81D3;1X12Y40Z+5F2000U0S6000",format4ZExpression:"+5",format4G81Modifier:1},...patch,
});
const piece=(operations:CNCOperation[]):Piece=>({
 id:"p1",code:"9455",name:"Teste",material:"MDF",thickness:15,width:300,height:200,
 quantity:1,grainDirection:"unknown",rotationLocked:false,face:"TOP",
 edgeBanding:{top:false,bottom:false,left:false,right:false},
 origin:{file:"9455.f4g",line:null,jsonPath:null},operations,
});
describe("auditoria de faces de furos F4Integrate",()=>{
 it("preserva dados de G81 desconhecido sem assumir TOP, mesmo quando a peça tem face TOP",()=>{
   const p=piece([operation({}),operation({id:"op-2",face:"BOTTOM",type:"BLIND_HOLE",depth:7}),operation({id:"ok",face:"TOP",type:"BLIND_HOLE",depth:8})]);
   const rows=auditFormat4UnconfirmedFaces([p]);
   expect(rows).toHaveLength(2);
   expect(rows[0]).toMatchObject({pieceCode:"9455",operationId:"op-1",reportedFace:"unknown",
     sourceFile:"9455.f4g",sourceLine:12,rawG81:"G90G81D3;1X12Y40Z+5F2000U0S6000",
     zExpression:"+5",g81Modifier:"1",status:"FACE_NAO_HOMOLOGADA"});
   expect(rows[1]?.reportedFace).toBe("BOTTOM");
 });
 it("expõe face textual original e índice do Job RHEX na auditoria",()=>{ 
   const p=piece([operation({metadata:{source:"rhex",rhexRawFace:"FaceLateral",rhexJobIndex:4}})]);
   const rows=auditFormat4UnconfirmedFaces([p]);
   expect(rows[0]).toMatchObject({reportedFace:"unknown",rawRhexFace:"FaceLateral",rhexJobIndex:4});
 });
 it("auditoria detalhada continua disponível isoladamente, mas a exportação ignora furos Left/Right",async()=>{
   const p=piece([operation({type:"BLIND_HOLE",depth:10,
     metadata:{source:"rhex",rhexRawFace:"Left",rhexLateralFace:"LEFT",rhexJobIndex:0}})]);
   expect(auditFormat4UnconfirmedFaces([p])[0]).toMatchObject({
     lateralFace:"LEFT",status:"FACE_LATERAL_SEM_POS_PROCESSADOR",
   });
   const result=buildFormat4ProfitH100(defaultProject(),[p]);
   expect(result.programs).toHaveLength(1);
   expect(result.blocked).toHaveLength(0);
   expect(result.faceReview).toHaveLength(0);
   expect(result.ignoredFaceAHoles?.[0]).toMatchObject({reason:"FACE_LATERAL",operationId:"op-1"});
   expect(result.programs[0]?.text).not.toContain("G90G81");
   const zip=await JSZip.loadAsync(await (await format4ProfitH100Zip(result)).arrayBuffer());
   const csv=await zip.file("F4G_FUROS_IGNORADOS_FACE_A.csv")!.async("string");
   expect(csv).toContain('"unknown";"Left";"LEFT"');
 });
 it("ignora furo RHEX antigo de face desconhecida sem bloquear o programa F4G",async()=>{
   const p=piece([operation({type:"BLIND_HOLE",depth:10,metadata:{source:"rhex"}})]);
   const snapshot=JSON.stringify(p);
   const result=buildFormat4ProfitH100(defaultProject(),[p]);
   expect(result.programs).toHaveLength(1);
   expect(result.ignoredFaceAHoles?.[0]?.reason).toBe("FACE_NAO_CONFIRMADA");
   expect(result.drillFindings).toHaveLength(0);
   expect(JSON.stringify(p)).toBe(snapshot);
 });
 it("ignora conflito TOP com Face lateral e não o transforma em G81",()=>{
   const p=piece([operation({type:"BLIND_HOLE",face:"TOP",depth:10,
     metadata:{source:"rhex",rhexRawFace:"Right",rhexLateralFace:"RIGHT"}})]);
   const snapshot=JSON.stringify(p);
   const result=buildFormat4ProfitH100(defaultProject(),[p]);
   expect(result.programs).toHaveLength(1);
   expect(result.programs[0]?.text).not.toContain("G90G81");
   expect(result.ignoredFaceAHoles?.[0]?.reason).toBe("FACE_LATERAL");
   expect(JSON.stringify(p)).toBe(snapshot);
 });
 it("furo desconhecido originado de F4G antigo não obriga confirmação para gerar contorno",async()=>{
   const p=piece([operation({})]);
   const result=buildFormat4ProfitH100(defaultProject(),[p]);
   expect(result.programs).toHaveLength(1);
   expect(result.blocked).toHaveLength(0);
   const zip=await JSZip.loadAsync(await (await format4ProfitH100Zip(result)).arrayBuffer());
   const csv=await zip.file("F4G_FUROS_IGNORADOS_FACE_A.csv")!.async("string");
   expect(csv).toContain('"9455";"p1";"op-1";"HOLE";"unknown"');
   expect(csv).toContain("FACE_NAO_CONFIRMADA");
 });
});
