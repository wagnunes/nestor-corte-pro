import {describe,expect,it} from "vitest";
import {parseRhex} from "../rhex";
import {defaultProject} from "../demo";
import type {CNCOperation,NestedSheet,Piece} from "../types";
import {exportSheetTap} from "./cnc-exporter";
import {mapSheetOperations} from "./operation-mapper";
import {TEST_CNC_SETTINGS} from "./test-tools";

const basePiece=():Piece=>({
  id:"p1",code:"6750",name:"LATERAL MDF",material:"Branco TX",thickness:15,
  width:600,height:400,quantity:1,grainDirection:"none",rotationLocked:false,
  edgeBanding:{top:false,bottom:false,left:false,right:false},
  face:"TOP",origin:{file:"cozinha.rhex",line:1,jsonPath:null},operations:[],
});
const sheet:NestedSheet={
  index:1,material:"Branco TX",thickness:15,width:1840,height:2750,
  items:[{instanceId:"p1:0",pieceId:"p1",code:"6750",x:200,y:300,
    rotation:0,width:600,height:400,copyIndex:0}],
  usedArea:240000,usableArea:1840*2750,utilization:0.04,
};
const hole=(id:string,face:"TOP"|"BOTTOM"|"unknown",depth:number,diameter=8,
  metadata:Record<string,string|number|boolean|null>={}):CNCOperation=>({
  id,pieceId:"p1",type:depth>=15?"THROUGH_HOLE":"BLIND_HOLE",
  x:100,y:100,width:null,height:null,diameter,depth,angle:null,face,tool:null,
  metadata,
});
const settings=()=>({...defaultProject().settings,cnc:TEST_CNC_SETTINGS});

describe("RHEX -> TAP: furação lateral excluída, brocas TOP passantes controladas",()=>{
  it("furação Left/Right já é ignorada no importador RHEX; TAP recebe apenas o furo TOP",()=>{
    const imported=parseRhex({
      Materials:[{Code:"M1",Description:"Branco TX",Thickness:15,XLength:1840,YLength:2750}],
      Parts:[{MaterialCode:"M1",Description:"LATERAL",XLength:600,YLength:400,Quantity:1,
        Jobs:[
          {Face:"Left",Radius:4,Depth:22,CenterX:80,CenterY:80},
          {Face:"Right",Radius:4,Depth:21.5,CenterX:130,CenterY:80},
          {Face:"Upper",Radius:4,Depth:21.5,CenterX:180,CenterY:80},
        ]}],
    },"cozinha.rhex");
    const p={...imported.pieces[0]!,id:"p1",code:"6750"};
    const s={...sheet,items:[{...sheet.items[0]!,pieceId:"p1"}]};
    const out=mapSheetOperations(s,[p],settings(),TEST_CNC_SETTINGS);
    expect(p.operations.map(op=>op.face)).toEqual(["TOP"]);
    expect(p.operations.map(op=>op.metadata["rhexLateralFace"])).toEqual([null]);
    expect(imported.warnings.filter(w=>w.includes("ignorado na importação RHEX"))).toHaveLength(2);
    const drilling=out.ops.filter(op=>op.kind==="DRILL");
    expect(drilling).toHaveLength(1);
    expect(drilling[0]).toMatchObject({depth:15,zCut:-0.2,diameter:8});
    expect(drilling[0]!.operationId).toBe(p.operations[0]!.id);
    expect(out.issues.filter(i=>i.level==="ERROR")).toHaveLength(0);
    // Nenhum furo lateral chega ao mapeador, portanto não deve alertar duas vezes.
    expect(out.issues.some(i=>i.message.includes("furo na lateral"))).toBe(false);
    expect(imported.warnings.some(w=>w.includes("ESQUERDA")&&w.includes("22 mm"))).toBe(true);
    expect(imported.warnings.some(w=>w.includes("DIREITA")&&w.includes("21.5 mm"))).toBe(true);
    expect(out.issues.some(i=>i.level==="WARNING"&&i.message.includes("cortado como passante"))).toBe(true);
  });

  it("furo TOP Ø8 pedia 21,5 em chapa 15 -> DRILL até Z-0,200, sem ERROR",()=>{
    const p=basePiece();
    p.operations=[hole("top8","TOP",21.5,8,{source:"rhex",rhexRawFace:"Upper",rhexLateralFace:null})];
    const out=mapSheetOperations(sheet,[p],settings(),TEST_CNC_SETTINGS);
    const programmed=out.ops.find(o=>o.operationId==="top8");
    expect(programmed).toMatchObject({kind:"DRILL",depth:15,zCut:-0.2,diameter:8});
    expect(out.issues.filter(i=>i.level==="ERROR")).toHaveLength(0);
    expect(out.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({level:"WARNING",pieceCode:"6750",operationId:"top8"}),
    ]));
    expect(out.issues.some(i=>i.message.includes("Ø8")&&i.message.includes("21.5 mm")&&
      i.message.includes("15 mm")&&i.message.includes("cortado como passante"))).toBe(true);
    const tap=exportSheetTap(sheet,[p],settings());
    expect(tap.text).not.toBeNull();
    expect(tap.issues.filter(i=>i.level==="ERROR")).toHaveLength(0);
    expect(tap.ops.find(o=>o.operationId==="top8")?.zCut).toBe(-0.2);
    expect(tap.moves.some(m=>m.operationId===programmed?.id&&m.g==="G1"&&m.z===-0.2)).toBe(true);
  });

  it("furo TOP Ø8 cego mantém profundidade de 10 mm, Z5 e sem aviso de passante",()=>{
    const p=basePiece();p.operations=[hole("blind","TOP",10,8)];
    const out=mapSheetOperations(sheet,[p],settings(),TEST_CNC_SETTINGS);
    expect(out.ops.find(o=>o.operationId==="blind")).toMatchObject({
      kind:"DRILL",depth:10,zCut:5,diameter:8,
    });
    expect(out.issues.some(i=>i.message.includes("cortado como passante"))).toBe(false);
  });

  it("furo Ø35 com modo BROCA usa a mesma regra de passante, sem interpolação",()=>{
    const p=basePiece();p.operations=[hole("caneco","TOP",21.5,35)];
    const cnc={...TEST_CNC_SETTINGS,hole35Mode:"DRILL" as const};
    const out=mapSheetOperations(sheet,[p],settings(),cnc);
    expect(out.ops.find(o=>o.operationId==="caneco")).toMatchObject({
      kind:"DRILL",depth:15,zCut:-0.2,diameter:35,tool:35,
    });
    expect(out.issues.some(i=>i.level==="ERROR")).toBe(false);
    expect(out.issues.some(i=>i.message.includes("furo Ø35")&&i.message.includes("passante"))).toBe(true);
  });

  it("Ø35 interpolado continua bloqueado quando profundidade invade a mesa",()=>{
    const p=basePiece();p.operations=[hole("interpolado","TOP",21.5,35)];
    const cnc={...TEST_CNC_SETTINGS,hole35Mode:"BORE" as const};
    const out=mapSheetOperations(sheet,[p],settings(),cnc);
    expect(out.ops.find(o=>o.operationId==="interpolado")).toBeUndefined();
    expect(out.issues.some(i=>i.level==="ERROR"&&i.message.includes("BORE")&&
      i.message.includes("Z-6.500")&&i.message.includes("21.5 mm")&&i.message.includes("15 mm"))).toBe(true);
  });

  it("POCKET profundo continua bloqueado e informa profundidade e espessura",()=>{
    const p=basePiece();
    p.operations=[{...hole("pocket","TOP",21.5),type:"POCKET",
      diameter:null,x:80,y:80,width:100,height:60}];
    const out=mapSheetOperations(sheet,[p],settings(),TEST_CNC_SETTINGS);
    expect(out.ops.find(o=>o.operationId==="pocket")).toBeUndefined();
    expect(out.issues.some(i=>i.level==="ERROR"&&i.message.includes("POCKET")&&
      i.message.includes("Z-6.500")&&i.message.includes("21.5 mm")&&i.message.includes("15 mm"))).toBe(true);
  });

  it("furo de face unknown sem metadado lateral NÃO é convertido automaticamente",()=>{
    const p=basePiece();p.operations=[hole("not-confirmed","unknown",21.5)];
    const out=mapSheetOperations(sheet,[p],settings(),TEST_CNC_SETTINGS);
    expect(out.ops.find(o=>o.operationId==="not-confirmed")).toBeUndefined();
    expect(out.issues.some(i=>i.level==="ERROR"&&i.message.includes("Z-6.500"))).toBe(true);
  });

  it("sobrecorte configurado acima da proteção final continua bloqueando",()=>{
    const p=basePiece();p.operations=[hole("top8","TOP",21.5)];
    const cnc={...TEST_CNC_SETTINGS,throughOvercut:2.5};
    const out=mapSheetOperations(sheet,[p],settings(),cnc);
    expect(out.ops.find(o=>o.operationId==="top8")).toBeUndefined();
    expect(out.issues.some(i=>i.level==="ERROR"&&i.message.includes("Z-2.500")&&
      i.message.includes("Ø8")&&i.message.includes("21.5 mm")&&i.message.includes("15 mm"))).toBe(true);
    expect(out.issues.some(i=>i.message.includes("cortado como passante"))).toBe(false);
  });

  it("BOTTOM continua excluída; nenhuma alteração é aplicada em outras usinagens",()=>{
    const p=basePiece();p.operations=[
      hole("bottom","BOTTOM",22,8),
      hole("left","unknown",22,8,{source:"rhex",rhexLateralFace:"LEFT"}),
      hole("normal","TOP",10,8),
    ];
    const out=mapSheetOperations(sheet,[p],settings(),TEST_CNC_SETTINGS);
    expect(out.ops.filter(o=>o.kind==="DRILL")).toHaveLength(1);
    expect(out.ops.find(o=>o.operationId==="normal")?.zCut).toBe(5);
    expect(out.issues.filter(i=>i.level==="WARNING"&&i.message.includes("face inferior"))).toHaveLength(1);
  });
});
