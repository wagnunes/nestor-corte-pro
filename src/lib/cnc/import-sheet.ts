/**
 * Aplicação das informações de chapa vindas de uma importação (CSV/JSON/PDF)
 * sobre as configurações do projeto. Função pura para permitir testes.
 *
 * Regras:
 * - Dimensões só são alteradas quando a importação traz largura E altura;
 *   convenção da casa: X (largura) = lado menor (1840), Y (altura) = lado maior (2740).
 * - Espessura e material do cabeçalho são aplicados mesmo sem dimensões
 *   (listas de corte em PDF não informam o tamanho da chapa).
 * - Ausência de dado nunca sobrescreve o valor atual.
 */
import type { ProjectSettings } from "./types";

export interface ImportedSheet {
  width: number | null;
  height: number | null;
  thickness: number | null;
}

/**
 * GAP padrão por espessura da chapa: chapas de 25 mm usam GAP 9 mm;
 * as demais espessuras usam 7 mm. Tolerância de 0,05 mm na comparação.
 */
export function gapForThickness(thickness: number | null): number {
  return thickness !== null && Math.abs(thickness - 25) <= 0.05 ? 9 : 7;
}

export function applyImportedSheet(
  settings: ProjectSettings,
  sheet: ImportedSheet,
  material?: string | null,
): ProjectSettings {
  const current = settings.sheet;
  const hasDims = sheet.width !== null && sheet.height !== null;
  const mat = material && material.trim() && material.trim() !== "NÃO INFORMADO" ? material.trim() : null;
  return {
    ...settings,
    sheet: {
      ...current,
      width: hasDims ? Math.min(sheet.width ?? current.width, sheet.height ?? current.height) : current.width,
      height: hasDims ? Math.max(sheet.width ?? current.width, sheet.height ?? current.height) : current.height,
      gap: hasDims && sheet.thickness !== null ? gapForThickness(sheet.thickness) : current.gap,
      thickness: sheet.thickness ?? current.thickness,
      material: mat ?? current.material,
    },
  };
}
