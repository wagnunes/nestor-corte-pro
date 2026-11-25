import type { MaterialTexture } from "./material-textures";
import { materialKey } from "./material-textures";

export type TextureMatchStatus = "alias" | "exact" | "legacy" | "normalized" | "ambiguous" | "missing";
export interface TextureMatch {
  texture: MaterialTexture | null;
  status: TextureMatchStatus;
  candidates: MaterialTexture[];
}

const fold = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLocaleLowerCase("pt-BR");
/** A literal key preserves underscores and thickness for the most precise stage. */
export const materialLiteralKey = (value: string) => fold(value).replace(/\s+/g, " ");
/** Equivalent CSV/RHEX separators; keeps thickness so explicit links can be specific. */
export const materialAliasKey = (value: string) => fold(value).replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
/** Safe fallback for unambiguous catalog names only; never guesses product synonyms. */
export const materialMatchKey = (value: string) => materialAliasKey(value).replace(/\s+\d+(?:[.,]\d+)?\s*mm$/i, "").trim();

export function resolveMaterialTexture(name: string, catalog: readonly MaterialTexture[]): TextureMatch {
  if (!name.trim()) return { texture: null, status: "missing", candidates: [] };
  const alias = materialAliasKey(name);
  const stages: [TextureMatchStatus, (t: MaterialTexture) => boolean][] = [
    ["alias", (t) => (t.aliases ?? []).some((a) => materialAliasKey(a) === alias)],
    ["exact", (t) => materialLiteralKey(t.name) === materialLiteralKey(name)],
    ["legacy", (t) => materialKey(t.name) === materialKey(name)],
    ["normalized", (t) => materialMatchKey(t.name) === materialMatchKey(name)],
  ];
  for (const [status, test] of stages) {
    const candidates = catalog.filter(test);
    if (candidates.length === 1) return { texture: candidates[0]!, status, candidates };
    if (candidates.length > 1) return { texture: null, status: "ambiguous", candidates };
  }
  return { texture: null, status: "missing", candidates: [] };
}

/** Refuse conflicts with aliases owned by other materials; never silently reassign. */
export function assertAliasAvailable(alias: string, textureId: string, catalog: readonly MaterialTexture[]): void {
  const key = materialAliasKey(alias);
  if (!key || key.length > 200) throw new Error("Nome de material inválido para associação.");
  const conflict = catalog.find((t) => t.id !== textureId && (t.aliases ?? []).some((a) => materialAliasKey(a) === key));
  if (conflict) throw new Error(`Este nome já está associado à textura "${conflict.name}".`);
}
