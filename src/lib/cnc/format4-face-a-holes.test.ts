import {describe,expect,it} from "vitest";
import JSZip from "jszip";
import {selectFormat4FaceAHoles} from "./format4-face-a-holes";
import {buildFormat4ProfitH100,format4ProfitH100Zip} from "./format4-f4g";
import {defaultProject} from "./demo";
import type {CNCOperation,Piece} from "./types";
const op=(id:string,face:CNCOperation["face"],raw:string|null,extra:Record<string,unknown>={}):CNCOperation=>({
  id,pieceId:"p1",type:"BLIND_HOLE",x:40,y:40,width:null,height:null,
  diameter:5,depth:7,angle:null,face,tool:null,
  metadata:{source:"rhex",rhexRawFace:raw,...extra},
});
const piece=(operations:CNCOperation[]):Piece=>({
  id:"p1",code:"A100",name:"Face A",width:500,height:350,thickness:18,quantity:1,
  material:"MDF",grainDirection:"none",rotationLocked:false,face:"TOP",
  edgeBanding:{top:false,bottom:false,left:false,right:false},
  origin:{file:"lote.rhex",line:null,jsonPath:null},operations,
});
describe("seleção de furos exclusivamente face A para F4Integrate",()=>{
 it("inclui somente Upper/TOP; ignora Left/Right, Lower, unknown e ambiguidades sem alterar o projeto",()=>{
   const original=piece([
     op("upper","TOP","Upper"),
     op("left","unknown","Left",{rhexLateralFace:"LEFT"}),
     op("right","unknown","Right",{rhexLateralFace:"RIGHT"}),
     op("lower","BOTTOM","Lower"),
     op("unknown","unknown",null),
     op("ambiguous","TOP",null,{f4gRhexAmbiguousLateral:true}),
     op("conflict","TOP","Right",{rhexLateralFace:"RIGHT"}),
   ]);
   const snapshot=JSON.stringify(original);
   const selected=selectFormat4FaceAHoles([original]);
   expect(selected.selectedDrillCount).toBe(1);
   expect(selected.ignoredHoles).toHaveLength(6);
   expect(selected.pieces[0]!.operations.map(x=>x.id)).toEqual(["upper"]);
   expect(selected.ignoredHoles.map(x=>x.reason)).toEqual([
     "FACE_LATERAL","FACE_LATERAL","FACE_B","FACE_NAO_CONFIRMADA","FACE_LATERAL","FACE_LATERAL",
   ]);
   expect(JSON.stringify(original)).toBe(snapshot);
 });
 it("usa Upper explícito até em projeto legado com face unknown, somente em cópia F4",()=>{
   const original=piece([op("upper-old","unknown","Upper")]);
   const filtered=selectFormat4FaceAHoles([original]);
   expect(filtered.selectedDrillCount).toBe(1);
   expect(filtered.pieces[0]!.operations[0]!.face).toBe("TOP");
   expect(original.operations[0]!.face).toBe("unknown");
 });
 it("emite G81 somente para face A e contabiliza exclusões no ZIP e manifesto",async()=>{
   const original=piece([
     op("a","TOP","Upper"),
     op("l","unknown","Left",{rhexLateralFace:"LEFT"}),
     op("r","TOP","Right",{rhexLateralFace:"RIGHT"}),
     op("b","BOTTOM","Lower"),
     op("u","unknown",null),
   ]);
   const snapshot=JSON.stringify(original);
   const result=buildFormat4ProfitH100(defaultProject(),[original]);
   expect(result.blocked).toEqual([]);
   expect(result.programs).toHaveLength(1);
   expect(result.programs[0]!.text.match(/G90G81/g)).toHaveLength(1);
   expect(result.selectedFaceADrillCount).toBe(1);
   expect(result.ignoredFaceAHoles).toHaveLength(4);
   const zip=await JSZip.loadAsync(await (await format4ProfitH100Zip(result)).arrayBuffer());
   const ignored=await zip.file("F4G_FUROS_IGNORADOS_FACE_A.csv")!.async("string");
   const summary=await zip.file("F4G_RESUMO_FUROS_FACE_A.csv")!.async("string");
   expect(ignored).toContain('"l";"BLIND_HOLE";"unknown";"Left";"LEFT"');
   expect(ignored).toContain("IGNORADO_NO_F4INTEGRATE");
   expect(summary).toContain('"FUROS_FACE_A_CONSIDERADOS";"1"');
   expect(summary).toContain('"FUROS_FORA_DA_FACE_A_IGNORADOS";"4"');
   expect(result.programs[0]!.warnings.some(w=>w.includes("FILTRO FACE A: 4 furo(s)"))).toBe(true);
   expect(JSON.stringify(original)).toBe(snapshot);
 });
 it("não ignora passantes da face A: continuam bloqueados pela regra de segurança",()=>{
   const p=piece([{
     ...op("through","TOP","Upper"),type:"THROUGH_HOLE",diameter:3,depth:18.5,
   }]);
   const result=buildFormat4ProfitH100(defaultProject(),[p]);
   expect(result.selectedFaceADrillCount).toBe(1);
   expect(result.ignoredFaceAHoles).toHaveLength(0);
   expect(result.programs).toHaveLength(0);
   expect(result.blocked).toHaveLength(1);
 });
 it("não altera regras para canal G231 ou outras operações não furo",()=>{
   const nonDrill={...op("channel","unknown","Left"),type:"CHANNEL" as const,
     width:100,height:4,diameter:null};
   const p=piece([nonDrill,op("side","unknown","Left")]);
   const result=buildFormat4ProfitH100(defaultProject(),[p]);
   expect(result.ignoredFaceAHoles).toHaveLength(1);
   expect(result.programs).toHaveLength(0);
   expect(result.blocked[0]!.reason).toContain("CHANNEL");
 });
});
