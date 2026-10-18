/**
 * Regra única e fixa da fabricação simplificada:
 * Face A = TOP (superior). Face B = BOTTOM (inferior) é desconsiderada
 * nos arquivos CNC/DXF e prévias de usinagem; permanece apenas no arquivo
 * de origem e no cadastro para rastreabilidade.
 *
 * Operações sem face (unknown) seguem a compatibilidade legada TOP.
 * Isso NÃO inverte a chapa, não recalcula XY e não cria TAP para face B.
 */
import type { CNCOperation, Piece } from "./types";

export const isMachiningFaceA = (op: CNCOperation): boolean => op.face !== "BOTTOM";

export function machiningFaceAPieces(pieces: Piece[]): Piece[] {
  return pieces.map((piece) => ({
    ...piece,
    operations: piece.operations.filter(isMachiningFaceA),
  }));
}

export function omittedFaceBCount(pieces: Piece[], pieceIds?: Set<string>): number {
  return pieces
    .filter((piece) => !pieceIds || pieceIds.has(piece.id))
    .reduce((total, piece) => total + piece.operations.filter((op) => op.face === "BOTTOM").length, 0);
}
