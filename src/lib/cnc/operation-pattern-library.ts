/** Biblioteca de operações geométricas simples (sem G-code nem comandos F4G).
 * Modelos guardam posições relativas à origem do conjunto em mm, nunca ao
 * projeto de origem. IDs e ferramentas de máquina não são reutilizados. */
import { graphicEditable, validateGraphicPlacement, type GraphicResult } from "./piece-graphic-editor";
import type { CNCOperation, OperationType, Piece } from "./types";
import { getParametricAnchor, type AnchorX, type AnchorY } from "./piece-parametric-anchors";

const MAX_PATTERNS=100, MAX_OPERATIONS=80, MAX_JSON_BYTES=800_000;
const allowed: ReadonlySet<string>=new Set([
  "HOLE","THROUGH_HOLE","BLIND_HOLE","DRILLING","HINGE","MINIFIX","DOWEL",
  "SLOT","CHANNEL","POCKET",
]);
const validNumber=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v);
const mm=(v:number)=>Math.round(v*1000)/1000;
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);

export interface PatternOperation {
  type: OperationType;
  x:number; y:number;
  width:number|null; height:number|null; diameter:number|null;
  depth:number; face:"TOP"|"BOTTOM"; angle:number|null;
  brand?:string; model?:string; templateKind?:string; position?:number;
  /** Vínculo das operações a bordas da nova peça após aplicar o modelo. */
  anchorX?:AnchorX; anchorY?:AnchorY;
}
export interface OperationPattern {
  version:1;
  id:string; name:string; createdAt:string;
  sourceThickness:number;
  operations:PatternOperation[];
}
export interface PatternResult { pattern:OperationPattern|null; error:string|null }

function templateSafe(op:CNCOperation):boolean {
  return graphicEditable(op) && allowed.has(op.type) &&
    validNumber(op.depth) && op.depth>0 &&
    (op.face==="TOP"||op.face==="BOTTOM") &&
    (op.angle===null||op.angle===0);
}
function safeHardwareMeta(op:CNCOperation):Pick<PatternOperation,"brand"|"model"|"templateKind"|"position"> {
  const result: Pick<PatternOperation,"brand"|"model"|"templateKind"|"position">={};
  if(op.metadata["source"]!=="hardware-template")return result;
  const brand=op.metadata["brand"],model=op.metadata["model"],kind=op.metadata["templateKind"],pos=op.metadata["position"];
  if(typeof brand==="string"&&brand.length<=80) result.brand=brand;
  if(typeof model==="string"&&model.length<=120) result.model=model;
  if(typeof kind==="string"&&kind.length<=40) result.templateKind=kind;
  if(typeof pos==="number"&&Number.isInteger(pos)&&pos>=0&&pos<=100) result.position=pos;
  return result;
}

export function createOperationPattern(
  piece:Piece, ids:readonly string[], name:string,
  newId:()=>string=()=>crypto.randomUUID(),
):PatternResult {
  const title=name.trim();
  if(!title||title.length>80) return {pattern:null,error:"Informe um nome de até 80 caracteres."};
  if(ids.length<1||ids.length>MAX_OPERATIONS||new Set(ids).size!==ids.length)
    return {pattern:null,error:"Selecione de 1 a 80 operações distintas."};
  if(!validNumber(piece.thickness)||piece.thickness<=0)
    return {pattern:null,error:"A peça de origem precisa ter espessura definida."};
  const chosen=new Set(ids),operations=piece.operations.filter(op=>chosen.has(op.id));
  if(operations.length!==ids.length||operations.some(op=>!templateSafe(op)))
    return {pattern:null,error:"O conjunto contém operações complexas, importadas ou sem medidas válidas."};
  if(operations.some(op=>op.depth!>piece.thickness!+0.001))
    return {pattern:null,error:"Há profundidade superior à espessura da peça."};
  if(operations.some(op=>validateGraphicPlacement(piece,op)!==null))
    return {pattern:null,error:"Há usinagem fora do contorno real da peça."};
  const minX=Math.min(...operations.map(op=>op.x!)),minY=Math.min(...operations.map(op=>op.y!));
  const entries:PatternOperation[]=operations.map(op=>({
    type:op.type,x:mm(op.x!-minX),y:mm(op.y!-minY),
    width:op.width,height:op.height,diameter:op.diameter,
    depth:op.depth!,face:op.face as "TOP"|"BOTTOM",angle:op.angle,
    ...safeHardwareMeta(op),
    ...(getParametricAnchor(op) ? {
      anchorX:getParametricAnchor(op)!.x, anchorY:getParametricAnchor(op)!.y,
    } : {}),
  }));
  return {pattern:{version:1,id:newId(),name:title,createdAt:new Date().toISOString(),
    sourceThickness:piece.thickness,operations:entries},error:null};
}

/** Valida dados reimportados como dados não confiáveis, sem carregar metadados CNC.
 * Não aceita modelos vazios, campos adicionais perigosos são descartados. */
export function validateOperationPattern(input:unknown):OperationPattern {
  if(!obj(input)||input["version"]!==1||
     typeof input["id"]!=="string"||!input["id"]||input["id"].length>100||
     typeof input["name"]!=="string"||!input["name"].trim()||input["name"].length>80||
     typeof input["createdAt"]!=="string"||!Number.isFinite(Date.parse(input["createdAt"]))||
     !validNumber(input["sourceThickness"])||input["sourceThickness"]<=0||
     !Array.isArray(input["operations"])||input["operations"].length<1||input["operations"].length>MAX_OPERATIONS)
    throw new Error("Modelo de operações inválido ou incompatível.");
  const ops:PatternOperation[]=input["operations"].map((v:unknown)=>{
    if(!obj(v)||typeof v["type"]!=="string"||!allowed.has(v["type"])||
       !validNumber(v["x"])||!validNumber(v["y"])||v["x"]<0||v["y"]<0||
       !validNumber(v["depth"])||v["depth"]<=0||
       !(v["face"]==="TOP"||v["face"]==="BOTTOM")||
       !(v["angle"]===null||v["angle"]===0))throw new Error("Modelo contém usinagem incompatível.");
    const holeTypes=new Set(["HOLE","THROUGH_HOLE","BLIND_HOLE","DRILLING","HINGE","MINIFIX","DOWEL"]);
    const hole=holeTypes.has(v["type"]);
    if(hole?(!validNumber(v["diameter"])||v["diameter"]<=0):
       (!validNumber(v["width"])||v["width"]<=0||!validNumber(v["height"])||v["height"]<=0))
      throw new Error("Modelo contém medidas ou diâmetro inválidos.");
    const entry:PatternOperation={
      type:v["type"] as OperationType,x:mm(v["x"]),y:mm(v["y"]),
      width:hole?null:v["width"] as number,
      height:hole?null:v["height"] as number,
      diameter:hole?v["diameter"] as number:null,
      depth:v["depth"],face:v["face"] as "TOP"|"BOTTOM",angle:v["angle"] as 0|null,
    };
    for(const k of ["brand","model","templateKind"] as const){
      if(typeof v[k]==="string"&&v[k].length<=120)entry[k]=v[k];
    }
    if(validNumber(v["position"])&&Number.isInteger(v["position"])&&v["position"]>=0&&v["position"]<=100)entry.position=v["position"];
    if(v["anchorX"]!==undefined||v["anchorY"]!==undefined){
      const x=v["anchorX"],y=v["anchorY"];
      if((x!=="left"&&x!=="center"&&x!=="right")||
         (y!=="bottom"&&y!=="center"&&y!=="top"))
        throw new Error("Modelo contém vínculo paramétrico inválido.");
      entry.anchorX=x;
      entry.anchorY=y;
    }
    return entry;
  });
  return {version:1,id:input["id"],name:input["name"].trim(),
    createdAt:input["createdAt"],sourceThickness:input["sourceThickness"],operations:ops};
}

export function applyOperationPattern(
  piece:Piece, pattern:OperationPattern, anchor:{x:number;y:number},
  newId:()=>string=()=>crypto.randomUUID(),
):GraphicResult {
  if(!validNumber(anchor.x)||!validNumber(anchor.y))
    return {operations:piece.operations,error:"Informe as coordenadas X/Y em milímetros."};
  if(!validNumber(piece.thickness)||piece.thickness<=0)
    return {operations:piece.operations,error:"Defina a espessura da peça de destino."};
  let selected:OperationPattern;
  try{selected=validateOperationPattern(pattern);}catch(e){
    return {operations:piece.operations,error:e instanceof Error?e.message:"Modelo inválido."};
  }
  const next:CNCOperation[]=[];
  for(const [index,item] of selected.operations.entries()){
    if(item.depth>piece.thickness+0.001)
      return {operations:piece.operations,error:"Operação "+(index+1)+": profundidade superior à espessura."};
    if(item.type==="THROUGH_HOLE" && item.depth < piece.thickness-0.001)
      return {operations:piece.operations,error:"Operação "+(index+1)+": furo passante com profundidade insuficiente."};
    const metadata:CNCOperation["metadata"]={source:"operation-library",patternId:selected.id};
    for(const key of ["brand","model","templateKind","position"] as const){
      if(item[key]!=null)metadata[key]=item[key]!;
    }
    if(item.anchorX&&item.anchorY){
      metadata["parametricAnchorX"]=item.anchorX;
      metadata["parametricAnchorY"]=item.anchorY;
    }
    const op:CNCOperation={
      id:newId(),pieceId:piece.id,type:item.type,x:mm(anchor.x+item.x),y:mm(anchor.y+item.y),
      width:item.width,height:item.height,diameter:item.diameter,
      depth:item.depth,face:item.face,angle:item.angle,
      tool:null,metadata,
    };
    const issue=validateGraphicPlacement(piece,op);
    if(issue) return {operations:piece.operations,error:"Operação "+(index+1)+": "+issue};
    if([...piece.operations,...next].some(other=>sameMachining(other,op)))
      return {operations:piece.operations,error:"Operação "+(index+1)+": há usinagem idêntica no destino."};
    next.push(op);
  }
  return {operations:[...piece.operations,...next],error:null};
}
function sameMachining(a:CNCOperation,b:CNCOperation){
  return a.type===b.type&&a.face===b.face&&a.tool===b.tool&&a.depth===b.depth&&
    a.width===b.width&&a.height===b.height&&a.diameter===b.diameter&&a.angle===b.angle&&
    Math.abs((a.x??NaN)-(b.x??NaN))<=0.001&&Math.abs((a.y??NaN)-(b.y??NaN))<=0.001;
}
export function parseOperationPatternLibrary(raw:string):OperationPattern[] {
  if(raw.length>MAX_JSON_BYTES)throw new Error("Biblioteca muito grande; limite de 800 KB.");
  let parsed:unknown;try{parsed=JSON.parse(raw);}catch{throw new Error("Arquivo JSON inválido.");}
  if(!obj(parsed)||parsed["version"]!==1||!Array.isArray(parsed["patterns"])||
     parsed["patterns"].length>MAX_PATTERNS)
    throw new Error("Arquivo de biblioteca incompatível ou excessivo.");
  const list=parsed["patterns"].map(validateOperationPattern);
  if(new Set(list.map(p=>p.id)).size!==list.length)throw new Error("IDs de modelos duplicados na biblioteca.");
  return list;
}
export function serializeOperationPatternLibrary(patterns:readonly OperationPattern[]):string {
  if(patterns.length>MAX_PATTERNS)throw new Error("Limite de 100 modelos por biblioteca.");
  return JSON.stringify({version:1,patterns:patterns.map(validateOperationPattern)},null,2);
}
export function mergeOperationPatternLibrary(
  existing:readonly OperationPattern[], imported:readonly OperationPattern[],
):OperationPattern[] {
  const byId=new Map(existing.map(pattern=>[pattern.id,validateOperationPattern(pattern)]));
  for(const pattern of imported)byId.set(pattern.id,validateOperationPattern(pattern));
  if(byId.size>MAX_PATTERNS)throw new Error("A biblioteca excederia o limite de 100 modelos.");
  return [...byId.values()].sort((a,b)=>a.name.localeCompare(b.name,"pt-BR"));
}
