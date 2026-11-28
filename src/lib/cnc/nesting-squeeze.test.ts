import { describe, expect, it } from "vitest";
import { squeezeSheetTowardsOrigin } from "./nesting-squeeze";
import { isSmallPiece, runNesting } from "./nesting";
import { validateNestingClearances } from "./nesting-validation";
import { defaultProject } from "./demo";
import { TEST_CNC_SETTINGS } from "./cnc/test-tools";
import type { NestedSheet, Piece, PlacedPiece, ProjectSettings } from "./types";
import type { SheetOrigin } from "./coordinates";

const p = (id:string,width:number,height:number, group?:string):Piece=>({
  id,code:id,name:id,material:"CUMARU",thickness:15,width,height,quantity:1,
  grainDirection:"vertical",rotationLocked:true,
  edgeBanding:{top:false,bottom:false,left:false,right:false},
  face:"TOP",operations:[],origin:{file:"test",line:1,jsonPath:null},
  ...(group?{grainGroup:{id:group,order:id==="a"?0:1}}:{}),
});
const fixture=():Piece[]=>[p("a",450,300),p("b",400,300)];
const layout=(items:PlacedPiece[],settings:ProjectSettings):NestedSheet=>({
  index:1,materialIndex:1,width:settings.sheet.width,height:settings.sheet.height,
  thickness:15,material:"CUMARU",items,usableArea:(settings.sheet.width-20)*(settings.sheet.height-20),
  usedArea:items.reduce((s,i)=>s+i.width*i.height,0),
  utilization:50,
});
const placed=(piece:Piece,x:number,y:number,rotation=0):PlacedPiece=>({
  instanceId:piece.id+"#1",pieceId:piece.id,code:piece.code,
  x,y,width:piece.width!,height:piece.height!,rotation:rotation as PlacedPiece["rotation"],copyIndex:1,
});
const cfg=(origin:SheetOrigin="bl"):ProjectSettings=>{
  const settings=defaultProject().settings;
  settings.sheet={...settings.sheet,width:1200,height:900,margin:10,gap:12,material:"CUMARU",thickness:15};
  settings.cnc={...TEST_CNC_SETTINGS,sheetOrigin:origin};
  return settings;
};
const baseline=(origin:SheetOrigin)=>{
  const settings=cfg(origin), pieces=fixture();
  const base=[placed(pieces[0]!,100,100),placed(pieces[1]!,600,100)];
  const left=origin==="br"||origin==="tr", upper=origin==="tl"||origin==="tr";
  const items=base.map(item=>({
    ...item,
    x:left?1200-item.x-item.width:item.x,
    y:upper?900-item.y-item.height:item.y,
  }));
  return {pieces,settings,before:layout(items,settings)};
};
const validate=(sheet:NestedSheet,pieces:Piece[],settings:ProjectSettings)=>
  validateNestingClearances({sheets:[sheet],unplaced:[],totalPieces:sheet.items.length,
    averageUtilization:50,createdAt:"test"},settings.sheet,pieces,settings);

describe("espremer peças para o ponto zero selecionado",()=>{
  it.each(["bl","br","tl","tr"] as const)("espreme no canto %s sem girar, perder peças ou alterar o GAP",origin=>{
    const {pieces,settings,before}=baseline(origin);
    const byId=new Map(pieces.map(piece=>[piece.id,piece]));
    const result=squeezeSheetTowardsOrigin(before,byId,settings,isSmallPiece);
    expect(result).not.toBe(before);
    expect(result.items.map(i=>i.instanceId)).toEqual(before.items.map(i=>i.instanceId));
    const x0=Math.min(...result.items.map(i=>i.x));
    const y0=Math.min(...result.items.map(i=>i.y));
    const x1=Math.max(...result.items.map(i=>i.x+i.width));
    const y1=Math.max(...result.items.map(i=>i.y+i.height));
    expect(origin==="br"||origin==="tr" ? x1 : x0)
      .toBe(origin==="br"||origin==="tr"?1190:10);
    expect(origin==="tl"||origin==="tr" ? y1 : y0)
      .toBe(origin==="tl"||origin==="tr"?890:10);
    for(const item of result.items){
      const old=before.items.find(x=>x.instanceId===item.instanceId)!;
      expect(item.rotation).toBe(old.rotation);
      expect(item.width).toBe(old.width);
      expect(item.height).toBe(old.height);
    }
    expect(validate(result,pieces,settings).issues).toHaveLength(0);
  });

  it("mantém uma reserva para peça pequena e não reduz sua segurança anterior",()=>{
    const settings=cfg(), pieces=[p("small",90,70),p("large",450,300)];
    const before=layout([placed(pieces[0]!,100,110),placed(pieces[1]!,550,100)],settings);
    const result=squeezeSheetTowardsOrigin(before,new Map(pieces.map(p=>[p.id,p])),settings,isSmallPiece);
    const small=result.items.find(x=>x.pieceId==="small")!;
    expect(small.x).toBe(34);
    expect(small.y).toBe(34);
    expect(validate(result,pieces,settings).issues).toHaveLength(0);
  });
  it("não desloca grupos de veio fora de sequência nem quebra distâncias relativas",()=>{
    const settings=cfg(),pieces=[p("a",180,200,"frentes"),p("b",180,200,"frentes")];
    const before=layout([placed(pieces[0]!,150,150),placed(pieces[1]!,342,150)],settings);
    const result=squeezeSheetTowardsOrigin(before,new Map(pieces.map(p=>[p.id,p])),settings,isSmallPiece);
    expect(result.items[1]!.x-result.items[0]!.x).toBe(192);
    expect(result.items[1]!.y).toBe(result.items[0]!.y);
    expect(validate(result,pieces,settings).issues).toHaveLength(0);
  });
  it("preserva agrupamento de peças iguais mesmo com códigos distintos",()=>{
    const settings={...cfg(),groupSameSizeMaterials:["Cumaru"]};
    const pieces=[p("a",180,200),p("b",180,200)];
    const before=layout([placed(pieces[0]!,150,150),placed(pieces[1]!,342,150)],settings);
    const result=squeezeSheetTowardsOrigin(before,new Map(pieces.map(p=>[p.id,p])),settings,isSmallPiece);
    expect(result.items[1]!.x-result.items[0]!.x).toBe(192);
    expect(result.items[1]!.y).toBe(result.items[0]!.y);
    expect(validate(result,pieces,settings).issues).toHaveLength(0);
  });
  it("não altera a entrada nem posições de chapa com um só item",()=>{
    const {settings,pieces,before}=baseline("br");
    const single=layout([before.items[0]!],settings);
    expect(squeezeSheetTowardsOrigin(single,new Map(pieces.map(p=>[p.id,p])),settings,isSmallPiece)).toBe(single);
    const moved=squeezeSheetTowardsOrigin(before,new Map(pieces.map(p=>[p.id,p])),settings,isSmallPiece);
    expect(before.items[0]!.x).toBe(1200-100-450);
    expect(moved.items[0]).not.toBe(before.items[0]);
  });
  it("desliza para dentro do recorte aberto de uma peça em L até o GAP real", () => {
    const settings = cfg();
    const a = { ...p("L", 500, 500), contour: [
      { x: 0, y: 0 }, { x: 500, y: 0 }, { x: 500, y: 130 },
      { x: 130, y: 130 }, { x: 130, y: 500 }, { x: 0, y: 500 },
    ] } satisfies Piece;
    const b = p("B", 330, 320);
    const before = layout([placed(a, 10, 10), placed(b, 225, 245)], settings);
    const after = squeezeSheetTowardsOrigin(before, new Map([[a.id, a], [b.id, b]]), settings, isSmallPiece);
    expect(after.items[1]).toMatchObject({ x: 152, y: 152, rotation: 0 });
    expect(validate(after, [a, b], settings).issues).toHaveLength(0);
  });

  it("preserva o bloco de tamanho quando só um membro encontra um obstáculo", () => {
    const settings = cfg();
    const a = p("a", 300, 400), b = p("b", 300, 400), stop = p("stop", 200, 150);
    const before = layout([placed(a, 120, 240), placed(b, 432, 240), placed(stop, 10, 10)], settings);
    const blocks = new Map([["a#1", "block"], ["b#1", "block"]]);
    const after = squeezeSheetTowardsOrigin(before, new Map([a, b, stop].map((piece) => [piece.id, piece])), settings, isSmallPiece, blocks);
    expect(after.items.map(({ x, y }) => [x, y])).toEqual([[10, 172], [322, 172], [10, 10]]);
    expect(validate(after, [a, b, stop], settings).issues).toHaveLength(0);
  });

  it("integra a compactação no nesting real com origem superior direita",()=>{
    const settings=cfg("tr");
    const pieces=[p("P1",460,290),p("P2",400,260),p("P3",220,220)];
    const nested=runNesting(pieces,settings);
    expect(nested.unplaced).toHaveLength(0);
    expect(nested.sheets).toHaveLength(1);
    expect(validateNestingClearances(nested,settings.sheet,pieces,settings).issues).toHaveLength(0);
    expect(nested.sheets[0]!.items).toHaveLength(3);
  });
});
