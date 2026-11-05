/** Escopo de GERAÇÃO de novas sobras do nesting.
 * Não modifica cálculo geométrico, plano de peças ou consumo de sobras antigas.
 */
import type {DetectedOffcut} from "./offcuts";
import type {NestedSheet,ProjectSettings} from "./types";

const normalizeMaterial=(value:string|null|undefined)=> (value??"").trim().toLocaleUpperCase("pt-BR");

/** Chave correspondente à chapa exibida no nesting: material + espessura + número
 * dentro do grupo. A sobra do estoque tem identidade própria (offcutId).
 * Não depende da posição física/recortes da chapa, que podem mudar no editor.
 */
export function offcutSheetKey(sheet:Pick<NestedSheet,
  "index"|"materialIndex"|"material"|"thickness"|"offcutId">):string {
  const sequence=typeof sheet.materialIndex==="number"&&sheet.materialIndex>0
    ? sheet.materialIndex:sheet.index;
  return JSON.stringify([
    normalizeMaterial(sheet.material),sheet.thickness??null,sequence,sheet.offcutId??null,
  ]);
}

/** Modo 'sheets': cada chapa habilitada por padrão; desmarcadas explicitamente
 * nunca geram operações 13_SOBRA nem cadastros automáticos.
 */
export function allowsGeneratedOffcutsForSheet(
  sheet:Pick<NestedSheet,"index"|"materialIndex"|"material"|"thickness"|"offcutId">,
  settings:ProjectSettings,
):boolean {
  const cfg=settings.offcutGeneration;
  if(cfg?.mode==="sheets") {
    return !(cfg.excludedSheetKeys??[]).includes(offcutSheetKey(sheet));
  }
  return allowsGeneratedOffcutsForMaterial(sheet.material,settings);
}

/** Sem configuração, mantém o comportamento existente: gerar sobras de todos os materiais. */
export function allowsGeneratedOffcutsForMaterial(
  material:string|null|undefined,
  settings:ProjectSettings,
):boolean {
  const config=settings.offcutGeneration;
  if(!config || config.mode==="all")return true;
  if(config.mode==="none")return false;
  if(config.mode==="sheets")return true; // Somente filtro de material: seleção por chapa é validada separadamente.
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
  sheets?:readonly NestedSheet[],
):DetectedOffcut[]{
  if(settings.offcutGeneration?.mode==="sheets"){
    // Exigir origem comprovada da chapa: sem mapa, jamais escolher uma por engano.
    const byIndex=new Map((sheets??[]).map(sh=>[sh.index,sh]));
    return detected.filter(d=>{
      const sh=byIndex.get(d.sheetIndex);
      return sh!==undefined && allowsGeneratedOffcutsForSheet(sh,settings);
    });
  }
  return detected.filter(d=>allowsGeneratedOffcutsForMaterial(d.material,settings));
}
