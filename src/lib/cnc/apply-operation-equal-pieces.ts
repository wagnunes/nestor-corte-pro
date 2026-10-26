/**
 * Copiar uma operação de usinagem a peças com mesmo X, Y, espessura e material.
 * Os códigos podem ser diferentes; 100 × 20 não é equivalente a 20 × 100.
 * Uma aplicação em lote é uma transação única no store (um único Desfazer).
 */
import type { CNCOperation, Piece } from "./types";

export type OperationApplyScope = "selected" | "equal";

const validDimension = (n: number | null): n is number =>
  n !== null && Number.isFinite(n) && n > 0;

const materialKey = (m: string): string => m.trim().normalize("NFC").toLocaleLowerCase("pt-BR");

/** Inclui a própria peça selecionada. Não agrupa dimensões ausentes ou materiais vazios. */
export function matchingPieces(pieces: Piece[], selectedPieceId: string): Piece[] {
  const source = pieces.find((p) => p.id === selectedPieceId);
  if (!source || !validDimension(source.width) || !validDimension(source.height) ||
      !validDimension(source.thickness) || !source.material.trim()) return [];
  const material = materialKey(source.material);
  return pieces.filter((p) =>
    p.width === source.width && p.height === source.height &&
    p.thickness === source.thickness && materialKey(p.material) === material,
  );
}

const sameNumber = (a: number | null, b: number | null): boolean =>
  a === b || (a !== null && b !== null && Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < 0.00001);

/** Ignora ID, procedência, ferramenta e código: compara a usinagem física. */
export function sameMachining(a: CNCOperation, b: CNCOperation): boolean {
  return a.type === b.type && a.face === b.face &&
    sameNumber(a.x, b.x) && sameNumber(a.y, b.y) &&
    sameNumber(a.width, b.width) && sameNumber(a.height, b.height) &&
    sameNumber(a.diameter, b.diameter) && sameNumber(a.depth, b.depth) &&
    sameNumber(a.angle, b.angle) &&
    (a.metadata?.["points"] ?? null) === (b.metadata?.["points"] ?? null);
}

export interface ApplicationPreview {
  targets: Piece[];
  pending: Piece[];
  skipped: Piece[];
}

/** Previsão usada pela interface e pela transação; protege contra duplicatas. */
export function previewOperationApplication(
  pieces: Piece[], selectedPieceId: string, operation: CNCOperation, scope: OperationApplyScope,
): ApplicationPreview {
  const source = pieces.find((p) => p.id === selectedPieceId);
  if (!source) return { targets: [], pending: [], skipped: [] };
  // Copia também operações na face B; a regra CNC de não exportá-las permanece intacta.
  const targets = scope === "equal"
    ? matchingPieces(pieces, selectedPieceId) : [source];
  return {
    targets,
    pending: targets.filter((p) => !p.operations.some((o) => sameMachining(o, operation))),
    skipped: targets.filter((p) => p.operations.some((o) => sameMachining(o, operation))),
  };
}

export interface ApplicationResult {
  pieces: Piece[];
  added: number;
  skipped: number;
  affectedCodes: string[];
}

/**
 * Copia a operação com IDs exclusivos e pieceId de destino; nunca modifica
 * outras operações ou dados de origem. Usar uma única atualização de estado.
 */
export function applyOperationToPieces(
  pieces: Piece[], selectedPieceId: string, operation: CNCOperation,
  scope: OperationApplyScope, createId: () => string,
): ApplicationResult {
  const preview = previewOperationApplication(pieces, selectedPieceId, operation, scope);
  if (preview.pending.length === 0) return {
    pieces, added: 0, skipped: preview.skipped.length, affectedCodes: [],
  };
  const targetIds = new Set(preview.pending.map((p) => p.id));
  const affectedCodes = preview.pending.map((p) => p.code);
  return {
    pieces: pieces.map((piece) => targetIds.has(piece.id) ? {
      ...piece,
      operations: [...piece.operations, {
        ...operation, id: createId(), pieceId: piece.id,
        metadata: { ...operation.metadata },
      }],
    } : piece),
    added: preview.pending.length,
    skipped: preview.skipped.length,
    affectedCodes,
  };
}

/** Aplica um gabarito de várias operações numa única transação/Desfazer. */
export function applyOperationsToPieces(
  pieces: Piece[], selectedPieceId: string, operations: CNCOperation[],
  scope: OperationApplyScope, createId: () => string,
): ApplicationResult {
  let current = pieces;
  let added = 0, skipped = 0;
  const codes = new Set<string>();
  for (const operation of operations) {
    const result = applyOperationToPieces(current, selectedPieceId, operation, scope, createId);
    current = result.pieces;
    added += result.added;
    skipped += result.skipped;
    result.affectedCodes.forEach((code) => codes.add(code));
  }
  return { pieces: current, added, skipped, affectedCodes: [...codes] };
}
