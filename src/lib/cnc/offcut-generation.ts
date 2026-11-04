/** Escopo de GERAÇÃO de novas sobras do nesting.
 * Não modifica cálculo geométrico, plano de peças ou consumo de sobras antigas.
 */
import type {DetectedOffcut} from "./offcuts";
import type {ProjectSettings} from "./types";

const normalizeMaterial=(value:string|null|undefined)=> (value??"").trim().toLocaleUpperCase("pt-BR");

/** Sem configuração, mantém o comportamento existente: gerar sobras de todos os materiais. */
export function allowsGeneratedOffcutsForMaterial(
  material:string|null|undefined,
  settings:ProjectSettings,
):boolean {
  const config=settings.offcutGeneration;
  if(!config || config.mode==="all")return true;
  if(config.mode==="none")return false;
  if(config.mode!=="material")return false;
  const chosen=normalizeMaterial(config.material);
  if(!chosen)return false; // Falha fechada, sem escolher um material por engano.
  const actual=normalizeMaterial(material??settings.sheet.material);
  return actual!=="" && actual===chosen;
}

/** Filtra SOMENTE as sobras produzidas. Não filtra sobras já disponíveis no estoque. */
export function filterGeneratedOffcuts(
  detected:readonly DetectedOffcut[],
  settings:ProjectSettings,
):DetectedOffcut[]{
  return detected.filter(d=>allowsGeneratedOffcutsForMaterial(d.material,settings));
}
