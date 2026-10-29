import { describe, expect, it } from "vitest";
import { defaultProject } from "./demo";
import { buildFormat4ProfitH100, format4ContourW, format4ProfitH100Zip } from "./format4-f4g";
import JSZip from "jszip";
import type { Piece } from "./types";
const piece = (overrides: Partial<Piece> = {}): Piece => ({
 id:"id1",code:"1454752A",name:"Peça",material:"MDF",thickness:15,width:645.8,height:39.47,
 quantity:1,grainDirection:"none",rotationLocked:false,
 edgeBanding:{top:false,bottom:false,left:false,right:false},
 face:"TOP",origin:{file:"test",line:1,jsonPath:null},operations:[],...overrides,
});
describe("F4G FORMAT-4 piloto",()=>{
 it("reproduz o cabeçalho dimensional e o template da amostra",()=>{
  const r=buildFormat4ProfitH100(defaultProject(),[piece()]);
  expect(r.blocked).toHaveLength(0);
  expect(r.programs[0]?.text).toContain("l=645.8\r\nh=39.47\r\nt=15");
  expect(r.programs[0]?.text).toContain('G107P"TemplateDivinize"X(645.8/2)Y(39.47/2)');
  expect(r.programs[0]?.filename).toBe("1454752A.f4g");
 });
 it("não inventa conversão de canal ou furo sem profundidade",()=>{
  const r=buildFormat4ProfitH100(defaultProject(),[piece({operations:[{
    id:"c1",pieceId:"id1",type:"CHANNEL",x:10,y:10,width:100,height:5,
    diameter:null,depth:4,angle:null,face:"TOP",tool:null,metadata:{}
  }]})]);
  expect(r.programs).toHaveLength(0);
  expect(r.blocked).toHaveLength(1);
 });
 it("aplica W13 somente às peças estreitas de 15 mm",()=>{
  const r=buildFormat4ProfitH100(defaultProject(),[piece()]);
  expect(format4ContourW(645.8,39.47,15)).toBe("W13");
  expect(r.programs[0]?.text).toContain("K1V1W13S0B1");
 });
 it("aplica W16 a réguas de 18 mm, independentemente da orientação",()=>{
  expect(format4ContourW(2402,50,18)).toBe("W16");
  expect(format4ContourW(50,2402,18)).toBe("W16");
 });
 it("omite W nos painéis com lado menor acima de 70 mm",()=>{
  const r=buildFormat4ProfitH100(defaultProject(),[piece({width:745,height:395.5})]);
  expect(r.programs[0]?.text).toContain("K1V1S0B1");
  expect(r.programs[0]?.text).not.toContain("W13S0B1");
  expect(r.programs[0]?.text).not.toContain("W16S0B1");
 });
 it("bloqueia contornos de réguas em espessuras sem regra de referência",()=>{
  const r=buildFormat4ProfitH100(defaultProject(),[piece({thickness:6,width:40,height:900})]);
  expect(r.programs).toHaveLength(0);
  expect(r.blocked[0]?.reason).toContain("W não mapeado");
 });
 it("gera G81 ;0 para furos cegos verticais válidos",()=>{
  const r=buildFormat4ProfitH100(defaultProject(),[piece({operations:[{
    id:"f1",pieceId:"id1",type:"BLIND_HOLE",face:"TOP",x:7,y:7,
    diameter:5,depth:3,width:null,height:null,angle:null,tool:null,metadata:{}
  }]})]);
  expect(r.blocked).toHaveLength(0);
  expect(r.programs[0]?.text).toContain("G90G81D5;0X7Y7Z-3F2000U0S6000");
 });
 it("bloqueia furo passante que exige sintaxe diferente da furação cega",()=>{
  const r=buildFormat4ProfitH100(defaultProject(),[piece({operations:[{
    id:"f2",pieceId:"id1",type:"THROUGH_HOLE",face:"TOP",x:7,y:7,
    diameter:4,depth:15.3,width:null,height:null,angle:null,tool:null,metadata:{}
  }]})]);
  expect(r.programs).toHaveLength(0);
  expect(r.blocked).toHaveLength(1);
 });
 it("bloqueia contorno em L para não usinar seu retângulo envolvente",()=>{
  const r=buildFormat4ProfitH100(defaultProject(),[piece({width:200,height:200,contour:[
    {x:0,y:0},{x:200,y:0},{x:200,y:60},{x:60,y:60},{x:60,y:200},{x:0,y:200}
  ]})]);
  expect(r.programs).toHaveLength(0);
  expect(r.blocked[0]?.reason).toContain("Contorno irregular");
 });
 it("aceita contorno retangular explícito",()=>{
  const r=buildFormat4ProfitH100(defaultProject(),[piece({width:200,height:200,contour:[
    {x:0,y:0},{x:200,y:0},{x:200,y:200},{x:0,y:200}
  ]})]);
  expect(r.blocked).toHaveLength(0);
  expect(r.programs).toHaveLength(1);
 });
 it("adiciona manifesto CSV ao ZIP de validação do F4Integrate",async()=>{
  const r=buildFormat4ProfitH100(defaultProject(),[piece()]);
  const z=await JSZip.loadAsync(await format4ProfitH100Zip(r));
  expect(z.file("F4G_MANIFESTO.csv")).not.toBeNull();
  expect(await z.file("F4G_MANIFESTO.csv")!.async("string")).toContain("GERADO");
 });
});
