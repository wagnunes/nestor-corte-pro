import { z } from "zod";
import { duplicatePiece } from "./duplicate-piece";
import { OPERATION_TYPES, type OperationType, type Piece } from "./types";

export const pieceFileLimit = 10 * 1024 * 1024;
const format = "nestor-corte-pro.piece";
const number = z.number().finite();
const measure = number.nullable();
const text = z.string();
const nullableText = text.nullable();
const face = z.enum(["TOP", "BOTTOM", "unknown"]);
const flag = z.boolean();
const size = number.positive().nullable();
const edges = <T extends z.ZodTypeAny>(value: T) =>
  z.object({ top: value, bottom: value, left: value, right: value });

export const pieceSchema = z.object({
  id: text.min(1), code: text.trim().min(1), name: text, material: text,
  thickness: size, width: size, height: size, quantity: number.int().positive().safe(),
  grainDirection: z.enum(["vertical", "horizontal", "none", "unknown"]),
  rotationLocked: flag, face, edgeBanding: edges(flag), edgeTapes: edges(nullableText).nullish(),
  module: z.object({ number: nullableText, description: nullableText }).nullish(),
  felderLabelProject: nullableText.optional(), felderSheetAngle: measure.optional(),
  felderSheetLabels: z.record(nullableText).optional(),
  contour: z.array(z.object({ x: number, y: number })).nullish(),
  origin: z.object({ file: text, line: measure, jsonPath: nullableText }),
  operations: z.array(z.object({
    id: text.min(1), pieceId: text, type: z.enum(OPERATION_TYPES as [OperationType, ...OperationType[]]),
    x: measure, y: measure, width: measure, height: measure, diameter: measure,
    depth: measure, angle: measure, face, tool: nullableText,
    metadata: z.record(z.union([text, number, flag, z.null()])),
  })),
  rhexEdgeHoles: z.array(z.object({
    jobIndex: number, edge: z.enum(["LEFT", "RIGHT", "FRONT", "BACK"]),
    x: measure, y: measure, diameter: number, depth: measure,
  })).optional(),
  f4gManualResolutionHistory: z.array(z.object({
    at: text, action: z.enum(["DISCARDED", "CONVERTED"]), operationId: text,
    originalType: z.literal("CUSTOM"), originalCommandType: text, originalCommand: text,
    sourceFile: text, sourceLine: measure, convertedType: z.enum(["HOLE", "CHANNEL"]).optional(),
    x: number.optional(), y: number.optional(), width: number.optional(),
    height: number.optional(), diameter: number.optional(), depth: number.optional(),
  })).optional(),
});

function checkedPiece(input: unknown): Piece {
  // A lista explícita de campos exclui vínculos do projeto, como o grupo de veio.
  const result = pieceSchema.safeParse(input);
  if (!result.success) throw new Error("Dados inválidos na peça: " + result.error.issues[0]?.path.join("."));
  const piece = result.data;
  if (new Set(piece.operations.map(op => op.id)).size !== piece.operations.length)
    throw new Error("A peça contém identificadores de operação repetidos.");
  // JSON omite campos opcionais indefinidos, aceitos pelo Zod.
  return piece as Piece;
}

export function exportPieceFile(piece: Piece): string {
  const content = JSON.stringify({ format, version: 1, piece: checkedPiece(piece) });
  if (new Blob([content]).size > pieceFileLimit) throw new Error("A peça excede o limite de 10 MB.");
  return content;
}

export function importPieceFile(content: string, pieces: readonly Piece[]): Piece {
  let data;
  try { data = JSON.parse(content); }
  catch { throw new Error("Arquivo de peça inválido ou incompleto."); }
  if (data?.format !== format) throw new Error("Selecione uma peça do Nestor Corte Pro (.ncppeca).");
  if (data.version !== 1) throw new Error("Versão de arquivo de peça incompatível.");
  const source = checkedPiece(data.piece);
  const copy = duplicatePiece(source, pieces);
  copy.origin = source.origin;
  if (!pieces.some(p => p.code.trim().toUpperCase() === source.code.toUpperCase())) copy.code = source.code;
  return copy;
}

// Valida o lote antes de alterar o projeto e reserva os códigos na ordem da seleção.
export async function importPieceFiles(files: readonly File[], pieces: readonly Piece[]): Promise<Piece[]> {
  const reserved = [...pieces];
  const errors: string[] = [];
  for (const file of files) {
    try {
      if (file.size > pieceFileLimit) throw new Error("O arquivo excede o limite de 10 MB.");
      reserved.push(importPieceFile(await file.text(), reserved));
    } catch (error) {
      errors.push(`${file.name}: ${error instanceof Error ? error.message : "Falha na leitura."}`);
    }
  }
  if (errors.length) throw new Error(errors.join("\n"));
  return reserved.slice(pieces.length);
}
