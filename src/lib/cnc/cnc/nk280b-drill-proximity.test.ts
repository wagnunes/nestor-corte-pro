import {describe,expect,it} from "vitest";
import {analyzeNk280bDrillProximity} from "./nk280b-drill-proximity";
import {TEST_CNC_TOOLS,TEST_CNC_SETTINGS} from "./test-tools";
import {defaultProject} from "../demo";
import type {CncOperation} from "./types";
import type {NestedSheet,Piece} from "../types";
import {exportSheetTap} from "./cnc-exporter";
import {TURBO_DUO_POST_ID} from "./builtin-posts";

const drill=(id:string,tool:number,diameter:number,x:number,y:number):CncOperation=>({
  id,kind:"DRILL",layer:"02_FUROS",pieceCode:"1001",operationId:id,
  tool,depth:10,zCut:5,diameter,point:{x,y},paths:[],
});
const tools=[...TEST_CNC_TOOLS];
const sample=[
  drill("d1",1,5,100,100),
  drill("d2",4,8,130,100),
  drill("d3",1,5,190,100),
];
describe("Prévia diagnóstico do pente NK280B sem comandos de máquina",()=>{
 it("encontra duas brocas diferentes próximas sem alterar os dados",()=>{
   const original=JSON.stringify(sample);
   const r=analyzeNk280bDrillProximity(sample,tools,50);
   expect(r).toMatchObject({totalDrillHoles:3,eligibleDrillHoles:3,
     candidateHoles:2,note:"NAO_GERAR_COMANDOS_CNC_NEM_INFERIR_SIMULTANEIDADE"});
   expect(r.groups).toHaveLength(1);
   expect(r.groups[0]!.holes.map(h=>h.id)).toEqual(["d1","d2"]);
   expect(r.groups[0]).toMatchObject({distinctTools:2,maxCenterDistanceMm:30,
     status:"CANDIDATO_GEOMETRICO_SEM_PROVA_PENTE"});
   expect(JSON.stringify(sample)).toBe(original);
 });
 it("não agrupa brocas iguais, ferramentas desconhecidas ou fresas",()=>{
   const ops=[
     drill("d1",1,5,100,100),
     drill("d2",1,5,105,100),
     drill("m",3,6,110,100), // Fresa, não broca
     drill("unknown",999,5,120,100),
   ];
   const r=analyzeNk280bDrillProximity(ops,tools,50);
   expect(r.eligibleDrillHoles).toBe(2);
   expect(r.groups).toEqual([]);
 });
 it("não aceita diâmetro de ferramenta incompatível, furo co-localizado ou fora do raio",()=>{
   const ops=[
     drill("a",1,5,0,0),
     drill("coincident",4,8,0,0),
     drill("far",4,8,100,0),
     drill("wrong",4,12,10,0),
   ];
   const r=analyzeNk280bDrillProximity(ops,tools,50);
   expect(r.eligibleDrillHoles).toBe(3);
   expect(r.groups).toHaveLength(0);
 });
 it("evita encadeamento de furos cujo primeiro e último distam mais do raio",()=>{
   const ops=[
     drill("a",1,5,0,0),
     drill("b",4,8,60,0),
     {...drill("c",35,35,120,0)},
   ];
   const r=analyzeNk280bDrillProximity(ops,tools,70);
   expect(r.groups).toHaveLength(1);
   expect(r.groups[0]!.holes.map(h=>h.id)).toEqual(["a","b"]);
   expect(r.candidateHoles).toBe(2);
 });
 it("rejeita raio inválido, não inventa posições do pente",()=>{
   for(const radius of [0,-1,501,Number.NaN,Infinity]){
     expect(()=>analyzeNk280bDrillProximity(sample,tools,radius)).toThrow();
   }
   const r=analyzeNk280bDrillProximity(sample,tools,50);
   expect(JSON.stringify(r)).not.toMatch(/M6|G81|DRILL_BANK_PATTERN/);
 });
 it("diagnóstico não modifica programa Turbo Duo TAP ou ordem por ferramenta",()=>{
   const piece:Piece={
     id:"p1",code:"1001",name:"PORTA",material:"MDF",thickness:15,
     width:600,height:400,quantity:1,grainDirection:"none",
     rotationLocked:false,edgeBanding:{top:false,bottom:false,left:false,right:false},
     face:"TOP",origin:{file:"test.csv",line:1,jsonPath:null},
     operations:[
       {id:"a",pieceId:"p1",type:"HOLE",x:40,y:40,width:null,height:null,
         diameter:5,depth:8,angle:null,face:"TOP",tool:null,metadata:{}},
       {id:"b",pieceId:"p1",type:"HOLE",x:60,y:40,width:null,height:null,
         diameter:8,depth:8,angle:null,face:"TOP",tool:null,metadata:{}},
     ],
   };
   const sheet:NestedSheet={
     index:1,material:"MDF",thickness:15,width:2740,height:1840,
     items:[{instanceId:"i1",pieceId:"p1",code:"1001",x:300,y:600,
       rotation:0,width:600,height:400,copyIndex:0}],
     usedArea:240000,usableArea:2740*1840,utilization:10,
   };
   const settings={...defaultProject().settings,cnc:{
     ...TEST_CNC_SETTINGS,activePostId:TURBO_DUO_POST_ID,postProcessor:"TURBO_DUO_DNA_ASPIRE",
   }};
   const result=exportSheetTap(sheet,[piece],settings);
   expect(result.text).not.toBeNull();
   const beforeText=result.text, beforeOps=JSON.stringify(result.ops);
   const review=analyzeNk280bDrillProximity(result.ops,TEST_CNC_TOOLS,75);
   expect(review.groups).toHaveLength(1);
   expect(review.groups[0]!.distinctTools).toBe(2);
   expect(result.text).toBe(beforeText);
   expect(JSON.stringify(result.ops)).toBe(beforeOps);
   const fresh=exportSheetTap(sheet,[piece],settings);
   expect(fresh.text).toBe(beforeText);
   expect(fresh.ops).toEqual(result.ops);
 });
});
