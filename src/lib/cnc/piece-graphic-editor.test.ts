import { describe, expect, it } from "vitest";
import { graphicEditable, makeGraphicOperation, marqueeGraphicIds,
  snapGraphicPoint, transformGraphicOperations, validateGraphicPlacement } from "./piece-graphic-editor";
import type {CNCOperation,Piece} from "./types";
const part=(width=500,height=320):Piece=>({
  id:"piece",code:"P001",name:"Painel",width,height,thickness:15,quantity:1,
  material:"BRANCO15",grainDirection:"vertical",rotationLocked:false,
  edgeBanding:{top:false,bottom:false,left:false,right:false},face:"TOP",
  operations:[],origin:{file:"test",line:null,jsonPath:null},
});
const hole=(id:string,x:number,y:number):CNCOperation=>({
  id,pieceId:"piece",type:"HOLE",x,y,width:null,height:null,diameter:5,depth:8,
  angle:0,face:"TOP",tool:null,metadata:{}
});
const settings={diameter:5,length:90,slotWidth:6,depth:8,face:"TOP" as const};

describe("Fase 1 - operações gráficas no editor",()=>{
  it("cria furo e rasgo em mm, sem alterar operações existentes",()=>{
    const p=part();
    const a=makeGraphicOperation(p,"hole",{x:37,y:32},settings,()=>"a");
    const b=makeGraphicOperation(p,"slot",{x:120,y:80},settings,()=>"b");
    expect(a.error).toBeNull();
    expect(a.operation).toMatchObject({id:"a",type:"HOLE",x:37,y:32,diameter:5,depth:8});
    expect(b.operation).toMatchObject({id:"b",type:"SLOT",x:120,y:80,width:90,height:6});
    expect(p.operations).toHaveLength(0);
  });
  it("bloqueia diâmetro que atravessa o perímetro e rasgo fora da peça",()=>{
    expect(makeGraphicOperation(part(),"hole",{x:1,y:32},settings).error).toMatch(/contorno|limites/i);
    expect(makeGraphicOperation(part(),"slot",{x:480,y:60},settings).error).toMatch(/limites/i);
    expect(makeGraphicOperation(part(),"hole",{x:40,y:40},{...settings,depth:16}).error).toMatch(/profundidade/i);
  });
  it("respeita formato em L e recorte interno, não somente a caixa externa",()=>{
    const p=part();
    p.contour=[{x:0,y:0},{x:500,y:0},{x:500,y:200},{x:240,y:200},{x:240,y:320},{x:0,y:320}];
    expect(makeGraphicOperation(p,"hole",{x:400,y:270},settings).error).toBeTruthy();
    expect(makeGraphicOperation(p,"hole",{x:130,y:270},settings).error).toBeNull();
    p.operations=[{...hole("cut",0,0),type:"INNER_CUT",x:180,y:110,width:40,height:30,
      diameter:null,depth:15}];
    expect(makeGraphicOperation(p,"hole",{x:200,y:120},settings).error).toMatch(/recorte/i);
  });
  it("aproxima ao centro de furos, bordas e grade de 32 mm quando ligada",()=>{
    const p=part();p.operations=[hole("a",37,32)];
    const snap=snapGraphicPoint(p,{x:40,y:34},6,false);
    expect(snap.point).toEqual({x:37,y:32});
    const grid=snapGraphicPoint(p,{x:65,y:127},4,true);
    expect(grid.point).toEqual({x:64,y:128});
    expect(snapGraphicPoint(p,{x:40,y:34},6,false,["a"]).point).toEqual({x:40,y:34});
  });
  it("move várias operações em uma transação, com IDs preservados e sem mutação original",()=>{
    const p=part();p.operations=[hole("a",37,32),hole("b",37,64)];
    const result=transformGraphicOperations(p,["a","b"],32,16);
    expect(result.error).toBeNull();
    expect(result.operations.map(op=>[op.id,op.x,op.y])).toEqual([["a",69,48],["b",69,80]]);
    expect(p.operations[0]!.x).toBe(37);
  });
  it("impede duplicação no mesmo ponto para evitar usinagem duplicada",()=>{
    const p=part();p.operations=[hole("a",37,32)];
    const r=transformGraphicOperations(p,["a"],0,0,true);
    expect(r.error).toMatch(/deslocamento/i);
    expect(r.operations).toBe(p.operations);
  });
  it("não aplica movimento parcial se qualquer operação ultrapassar o contorno",()=>{
    const p=part();p.operations=[hole("a",37,32),hole("b",497,64)];
    const result=transformGraphicOperations(p,["a","b"],5,0);
    expect(result.error).not.toBeNull();
    expect(result.operations).toBe(p.operations);
  });
  it("duplica o conjunto em IDs novos e mantém operações originais",()=>{
    const p=part();p.operations=[hole("a",37,32),hole("b",37,64)];
    let i=0;
    const result=transformGraphicOperations(p,["a","b"],32,0,true,()=>String(++i));
    expect(result.error).toBeNull();
    expect(result.operations).toHaveLength(4);
    expect(result.operations.slice(2).map(x=>[x.id,x.x,x.metadata["duplicatedFrom"]]))
      .toEqual([["1",69,"a"],["2",69,"b"]]);
  });
  it("impede transformar operações importadas complexas ou contornos CNC",()=>{
    const p=part();
    const complex={...hole("x",70,70),metadata:{source:"f4g",format4RawCommand:"G81"}};
    expect(graphicEditable(complex)).toBe(false);
    expect(validateGraphicPlacement(p,complex)).not.toBeNull();
    p.operations=[complex];
    expect(transformGraphicOperations(p,["x"],30,0).error).not.toBeNull();
  });
  it("seleciona vários centros de usinagem por retângulo",()=>{
    const p=part();p.operations=[hole("a",37,32),hole("b",37,64),hole("c",400,300)];
    expect(marqueeGraphicIds(p,{x:0,y:0},{x:100,y:100})).toEqual(["a","b"]);
  });
});