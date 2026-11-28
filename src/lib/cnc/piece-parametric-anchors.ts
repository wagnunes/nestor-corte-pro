/** Vínculos paramétricos simples: distância a uma aresta ou centro da peça.
 * O próprio X/Y atual define o offset. Mover a usinagem ajusta esse offset;
 * mudar largura/altura desloca apenas as operações vinculadas.
 * Sem eval/fórmulas dinâmicas e sem impacto nos pós-processadores CNC. */
import type { CNCOperation, Piece } from "./types";
import { graphicEditable, validateGraphicPlacement, type GraphicResult } from "./piece-graphic-editor";

export type AnchorX = "left" | "center" | "right";
export type AnchorY = "bottom" | "center" | "top";
const X = new Set<AnchorX>(["left", "center", "right"]);
const Y = new Set<AnchorY>(["bottom", "center", "top"]);
const precision = (n:number)=>Math.round(n*1000)/1000;
const finite = (v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v);
export interface ParametricResizeResult { piece:Piece; error:string|null; changed:number }

export function getParametricAnchor(op:CNCOperation):{x:AnchorX;y:AnchorY}|null {
  const x=op.metadata["parametricAnchorX"], y=op.metadata["parametricAnchorY"];
  return X.has(x as AnchorX)&&Y.has(y as AnchorY)?{x:x as AnchorX,y:y as AnchorY}:null;
}
export function hasParametricAnchors(piece:Piece):boolean {
  return piece.operations.some(op=>getParametricAnchor(op)!==null);
}

/** Cria/desfaz vínculo sem mudar a posição física de nenhum furo/rasgo. */
export function setParametricAnchors(
  piece:Piece, ids:readonly string[], anchors:{x:AnchorX;y:AnchorY}|null,
):GraphicResult {
  if(!ids.length || new Set(ids).size!==ids.length)
    return {operations:piece.operations,error:"Selecione operações distintas para vincular."};
  if(anchors && (!X.has(anchors.x)||!Y.has(anchors.y)))
    return {operations:piece.operations,error:"Referência de borda inválida."};
  const selected=new Set(ids);
  if(piece.operations.filter(op=>selected.has(op.id)).length!==ids.length)
    return {operations:piece.operations,error:"Há operação inexistente na seleção."};
  if(piece.operations.some(op=>selected.has(op.id) && !graphicEditable(op)))
    return {operations:piece.operations,error:"Operações importadas complexas ou sem coordenadas não podem ser vinculadas."};
  let changed=false;
  const operations=piece.operations.map(op=>{
    if(!selected.has(op.id))return op;
    const current=getParametricAnchor(op);
    if((anchors===null && current===null) ||
       (anchors && current?.x===anchors.x && current?.y===anchors.y))return op;
    changed=true;
    const metadata={...op.metadata};
    if(anchors){
      metadata["parametricAnchorX"]=anchors.x;
      metadata["parametricAnchorY"]=anchors.y;
    }else{
      delete metadata["parametricAnchorX"];
      delete metadata["parametricAnchorY"];
    }
    return {...op,metadata};
  });
  return {operations:changed?operations:piece.operations,error:null};
}

function restrictedGeometry(piece:Piece):boolean {
  if((piece.contour?.length??0)>=3)return true;
  return piece.operations.some(op=>
    ["CUT","INNER_CUT","OUTER_CUT","CUSTOM"].includes(op.type) ||
    op.metadata["format4RawCommand"]!=null ||
    op.metadata["path"]!=null ||
    op.metadata["points"]!=null);
}
function sameMachining(a:CNCOperation,b:CNCOperation):boolean{
  return a.id!==b.id && a.type===b.type&&a.face===b.face&&a.tool===b.tool&&
    a.depth===b.depth&&a.diameter===b.diameter&&a.width===b.width&&
    a.height===b.height&&a.angle===b.angle&&
    finite(a.x)&&finite(a.y)&&finite(b.x)&&finite(b.y)&&
    Math.abs(a.x-b.x)<0.0005&&Math.abs(a.y-b.y)<0.0005;
}

/** Não redimensiona contornos ou percursos importados. Todas as operações
 * geométricas simples (inclusive as sem vínculo) são verificadas contra o
 * tamanho novo; se uma falhar, retorna a peça original sem alterações. */
export function resizePieceWithParametricAnchors(
  piece:Piece, width:number, height:number,
):ParametricResizeResult {
  if(!finite(width)||!finite(height)||width<=0||height<=0)
    return {piece,error:"Informe comprimento X e largura Y positivos em milímetros.",changed:0};
  if(!finite(piece.width)||!finite(piece.height)||piece.width<=0||piece.height<=0)
    return {piece,error:"A peça original não possui dimensões válidas.",changed:0};
  if(Math.abs(piece.width-width)<1e-7&&Math.abs(piece.height-height)<1e-7)
    return {piece,error:null,changed:0};
  if(restrictedGeometry(piece))
    return {piece,error:"Peça com contorno, percurso especial ou comando CNC importado: use a edição técnica antes de redimensionar.",changed:0};
  const dx=width-piece.width,dy=height-piece.height;
  const factorsX:Record<AnchorX,number>={left:0,center:0.5,right:1};
  const factorsY:Record<AnchorY,number>={bottom:0,center:0.5,top:1};
  let changed=0;
  const operations:CNCOperation[]=piece.operations.map(op=>{
    const anchor=getParametricAnchor(op);
    if(!anchor)return op;
    if(!graphicEditable(op))return op;
    const x=precision(op.x!+dx*factorsX[anchor.x]);
    const y=precision(op.y!+dy*factorsY[anchor.y]);
    if(x===op.x&&y===op.y)return op;
    changed++;
    return {...op,x,y,metadata:{...op.metadata}};
  });
  const resized:Piece={...piece,width,height,operations};
  for(const op of operations){
    const anchor=getParametricAnchor(op);
    if(anchor && !graphicEditable(op))
      return {piece,error:"A peça contém vínculo paramétrico em usinagem não editável.",changed:0};
    if(!graphicEditable(op))continue;
    const issue=validateGraphicPlacement(resized,op);
    if(issue)return {piece,error:"Operação "+op.id+": "+issue,changed:0};
  }
  for(let i=0;i<operations.length;i++){
    for(let j=i+1;j<operations.length;j++){
      if(sameMachining(operations[i]!,operations[j]!))
        return {piece,error:"O novo tamanho colocaria duas usinagens idênticas na mesma posição.",changed:0};
    }
  }
  return {piece:resized,error:null,changed};
}
