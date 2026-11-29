import { grainGroupsOf } from "./grain-groups";
import type { Piece, Project } from "./types";

export type ReplacementSelection = ReadonlyMap<string, number>;

export function partialReplacementGrainGroups(pieces: readonly Piece[], selection: ReplacementSelection): string[] {
  return grainGroupsOf(pieces).flatMap(({ id, pieces: members }) =>
    members.some((piece) => selection.has(piece.id)) && !members.every((piece) => selection.has(piece.id))
      ? [id] : []);
}

/** Monta um lote independente, conservando os códigos e as usinagens das peças. */
export function buildReplacementCut(
  source: Project,
  sourceCloudId: string | null,
  pieces: readonly Piece[],
  selection: ReplacementSelection,
  id: string,
): { project: Project; pieces: Piece[] } {
  if (!selection.size) throw new Error("Selecione pelo menos uma peça para repor.");
  const selectedPieces = pieces.filter((piece) => selection.has(piece.id));
  if (selectedPieces.length !== selection.size) throw new Error("A seleção mudou. Confira as peças do projeto.");
  const partialGroups = new Set(partialReplacementGrainGroups(pieces, selection));
  const copies = selectedPieces.map((sourcePiece) => {
    const quantity = selection.get(sourcePiece.id)!;
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > sourcePiece.quantity) {
      throw new Error(`Informe uma quantidade válida para a peça ${sourcePiece.code}.`);
    }
    const piece = structuredClone(sourcePiece);
    piece.quantity = quantity;
    if (piece.grainGroup && partialGroups.has(piece.grainGroup.id.trim())) delete piece.grainGroup;
    return piece;
  });
  const project = structuredClone(source);
  const sourceName = source.name.trim() || "Projeto sem nome";
  return {
    project: {
      ...project,
      id,
      name: `${sourceName.slice(0, 280)} — Reposição`,
      replacementOf: source.replacementOf ?? { name: sourceName, projectId: sourceCloudId },
      version: 1,
      settings: {
        ...project.settings,
        ...(project.settings.offcutGeneration?.mode === "sheets" && {
          offcutGeneration: { mode: "none" as const },
        }),
      },
    },
    pieces: copies,
  };
}
