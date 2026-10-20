import type { Piece } from "./types";

/** Busca literal por código importado (CorteCloud: campo complement). */
export function searchImportedPiecesByCode(pieces: readonly Piece[], query: string): Piece[] {
  const term = query.trim().toLocaleLowerCase("pt-BR");
  if (!term) return [...pieces];
  return pieces.filter((piece) => piece.code.toLocaleLowerCase("pt-BR").includes(term));
}
