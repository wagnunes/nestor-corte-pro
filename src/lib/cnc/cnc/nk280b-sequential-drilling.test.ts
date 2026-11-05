import {describe,expect,it} from "vitest";
import {planNk280bSequentialDrilling} from "./nk280b-sequential-drilling";
import {TEST_CNC_TOOLS,TEST_CNC_SETTINGS} from "./test-tools";
import {TURBO_DUO_POST_ID} from "./builtin-posts";
import {exportSheetTap} from "./cnc-exporter";
import {defaultProject} from "../demo";
import type {CncOperation} from "./types";
import type {NestedSheet,Piece} from "../types";

const drill=(id:string,tool:number,diameter:number,x:number,y:number):CncOperation=>({
  id,kind:"DRILL",layer:"02_FUROS",pieceCode:"1001",operationId:id,
  tool,diameter,depth:8,zCut:7,point:{x,y},paths:[],
});
const dummy=(id:string,kind:"INNER_CUT"|"OUTER_CUT"):CncOperation=>({
  id,kind,layer:"01_CORTE",pieceCode:"1001",operationId:id,
  tool:3,diameter:null,depth:15,zCut:-0.2,
  paths:[{start:{x:600,y:500},segs:[{kind:"line",x:800,y:500}],closed:false}],
});
const sequence=[
  drill("a",1,5,100,100),
  drill("c",1,5,300,100),
  drill("b",4,8,125,100),
  drill("d",4,8,320,100),
];

describe("Turbo Duo NK280B — furação SEQUENCIAL por proximidade",()=>{
  it("agrupa operações DRILL de brocas diferentes por região, sem perder ou mudar dados",()=>{
    const orig=JSON.stringify(sequence);
    const plan=planNk280bSequentialDrilling(sequence,TEST_CNC_TOOLS,50);
    expect(plan.ordered.map(o=>o.id)).toEqual(["a","b","c","d"]);
    expect(plan.metrics).toMatchObject({groups:2,groupedDrills:4,totalDrills:4,
      sequenceChanged:true,toolChangesBefore:1,toolChangesAfter:3,
      status:"SEQUENCIAL_M6_CONVENCIONAL_SEM_SIMULTANEIDADE"});
    expect(plan.metrics.travelXYAfterMm).toBeLessThan(plan.metrics.travelXYBeforeMm);
    expect(plan.ordered.every(x=>sequence.includes(x))).toBe(true);
    expect(JSON.stringify(sequence)).toBe(orig);
  });
  it("preserva exatamente as posições das operações não DRILL, inclusive recortes e contorno externo",()=>{
    const normal=[sequence[0]!,dummy("channel","INNER_CUT"),sequence[1]!,
      sequence[2]!,sequence[3]!,dummy("outer","OUTER_CUT")];
    const plan=planNk280bSequentialDrilling(normal,TEST_CNC_TOOLS,50);
    expect(plan.ordered.map(o=>o.id)).toEqual([
      "a","channel","b","c","d","outer",
    ]);
    expect(plan.ordered[1]).toBe(normal[1]);
    expect(plan.ordered.at(-1)).toBe(normal.at(-1));
    expect(new Set(plan.ordered).size).toBe(normal.length);
  });
  it("sem vizinhança comprovada ou broca compatível, mantém sequência inalterada",()=>{
    const alone=[drill("a",1,5,0,0),drill("b",4,8,1200,0)];
    const unchanged=planNk280bSequentialDrilling(alone,TEST_CNC_TOOLS,50);
    expect(unchanged.ordered).toEqual(alone);
    expect(unchanged.metrics).toMatchObject({groups:0,sequenceChanged:false});
    const withMill=[drill("a",1,5,0,0),drill("mill",3,6,20,0)];
    expect(planNk280bSequentialDrilling(withMill,TEST_CNC_TOOLS,50).metrics.groups).toBe(0);
  });
  it("não habilita furação de agrupamento por nomes ou IDs duplicados",()=>{
    const a=drill("same",1,5,100,100),b=drill("same",4,8,120,100);
    const plan=planNk280bSequentialDrilling([a,b],TEST_CNC_TOOLS,50);
    expect(plan.ordered).toEqual([a,b]);
    expect(plan.metrics.sequenceChanged).toBe(false);
  });
  it("rejeita configuração de raio inválido sem gerar percurso experimental",()=>{
    for(const r of [0,-1,500.1,Infinity,NaN])
      expect(()=>planNk280bSequentialDrilling(sequence,TEST_CNC_TOOLS,r)).toThrow();
  });

  const piece:Piece={
    id:"p1",code:"1001",name:"PORTA",material:"MDF",thickness:15,
    width:600,height:400,quantity:1,grainDirection:"none",rotationLocked:false,
    edgeBanding:{top:false,bottom:false,left:false,right:false},
    face:"TOP",origin:{file:"teste.csv",line:1,jsonPath:null},
    operations:[
      {id:"a",pieceId:"p1",type:"HOLE",x:50,y:50,width:null,height:null,
        diameter:5,depth:8,angle:null,face:"TOP",tool:null,metadata:{}},
      {id:"c",pieceId:"p1",type:"HOLE",x:300,y:50,width:null,height:null,
        diameter:5,depth:8,angle:null,face:"TOP",tool:null,metadata:{}},
      {id:"b",pieceId:"p1",type:"HOLE",x:75,y:50,width:null,height:null,
        diameter:8,depth:8,angle:null,face:"TOP",tool:null,metadata:{}},
      {id:"d",pieceId:"p1",type:"HOLE",x:320,y:50,width:null,height:null,
        diameter:8,depth:8,angle:null,face:"TOP",tool:null,metadata:{}},
    ],
  };
  const sheet:NestedSheet={
    index:1,material:"MDF",thickness:15,width:2740,height:1840,
    items:[{instanceId:"i1",pieceId:"p1",code:"1001",x:300,y:600,rotation:0,
      width:600,height:400,copyIndex:0}],
    usedArea:240000,usableArea:2740*1840,utilization:10,
  };
  const base={
    ...defaultProject().settings,
    cnc:{...TEST_CNC_SETTINGS,activePostId:TURBO_DUO_POST_ID,
      postProcessor:"TURBO_DUO_DNA_ASPIRE",rampEnabled:false},
  };
  it("desligado por padrão mantém o TAP Turbo Duo idêntico ao modo explicitamente desligado",()=>{
    const noSetting=exportSheetTap(sheet,[piece],base);
    const off=exportSheetTap(sheet,[piece],{...base,cnc:{...base.cnc,
      turboDuoSequentialDrilling:{enabled:false,radiusMm:50}}});
    expect(noSetting.text).not.toBeNull();
    expect(off.text).toBe(noSetting.text);
    expect(noSetting.ops).toEqual(off.ops);
    expect(off.nk280bSequential?.enabled).toBe(false);
  });
  it("ligado muda só a sequência dos DRILL e usa apenas M6 T, G0/G1 existentes",()=>{
    const off=exportSheetTap(sheet,[piece],base);
    const on=exportSheetTap(sheet,[piece],{...base,cnc:{...base.cnc,
      turboDuoSequentialDrilling:{enabled:true,radiusMm:50}}});
    expect(off.text).not.toBeNull();
    expect(on.text).not.toBeNull();
    expect(on.issues.filter(i=>i.level==="ERROR")).toHaveLength(0);
    expect(on.nk280bSequential?.metrics).toMatchObject({
      sequenceChanged:true,groups:2,toolChangesBefore:2,toolChangesAfter:4,
    });
    expect(on.nk280bSequential?.applied).toBe(true);
    expect(on.issues.some(i=>i.level==="WARNING"&&i.message.includes("trocas"))).toBe(true);
    expect(on.ops.filter(o=>o.kind!=="DRILL"))
      .toEqual(off.ops.filter(o=>o.kind!=="DRILL"));
    const onIds=on.ops.filter(o=>o.kind==="DRILL").map(o=>o.operationId);
    const offIds=off.ops.filter(o=>o.kind==="DRILL").map(o=>o.operationId);
    expect(onIds).not.toEqual(offIds);
    expect(new Set(onIds)).toEqual(new Set(offIds));
    expect(on.text).toContain("M6 T");
    expect(on.text).not.toMatch(/DRILL_BANK|SIMULTANEO|M700|M701/);
    expect(on.text).not.toBe(off.text);
  });
  it("Raizen não recebe reordenação mesmo que a preferência Turbo fique salva",()=>{
    const unchanged=exportSheetTap(sheet,[piece],{...base,cnc:{
      ...base.cnc,activePostId:null,postProcessor:"RAIZEN SOLID TAF",
    }});
    const withPreference=exportSheetTap(sheet,[piece],{...base,cnc:{
      ...base.cnc,activePostId:null,postProcessor:"RAIZEN SOLID TAF",
      turboDuoSequentialDrilling:{enabled:true,radiusMm:50},
    }});
    expect(unchanged.text).toBe(withPreference.text);
    expect(unchanged.ops).toEqual(withPreference.ops);
    expect(withPreference.nk280bSequential).toBeUndefined();
  });
  it("raio de configuração inválido bloqueia exportação Turbo em vez de gerar TAP incerto",()=>{
    const r=exportSheetTap(sheet,[piece],{...base,cnc:{...base.cnc,
      turboDuoSequentialDrilling:{enabled:true,radiusMm:0}}});
    expect(r.text).toBeNull();
    expect(r.issues.some(i=>i.level==="ERROR"&&i.message.includes("NK280B_SEQUENCIAL"))).toBe(true);
  });
});
