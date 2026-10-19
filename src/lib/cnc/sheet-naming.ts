import { NOT_INFORMED, type NestedSheet } from "./types";

/** Nome operacional da chapa: nomenclatura importada + sequência dentro do mesmo material/espessura. */
export function sheetName(sheet: NestedSheet): string {
  const material = sheet.material?.trim() || NOT_INFORMED;
  const sequence = sheet.materialIndex ?? sheet.index;
  return `${material} ${String(sequence).padStart(2, "0")}${sheet.offcutId ? " SOBRA" : ""}`;
}

/** Remove apenas caracteres proibidos em nomes de arquivo, preservando a nomenclatura importada. */
export function sheetFileBase(sheet: NestedSheet): string {
  return sheetName(sheet).replace(/[<>:"/\\|?*\u0000-\u001F]/g, "-").replace(/[. ]+$/g, "") || NOT_INFORMED;
}

/** Compatibilidade com planos antigos: recompõe a sequência por material e espessura. */
export function assignSheetMaterialIndexes(sheets: NestedSheet[]): NestedSheet[] {
  const counters = new Map<string, number>();
  return sheets.map((sheet) => {
    const material = sheet.material?.trim() || NOT_INFORMED;
    const key = `${material}\u0000${sheet.thickness ?? "NÃO INFORMADA"}`;
    const materialIndex = (counters.get(key) ?? 0) + 1;
    counters.set(key, materialIndex);
    return { ...sheet, materialIndex };
  });
}