import type { NestedSheet } from "./types";

export function printMaterialKey(sheet: NestedSheet): string {
  return JSON.stringify([sheet.material, sheet.thickness]);
}

export function printMaterialGroups(sheets: readonly NestedSheet[]) {
  const groups = new Map<string, { key: string; label: string; count: number }>();
  for (const sheet of sheets) {
    const key = printMaterialKey(sheet);
    const group = groups.get(key);
    if (group) group.count++;
    else groups.set(key, {
      key,
      label: `${sheet.material || "NÃO INFORMADO"} · ${sheet.thickness == null ? "Espessura NÃO INFORMADA" : `${sheet.thickness} mm`}`,
      count: 1,
    });
  }
  return [...groups.values()];
}

/** Filtra apenas as páginas; preserva ordem, índices e geometria do plano. */
export function sheetsForPrint(sheets: readonly NestedSheet[], keys: readonly string[]): NestedSheet[] {
  const selected = new Set(keys);
  return sheets.filter(sheet => selected.has(printMaterialKey(sheet)));
}