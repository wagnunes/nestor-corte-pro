/**
 * Relatório exclusivamente DOCUMENTAL do projeto SCM iCut.
 * Não contém movimentos de máquina nem exporta arquivos executáveis.
 */
import type { IcutCatalog } from "./scm-icut-catalog";

function escapeCsv(value: string | number): string {
  const raw = String(value);
  const guarded = /^[=+@-]/.test(raw) && typeof value === "string" ? "'" + raw : raw;
  return '"' + guarded.replaceAll('"', '""') + '"';
}

export function scmIcutAuditCsv(catalog: IcutCatalog): string {
  const rows: Array<Array<string | number>> = [[
    "Projeto", "Versao", "Material_Codigo", "Material_Descricao", "Tipo",
    "Espessura_mm", "Chapa_X_mm", "Chapa_Y_mm", "Programas",
    "Copias_Programa", "Registros_Corte", "Registros_Dados_Etiqueta",
    "Refilos_RY_Observados_mm", "Refilos_RX_Observados_mm",
    "Marcadores_RU_RV_RS_Observados_mm", "Tipos_Registrados",
    "Comandos_Desconhecidos", "Status_Exportacao",
  ]];
  for (const mat of catalog.materials) {
    rows.push([
      catalog.projectCode, catalog.version, mat.code, mat.description, mat.type,
      mat.thickness, mat.width, mat.length, mat.programCount,
      mat.programCopies, mat.cutCount, mat.cutDataCount,
      mat.refilosX.join(" | "), mat.refilosY.join(" | "), mat.kerfMarkers.join(" | "),
      Object.keys(mat.commands).sort().map((key) => key + ":" + mat.commands[key]).join(" | "),
      catalog.unknownCommands.join(" | "),
      "SOMENTE AUDITORIA; NAO HOMOLOGADO PARA MAQUINA",
    ]);
  }
  return "\uFEFF" + rows.map((row) => row.map(escapeCsv).join(";")).join("\r\n") + "\r\n";
}

export function scmIcutAuditWarnings(catalog: IcutCatalog): string[] {
  const warnings: string[] = [];
  if (catalog.materialCount > 1)
    warnings.push("O projeto contém vários materiais. Cada material exige configuração e validação própria.");
  if (catalog.unknownCommands.length)
    warnings.push("Marcadores ainda não catalogados: " + catalog.unknownCommands.join(", ") + ".");
  const complex = ["P", "RP", "U", "V", "S", "P*", "X*", "Y*", "U*", "V*", "S*"];
  const observed = complex.filter((code) => (catalog.commands[code] ?? 0) > 0);
  if (observed.length)
    warnings.push("Operações de fases adicionais ou semântica não homologada: " + observed.join(", ") + ".");
  if (catalog.cutDataCount)
    warnings.push("Existem " + catalog.cutDataCount + " registros com dados internos de etiqueta/corte; não estão mapeados ao Nestor.");
  for (const mat of catalog.materials) {
    if (mat.refilosX.length > 1 || mat.refilosY.length > 1)
      warnings.push("Material " + (mat.code || mat.description) + ": diferentes valores RY/RX; não aplicar um único refilo global.");
    if (mat.kerfMarkers.length > 1)
      warnings.push("Material " + (mat.code || mat.description) + ": valores RU/RV/RS divergentes; aferir no equipamento.");
  }
  warnings.push("Os valores RY/RX/RU/RV/RS são transcritos como marcadores observados, não como semântica de máquina homologada.");
  return warnings;
}
