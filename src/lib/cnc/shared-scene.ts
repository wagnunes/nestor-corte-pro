import type { Promob3DPart } from "@/lib/cnc/promob-3d";

/** Somente nomes explícitos: não deduz a função por posição ou dimensões. */
export function doorAndFrontIndices(parts: readonly Pick<Promob3DPart, "kind" | "description" | "name">[]): number[] {
  return parts.flatMap((part, index) => {
    if (part.kind === "parede") return [];
    const text = [part.description, part.name].join(" ").normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/_/g, " ");
    return /\b(portas?|frentes?)\b/.test(text) ? [index] : [];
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
