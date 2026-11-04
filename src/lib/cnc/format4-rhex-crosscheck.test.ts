import { describe,expect,it } from "vitest";
import JSZip from "jszip";
import { crosscheckFormat4RhexFaces } from "./format4-rhex-crosscheck";
import { buildFormat4ProfitH100,format4ProfitH100Zip } from "./format4-f4g";
import { defaultProject } from "./demo";
import type { Piece,CNCOperation } from "./types";

const hole=(id:string,x:number,y:number,depth=10):CNCOperation=>({
 id,pieceId:"p1",type:"BLIND_HOLE",x,y,width:null,height:null,diameter:3,depth,angle:null,
 face:"unknown",tool:null,metadata:{source:"rhex"},
});
const piece=(ops:CNCOperation[]):Piece=>({
 id:"p1",code:"9347",name:"TRAV_FRT",width:749,height:70,thickness:15,material:"MDF",
 quantity:1,grainDirection:"none",rotationLocked:false,face:"TOP",
 edgeBanding:{top:false,bottom:false,left:false,right:false},
 origin:{file:"1_SUELEN_1_COZINHA_SMART.rhex",line:null,jsonPath:null},operations:ops,
});
const reference=(jobs:unknown[],code="9347",width=749)=>({
 Parts:[{XLength:width,YLength:70,LabelData:{smart_14:{Value:code}},Jobs:jobs}],
});
const job=(Face:string,CenterX=7.7,CenterY=50)=>({Face,Radius:1.5,Depth:10,CenterX,CenterY});
describe("confronto F4Integrate opcional com RHEX original",()=>{
 it("casa somente furacões laterais geometrica e documentalmente idênticas",()=>{
   const original=piece([hole("left",7.7,50),hole("right",7.7,20)]);
   const snapshot=JSON.stringify(original);
   const result=crosscheckFormat4RhexFaces([original],reference([job("Left"),job("Right",7.7,20)]),"suelen.rhex");
   expect(result.matchedOperations).toBe(2);
   expect(result.unmatchedOperations).toBe(0);
   expect(result.ambiguousOperations).toBe(0);
   expect(result.pieces[0]!.operations.map(op=>op.metadata.rhexLateralFace)).toEqual(["LEFT","RIGHT"]);
   expect(JSON.stringify(original)).toBe(snapshot);
   const exported=buildFormat4ProfitH100(defaultProject(),result.pieces);
   expect(exported.programs).toHaveLength(0);
   expect(exported.faceReview?.map(row=>row.status)).toEqual([
     "FACE_LATERAL_SEM_POS_PROCESSADOR","FACE_LATERAL_SEM_POS_PROCESSADOR",
   ]);
 });
 it("não usa apenas código ou diâmetro quando posição/profundidade divergem",()=>{
   const original=piece([hole("one",7.7,50)]);
   for(const source of [
     reference([job("Left",7.8,50)]),reference([{...job("Left"),Depth:11}]),
     reference([job("Left")],"outro"),reference([job("Left")],"9347",800),
   ]){
     const result=crosscheckFormat4RhexFaces([original],source,"outro.rhex");
     expect(result.matchedOperations).toBe(0);
     expect(result.pieces[0]).toBe(original);
   }
 });
 it("não atribui face quando duas operações originais são indistinguíveis",()=>{
   const original=piece([hole("one",7.7,50)]);
   const result=crosscheckFormat4RhexFaces([original],reference([job("Left"),job("Right")]),"duplicado.rhex");
   expect(result.matchedOperations).toBe(0);
   expect(result.ambiguousOperations).toBe(1);
   expect(result.findings).toMatchObject([{pieceCode:"9347",operationId:"one",candidateCount:2,candidateFaces:"LEFT,RIGHT",status:"AMBIGUO"}]);
   expect(result.pieces[0]!.operations[0]!.face).toBe("unknown");
 });
 it("leva duas faces candidatas apenas para relatório do ZIP, sem criar F4G",async()=>{
   const p=piece([hole("one",7.7,50)]);
   const crosscheck=crosscheckFormat4RhexFaces([p],reference([job("Left"),job("Right")]),"suelen.rhex");
   const result=buildFormat4ProfitH100(defaultProject(),crosscheck.pieces);
   result.rhexCrosscheckFindings=crosscheck.findings;
   const zip=await JSZip.loadAsync(await (await format4ProfitH100Zip(result)).arrayBuffer());
   const csv=await zip.file("F4G_CONFRONTO_RHEX_AMBIGUIDADES.csv")!.async("string");
   expect(csv).toContain('"9347";"p1";"one";"7.7";"50";"3";"10";"2";"LEFT,RIGHT";"AMBIGUO"');
   expect(result.programs).toHaveLength(0);
   expect(p.operations[0]!.face).toBe("unknown");
 });
 it("não sobrescreve metadado RHEX anterior nem exporta TOP",()=>{
   const original=piece([{...hole("one",7.7,50),metadata:{source:"rhex",rhexRawFace:"Right"}}]);
   const result=crosscheckFormat4RhexFaces([original],reference([job("Left")]),"suelen.rhex");
   expect(result.matchedOperations).toBe(0);
   expect(result.pieces[0]).toBe(original);
 });
 it("rejeita origem inválida",()=>{
   expect(()=>crosscheckFormat4RhexFaces([piece([])],{Pieces:[]},"invalido.rhex"))
     .toThrow("Parts");
 });
});
