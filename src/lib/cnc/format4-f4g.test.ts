import { describe, expect, it } from "vitest";
import { defaultProject } from "./demo";
import { buildFormat4ProfitH100 } from "./format4-f4g";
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
});
