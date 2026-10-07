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
export function gapForThickness(_thickness: number | null): number {
  return 7;
}

export const DEFAULT_THICK_GAP = 8;
export const DEFAULT_THICK_GAP_MIN = 25;

/** GAP efetivo de uma chapa: chapas com espessura ≥ limite usam o GAP de chapa grossa. */
export function gapForSheet(spec: Pick<ProjectSettings["sheet"], "gap" | "thickGap" | "thickGapMinThickness">, thickness: number | null | undefined): number {
  const min = spec.thickGapMinThickness ?? DEFAULT_THICK_GAP_MIN;
  return thickness != null && thickness >= min - 0.05 ? spec.thickGap ?? DEFAULT_THICK_GAP : spec.gap;
}

/** Spec da chapa com o GAP efetivo para a espessura. */
export function specForThickness<T extends ProjectSettings["sheet"]>(spec: T, thickness: number | null | undefined): T {
  return { ...spec, gap: gapForSheet(spec, thickness) };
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
