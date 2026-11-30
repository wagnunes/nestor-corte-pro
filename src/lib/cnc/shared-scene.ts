import type { Promob3DPart, Promob3DScene } from "@/lib/cnc/promob-3d";
import type { PromobPreviewFeature, PreviewVector } from "./promob-preview-features";

export type SharedPromobScene = Promob3DScene & { previewFeatures?: PromobPreviewFeature[] };

function previewVector(value: unknown): value is PreviewVector {
  return Array.isArray(value) && value.length === 3 &&
    value.every((axis) => typeof axis === "number" && Number.isFinite(axis) && Math.abs(axis) <= 1e8);
}

/** Usa a mesma forma pública para gravar e ler os detalhes. Links antigos podem omitir a lista. */
export function sharedPreviewFeatures(value: unknown): PromobPreviewFeature[] {
  if (!Array.isArray(value)) return [];
  const ids = new Set<string>();
  return value.flatMap((item): PromobPreviewFeature[] => {
    if (!item || typeof item !== "object") return [];
    const { id, kind, moduleId, label, position, span, lines, code, depth } = item as Partial<PromobPreviewFeature>;
    if (typeof id !== "string" || !id || ids.has(id) ||
      (kind !== "hole" && kind !== "machining" && kind !== "hinge") ||
      typeof moduleId !== "string" || typeof label !== "string" || !previewVector(position) ||
      typeof span !== "number" || !Number.isFinite(span) || span <= 0 || span > 4e8 ||
      !Array.isArray(lines) || !lines.length || !lines.every((line) =>
        Array.isArray(line) && line.length === 2 && line.every(previewVector))) return [];
    ids.add(id);
    return [{
      id, kind, moduleId, label, position, span, lines,
      ...(typeof code === "string" && code ? { code } : {}),
      ...(typeof depth === "number" && Number.isFinite(depth) && depth > 0 ? { depth } : {}),
    }];
  });
}

/**
 * Identifica portas e frentes pelo código ORIGINAL da peça importada.
 * Nas cenas reais do Nestor o marcador é "frt" (lNT-frt_18mm_4l,
 * lNT-031_frt_18mm_4l, aca_ilu_15mm_frt_4la), não "ftr".
 * Suporta "ftr"/"INT_ftr" como alias e mantém descrições explícitas.
 *
 * Os separadores exigidos evitam classificar "frt" dentro de outras palavras;
 * não se deduz a função por dimensões, cor, orientação ou material.
 */
export function doorAndFrontIndices(parts: readonly Pick<Promob3DPart, "kind" | "description" | "name">[]): number[] {
  return parts.flatMap((part, index) => {
    if (part.kind === "parede") return [];
    const text = [part.name, part.description].filter(Boolean).join(" ")
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    // "frt" é a sigla observada nos arquivos reais; "ftr" é um alias
    // mantido para outros lotes/promobs. Detecta também "INT-031_frt".
    const code = /(?:^|[^a-z0-9])(?:frt|ftr)(?=$|[^a-z0-9])/;
    if (code.test(text)) return [index];
    const words = text.replace(/[_-]/g, " ");
    return /\b(portas?|frentes?)\b/.test(words) ? [index] : [];
  });
}

/** Endereço público (HTTPS) do ambiente compartilhado; na prévia do editor usa o site publicado. */
export function sharedSceneUrl(token: string): string {
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const base = !origin || /id-preview--|localhost|127\.0\.0\.1/.test(origin) ? "https://nestor-corte-pro.lovable.app" : origin;
  return `${base}/montagem/${token}`;
}

/** Acha a peça pelo código lido no QR da etiqueta (igual, depois contido). */
export function findPartByCode(parts: Promob3DPart[], code: string): number {
  parts = parts.map((p) => (p.kind === "parede" ? { ...p, id: "\u0000" } : p));
  const c = code.trim().toLowerCase();
  if (!c) return -1;
  let i = parts.findIndex((p) => p.id.toLowerCase() === c);
  if (i < 0) i = parts.findIndex((p) => c.includes(p.id.toLowerCase()) || p.id.toLowerCase().includes(c));
  return i;
}
