import {describe,expect,it} from "vitest";
import {defaultProject} from "../demo";
import {OFFCUT_LAYER} from "../dxf";
import type {NestedSheet,Piece,ProjectSettings} from "../types";
import {exportSheetTap} from "./cnc-exporter";
import {mapSheetOperations} from "./operation-mapper";
import {TEST_CNC_SETTINGS} from "./test-tools";

const settings=():ProjectSettings=>({
  ...defaultProject().settings,
  cnc:TEST_CNC_SETTINGS,
});
const piece=(material:string):Piece=>({
  id:material.toLowerCase().replace(/\s+/g,"_"),code:"1001",name:"PORTA",
  material,thickness:18,width:600,height:400,quantity:1,
  grainDirection:"none",rotationLocked:false,
  edgeBanding:{top:false,bottom:false,left:false,right:false},
  face:"TOP",origin:{file:"teste.csv",line:1,jsonPath:null},operations:[],
});
const sheet=(material:string,fromStock=false):NestedSheet=>({
  index:1,material,thickness:18,width:1840,height:2740,
  items:[{
    instanceId:"i1",pieceId:piece(material).id,code:"1001",
    x:250,y:250,rotation:0,width:600,height:400,copyIndex:0,
  }],
  ...(fromStock?{offcutId:"oc1"}:{}),
  usedArea:240000,usableArea:1840*2740,utilization:240000/(1840*2740),
});
const offcuts=(m:{ops:{layer:string}[]})=>m.ops.filter(op=>op.layer===OFFCUT_LAYER);

describe("CNC normal — habilitar/desabilitar recorte de sobras por material",()=>{
  it("preserva o legado: em projeto sem preferência, executa camada 13_SOBRA",()=>{
    const s=settings();
    expect(s.offcutGeneration).toBeUndefined();
    const result=mapSheetOperations(sheet("Branco TX"),[piece("Branco TX")],s,TEST_CNC_SETTINGS);
    expect(result.issues.filter(x=>x.level==="ERROR")).toHaveLength(0);
    expect(offcuts(result).length).toBeGreaterThan(0);
  });

  it("desligado remove todos os recortes 13_SOBRA, mas preserva corte externo da peça",()=>{
    const sh=sheet("Branco TX");
    const p=[piece("Branco TX")];
    const s=settings();
    const enabled=mapSheetOperations(sh,p,s,TEST_CNC_SETTINGS);
    const disabled=mapSheetOperations(sh,p,{...s,offcutGeneration:{mode:"none"}},TEST_CNC_SETTINGS);
    expect(offcuts(enabled).length).toBeGreaterThan(0);
    expect(offcuts(disabled)).toHaveLength(0);
    expect(disabled.issues).toEqual(enabled.issues);
    expect(disabled.ops.filter(op=>op.layer!==OFFCUT_LAYER))
      .toEqual(enabled.ops.filter(op=>op.layer!==OFFCUT_LAYER));
    expect(disabled.ops.some(op=>op.kind==="OUTER_CUT"&&op.pieceCode==="1001")).toBe(true);
    expect(disabled.ops.every(op=>!op.instanceId?.startsWith("sobra-"))).toBe(true);
  });

  it("seleção de material inclui somente os recortes de chapas com material correspondente",()=>{
    const s={...settings(),offcutGeneration:{mode:"material" as const,material:"  branco tx "}};
    const white=mapSheetOperations(sheet("BRANCO TX"),[piece("BRANCO TX")],s,TEST_CNC_SETTINGS);
    const black=mapSheetOperations(sheet("Preto TX"),[piece("Preto TX")],s,TEST_CNC_SETTINGS);
    expect(offcuts(white).length).toBeGreaterThan(0);
    expect(offcuts(black)).toHaveLength(0);
    expect(black.ops.some(op=>op.kind==="OUTER_CUT")).toBe(true);
    expect(black.issues.some(x=>x.level==="ERROR")).toBe(false);
    const specificWithoutMaterial={...settings(),offcutGeneration:{mode:"material" as const,material:""}};
    const empty=mapSheetOperations(sheet("BRANCO TX"),[piece("BRANCO TX")],
      specificWithoutMaterial,TEST_CNC_SETTINGS);
    expect(offcuts(empty)).toHaveLength(0);
  });

  it("desliga recortes sem impedir usinagem de peças encaixadas em sobra de estoque",()=>{
    const sh=sheet("Branco TX",true);
    const s={...settings(),offcutGeneration:{mode:"none" as const}};
    const result=mapSheetOperations(sh,[piece("Branco TX")],s,TEST_CNC_SETTINGS);
    expect(offcuts(result)).toHaveLength(0);
    expect(result.ops.some(op=>op.kind==="OUTER_CUT"&&op.pieceCode==="1001")).toBe(true);
    expect(sh.offcutId).toBe("oc1");
  });

  it("exportador TAP inclui/omite os movimentos reais de sobra conforme escolha do Nesting",()=>{
    const sh=sheet("Branco TX");
    const p=[piece("Branco TX")];
    const s=settings();
    const on=exportSheetTap(sh,p,s);
    const off=exportSheetTap(sh,p,{...s,offcutGeneration:{mode:"none"}});
    expect(on.text).not.toBeNull();
    expect(off.text).not.toBeNull();
    expect(on.issues.filter(i=>i.level==="ERROR")).toHaveLength(0);
    expect(off.issues.filter(i=>i.level==="ERROR")).toHaveLength(0);
    const cutoff=on.ops.filter(op=>op.layer===OFFCUT_LAYER);
    expect(cutoff.length).toBeGreaterThan(0);
    expect(off.ops.filter(op=>op.layer===OFFCUT_LAYER)).toHaveLength(0);
    const cutIds=new Set(cutoff.map(op=>op.id));
    expect(on.moves.some(m=>m.operationId&&cutIds.has(m.operationId)&&m.g==="G1")).toBe(true);
    expect(off.moves.every(m=>!m.operationId||!cutIds.has(m.operationId)
      ||off.ops.some(op=>op.id===m.operationId))).toBe(true);
    expect(off.ops.filter(op=>op.layer!=="13_SOBRA"))
      .toEqual(on.ops.filter(op=>op.layer!=="13_SOBRA"));
  });

  it("todos explícito e preferência ausente geram os mesmos percursos 13_SOBRA",()=>{
    const s=settings();
    const sh=sheet("BRANCO TX"),p=[piece("BRANCO TX")];
    const legacy=mapSheetOperations(sh,p,s,TEST_CNC_SETTINGS);
    const all=mapSheetOperations(sh,p,{...s,offcutGeneration:{mode:"all"}},TEST_CNC_SETTINGS);
    expect(legacy).toEqual(all);
  });
});
