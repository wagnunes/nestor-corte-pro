/** Conversão Ø3 -> Ø4 EXCLUSIVA do pós F4Integrate.
 * Recebe apenas as peças pré-filtradas da face A. Trabalha em cópias,
 * sem alterar o projeto, a etiqueta, o DXF, o TAP ou outros exportadores.
 * Não altera tipo, face, profundidade, posição ou comprovação CNC.
 */
import type { CNCOperation, Piece } from "./types";

const DRILL_TYPES = new Set<CNCOperation["type"]>(["HOLE","DRILLING","BLIND_HOLE","THROUGH_HOLE"]);
const is3mm = (value:number|null):boolean =>
  value!==null && Number.isFinite(value) && Math.abs(value-3)<=0.001;

export interface Format4DiameterConversion {
  pieceId:string;
  pieceCode:string;
  operationId:string;
  operationType:CNCOperation["type"];
  face:"TOP";
  originalDiameterMm:number;
  exportDiameterMm:4;
  depthMm:number|null;
  status:"SOMENTE_PREPARACAO_F4INTEGRATE";
}

export function convertFormat4Drills3To4(
  pieces:readonly Piece[],
): {pieces:Piece[];conversions:Format4DiameterConversion[]} {
  const conversions:Format4DiameterConversion[]=[];
  const output=pieces.map(piece=>{
    let changed=false;
    const operations=piece.operations.map(op=>{
      if(!DRILL_TYPES.has(op.type)||op.face!=="TOP"||!is3mm(op.diameter))return op;
      changed=true;
      conversions.push({
        pieceId:piece.id,pieceCode:piece.code,operationId:op.id,
        operationType:op.type,face:"TOP",originalDiameterMm:op.diameter!,
        exportDiameterMm:4,depthMm:op.depth,
        status:"SOMENTE_PREPARACAO_F4INTEGRATE",
      });
      return {...op,diameter:4};
    });
    return changed?{...piece,operations}:piece;
  });
  return {pieces:output,conversions};
}
