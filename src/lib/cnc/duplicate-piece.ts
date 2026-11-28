/**
 * Duplica uma peça do lote sem compartilhar referências ou identificadores
 * com a original. Apenas dados do editor; não altera coordenadas de usinagem,
 * nesting, exportadores nem interpreta comandos CNC.
 */
import type { Piece } from "./types";

/** Códigos visíveis devem permanecer únicos, inclusive sem diferenciar caixa. */
export function nextDuplicatedPieceCode(sourceCode: string, pieces: readonly Piece[]): string {
  const base = `${sourceCode.trim() || "PECA"}-COPIA`;
  const used = new Set(pieces.map((p) => p.code.trim().toLocaleUpperCase("pt-BR")));
  if (!used.has(base.toLocaleUpperCase("pt-BR"))) return base;
  let suffix = 2;
  while (used.has(`${base}-${suffix}`.toLocaleUpperCase("pt-BR"))) suffix++;
  return `${base}-${suffix}`;
}

/**
 * Mantém dimensões, quantidade, material, veio, fita, módulo, contorno, face,
 * operações e metadados. Renova os IDs das operações e dos registros de
 * auditoria associados às operações; a peça duplicada pode ser editada sem
 * modificar a original.
 */
export function duplicatePiece(
  source: Piece,
  pieces: readonly Piece[],
  createId: () => string = () => crypto.randomUUID(),
): Piece {
  const copy: Piece = structuredClone(source);
  copy.id = `manual_copy_${createId()}`;
  copy.code = nextDuplicatedPieceCode(source.code, pieces);
  // Uma cópia não participa automaticamente do grupo de continuidade original.
  delete copy.grainGroup;
  // Duplicar não vincula automaticamente uma nova peça aos suportes da original.
  delete copy.assemblyReference;

  const operationIds = new Map<string, string>();
  const newOperationId = (oldId: string): string => {
    let next = operationIds.get(oldId);
    if (!next) {
      next = `manual_op_${createId()}`;
      operationIds.set(oldId, next);
    }
    return next;
  };
  copy.operations = copy.operations.map((op) => {
    const metadata = { ...op.metadata };
    delete metadata["assemblySourcePieceId"];
    delete metadata["assemblyAxis"];
    delete metadata["assemblyOffsetMm"];
    return {
      ...op,
      id: newOperationId(op.id),
      pieceId: copy.id,
      metadata,
    };
  });
  if (copy.f4gManualResolutionHistory) {
    copy.f4gManualResolutionHistory = copy.f4gManualResolutionHistory.map((event) => ({
      ...event,
      operationId: newOperationId(event.operationId),
    }));
  }
  // O registro novo não se apresenta como uma linha original do CSV/F4G.
  copy.origin = {
    file: `Duplicada de ${source.code} (${source.origin.file})`,
    line: null,
    jsonPath: null,
  };
  return copy;
}
