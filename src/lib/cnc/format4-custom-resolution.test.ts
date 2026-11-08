import {describe,expect,it} from "vitest";
import {parseF4g} from "./f4g-import";
import {defaultProject} from "./demo";
import {validateProject} from "./validation";
import {evaluateManufacturingGate} from "./manufacturing-gate";
import {
  f4gCustomSource,formatF4gCustomPendingMessage,isUnresolvedF4gCustom,
  resolveF4gCustomPiece,
} from "./format4-custom-resolution";
import type {Piece} from "./types";
const original=(command:string,file="lateral.f4g")=>parseF4g([
  "[header]","l=600","h=400","t=15","[/header]",command,
].join("\r\n"),file).piece;
const issues=(piece:Piece)=>validateProject([piece],defaultProject().settings,[]).issues;
const missing=(piece:Piece)=>issues(piece).filter(i=>i.code==="OP_COORD_MISSING");
const gate=(piece:Piece)=>evaluateManufacturingGate({
  pieces:[piece],settings:defaultProject().settings,nesting:null,
});

describe("Importador F4G — resolução EXPLÍCITA de operação CUSTOM",()=>{
 it("G81 não interpretado informa peça, arquivo, linha e comando e bloqueia sem descarte automático",()=>{
   const piece=original("G90G81D3X10Y20Z??","lateral.f4g");
   const op=piece.operations.find(o=>o.type==="CUSTOM")!;
   expect(op).toBeDefined();
   expect(isUnresolvedF4gCustom(op)).toBe(true);
   expect(f4gCustomSource(piece,op)).toMatchObject({
     file:"lateral.f4g",line:6,command:"G81",
     raw:"G90G81D3X10Y20Z??",
   });
   const msg=formatF4gCustomPendingMessage(piece,op);
   expect(msg).toContain("Peça lateral (lateral.f4g, linha 6): furo G81 não interpretado");
   expect(msg).toContain("G90G81D3X10Y20Z??");
   expect(msg).toContain("Informar coordenadas");
   expect(missing(piece)).toHaveLength(1);
   expect(gate(piece).canExport).toBe(false);
   expect(gate(piece).blockers.some(b=>b.code==="OP_COORD_MISSING")).toBe(true);
 });
 it("G231 com expressão faltando e G231 fora da peça preservam motivo e linha originais",()=>{
   for(const [command,reason] of <Array<[string,string]>>[
     ["G90G231X10Y100K=L-20P8Z5","canal G231 não interpretado"],
     ["G90G231X900Y200K100P8Z5","canal G231 fora da peça"],
   ]){
     const piece=original(command);
     const op=piece.operations.find(o=>o.type==="CUSTOM")!;
     expect(isUnresolvedF4gCustom(op)).toBe(true);
     expect(formatF4gCustomPendingMessage(piece,op)).toContain(reason);
     expect(formatF4gCustomPendingMessage(piece,op)).toContain(command);
     expect(missing(piece)).toHaveLength(1);
   }
 });
 it("preenchimento simples de X/Y no CUSTOM não remove bloqueio sem conversão explícita",()=>{
   const piece=original("G90G231X10Y100K=L-20P8Z5");
   const op=piece.operations.find(o=>o.type==="CUSTOM")!;
   const tampered={...piece,operations:piece.operations.map(o=>o.id===op.id?{
     ...o,x:10,y:30,width:100,height:8,depth:5,
   }:o)};
   expect(missing(tampered)).toHaveLength(1);
   expect(gate(tampered).canExport).toBe(false);
 });
 it("descartar remove somente a CUSTOM e mantém histórico do comando, sem afetar originais",()=>{
   const piece=original("G90G231X10Y100K=L-20P8Z5");
   const op=piece.operations.find(o=>o.type==="CUSTOM")!;
   const old=JSON.stringify(piece);
   const result=resolveF4gCustomPiece(piece,op.id,{kind:"DISCARD"},"2026-11-05T12:00:00.000Z");
   expect(result.operations.find(o=>o.id===op.id)).toBeUndefined();
   expect(result.f4gManualResolutionHistory).toMatchObject([{
     at:"2026-11-05T12:00:00.000Z",action:"DISCARDED",operationId:op.id,
     originalCommandType:"G231",sourceFile:"lateral.f4g",
     sourceLine:6,originalCommand:"G90G231X10Y100K=L-20P8Z5",
   }]);
   expect(missing(result)).toHaveLength(0);
   expect(gate(result).blockers.some(b=>b.code==="OP_COORD_MISSING")).toBe(false);
   expect(JSON.stringify(piece)).toBe(old);
 });
 it("converter G231 em CHANNEL requer X/Y/largura/comprimento/profundidade e preserva a prova manual",()=>{
   const piece=original("G90G231X10Y100K=L-20P8Z5");
   const op=piece.operations.find(o=>o.type==="CUSTOM")!;
   const result=resolveF4gCustomPiece(piece,op.id,{
     kind:"CONVERT",type:"CHANNEL",x:10,y:60,width:100,height:8,depth:5,
   },"2026-11-05T12:00:00.000Z");
   const converted=result.operations.find(o=>o.id===op.id)!;
   expect(converted).toMatchObject({
     id:op.id,type:"CHANNEL",x:10,y:60,width:100,height:8,
     diameter:null,depth:5,face:"TOP",
     metadata:{source:"manual",format4ManualResolution:true},
   });
   expect(converted.metadata).not.toHaveProperty("format4RawCommand");
   expect(converted.metadata).not.toHaveProperty("format4UnsupportedCommand");
   expect(result.f4gManualResolutionHistory?.[0]).toMatchObject({
     action:"CONVERTED",convertedType:"CHANNEL",originalCommandType:"G231",
     originalCommand:"G90G231X10Y100K=L-20P8Z5",
   });
   expect(missing(result)).toHaveLength(0);
   expect(gate(result).blockers.some(b=>b.code==="OP_COORD_MISSING")).toBe(false);
 });
 it("converter G81 em HOLE requer diâmetro/profundidade informados; não reutiliza G81 cru",()=>{
   const piece=original("G90G81D3X10Y20Z??");
   const op=piece.operations.find(o=>o.type==="CUSTOM")!;
   const result=resolveF4gCustomPiece(piece,op.id,{
     kind:"CONVERT",type:"HOLE",x:40,y:40,diameter:3,depth:10,
   });
   const converted=result.operations.find(o=>o.id===op.id)!;
   expect(converted).toMatchObject({
     type:"HOLE",x:40,y:40,diameter:3,depth:10,width:null,height:null,face:"TOP",
   });
   expect(converted.metadata).not.toHaveProperty("format4RawG81");
   expect(missing(result)).toHaveLength(0);
 });
 it("bloqueia valores incompletos, absurdos, negativos, profundidade passante e canal fora da peça",()=>{
   const piece=original("G90G231X10Y100K=L-20P8Z5");
   const id=piece.operations.find(o=>o.type==="CUSTOM")!.id;
   const invalid=[
     {kind:"CONVERT",type:"HOLE",x:0,y:0,diameter:0,depth:5},
     {kind:"CONVERT",type:"HOLE",x:700,y:0,diameter:5,depth:5},
     {kind:"CONVERT",type:"HOLE",x:10,y:20,diameter:5,depth:15},
     {kind:"CONVERT",type:"CHANNEL",x:580,y:20,width:60,height:4,depth:5},
     {kind:"CONVERT",type:"CHANNEL",x:10,y:20,width:50,height:4,depth:-1},
   ] as const;
   for(const d of invalid) {
     expect(()=>resolveF4gCustomPiece(piece,id,d)).toThrow();
     expect(missing(piece)).toHaveLength(1);
   }
 });
 it("não permite descartar ou converter operações normais ou a mesma pendência duas vezes",()=>{
   const piece=original("G90G231X10Y100K=L-20P8Z5");
   const op=piece.operations.find(o=>o.type==="CUSTOM")!;
   const resolved=resolveF4gCustomPiece(piece,op.id,{kind:"DISCARD"});
   expect(()=>resolveF4gCustomPiece(resolved,op.id,{kind:"DISCARD"})).toThrow();
   const regular={...piece,operations:piece.operations.map(o=>({...o,type:"HOLE" as const}))};
   expect(()=>resolveF4gCustomPiece(regular,op.id,{kind:"DISCARD"})).toThrow();
 });
});
