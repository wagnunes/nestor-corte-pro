/**
 * auditService — rastreabilidade e conferência entrada × saída.
 * Perda de peças ou operações => ERRO CRÍTICO.
 */
import type { AuditReport, NestingResult, Piece } from "./types";
import { sheetName } from "./sheet-naming";

export function runAudit(
  inputPieces: Piece[],
  processedPieces: Piece[],
  nesting: NestingResult | null,
): AuditReport {
  const piecesReceived = inputPieces.reduce((a, p) => a + Math.max(1, Math.floor(p.quantity)), 0);
  const operationsReceived = inputPieces.reduce((a, p) => a + p.operations.length, 0);
  const operationsProcessed = processedPieces.reduce((a, p) => a + p.operations.length, 0);
  const piecesProcessed = nesting
    ? nesting.totalPieces
    : processedPieces.reduce((a, p) => a + Math.max(1, Math.floor(p.quantity)), 0);

  const notes: string[] = [];
  const lossPieces = piecesReceived - piecesProcessed;
  const lossOperations = operationsReceived - operationsProcessed;
  if (lossPieces > 0) notes.push(`${lossPieces} peça(s) não chegaram ao nesting.`);
  if (lossOperations > 0) notes.push(`${lossOperations} operação(ões) perdidas na interpretação.`);
  if (nesting?.unplaced.length)
    for (const u of nesting.unplaced) notes.push(`Peça ${u.code} não posicionada: ${u.reason}`);
  if (!notes.length) notes.push("Nenhuma perda detectada entre entrada e saída.");

  return {
    piecesReceived,
    piecesProcessed,
    operationsReceived,
    operationsProcessed,
    lossPieces: Math.max(0, lossPieces),
    lossOperations: Math.max(0, lossOperations),
    critical: lossPieces > 0 || lossOperations > 0,
    notes,
  };
}

export interface Traceability {
  file: string;
  line: number | null;
  jsonPath: string | null;
  code: string;
  operations: number;
  sheet: string | null;
  x: number | null;
  y: number | null;
  rotation: number | null;
}

export function traceInstance(
  piece: Piece,
  nesting: NestingResult | null,
  instanceId: string | null,
): Traceability {
  let sheet: string | null = null;
  let x: number | null = null;
  let y: number | null = null;
  let rotation: number | null = null;
  if (nesting && instanceId) {
    for (const s of nesting.sheets) {
      const it = s.items.find((i) => i.instanceId === instanceId);
      if (it) {
        sheet = sheetName(s);
        x = it.x;
        y = it.y;
        rotation = it.rotation;
        break;
      }
    }
  }
  return {
    file: piece.origin.file,
    line: piece.origin.line,
    jsonPath: piece.origin.jsonPath,
    code: piece.code,
    operations: piece.operations.length,
    sheet,
    x,
    y,
    rotation,
  };
}
