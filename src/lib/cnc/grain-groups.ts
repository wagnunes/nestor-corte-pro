/**
 * Grupos de continuidade de veio: a sequência representa peças vizinhas de
 * uma mesma área do painel original. Metadados persistem na própria peça e
 * não alteram as operações CNC, etiquetas nem as dimensões.
 */
import type { Piece, ProjectSettings } from "./types";
import { effectiveGrainAxis, permittedGrainRotations } from "./material-grain";

export type GrainGroup = { id: string; pieces: Piece[] };

export function grainGroupsOf(pieces: readonly Piece[]): GrainGroup[] {
  const byId = new Map<string, Piece[]>();
  for (const piece of pieces) {
    const id = piece.grainGroup?.id?.trim();
    if (!id) continue;
    const group = byId.get(id) ?? [];
    group.push(piece);
    byId.set(id, group);
  }
  return [...byId].map(([id, members]) => ({
    id, pieces: [...members].sort((a, b) => (a.grainGroup!.order - b.grainGroup!.order)),
  }));
}

/** A orientação X do nesting é transversal ao veio (eixo Y na chapa).
 * A validação impede unir materiais/espessuras diferentes e peças que possam
 * mudar de formato ou direção depois de agrupadas.
 */
export function grainGroupError(members: readonly Piece[], settings: ProjectSettings): string | null {
  if (members.length < 2) return "O grupo precisa de pelo menos duas peças.";
  if (members.length > 32) return "O limite por grupo é de 32 peças.";
  if (new Set(members.map((p) => p.id)).size !== members.length) return "A seleção contém peças repetidas.";
  const first = members[0]!;
  // Igual à chave efetiva do motor de nesting: diferenças de acentos não podem
  // separar um grupo em sublotes de materiais distintos.
  const name = first.material.trim().toUpperCase();
  if (!name || name === "NÃO INFORMADO") return "Informe um material válido para todas as peças do grupo.";
  const axis = effectiveGrainAxis(first, settings);
  if (!axis) return "Selecione somente peças de material com veio ativo.";
  for (const piece of members) {
    if (!Number.isInteger(piece.quantity) || piece.quantity !== 1)
      return `A peça ${piece.code} precisa ter quantidade igual a 1 para preservar a sequência.`;
    if (!(piece.width && Number.isFinite(piece.width) && piece.width > 0 && piece.height && Number.isFinite(piece.height) && piece.height > 0))
      return `A peça ${piece.code} não possui dimensões válidas.`;
    if (piece.thickness === null || !Number.isFinite(piece.thickness) || !(piece.thickness > 0))
      return `A peça ${piece.code} não possui espessura válida.`;
    if (first.thickness === null || piece.thickness.toFixed(2) !== first.thickness.toFixed(2))
      return "Todas as peças do grupo devem ter a mesma espessura.";
    const compare = piece.material.trim().toUpperCase();
    if (compare !== name) return "Todas as peças do grupo devem ter o mesmo material.";
    if (effectiveGrainAxis(piece, settings) !== axis)
      return "Todas as peças devem ter o mesmo eixo de veio.";
    if (!permittedGrainRotations(piece, settings).length)
      return `A peça ${piece.code} possui rotação bloqueada incompatível com seu eixo de veio.`;
    if ((piece.contour?.length ?? 0) >= 3)
      return `A peça ${piece.code} tem contorno irregular. Agrupe somente painéis retangulares.`;
  }
  return null;
}

/** Grupos inválidos devem ser EXCLUÍDOS do nesting e aparecer como não posicionados,
 * jamais ser silenciosamente separados em chapas diferentes.
 */
export function grainGroupErrors(pieces: readonly Piece[], settings: ProjectSettings): Map<string, string> {
  const errors = new Map<string, string>();
  for (const group of grainGroupsOf(pieces)) {
    const invalidOrder = group.pieces.some((p) => !Number.isInteger(p.grainGroup?.order) || (p.grainGroup?.order ?? -1) < 0) ||
      new Set(group.pieces.map((p) => p.grainGroup?.order)).size !== group.pieces.length;
    const reason = invalidOrder ? "Ordem do grupo de veio inválida ou repetida." : grainGroupError(group.pieces, settings);
    if (reason) for (const piece of group.pieces) errors.set(piece.id, `Grupo de veio: ${reason}`);
  }
  return errors;
}

/** Atribui grupo e ordem de uma só vez, para uma única entrada no histórico Desfazer. */
export function withGrainGroup(
  pieces: readonly Piece[], orderedIds: readonly string[], groupId: string | null,
  settings: ProjectSettings,
): { pieces: Piece[]; error: string | null } {
  const ids = new Set(orderedIds);
  if (!ids.size || ids.size !== orderedIds.length)
    return { pieces: [...pieces], error: "Selecione peças distintas." };
  if (orderedIds.some((id) => !pieces.some((p) => p.id === id)))
    return { pieces: [...pieces], error: "Uma das peças não está no lote." };
  const selected = orderedIds.map((id) => pieces.find((p) => p.id === id)!);
  if (groupId !== null) {
    if (!groupId.trim()) return { pieces: [...pieces], error: "Identificação de grupo inválida." };
    if (pieces.some((p) => p.grainGroup?.id === groupId && !ids.has(p.id)))
      return { pieces: [...pieces], error: "A sequência deve conter todas as peças do grupo." };
    if (selected.some((p) => p.grainGroup && p.grainGroup.id !== groupId))
      return { pieces: [...pieces], error: "Uma peça já pertence a outro grupo. Desagrupe-a antes." };
    const error = grainGroupError(selected, settings);
    if (error) return { pieces: [...pieces], error };
  }
  const order = new Map(orderedIds.map((id, i) => [id, i]));
  return {
    pieces: pieces.map((p) => ids.has(p.id)
      ? groupId
        ? { ...p, grainGroup: { id: groupId, order: order.get(p.id)! } }
        : (({ grainGroup: _removed, ...rest }) => rest)(p)
      : p),
    error: null,
  };
}
