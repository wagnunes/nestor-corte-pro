import {describe,it,expect} from "vitest";
import {mirrorGraphicOperations} from "./piece-graphic-editor";
import {createOperationPattern,applyOperationPattern,parseOperationPatternLibrary,
  serializeOperationPatternLibrary,mergeOperationPatternLibrary,validateOperationPattern}
  from "./operation-pattern-library";
import type {Piece,CNCOperation} from "./types";
import {resizePieceWithParametricAnchors,setParametricAnchors} from "./piece-parametric-anchors";
const part=(w=500,h=320,thickness=15):Piece=>({
  id:"target",code:"P001",name:"Peça",material:"BRANCO15",thickness,
  width:w,height:h,quantity:1,grainDirection:"vertical",rotationLocked:false,
  edgeBanding:{top:false,bottom:false,left:false,right:false},
  face:"TOP",operations:[],origin:{file:"test",line:null,jsonPath:null},
});
const hole=(id:string,x:number,y:number,diameter=3,depth=8):CNCOperation=>({
  id,pieceId:"target",type:"HOLE",x,y,width:null,height:null,
  diameter,depth,angle:0,face:"TOP",tool:null,metadata:{},
});
const slot=(id:string,x:number,y:number):CNCOperation=>({
  ...hole(id,x,y),type:"SLOT",diameter:null,width:80,height:10,depth:6,
});

describe("espelhamento de operações",()=>{
  it("espelha X em coordenadas locais, sem modificar diâmetro nem face",()=>{
    const p=part();p.operations=[hole("a",37,32),slot("b",60,90)];
    const r=mirrorGraphicOperations(p,["a","b"],"x");
    expect(r.error).toBeNull();
    expect(r.operations.map(op=>[op.id,op.x,op.y,op.diameter,op.face]))
      .toEqual([["a",463,32,3,"TOP"],["b",360,90,null,"TOP"]]);
    expect(p.operations[0]!.x).toBe(37);
  });
  it("espelha Y preservando o canto inferior esquerdo de rasgos",()=>{
    const p=part();p.operations=[hole("a",37,32),slot("b",60,90)];
    const r=mirrorGraphicOperations(p,["a","b"],"y");
    expect(r.operations.map(op=>[op.y,op.height])).toEqual([[288,null],[220,10]]);
  });
  it("cópia espelhada gera IDs distintos e mantém a peça original",()=>{
    const p=part();p.operations=[hole("a",37,32)];
    const r=mirrorGraphicOperations(p,["a"],"x",true,()=>"mirror-a");
    expect(r.error).toBeNull();
    expect(r.operations).toHaveLength(2);
    expect(r.operations[0]!.id).toBe("a");
    expect(r.operations[1]).toMatchObject({id:"mirror-a",x:463,y:32,diameter:3,pieceId:"target"});
  });
  it("rejeita cópia no eixo de simetria sem alterar dados originais",()=>{
    const p=part();p.operations=[hole("a",250,160)];
    const r=mirrorGraphicOperations(p,["a"],"x",true);
    expect(r.operations).toBe(p.operations);
    expect(r.error).toMatch(/idênticas/i);
  });
  it("recusa contornos especiais e comandos F4G mesmo se misturados a um furo",()=>{
    const p=part();
    p.operations=[hole("a",37,32),{...hole("b",80,40),metadata:{source:"f4g",format4RawCommand:"G81"}}];
    const r=mirrorGraphicOperations(p,["a","b"],"x",true);
    expect(r.operations).toBe(p.operations);
    expect(r.error).toMatch(/importados/i);
  });
  it("rejeita transformação de um painel L quando o destino espelhado fica fora",()=>{
    const p=part();
    p.contour=[{x:0,y:0},{x:500,y:0},{x:500,y:200},{x:240,y:200},{x:240,y:320},{x:0,y:320}];
    p.operations=[hole("a",37,270)];
    const r=mirrorGraphicOperations(p,["a"],"x");
    expect(r.error).toMatch(/contorno/i);
    expect(r.operations).toBe(p.operations);
  });
});

describe("biblioteca de operações reutilizáveis",()=>{
  it("guarda coordenadas relativas e reaplica o conjunto em outra peça",()=>{
    const original=part();original.operations=[hole("a",37,32),hole("b",37,64),slot("s",90,40)];
    const created=createOperationPattern(original,["a","b","s"],"Gabarito com rasgo",()=>"p-01");
    expect(created.error).toBeNull();
    expect(created.pattern?.operations.map(op=>[op.x,op.y]))
      .toEqual([[0,0],[0,32],[53,8]]);
    const dest=part(700,500);
    let n=0;
    const applied=applyOperationPattern(dest,created.pattern!,{x:50,y:60},()=>String(++n));
    expect(applied.error).toBeNull();
    expect(applied.operations.map(op=>[op.x,op.y]))
      .toEqual([[50,60],[50,92],[103,68]]);
    expect(applied.operations.every(op=>op.tool===null&&op.pieceId==="target")).toBe(true);
    expect(applied.operations[0]!.diameter).toBe(3);
  });
  it("rejeita modelo cujo furo ultrapassa contorno de peça de destino",()=>{
    const p=part();p.operations=[hole("a",37,32)];
    const pattern=createOperationPattern(p,["a"],"Furo",()=>"p").pattern!;
    const target=part(200,100);
    const result=applyOperationPattern(target,pattern,{x:199,y:50});
    expect(result.error).toMatch(/contorno|limites/i);
    expect(result.operations).toBe(target.operations);
  });
  it("não permite profundidade acima da espessura da peça destino",()=>{
    const p=part();p.operations=[hole("a",37,32,5,12)];
    const pattern=createOperationPattern(p,["a"],"Furo profundo").pattern!;
    const target=part(200,100,9);
    expect(applyOperationPattern(target,pattern,{x:30,y:30}).error).toMatch(/profundidade/i);
  });
  it("impede repetir exatamente a mesma usinagem no destino",()=>{
    const p=part();p.operations=[hole("a",37,32)];
    const pattern=createOperationPattern(p,["a"],"Furo").pattern!;
    const target=part();target.operations=[hole("existing",80,80)];
    const result=applyOperationPattern(target,pattern,{x:80,y:80});
    expect(result.error).toMatch(/idêntica/i);
    expect(result.operations).toBe(target.operations);
  });
  it("não salva operações F4G não interpretadas nem geometria complexa",()=>{
    const p=part();p.operations=[{...hole("a",37,32),metadata:{source:"f4g",format4RawCommand:"G81"}}];
    const result=createOperationPattern(p,["a"],"Não permitido");
    expect(result.error).toBeTruthy();
    expect(result.pattern).toBeNull();
  });
  it("JSON importado é validado e não transporta comandos CNC",()=>{
    const p=part();p.operations=[hole("a",37,32)];
    const saved=createOperationPattern(p,["a"],"Furo 3 mm").pattern!;
    const raw=serializeOperationPatternLibrary([saved]);
    const recovered=parseOperationPatternLibrary(raw);
    expect(recovered[0]!.operations[0]!.diameter).toBe(3);
    const untrusted=JSON.parse(raw);
    untrusted.patterns[0].operations[0].metadata={format4RawCommand:"G81"};
    const imported=parseOperationPatternLibrary(JSON.stringify(untrusted));
    expect("metadata" in imported[0]!.operations[0]!).toBe(false);
  });
  it("bloqueia arquivo incompatível e coordenadas inválidas",()=>{
    expect(()=>parseOperationPatternLibrary('{"version":2,"patterns":[]}')).toThrow(/incompatível/i);
    expect(()=>validateOperationPattern({version:1,name:"x"})).toThrow();
    expect(()=>parseOperationPatternLibrary("{")).toThrow(/JSON/i);
  });
  it("mescla bibliotecas por identificador sem duplicar modelos",()=>{
    const p=part();p.operations=[hole("a",37,32)];
    const saved=createOperationPattern(p,["a"],"Meu modelo",()=>"a").pattern!;
    expect(mergeOperationPatternLibrary([saved],[{...saved,name:"Atualizado"}])).toHaveLength(1);
    expect(mergeOperationPatternLibrary([saved],[{...saved,name:"Atualizado"}])[0]!.name).toBe("Atualizado");
  });
});


describe("gabaritos da biblioteca com vínculos paramétricos",()=>{
  it("salva, exporta, importa e reaplica as referências X/Y com novos IDs",()=>{
    const original=part();
    original.operations=[hole("a",37,32),hole("b",463,32)];
    original.operations=setParametricAnchors(original,["b"],{x:"right",y:"bottom"}).operations;
    const pattern=createOperationPattern(original,["a","b"],"Laterais",()=>"pattern-param").pattern!;
    expect(pattern.operations[1]).toMatchObject({anchorX:"right",anchorY:"bottom"});
    const imported=parseOperationPatternLibrary(serializeOperationPatternLibrary([pattern]))[0]!;
    const target=part(700,320);
    let id=0;
    const applied=applyOperationPattern(target,imported,{x:37,y:32},()=>String(++id));
    expect(applied.error).toBeNull();
    expect(applied.operations[1]!.metadata["parametricAnchorX"]).toBe("right");
    const withOp:Piece={...target,operations:applied.operations};
    const resized=resizePieceWithParametricAnchors(withOp,800,320);
    expect(resized.error).toBeNull();
    expect(resized.piece.operations.map(op=>op.x)).toEqual([37,563]);
  });
  it("bloqueia âncoras inválidas em JSON importado",()=>{
    const original=part();original.operations=[hole("a",37,32)];
    original.operations=setParametricAnchors(original,["a"],{x:"left",y:"bottom"}).operations;
    const pattern=createOperationPattern(original,["a"],"Teste",()=>"id").pattern!;
    const json=JSON.parse(serializeOperationPatternLibrary([pattern]));
    json.patterns[0].operations[0].anchorX="executar()";
    expect(()=>parseOperationPatternLibrary(JSON.stringify(json))).toThrow(/paramétrico/i);
  });
});
