import {describe, expect, it} from "vitest";
import JSZip from "jszip";
import { auditFormat4HorizontalDrilling } from "./format4-horizontal-preflight";
import { buildFormat4ProfitH100, format4ProfitH100Zip } from "./format4-f4g";
import { defaultProject } from "./demo";
import type { Piece,CNCOperation } from "./types";

const operation=(id:string,metadata:CNCOperation["metadata"],face:CNCOperation["face"]="unknown"):CNCOperation=>({
 id,pieceId:"p1",type:"BLIND_HOLE",x:120,y:20,width:null,height:null,
 diameter:3,depth:10,angle:null,face,tool:null,metadata,
});
const piece=(ops:CNCOperation[],origin="1_SUELEN_1_COZINHA_SMART.rhex"):Piece=>({
 id:"p1",code:"9347",name:"TRAV_FRT",material:"MDF",thickness:15,
 width:749,height:70,quantity:1,grainDirection:"none",rotationLocked:false,face:"TOP",
 edgeBanding:{top:false,bottom:false,left:false,right:false},
 origin:{file:origin,line:null,jsonPath:null},operations:ops,
});

describe("pré-homologação da furação horizontal FORMAT-4 sem comandos de máquina",()=>{
 it("lista face LEFT com Job comprovado, mas mantém CNC horizontal bloqueado",()=>{
   const p=piece([operation("left",{
     source:"rhex",rhexRawFace:"Left",rhexLateralFace:"LEFT",
     rhexJobIndex:18,f4gRhexIndexVerified:true,
   })]);
   const snapshot=JSON.stringify(p);
   const audit=auditFormat4HorizontalDrilling([p]);
   expect(audit.countIdentified).toBe(1);
   expect(audit.rows[0]).toMatchObject({
     pieceCode:"9347",operationId:"left",lateralFace:"LEFT",faceStatus:"LADO_IDENTIFICADO",
     jobIndex:18,jobIndexProof:"CONFERIDO_COM_RHEX",
     geometryStatus:"DADOS_COMPLETOS_NAO_HOMOLOGADOS",
     machineStatus:"BLOQUEADO_HORIZONTAL_SEM_HOMOLOGACAO",
   });
   expect(audit.rows[0]!.requiredProofs).toContain("F4G_ORIGINAL_DE_FURACAO_HORIZONTAL_ATIVA");
   expect(JSON.stringify(p)).toBe(snapshot);
 });
 it("distingue face ambígua, origem ausente e conflito TOP versus RIGHT",()=>{
   const p=piece([
     operation("ambigua",{source:"rhex",f4gRhexAmbiguousLateral:true}),
     operation("sem_origem",{source:"rhex"}),
     operation("conflito",{source:"rhex",rhexRawFace:"Right",rhexLateralFace:"RIGHT"},"TOP"),
     operation("lado_divergente",{source:"rhex",rhexRawFace:"Left",rhexLateralFace:"RIGHT"}),
   ]);
   const a=auditFormat4HorizontalDrilling([p]);
   expect(a.rows.map(f=>f.faceStatus)).toEqual([
     "LADO_AMBIGUO","LADO_NAO_COMPROVADO","FACE_CONFLITANTE","FACE_CONFLITANTE",
   ]);
   expect([a.countAmbiguous,a.countWithoutSide,a.countConflicting]).toEqual([1,1,2]);
   expect(a.rows[0]!.requiredProofs).toContain("COMPROVAR_LADO_E_INDICE_ORIGINAL_JOB_RHEX");
   expect(a.rows[1]!.jobIndexProof).toBe("AUSENTE");
 });
 it("não classifica um furo TOP normal de outra origem como lateral",()=>{
   const p=piece([
     operation("normal",{source:"f4g"},"TOP"),
     operation("inferior",{source:"f4g"},"BOTTOM"),
   ],"programa.f4g");
   expect(auditFormat4HorizontalDrilling([p]).rows).toHaveLength(0);
 });
 it("registra geometria incompleta como pendência sem inventar eixos",()=>{
   const op={...operation("sem_centro",{source:"rhex",rhexRawFace:"Left"}),x:null};
   const a=auditFormat4HorizontalDrilling([piece([op])]);
   expect(a.rows[0]).toMatchObject({geometryStatus:"GEOMETRIA_INCOMPLETA",xLocalMm:null});
   expect(a.rows[0]!.requiredProofs).toContain("COMPLETAR_GEOMETRIA_ORIGINAL");
 });
 it("inclui os dois CSVs no ZIP F4Integrate, sem emitir furação lateral",async()=>{
   const p=piece([
     operation("left",{source:"rhex",rhexRawFace:"Left",rhexJobIndex:7}),
     operation("unknown",{source:"rhex",f4gRhexAmbiguousLateral:true}),
   ]);
   const original=JSON.stringify(p);
   const result=buildFormat4ProfitH100(defaultProject(),[p]);
   expect(result.horizontalReview).toHaveLength(2);
   expect(result.programs).toHaveLength(0);
   expect(result.blocked).toHaveLength(1);
   expect(JSON.stringify(p)).toBe(original);
   const zip=await JSZip.loadAsync(await (await format4ProfitH100Zip(result)).arrayBuffer());
   const csv=await zip.file("F4G_FURACAO_HORIZONTAL_PENDENCIAS.csv")!.async("string");
   const summary=await zip.file("F4G_RESUMO_FURACAO_HORIZONTAL.csv")!.async("string");
   expect(csv).toContain("BLOQUEADO_HORIZONTAL_SEM_HOMOLOGACAO");
   expect(csv).toContain('"left";"BLIND_HOLE";"unknown";"Left";"LEFT";"LADO_IDENTIFICADO"');
   expect(csv).toContain('"unknown";"BLIND_HOLE";"unknown";"";"";"LADO_AMBIGUO"');
   expect(summary).toContain('"LADO_IDENTIFICADO";"1";"BLOQUEADO_HORIZONTAL_SEM_HOMOLOGACAO"');
   expect(summary).toContain('"LADO_AMBIGUO";"1";"BLOQUEADO_HORIZONTAL_SEM_HOMOLOGACAO"');
   expect(zip.file(/\.f4g$/i)).toHaveLength(0);
 });
});
