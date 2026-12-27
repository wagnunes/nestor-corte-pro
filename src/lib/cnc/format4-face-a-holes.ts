/** Regra local do exportador F4Integrate: apenas furos da face A (TOP / Upper).
 * Furos laterais, inferiores e sem prova da face A são IGNORADOS neste pós,
 * mas continuam nas peças do projeto e nos demais exportadores.
 * Apenas cópias superficiais são retornadas; não existe mutação do projeto.
 */
import type { CNCOperation, Piece } from "./types";
import { rhexOperationEdge } from "./rhex-machining-face";

const drills = new Set<CNCOperation["type"]>([
  "HOLE","DRILLING","BLIND_HOLE","THROUGH_HOLE",
]);
export type Format4IgnoredHoleReason =
  | "FACE_LATERAL" | "FACE_B" | "FACE_NAO_CONFIRMADA";
export interface Format4IgnoredHole {
  pieceCode:string;
  pieceId:string;
  operationId:string;
  operationType:CNCOperation["type"];
  reportedFace:CNCOperation["face"];
  rawRhexFace:string;
  lateralRhexFace:string;
  xMm:number|null;
  yMm:number|null;
  diameterMm:number|null;
  depthMm:number|null;
  reason:Format4IgnoredHoleReason;
  action:"IGNORADO_NO_F4INTEGRATE";
}
export interface Format4FaceASelection {
  pieces:Piece[];
  ignoredHoles:Format4IgnoredHole[];
  selectedDrillCount:number;
}

const rawFace=(op:CNCOperation):string=>
  typeof op.metadata["rhexRawFace"]==="string"
    ? op.metadata["rhexRawFace"].trim().toUpperCase():"";
const isUpper=(f:string):boolean=>
  f.startsWith("UP") || f==="TOP" || f==="SUP" || f==="SUPERIOR" || f==="FACE A" || f==="A";
const isLower=(f:string):boolean=>
  f.startsWith("LOW") || f.startsWith("BOT") || f.startsWith("UND")
  || f==="INF" || f==="INFERIOR" || f==="DOWN" || f==="FACE B" || f==="B";
const isLateral=(f:string):boolean=>
  f==="LEFT" || f==="RIGHT";
function selectHole(op:CNCOperation):{
  eligible:boolean;reason:Format4IgnoredHoleReason
} {
  const raw=rawFace(op);
  const declaredLateral=!!rhexOperationEdge(op) || isLateral(raw)
    || isLateral(String(op.metadata["rhexLateralFace"]??"").toUpperCase())
    || op.metadata["f4gRhexAmbiguousLateral"]===true;
  if(declaredLateral)return {eligible:false,reason:"FACE_LATERAL"};
  if(isLower(raw)||op.face==="BOTTOM")return {eligible:false,reason:"FACE_B"};
  // Metadado original não reconhecido nunca transforma um TOP aparente em A.
  if(raw && !isUpper(raw))return {eligible:false,reason:"FACE_NAO_CONFIRMADA"};
  // O RHEX Upper é prova explícita de face A, mesmo quando um estado antigo
  // ainda guardou 'unknown'. A conversão é SOMENTE na cópia do F4Integrate.
  if(isUpper(raw))return {eligible:true,reason:"FACE_NAO_CONFIRMADA"};
  // TOP existente equivale à face A neste perfil; um manual TOP só é aceito
  // quando nenhuma evidência RHEX indica face não A.
  if(op.face==="TOP")return {eligible:true,reason:"FACE_NAO_CONFIRMADA"};
  return {eligible:false,reason:"FACE_NAO_CONFIRMADA"};
}

export function selectFormat4FaceAHoles(pieces:readonly Piece[]):Format4FaceASelection {
  const ignoredHoles:Format4IgnoredHole[]=[];
  let selectedDrillCount=0;
  const filtered=pieces.map(piece=>{
    let changed=false;
    const operations:CNCOperation[]=[];
    for(const op of piece.operations){
      if(!drills.has(op.type)){
        operations.push(op);
        continue;
      }
      const decision=selectHole(op);
      if(!decision.eligible){
        changed=true;
        ignoredHoles.push({
          pieceCode:piece.code,pieceId:piece.id,operationId:op.id,
          operationType:op.type,reportedFace:op.face,
          rawRhexFace:typeof op.metadata["rhexRawFace"]==="string"?op.metadata["rhexRawFace"]:"",
          lateralRhexFace:String(op.metadata["rhexLateralFace"]??""),
          xMm:op.x,yMm:op.y,diameterMm:op.diameter,depthMm:op.depth,
          reason:decision.reason,action:"IGNORADO_NO_F4INTEGRATE",
        });
        continue;
      }
      selectedDrillCount++;
      // Nunca modificar a operação compartilhada. Face A comprovada em RHEX,
      // mas estado 'unknown' legado: normalizar apenas na cópia do F4G.
      if(op.face!=="TOP"){
        changed=true;
        operations.push({...op,face:"TOP"});
      }else operations.push(op);
    }
    return changed?{...piece,operations}:piece;
  });
  return {pieces:filtered,ignoredHoles,selectedDrillCount};
}
