import { describe, expect, it } from "vitest";
import { buildHardwareTemplate, detectHardwareKind } from "./hardware-templates";
import type { Piece } from "./types";

const piece = { id:"p1",code:"123",name:"!PTA_ART_INV_NORMAL",width:500,height:800,thickness:18,operations:[] } as unknown as Piece;
const door = { kind:"door" as const,brand:"Blum" as const,model:"CLIP top BLUMOTION 110°",hingeEdge:"left" as const,count:2,endOffset:100,edgeDistance:22.5,diameter:35,depth:12 };
describe("gabaritos de ferragem",()=>{
 it("reconhece portas e frentes de gaveta CorteCloud",()=>{
  expect(detectHardwareKind(piece)).toBe("door");
  expect(detectHardwareKind({name:"!FRT_GAV_NORMAL"})).toBe("drawer");
  expect(detectHardwareKind({name:"!BASE_INF"})).toBeNull();
 });
 it("gera dois furos de caneco dentro da porta e na face TOP",()=>{
  const r=buildHardwareTemplate(piece,door);
  expect(r.error).toBeNull();expect(r.operations.map(o=>[o.x,o.y])).toEqual([[22.5,100],[22.5,700]]);
  expect(r.operations.every(o=>o.face==="TOP"&&o.type==="HINGE"&&o.depth===12)).toBe(true);
 });
 it("permite escolher a face inferior sem alterar as posições",()=>{
  const top=buildHardwareTemplate(piece,door);
  const bottom=buildHardwareTemplate(piece,{...door,face:"BOTTOM"});
  expect(bottom.error).toBeNull();
  expect(bottom.operations.every(o=>o.face==="BOTTOM")).toBe(true);
  expect(bottom.operations.map(o=>[o.x,o.y])).toEqual(top.operations.map(o=>[o.x,o.y]));
 });
 it("não permite profundidade passante ou furo fora da peça",()=>{
  expect(buildHardwareTemplate(piece,{...door,depth:18}).operations).toHaveLength(0);
  expect(buildHardwareTemplate(piece,{...door,edgeDistance:10}).operations).toHaveLength(0);
 });
 it("detecta interferência com furo existente",()=>{
  const original=buildHardwareTemplate(piece,door).operations;
  expect(buildHardwareTemplate({...piece,operations:[original[0]!]},door).error).toMatch(/interfere/);
 });
 it("não gera operações sem medições do modelo",()=>{
  expect(buildHardwareTemplate(piece,{...door,depth:Number.NaN}).operations).toHaveLength(0);
  expect(buildHardwareTemplate(piece,{...door,model:""}).operations).toHaveLength(0);
 });
 it("gera fixadores de gaveta só após informar as coordenadas",()=>{
  const r=buildHardwareTemplate({...piece,name:"!FRT_GAV_NORMAL"},{kind:"drawer",brand:"Hettich",model:"modelo medido",leftOffset:40,rightOffset:40,bottomOffset:30,diameter:5,depth:10});
  expect(r.error).toBeNull();expect(r.operations).toHaveLength(2);
  expect(r.operations.map(o=>[o.x,o.y])).toEqual([[40,30],[460,30]]);
 });
});
