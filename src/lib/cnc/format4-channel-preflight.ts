import type { CNCOperation, Piece } from "./types";
import { validatedOriginalG231 } from "./format4-operation-proof";

/**
 * Pré-análise geométrica de rasgos/canais. O diâmetro da FRESA não é a
 * largura final da faixa: T1004 Ø6 e G231 P7 coexistem na amostra Felder
 * 219567.f4g. Não inventa ferramenta, percurso ou comandos G231.
 */
export interface Format4ChannelCandidate {
  pieceId:string;
  pieceCode:string;
  sourceIndex:number;
  operationId:string;
  operationType:"CHANNEL"|"SLOT";
  status:"CANDIDATO_GEOMETRICO"|"REVISAR_FERRAMENTA"|"REVISAR_GEOMETRIA";
  reason:string;
  x:number|null;
  y:number|null;
  width:number|null;
  height:number|null;
  depth:number|null;
  axis:"X"|"Y"|null;
  channelWidthMm:number|null;
  channelLengthMm:number|null;
  toolDiameterMm:number|null;
  originalG231Preserved:boolean;
}
const num=(v:number|null):v is number=>v!==null&&Number.isFinite(v);
const eps=0.01;
/** Geometria é independente da validação do tipo/diâmetro da fresa. */
export function assessFormat4Channel(piece:Piece,op:CNCOperation,sourceIndex=0):Format4ChannelCandidate {
  const shape=num(op.width)&&num(op.height)&&op.width>0&&op.height>0;
  const axis:Format4ChannelCandidate["axis"]=shape&&num(op.width)&&num(op.height)
    ?op.width>=op.height?"X":"Y":null;
  const bandWidth=shape?Math.min(op.width!,op.height!):null;
  const bandLength=shape?Math.max(op.width!,op.height!):null;
  const toolDiameter=num(op.diameter)&&op.diameter>0?op.diameter:null;
  const originalG231Preserved=op.type==="CHANNEL"&&
    validatedOriginalG231(op)!==null;
  const base={
    pieceId:piece.id,pieceCode:piece.code,sourceIndex,
    operationId:op.id,operationType:op.type as "CHANNEL"|"SLOT",
    x:op.x,y:op.y,width:op.width,height:op.height,depth:op.depth,
    axis,channelWidthMm:bandWidth,channelLengthMm:bandLength,
    toolDiameterMm:toolDiameter,originalG231Preserved,
  };
  const result=(status:Format4ChannelCandidate["status"],reason:string):Format4ChannelCandidate=>
    ({...base,status,reason});
  if(op.face!=="TOP")return result("REVISAR_GEOMETRIA","Face da operação não confirmada como TOP");
  if(!num(op.x)||!num(op.y)||!shape||!num(op.depth)||
      !num(piece.width)||!num(piece.height)||!num(piece.thickness)||
      piece.width<=0||piece.height<=0||piece.thickness<=0)
    return result("REVISAR_GEOMETRIA","Faltam coordenadas, dimensões, profundidade ou espessura");
  if(op.depth<=0||op.depth>=piece.thickness)
    return result("REVISAR_GEOMETRIA","Profundidade nula, negativa ou passante: não é canal cego");
  if(bandWidth===null||bandLength===null||bandLength/bandWidth<2)
    return result("REVISAR_GEOMETRIA","Geometria não forma uma faixa alongada");
  if(op.angle!==null&&(!Number.isFinite(op.angle)||
      (Math.abs(op.angle)>eps&&Math.abs(op.angle-90)>eps)))
    return result("REVISAR_GEOMETRIA","Ângulo oblíquo não mapeado para faixa retangular");
  if(op.angle!==null&&((axis==="X"&&Math.abs(op.angle-90)<=eps)||
      (axis==="Y"&&Math.abs(op.angle)<=eps)))
    return result("REVISAR_GEOMETRIA","Ângulo declarado não coincide com eixo geométrico X/Y");
  if(op.x+op.width!<=0||op.y+op.height!<=0||
     op.x>=piece.width||op.y>=piece.height)
    return result("REVISAR_GEOMETRIA","Canal não intercepta a peça");

  // Regra corrigida: nunca exigir D == largura final da faixa.
  // Fresa maior que a faixa não pode ser escolhida sem compensação
  // comprovada, mas o erro pertence à ferramenta, não à geometria.
  if(toolDiameter!==null&&toolDiameter>bandWidth+eps)
    return result("REVISAR_FERRAMENTA",
      "Fresa Ø"+toolDiameter+" mm maior que a faixa de "+bandWidth+
      " mm; escolher ferramenta/percurso compatível sem alterar a geometria");
  if(op.type==="CHANNEL"&&op.metadata["source"]==="f4g"){
    return originalG231Preserved
      ?result("CANDIDATO_GEOMETRICO",
        "G231 original identificado; somente o comando ativo inalterado pode ser reaproveitado no exportador")
      :result("REVISAR_FERRAMENTA",
        "G231 de origem sem assinatura válida; revisar comando original e parâmetros no F4Integrate");
  }
  const toolMessage=toolDiameter===null
    ?"Diâmetro da fresa não informado: definir ferramenta no F4Toolbox; faixa preservada"
    :"Fresa Ø"+toolDiameter+" mm e faixa de "+bandWidth+" mm são valores distintos e compatíveis na triagem";
  return result("CANDIDATO_GEOMETRICO",
    toolMessage+"; exportar dados para revisão no F4Integrate, sem sintetizar G231");
}
export function format4NestorChannelPreflight(pieces:readonly Piece[]):Format4ChannelCandidate[] {
  return pieces.flatMap((piece,sourceIndex)=>piece.operations
    .filter(op=>op.type==="CHANNEL"||op.type==="SLOT")
    .map(op=>assessFormat4Channel(piece,op,sourceIndex)));
}
