/** Resolução EXPLÍCITA de usinagens F4G não interpretadas.
 * Sem coordenadas presumidas, sem reuso de G-code original e sem liberação
 * implícita de exportação. Histórico persistido no próprio registro da peça.
 */
import type {CNCOperation, F4gManualResolutionHistory, Piece} from "./types";

export type F4gCustomDecision =
  | {kind:"DISCARD"}
  | {kind:"CONVERT";type:"HOLE"|"CHANNEL";x:number;y:number;
      diameter?:number;width?:number;height?:number;depth:number};

export function isUnresolvedF4gCustom(op:CNCOperation):boolean {
  return op.type==="CUSTOM"&&op.metadata["source"]==="f4g"&&
    typeof op.metadata["format4UnsupportedCommand"]==="string";
}
export function f4gCustomSource(piece:Piece,op:CNCOperation){
  const file=piece.origin.file?.trim()||"arquivo não informado";
  const line=typeof op.metadata["line"]==="number"&&Number.isInteger(op.metadata["line"])&&op.metadata["line"]>0
    ? op.metadata["line"]:null;
  const command=String(op.metadata["format4UnsupportedCommand"]??"CUSTOM");
  const raw=typeof op.metadata["format4RawCommand"]==="string"?op.metadata["format4RawCommand"]:
    typeof op.metadata["format4RawG81"]==="string"?op.metadata["format4RawG81"]:"";
  const reason=command==="G231_OUTSIDE_PIECE"?"canal G231 fora da peça":
    command==="G231"?"canal G231 não interpretado":
    command==="G81"?"furo G81 não interpretado":
    `usinagem ${command} não interpretada`;
  return {file,line,command,raw,reason};
}

export function formatF4gCustomPendingMessage(piece:Piece,op:CNCOperation):string {
  const origin=f4gCustomSource(piece,op);
  const line=origin.line!==null?`, linha ${origin.line}`:"";
  const raw=origin.raw?` — ${origin.raw.slice(0,400)}`:"";
  return `Peça ${piece.code} (${origin.file}${line}): ${origin.reason}${raw}. Revise no editor: Descartar operação ou Informar coordenadas.`;
}

function mustNumber(value:number|undefined,field:string):number {
  if(typeof value!=="number"||!Number.isFinite(value))
    throw new Error(`Informe ${field} numérico válido.`);
  return value;
}

/** Transformação atômica: o caller persiste o Piece retornado ou mantém o anterior. */
export function resolveF4gCustomPiece(
  piece:Piece,
  opId:string,
  decision:F4gCustomDecision,
  at:string=new Date().toISOString(),
):Piece {
  const op=piece.operations.find(o=>o.id===opId);
  if(!op||!isUnresolvedF4gCustom(op))
    throw new Error("A operação não é mais uma pendência F4G CUSTOM.");
  const origin=f4gCustomSource(piece,op);
  const record:F4gManualResolutionHistory={
    at,action:decision.kind==="DISCARD"?"DISCARDED":"CONVERTED",
    operationId:op.id,originalType:"CUSTOM",originalCommandType:origin.command,
    originalCommand:origin.raw,sourceFile:origin.file,sourceLine:origin.line,
  };
  let operations:CNCOperation[];
  if(decision.kind==="DISCARD"){
    operations=piece.operations.filter(o=>o.id!==opId);
  }else{
    const x=mustNumber(decision.x,"X"),y=mustNumber(decision.y,"Y");
    const depth=mustNumber(decision.depth,"a profundidade");
    if(depth<=0)throw new Error("Profundidade deve ser maior que zero.");
    if(piece.thickness!==null&&Number.isFinite(piece.thickness)&&depth>=piece.thickness)
      throw new Error("Profundidade igual ou superior à espessura exige revisão específica de passante; não converter automaticamente.");
    if(piece.width===null||piece.height===null||piece.width<=0||piece.height<=0)
      throw new Error("As dimensões da peça devem ser válidas para informar a usinagem.");
    if(x<0||x>piece.width||y<0||y>piece.height)
      throw new Error("O ponto X/Y deve estar dentro dos limites da peça.");
    const isHole=decision.type==="HOLE";
    const diameter=isHole?mustNumber(decision.diameter,"o diâmetro"):null;
    const width=!isHole?mustNumber(decision.width,"o comprimento X"):null;
    const height=!isHole?mustNumber(decision.height,"a largura Y"):null;
    if(isHole && !(diameter!>0))
      throw new Error("Diâmetro do furo deve ser maior que zero.");
    if(!isHole && (!(width!>0)||!(height!>0)))
      throw new Error("Comprimento e largura do canal devem ser maiores que zero.");
    if(!isHole && (x+width!>piece.width||y+height!>piece.height))
      throw new Error("O canal informado deve estar dentro dos limites da peça.");
    // A operação original não é reaproveitável como G-code.
    const converted:CNCOperation={
      id:op.id,pieceId:op.pieceId,type:decision.type,
      x,y,width,height,diameter,depth,angle:isHole?null:0,
      face:"TOP",tool:null,
      metadata:{
        source:"manual",format4ManualResolution:true,
        format4ManualResolvedFrom:origin.command,
        format4ManualOriginalLine:origin.line,
      },
    };
    Object.assign(record,{convertedType:decision.type,x,y,depth,...(isHole
      ?{diameter:diameter!}:{width:width!,height:height!})});
    operations=piece.operations.map(o=>o.id===opId?converted:o);
  }
  return {
    ...piece,operations,
    f4gManualResolutionHistory:[...(piece.f4gManualResolutionHistory??[]),record],
  };
}
