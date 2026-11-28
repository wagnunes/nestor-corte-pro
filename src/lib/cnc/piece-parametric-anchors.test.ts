import {describe,it,expect} from "vitest";
import {getParametricAnchor,hasParametricAnchors,resizePieceWithParametricAnchors,
  setParametricAnchors} from "./piece-parametric-anchors";
import type {Piece,CNCOperation} from "./types";
const makePiece=():Piece=>({
  id:"p",code:"P1",name:"Lateral",width:500,height:320,thickness:15,quantity:1,
  material:"BRANCO",grainDirection:"vertical",rotationLocked:false,
  edgeBanding:{top:false,bottom:false,left:false,right:false},face:"TOP",
  operations:[],origin:{file:"t",line:null,jsonPath:null},
});
const hole=(id:string,x:number,y:number):CNCOperation=>({
  id,pieceId:"p",type:"HOLE",x,y,diameter:3,depth:8,
  width:null,height:null,angle:0,face:"TOP",tool:null,metadata:{},
});
const slot=(id:string,x:number,y:number):CNCOperation=>({
  ...hole(id,x,y),type:"SLOT",diameter:null,width:80,height:10,
});
describe("Gabaritos paramétricos por bordas",()=>{
 it("vincula operações sem alterar coordenadas, profundidades ou diâmetros",()=>{
   const p=makePiece();p.operations=[hole("a",463,32),slot("b",60,90)];
   const r=setParametricAnchors(p,["a","b"],{x:"right",y:"bottom"});
   expect(r.error).toBeNull();
   expect(r.operations.map(op=>[op.x,op.y,op.diameter])).toEqual([[463,32,3],[60,90,null]]);
   expect(getParametricAnchor(r.operations[0]!)).toEqual({x:"right",y:"bottom"});
   expect(p.operations[0]!.metadata["parametricAnchorX"]).toBeUndefined();
 });
 it("aumenta a largura e mantém a distância à borda direita",()=>{
   const p=makePiece();p.operations=setParametricAnchors({...p,operations:[hole("a",463,32)]},["a"],{x:"right",y:"bottom"}).operations;
   const result=resizePieceWithParametricAnchors(p,700,320);
   expect(result.error).toBeNull();
   expect(result.changed).toBe(1);
   expect(result.piece.operations[0]).toMatchObject({x:663,y:32,diameter:3,depth:8,face:"TOP"});
   expect(result.piece.width).toBe(700);
   expect(p.width).toBe(500);
 });
 it("alinha centro em dois eixos com resize simultâneo e preserva furos fixos",()=>{
   const p=makePiece();p.operations=[hole("center",250,160),hole("fixed",37,32)];
   p.operations=setParametricAnchors(p,["center"],{x:"center",y:"center"}).operations;
   const r=resizePieceWithParametricAnchors(p,600,400);
   expect(r.error).toBeNull();
   expect(r.piece.operations.map(op=>[op.x,op.y])).toEqual([[300,200],[37,32]]);
 });
 it("ancora no topo esquerdo e move somente Y na mudança de altura",()=>{
   const p=makePiece();p.operations=[slot("s",20,285)];
   p.operations=setParametricAnchors(p,["s"],{x:"left",y:"top"}).operations;
   const r=resizePieceWithParametricAnchors(p,500,400);
   expect(r.piece.operations[0]).toMatchObject({x:20,y:365,width:80,height:10});
 });
 it("rejeita redução que deixa furo fixo fora da peça de forma atômica",()=>{
   const p=makePiece();p.operations=[hole("a",37,32),hole("b",480,300)];
   p.operations=setParametricAnchors(p,["a"],{x:"left",y:"bottom"}).operations;
   const r=resizePieceWithParametricAnchors(p,400,300);
   expect(r.error).toMatch(/limites|contorno/i);
   expect(r.piece).toBe(p);
 });
 it("rejeita colisão de furações idênticas causada pela mudança de largura",()=>{
   const p=makePiece();p.operations=[hole("a",400,100),hole("b",300,100)];
   p.operations=setParametricAnchors(p,["b"],{x:"right",y:"bottom"}).operations;
   const r=resizePieceWithParametricAnchors(p,600,320);
   expect(r.error).toMatch(/idênticas/i);
   expect(r.piece).toBe(p);
 });
 it("recusa redimensionamento de peça com contorno real",()=>{
   const p=makePiece();p.contour=[{x:0,y:0},{x:500,y:0},{x:500,y:200},{x:200,y:200},{x:200,y:320},{x:0,y:320}];
   p.operations=[hole("a",37,32)];
   const r=resizePieceWithParametricAnchors(p,700,320);
   expect(r.error).toMatch(/contorno/i);
 });
 it("não reinterpreta comandos F4G nem vincula operação complexa",()=>{
   const p=makePiece();p.operations=[hole("a",37,32),{
    ...hole("b",50,50),metadata:{source:"f4g",format4RawCommand:"G81"},
   }];
   const r=setParametricAnchors(p,["a","b"],{x:"right",y:"top"});
   expect(r.error).toMatch(/importadas/i);
   expect(r.operations).toBe(p.operations);
 });
 it("desvincula operações preservando coordenadas existentes",()=>{
   const p=makePiece();p.operations=[hole("a",463,32)];
   p.operations=setParametricAnchors(p,["a"],{x:"right",y:"bottom"}).operations;
   expect(hasParametricAnchors(p)).toBe(true);
   p.operations=setParametricAnchors(p,["a"],null).operations;
   expect(hasParametricAnchors(p)).toBe(false);
   expect(getParametricAnchor(p.operations[0]!)).toBeNull();
   expect(p.operations[0]!.x).toBe(463);
 });
});
