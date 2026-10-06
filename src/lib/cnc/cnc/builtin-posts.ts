/** Pós-processadores embutidos além do Raizen (não podem ser excluídos). */
import turboDuoSource from "./posts/TURBO_DUO_DNA_ASPIRE.pp?raw";
import type { CustomPost } from "./types";

export const TURBO_DUO_POST_ID = "builtin-turbo-duo";

export const BUILTIN_POSTS: (CustomPost & { label: string })[] = [
  { id: TURBO_DUO_POST_ID, name: "TURBO_DUO_DNA_ASPIRE", label: "TURBO_DUO_DNA_ASPIRE (Mach Duo)", extension: "tap", source: turboDuoSource, negativeCoords: true },
];

export function builtinPost(id: string | null | undefined) {
  return id ? BUILTIN_POSTS.find((p) => p.id === id) : undefined;
}
