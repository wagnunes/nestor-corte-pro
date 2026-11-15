/**
 * F4Integrate H100: a origem geométrica é o cabeçalho do F4G (l/h em mm).
 * O formato antigo de XLSX usa Math.trunc e perde até ~1 mm por eixo.
 * Padrão: valores exatos com a MESMA precisão (3 casas) utilizada no F4G.
 * Compatibilidade: modo legado explicitamente escolhido, sem fingir igualdade.
 */
import type {Project} from "./types";

export type Format4XlsxDimensionMode="EXACT_MM"|"LEGACY_INTEGER";
export function format4XlsxDimensionMode(project:Project):Format4XlsxDimensionMode{
  return project.settings.felderXlsxDimensionMode==="LEGACY_INTEGER"?"LEGACY_INTEGER":"EXACT_MM";
}
export function format4XlsxDimensions(
  length:number,width:number,mode:Format4XlsxDimensionMode,
):[number,number]{
  const number=(value:number)=>Number(value.toFixed(3));
  if(mode==="LEGACY_INTEGER")return [Math.trunc(length),Math.trunc(width)];
  return [number(length),number(width)];
}
