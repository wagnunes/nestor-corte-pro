import type { CNCOperation } from "./types";

/**
 * Importadores (ex.: SMART/.rhex) registram o contorno da peça tanto em
 * piece.contour quanto em uma operação OUTER_CUT para manter rastreabilidade.
 *
 * Essa operação é fonte do perfil, NÃO uma segunda usinagem.
 * O nesting 2D, o DXF e o mapeador TAP não devem desenhá-la/executá-la duas vezes.
 * Outros OUTER_CUT sem essa marca continuam sendo operações reais.
 */
export function isSourceContourOperation(op: CNCOperation): boolean {
  return op.type === "OUTER_CUT" && op.metadata?.["contour"] === true;
}

/** Operações independentes do perfil externo, para desenho técnico 2D. */
export function visiblePieceOperations(operations: CNCOperation[]): CNCOperation[] {
  return operations.filter((op) => !isSourceContourOperation(op));
}
