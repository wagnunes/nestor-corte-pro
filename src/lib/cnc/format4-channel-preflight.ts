import type { CNCOperation, Piece } from "./types";

/** Pré-análise de rasgos/canais criados no Nestor. Não converte para G231:
 * ferramenta T1004, modo de compensação, entradas e limites ainda não homologados.
 */
export interface Format4ChannelCandidate {
  pieceId:string;
  pieceCode:string;
  operationId:string;
  operationType:"CHANNEL"|"SLOT";
  status:"CANDIDATO_GEOMETRICO"|"REVISAR_GEOMETRIA";
  reason:string;
  x:number|null;
  y:number|null;
  width:number|null;
  height:number|null;
  depth:number|null;
}
const num=(v:number|null):v is number=>v!==null&&Number.isFinite(v);
function assess(piece:Piece,op:CNCOperation):Format4ChannelCandidate {
  const base={
    pieceId:piece.id,pieceCode:piece.code,operationId:op.id,
    operationType:op.type as "CHANNEL"|"SLOT",x:op.x,y:op.y,
    width:op.width,height:op.height,depth:op.depth,
  };
  const reject=(reason:string):Format4ChannelCandidate=>({...base,status:"REVISAR_GEOMETRIA",reason});
  if(op.face!=="TOP") return reject("Face da operação não confirmada como superior");
  if(!num(op.angle)||Math.abs(op.angle)>0.01)
    return reject("Ângulo não confirmado como canal horizontal (0°)");
  if(!num(op.x)||!num(op.y)||!num(op.width)||!num(op.height)||!num(op.depth)||
    !num(piece.width)||!num(piece.height)||!num(piece.thickness))
    return reject("Faltam coordenadas, dimensões, profundidade ou espessura");
  if(op.width<=0||op.height<=0||op.depth<=0||op.depth>=piece.thickness)
    return reject("Largura, comprimento ou profundidade incompatível com a chapa");
  if(op.width/op.height<2) return reject("Geometria não é uma faixa estreita horizontal");
  if(op.x+op.width<=0||op.y+op.height<=0||op.x>=piece.width||op.y>=piece.height)
    return reject("Canal não cruza a geometria da peça");
  if(!num(op.diameter)||Math.abs(op.diameter-op.height)>0.01)
    return reject("Diâmetro da ferramenta ausente ou não coincide com a largura da faixa");
  if(op.metadata["source"]==="f4g" && op.metadata["format4RawCommand"])
    return reject("Canal F4G original já usa preservação comprovada; não regenerar");
  return {...base,status:"CANDIDATO_GEOMETRICO",
    reason:"Geometria candidata; G231 permanece BLOQUEADO até validar ferramenta, origem e parâmetros no F4Toolbox/F4Integrate"};
}
export function format4NestorChannelPreflight(pieces:Piece[]):Format4ChannelCandidate[] {
  return pieces.flatMap(piece=>piece.operations
    .filter(op=>op.type==="CHANNEL"||op.type==="SLOT")
    .map(op=>assess(piece,op)));
}
