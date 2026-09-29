/**
 * Identificação de FITAS DE BORDA por aresta, com suporte a cores/materiais
 * DIFERENTES na mesma peça.
 *
 * `Piece.edgeBanding` continua indicando SE a aresta tem fita (booleano, usado
 * por validação/orçamento). `Piece.edgeTapes` guarda O NOME da fita de cada
 * aresta (ex.: "FITA BRANCO TX 22x0,45" x "FITA CARVALHO 22x0,45"), permitindo
 * distinguir visualmente cada cor no plano de corte e nas etiquetas.
 */
import type { EdgeBanding, Piece } from "./types";

export type EdgeKey = keyof EdgeBanding;
export const EDGE_KEYS: EdgeKey[] = ["top", "bottom", "left", "right"];
export const EDGE_LABEL: Record<EdgeKey, string> = {
  top: "Superior",
  bottom: "Inferior",
  left: "Esquerda",
  right: "Direita",
};

export interface EdgeTapes {
  top: string | null;
  bottom: string | null;
  left: string | null;
  right: string | null;
}

/** Cor padrão de fita (quando não há distinção de cores). */
export const DEFAULT_TAPE_COLOR = "#dc2626";

/**
 * Paleta de traços para fitas distintas. A primeira cor é o vermelho padrão da
 * fábrica; as demais entram apenas quando a peça/projeto tem mais de uma fita.
 */
export const TAPE_PALETTE = [
  "#dc2626",
  "#2563eb",
  "#16a34a",
  "#d97706",
  "#7c3aed",
  "#0891b2",
  "#db2777",
  "#65a30d",
] as const;

const NO_TAPE = /^(0|n|no|nao|não|none|sem|sem\s*fita|false|-|—)$/i;

/** Normaliza o nome da fita preservando a grafia legível para etiqueta/plano. */
export function normalizeTapeName(raw: unknown): string | null {
  if (raw === true) return null;
  if (raw === false || raw === null || raw === undefined) return null;
  const s = String(raw).replace(/\s+/g, " ").trim();
  if (!s || NO_TAPE.test(s)) return null;
  return s;
}

/** Chave de comparação (ignora caixa, acentos e separadores). */
export function tapeKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "")
    .toUpperCase();
}

/** Fitas declaradas na peça, por aresta (null quando a aresta não tem fita). */
export function pieceTapes(piece: Piece): EdgeTapes {
  const t = (piece as { edgeTapes?: EdgeTapes | null }).edgeTapes ?? null;
  const out: EdgeTapes = { top: null, bottom: null, left: null, right: null };
  for (const k of EDGE_KEYS) {
    if (!piece.edgeBanding[k]) continue;
    out[k] = normalizeTapeName(t?.[k]) ?? null;
  }
  return out;
}

/** Nomes distintos de fita usados na peça (na ordem T, B, L, R). */
export function distinctTapes(piece: Piece): string[] {
  const tapes = pieceTapes(piece);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const k of EDGE_KEYS) {
    const name = tapes[k];
    if (!name) continue;
    const key = tapeKey(name);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

/** true quando a MESMA peça tem fitas de nomes/cores diferentes. */
export function hasMixedTapes(piece: Piece): boolean {
  return distinctTapes(piece).length > 1;
}

/** Registro global de fitas do projeto -> cor de traço estável. */
export interface TapeRegistry {
  /** chave normalizada -> { nome exibido, cor } */
  byKey: Map<string, { name: string; color: string }>;
  /** lista ordenada por primeira ocorrência */
  list: { name: string; color: string }[];
  /** o projeto usa mais de uma fita distinta */
  multi: boolean;
  color(name: string | null | undefined): string;
}

export function buildTapeRegistry(pieces: Piece[]): TapeRegistry {
  const byKey = new Map<string, { name: string; color: string }>();
  const list: { name: string; color: string }[] = [];
  for (const p of pieces) {
    for (const name of distinctTapes(p)) {
      const key = tapeKey(name);
      if (byKey.has(key)) continue;
      const entry = { name, color: TAPE_PALETTE[list.length % TAPE_PALETTE.length]! };
      byKey.set(key, entry);
      list.push(entry);
    }
  }
  const multi = list.length > 1;
  return {
    byKey,
    list,
    multi,
    color(name) {
      if (!name || !multi) return DEFAULT_TAPE_COLOR;
      return byKey.get(tapeKey(name))?.color ?? DEFAULT_TAPE_COLOR;
    },
  };
}
