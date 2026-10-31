import type { CNCOperation, Piece, Face } from "./types";

/** A confirmação de face é por OPERAÇÃO e por geometria atual.
 * Não altera o projeto nem habilita usinagem inferior não homologada.
 */
export type F4gFaceChoice = Extract<Face, "TOP" | "BOTTOM">;
export type F4gFaceDecisions = Record<string, F4gFaceChoice>;
export interface F4gFaceCandidate {
  key: string;
  pieceId: string;
  pieceCode: string;
  pieceName: string;
  operationId: string;
  x: number | null;
  y: number | null;
  diameter: number | null;
  depth: number | null;
  thickness: number | null;
}
const holeTypes=new Set<CNCOperation["type"]>(["BLIND_HOLE","DRILLING","HOLE"]);
export function f4gFaceKey(piece: Piece, op: CNCOperation): string {
  // Atualizar a posição, dimensão ou orientação invalida a decisão anterior.
  return JSON.stringify([
    piece.id, piece.code, piece.width, piece.height, piece.thickness,
    piece.face, piece.grainDirection, piece.rotationLocked,
    op.id, op.pieceId, op.type, op.face, op.x, op.y,
    op.diameter, op.depth, op.angle,
  ]);
}
export function f4gUnknownFaceCandidates(pieces: Piece[]): F4gFaceCandidate[] {
  return pieces.flatMap(piece=>piece.operations
    .filter(op=>holeTypes.has(op.type)&&op.face==="unknown")
    .map(op=>({
      key:f4gFaceKey(piece,op),pieceId:piece.id,pieceCode:piece.code,
      pieceName:piece.name,operationId:op.id,x:op.x,y:op.y,
      diameter:op.diameter,depth:op.depth,thickness:piece.thickness,
    })));
}
export function applyF4gFaceDecisions(
  pieces: Piece[], decisions: F4gFaceDecisions,
): Piece[] {
  return pieces.map(piece=>{
    let changed=false;
    const operations=piece.operations.map(op=>{
      if(!holeTypes.has(op.type)||op.face!=="unknown")return op;
      const decision=decisions[f4gFaceKey(piece,op)];
      if(decision!=="TOP"&&decision!=="BOTTOM")return op;
      changed=true;
      return {...op,face:decision,metadata:{
        ...op.metadata,
        f4gFaceReviewed:true,
        f4gFaceDecision:decision,
        f4gFaceReviewScope:"current-export",
      }};
    });
    return changed?{...piece,operations}:piece;
  });
}
export function f4gFaceReviewStats(pieces:Piece[],decisions:F4gFaceDecisions) {
  const candidates=f4gUnknownFaceCandidates(pieces);
  const top=candidates.filter(op=>decisions[op.key]==="TOP").length;
  const bottom=candidates.filter(op=>decisions[op.key]==="BOTTOM").length;
  return {total:candidates.length,top,bottom,pending:candidates.length-top-bottom};
}
