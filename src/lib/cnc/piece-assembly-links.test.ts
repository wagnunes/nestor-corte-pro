import {describe,it,expect} from "vitest";
import {associateAssemblyOperations,countAssemblyDependents,moveAssemblyReference,
 readAssemblyLink,unlinkAssemblyOperations} from "./piece-assembly-links";
import {duplicatePiece} from "./duplicate-piece";
import {validateProject} from "./validation";
import {defaultProject,DEFAULT_TOOLS} from "./demo";
import type {Piece,CNCOperation} from "./types";

const part=(id:string,number:string|null,quantity=1):Piece=>({
 id,code:id,name:id,width:600,height:800,thickness:15,quantity,material:"BRANCO TX",
 grainDirection:"vertical",rotationLocked:false,module:{number,description:"Armário"},
 edgeBanding:{top:false,bottom:false,left:false,right:false},
 face:"TOP",operations:[],origin:{file:"original.promob",line:1,jsonPath:null},
});
const hole=(pieceId:string,id:string,x:number,y:number):CNCOperation=>({
 id,pieceId,type:"HOLE",x,y,width:null,height:null,diameter:3,depth:8,
 angle:0,face:"TOP",tool:null,metadata:{},
});
const fixture=()=>{
 const shelf=part("prateleira","M1");
 const left=part("lateral-e","M1");left.operations=[hole(left.id,"pino1",37,190),hole(left.id,"pino2",37,222)];
 const right=part("lateral-d","M1");right.operations=[hole(right.id,"pino3",37,190)];
 return {shelf,left,right};
};
describe("vínculos de montagem entre peças",()=>{
 it("grava vínculo sem mover furações e conserva o diâmetro Ø3 mm",()=>{
  const {shelf,left}=fixture();
  const r=associateAssemblyOperations([shelf,left],shelf.id,left.id,["pino1","pino2"],"shelf",200);
  expect(r.error).toBeNull();
  expect(r.pieces[0]!.assemblyReference).toEqual({kind:"shelf",axis:"y",positionMm:200});
  expect(r.pieces[1]!.operations.map(op=>[op.y,op.diameter])).toEqual([[190,3],[222,3]]);
  expect(readAssemblyLink(r.pieces[1]!.operations[0]!)).toEqual({sourceId:"prateleira",axis:"y",offsetMm:-10});
  expect(left.operations[0]!.metadata).toEqual({});
 });
 it("mover prateleira atualiza furações em duas laterais em uma transação",()=>{
  const {shelf,left,right}=fixture();
  let r=associateAssemblyOperations([shelf,left,right],"prateleira","lateral-e",["pino1","pino2"],"shelf",200);
  r=associateAssemblyOperations(r.pieces,"prateleira","lateral-d",["pino3"],"shelf",200);
  const moved=moveAssemblyReference(r.pieces,"prateleira",240);
  expect(moved.error).toBeNull();
  expect(moved.affectedPieces).toBe(2);
  expect(moved.changedOperations).toBe(3);
  expect(moved.pieces[1]!.operations.map(op=>[op.y,op.diameter,op.depth])).toEqual([[230,3,8],[262,3,8]]);
  expect(moved.pieces[2]!.operations[0]!.y).toBe(230);
  expect(moved.pieces[0]!.assemblyReference?.positionMm).toBe(240);
 });
 it("não modifica nenhuma peça se uma lateral ficar fora dos limites",()=>{
  const {shelf,left,right}=fixture();
  right.operations=[hole(right.id,"pino3",37,790)];
  let r=associateAssemblyOperations([shelf,left,right],"prateleira","lateral-e",["pino1"],"shelf",200);
  r=associateAssemblyOperations(r.pieces,"prateleira","lateral-d",["pino3"],"shelf",200);
  const moved=moveAssemblyReference(r.pieces,"prateleira",230);
  expect(moved.error).toMatch(/limites|contorno/i);
  expect(moved.pieces).toBe(r.pieces);
  expect(moved.pieces[0]!.assemblyReference?.positionMm).toBe(200);
 });
 it("identifica deriva manual e não sobrescreve coordenada alterada",()=>{
  const {shelf,left}=fixture();
  const r=associateAssemblyOperations([shelf,left],"prateleira","lateral-e",["pino1"],"shelf",200);
  const edited=r.pieces.map(p=>p.id===left.id?{...p,operations:p.operations.map(o=>o.id==="pino1"?{...o,y:195}:o)}:p);
  const next=moveAssemblyReference(edited,shelf.id,250);
  expect(next.error).toMatch(/movido manualmente/i);
  expect(next.pieces).toBe(edited);
 });
 it("recusa misturar módulos ou peças com quantidades ambíguas",()=>{
  const {shelf,left}=fixture();
  left.module={number:"M2",description:null};
  expect(associateAssemblyOperations([shelf,left],shelf.id,left.id,["pino1"],"shelf",200).error).toMatch(/módulos/i);
  left.module=shelf.module??null;left.quantity=2;
  expect(associateAssemblyOperations([shelf,left],shelf.id,left.id,["pino1"],"shelf",200).error).toMatch(/quantidade 1/i);
 });
 it("sem módulo só permite vínculo explicitamente selecionado, sem inferência",()=>{
  const {shelf,left}=fixture();shelf.module=null;left.module=null;
  const r=associateAssemblyOperations([shelf,left],shelf.id,left.id,["pino1"],"shelf",200);
  expect(r.error).toBeNull();
  expect(r.pieces[1]!.operations[0]!.y).toBe(190);
 });
 it("rejeita operação complexa importada e faces inválidas",()=>{
  const {shelf,left}=fixture();
  left.operations[0]!.metadata={source:"f4g",format4RawCommand:"G81"};
  expect(associateAssemblyOperations([shelf,left],shelf.id,left.id,["pino1"],"shelf",200).error).toMatch(/simples/i);
 });
 it("recusa associar uma divisória no eixo incompatível com referência anterior",()=>{
  const {shelf,left}=fixture();
  const linked=associateAssemblyOperations([shelf,left],shelf.id,left.id,["pino1"],"shelf",200);
  const r=associateAssemblyOperations(linked.pieces,shelf.id,left.id,["pino2"],"divider",100);
  expect(r.error).toMatch(/outra cota/i);
 });
 it("desvincula sem mover nenhum furo e a referência deixa de afetá-lo",()=>{
  const {shelf,left}=fixture();
  const link=associateAssemblyOperations([shelf,left],shelf.id,left.id,["pino1"],"shelf",200);
  const remove=unlinkAssemblyOperations(link.pieces,left.id,["pino1"]);
  expect(remove.error).toBeNull();
  expect(remove.pieces[1]!.operations[0]!.y).toBe(190);
  expect(readAssemblyLink(remove.pieces[1]!.operations[0]!)).toBeNull();
  expect(countAssemblyDependents(remove.pieces,shelf.id)).toBe(0);
  expect(moveAssemblyReference(remove.pieces,shelf.id,240).error).toMatch(/não possui furos/i);
 });
 it("duplica lateral sem herdar associação e duplica referência sem herdá-la",()=>{
  const {shelf,left}=fixture();
  const linked=associateAssemblyOperations([shelf,left],shelf.id,left.id,["pino1"],"shelf",200);
  const target=duplicatePiece(linked.pieces[1]!,linked.pieces,()=> "unique");
  expect(readAssemblyLink(target.operations[0]!)).toBeNull();
  expect(target.operations[0]!.y).toBe(190);
  const reference=duplicatePiece(linked.pieces[0]!,linked.pieces,()=> "unique2");
  expect(reference.assemblyReference).toBeUndefined();
 });
 it("recusa usinagens coincidentes após sincronizar sem mexer no lote",()=>{
  const {shelf,left}=fixture();
  left.operations=[hole(left.id,"linked",37,190),hole(left.id,"fixed",37,230)];
  const linked=associateAssemblyOperations([shelf,left],shelf.id,left.id,["linked"],"shelf",200);
  const moved=moveAssemblyReference(linked.pieces,shelf.id,240);
  expect(moved.error).toMatch(/idênticas/i);
  expect(moved.pieces).toBe(linked.pieces);
 });
 it("validação CNC detecta vínculo órfão ou alterado manualmente",()=>{
  const {shelf,left}=fixture();
  const linked=associateAssemblyOperations([shelf,left],shelf.id,left.id,["pino1"],"shelf",200);
  const settings=defaultProject().settings;
  const tools=DEFAULT_TOOLS;
  expect(validateProject(linked.pieces,settings,tools,null).issues
    .filter(issue=>issue.code.startsWith("ASSEMBLY_"))).toHaveLength(0);
  const orphan=[linked.pieces[1]!];
  expect(validateProject(orphan,settings,tools,null).issues
    .map(issue=>issue.code)).toContain("ASSEMBLY_LINK_INVALID");
  const edited=linked.pieces.map(p=>p.id===left.id?{...p,
    operations:p.operations.map(op=>op.id==="pino1"?{...op,y:195}:op)}:p);
  expect(validateProject(edited,settings,tools,null).issues
    .map(issue=>issue.code)).toContain("ASSEMBLY_LINK_STALE");
 });
 it("recusa cota fora da lateral mesmo quando o offset de furo permitiria",()=>{
  const {shelf,left}=fixture();
  left.operations=[hole(left.id,"pino1",37,100)];
  const linked=associateAssemblyOperations([shelf,left],shelf.id,left.id,["pino1"],"shelf",200);
  const result=moveAssemblyReference(linked.pieces,shelf.id,850);
  expect(result.error).toMatch(/ultrapassa o eixo/i);
  expect(result.pieces).toBe(linked.pieces);
 });
 it("não altera peças na ausência de modificações e valida ID inexistente",()=>{
  const {shelf,left}=fixture();
  expect(associateAssemblyOperations([shelf,left],"invalid",left.id,["pino1"],"shelf",200).error).toMatch(/não encontrada/i);
  const linked=associateAssemblyOperations([shelf,left],shelf.id,left.id,["pino1"],"shelf",200);
  expect(moveAssemblyReference(linked.pieces,shelf.id,200).pieces).toBe(linked.pieces);
 });
});
