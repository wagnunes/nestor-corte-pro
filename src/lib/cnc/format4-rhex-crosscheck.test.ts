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
   expect(result.pieces[0]!.operations.map(op=>op.metadata["rhexLateralFace"])).toEqual(["LEFT","RIGHT"]);
   expect(JSON.stringify(original)).toBe(snapshot);
   const exported=buildFormat4ProfitH100(defaultProject(),result.pieces);
   expect(exported.programs).toHaveLength(1);
   expect(exported.ignoredFaceAHoles).toHaveLength(2);
   expect(exported.programs[0]!.text).not.toContain("G90G81");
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
   expect(csv).toContain('"9347";"p1";"one";"7.7";"50";"3";"10";"2";"LEFT,RIGHT";"0,1";"";"AMBIGUO"');
   expect(result.programs).toHaveLength(1);
   expect(result.ignoredFaceAHoles).toHaveLength(1);
   expect(result.programs[0]!.text).not.toContain("G90G81");
   expect(p.operations[0]!.face).toBe("unknown");
 });
 it("confirma índice Job que já veio do importador, sem usar ordenação dos furos",async()=>{
   const orig=piece([{...hole("one",7.7,50),metadata:{source:"rhex",rhexJobIndex:1}}]);
   const snapshot=JSON.stringify(orig);
   const crossed=crosscheckFormat4RhexFaces([orig],reference([job("Left"),job("Right")]),"suelen.rhex");
   expect(crossed.indexedMatchedOperations).toBe(1);
   expect(crossed.matchedOperations).toBe(1);
   expect(crossed.indexedProofs).toMatchObject([{pieceCode:"9347",operationId:"one",originalJobIndex:1,
     lateralFace:"RIGHT",status:"INDICE_ORIGINAL_CONFERIDO"}]);
   expect(crossed.pieces[0]!.operations[0]!.metadata["rhexLateralFace"]).toBe("RIGHT");
   expect(crossed.pieces[0]!.operations[0]!.metadata["f4gRhexIndexVerified"]).toBe(true);
   expect(JSON.stringify(orig)).toBe(snapshot);
   const result=buildFormat4ProfitH100(defaultProject(),crossed.pieces);
   result.rhexIndexedProofs=crossed.indexedProofs;
   expect(result.programs).toHaveLength(1);
   expect(result.ignoredFaceAHoles).toHaveLength(1);
   const zip=await JSZip.loadAsync(await (await format4ProfitH100Zip(result)).arrayBuffer());
   const csv=await zip.file("F4G_CONFRONTO_RHEX_INDICES.csv")!.async("string");
   expect(csv).toContain('"9347";"one";"1";"RIGHT";"INDICE_ORIGINAL_CONFERIDO"');
 });
 it("recusa índice fora da faixa mesmo havendo uma única alternativa geométrica",()=>{
   const orig=piece([{...hole("one",7.7,50),metadata:{source:"rhex",rhexJobIndex:99}}]);
   const result=crosscheckFormat4RhexFaces([orig],reference([job("Left")]),"suelen.rhex");
   expect(result.matchedOperations).toBe(0);
   expect(result.invalidIndexOperations).toBe(1);
   expect(result.findings[0]).toMatchObject({status:"INDICE_NAO_COMPROVADO",originalJobIndex:99});
   expect(result.pieces[0]!.operations[0]!.metadata["rhexRawFace"]).toBeUndefined();
 });
 it("não inventa índice quando só existe ordem semelhante e duas faces iguais geometricamente",()=>{
   const orig=piece([hole("first",7.7,50),hole("second",7.7,50)]);
   const result=crosscheckFormat4RhexFaces([orig],reference([job("Left"),job("Right")]),"suelen.rhex");
   expect(result.indexedMatchedOperations).toBe(0);
   expect(result.ambiguousOperations).toBe(2);
   expect(result.findings.map(f=>f.candidateJobIndices)).toEqual(["0,1","0,1"]);
   expect(result.pieces[0]!.operations.every(op=>op.metadata["rhexJobIndex"]===undefined)).toBe(true);
 });
 it("impede converter manualmente furo lateral ambíguo em TOP no F4G",()=>{
   const orig=piece([hole("one",7.7,50)]);
   const crossed=crosscheckFormat4RhexFaces([orig],reference([job("Left"),job("Right")]),"suelen.rhex");
   const attempt=crossed.pieces.map(p=>({...p,operations:p.operations.map(op=>({...op,face:"TOP" as const,
     metadata:{...op.metadata,f4gFaceReviewed:true}}))}));
   const result=buildFormat4ProfitH100(defaultProject(),attempt);
   expect(result.programs).toHaveLength(1);
   expect(result.blocked).toHaveLength(0);
   expect(result.ignoredFaceAHoles?.[0]?.reason).toBe("FACE_LATERAL");
   expect(result.programs[0]!.text).not.toContain("G90G81");
   expect(orig.operations[0]!.face).toBe("unknown");
 });
 it("recusa índice não numérico ou dados de outro importador",()=>{
   for(const metadata of [
     {source:"rhex",rhexJobIndex:"1"},
     {source:"f4g",rhexJobIndex:1},
   ]){
     const result=crosscheckFormat4RhexFaces([piece([{...hole("one",7.7,50),metadata}])],
       reference([job("Left"),job("Right")]),"suelen.rhex");
     expect(result.indexedMatchedOperations).toBe(0);
     expect(result.invalidIndexOperations).toBe(1);
   }
 });
 it("não sobrescreve metadado RHEX anterior nem exporta TOP",()=>{
   const original=piece([{...hole("one",7.7,50),metadata:{source:"rhex",rhexRawFace:"Right"}}]);
   const result=crosscheckFormat4RhexFaces([original],reference([job("Left")]),"suelen.rhex");
   expect(result.matchedOperations).toBe(0);
   expect(result.pieces[0]).toBe(original);
 });
 it("declara no ZIP quando a referência RHEX não foi selecionada",async()=>{
   const p=piece([hole("one",7.7,50)]);
   const original=JSON.stringify(p);
   const result=buildFormat4ProfitH100(defaultProject(),[p]);
   expect(result.rhexReferenceReceipt).toBeUndefined();
   const zip=await JSZip.loadAsync(await (await format4ProfitH100Zip(result)).arrayBuffer());
   const receipt=await zip.file("F4G_REFERENCIA_RHEX_EXPORTACAO.csv")!.async("string");
   expect(receipt).toContain('"REFERENCIA_NAO_SELECIONADA";""');
   expect(receipt).toContain("Relatorios de confronto sem linhas nao provam ausencia de operacoes");
   expect(JSON.stringify(p)).toBe(original);
 });
 it("registra nome da referência, contagem de Jobs e ambiguidade sem alterar os programas F4G",async()=>{
   const p=piece([hole("one",7.7,50)]);
   const snapshot=JSON.stringify(p);
   const referenceData=reference([job("Left"),job("Right")]);
   const crosscheck=crosscheckFormat4RhexFaces([p],referenceData,"1_SUELEN_1_COZINHA_SMART.rhex");
   expect(crosscheck.referencePartCount).toBe(1);
   expect(crosscheck.referenceJobCount).toBe(2);
   expect(crosscheck.referenceLateralJobCount).toBe(2);
   expect(crosscheck.ambiguousOperations).toBe(1);
   const result=buildFormat4ProfitH100(defaultProject(),crosscheck.pieces);
   const originalPrograms=JSON.stringify(result.programs);
   result.rhexReferenceReceipt=crosscheck;
   result.rhexCrosscheckFindings=crosscheck.findings;
   const zip=await JSZip.loadAsync(await (await format4ProfitH100Zip(result)).arrayBuffer());
   const receipt=await zip.file("F4G_REFERENCIA_RHEX_EXPORTACAO.csv")!.async("string");
   expect(receipt).toContain('"REFERENCIA_SELECIONADA_E_CONFRONTADA";"1_SUELEN_1_COZINHA_SMART.rhex";"1";"2";"2";"0";"0";"1";"0";"0";"NAO_HOMOLOGADO_PARA_PRODUCAO"');
   expect(JSON.stringify(result.programs)).toBe(originalPrograms);
   expect(JSON.stringify(p)).toBe(snapshot);
   expect(result.programs).toHaveLength(1); // furo ambíguo ignorado; nenhum G81 correspondente
   expect(result.programs[0]!.text).not.toContain("G90G81");
 });
 it("não altera o texto de programas F4G aptos ao acrescentar comprovante documental",async()=>{
   const p={...piece([]),width:300,height:200};
   const result=buildFormat4ProfitH100(defaultProject(),[p]);
   expect(result.programs).toHaveLength(1);
   const programBefore=JSON.stringify(result.programs);
   const zipBefore=await JSZip.loadAsync(await (await format4ProfitH100Zip(result)).arrayBuffer());
   result.rhexReferenceReceipt={
     filename:"referencia.rhex",referencePartCount:1,referenceJobCount:2,referenceLateralJobCount:2,
     matchedOperations:0,indexedMatchedOperations:0,invalidIndexOperations:0,
     unmatchedOperations:0,ambiguousOperations:0,
   };
   const zipAfter=await JSZip.loadAsync(await (await format4ProfitH100Zip(result)).arrayBuffer());
   const path="F4G/"+result.programs[0]!.filename;
   expect(await zipAfter.file(path)!.async("string")).toBe(await zipBefore.file(path)!.async("string"));
   expect(JSON.stringify(result.programs)).toBe(programBefore);
 });
 it("rejeita origem inválida",()=>{
   expect(()=>crosscheckFormat4RhexFaces([piece([])],{Pieces:[]},"invalido.rhex"))
     .toThrow("Parts");
 });
});
