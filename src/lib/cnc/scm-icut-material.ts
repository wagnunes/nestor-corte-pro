/**
 * Escopo de referência SCM iCut por material.
 *
 * Projetos iCut podem conter materiais com espessuras e chapas distintas.
 * Selecionar uma seção gera somente um arquivo DOCUMENTAL de estudo, sem
 * misturar peças/chapas de outra seção ou reproduzir comandos iCut.
 */
import type { SawPlan, SawSheet } from "./seccionadora";
import type { ScmIcutReference, ScmIcutStudyThicknessApproval } from "./scm-icut";
import { inspectScmIcutCatalog } from "./scm-icut-catalog";
import { inspectScmIcutReference, matchesIcutMaterialName,
  matchesApprovedIcutStudyThickness, SCM_ICUT_STUDY_MAX_NOMINAL_DIFFERENCE_MM } from "./scm-icut";
import { assertCompleteSawPlan } from "./seccionadora-export";

const ROOT = "com.geeksystem.cutplanning.cutplan";
const MATERIAL = ROOT + ".material";
const escapeRegex = (x: string) => x.replace(/[^A-Za-z0-9_]/g, "\\$&");
export function extractIcutMaterialReference(xml: string, materialIndex: number): ScmIcutReference {
  const catalog = inspectScmIcutCatalog(xml);
  if (!Number.isInteger(materialIndex) || materialIndex < 0 || materialIndex >= catalog.materials.length)
    throw new Error("Selecione uma seção de material válida no arquivo SCM iCut.");
  const rootName = escapeRegex(ROOT), materialName = escapeRegex(MATERIAL);
  const openRoot = xml.trim().match(new RegExp("^(?:<\\?xml[^>]*>\\s*)?<" + rootName + "\\s+[^>]*>"));
  if (!openRoot) throw new Error("Cabeçalho de CutPlanning não reconhecido.");
  const nodes = [...xml.matchAll(new RegExp(
    "<" + materialName + "\\s+[^>]*>[\\s\\S]*?<\\/" + materialName + "\\s*>", "g",
  ))];
  if (nodes.length !== catalog.materials.length)
    throw new Error("Estrutura de materiais diverge da auditoria SCM iCut.");

  const singleXml = openRoot[0] + nodes[materialIndex]![0] + "</" + ROOT + ">";
  // Parser restritivo: nós internos .cut.data ou padrões não mapeados
  // permanecem somente para auditoria, nunca para geração de estudo.
  const reference = inspectScmIcutReference(singleXml);
  const selected = catalog.materials[materialIndex]!;
  if (reference.cutCount !== selected.cutCount || selected.cutDataCount > 0)
    throw new Error("Material selecionado contém dados internos de etiquetas/cortes não interpretados. Somente auditoria.");
  return reference;
}

const matchesMaterial = (sheet: SawSheet, ref: ScmIcutReference): boolean =>
  matchesIcutMaterialName(sheet.material, ref);

/**
 * Propõe uma equivalência física → nominal para estudo APENAS quando todas
 * as chapas do material selecionado usam uma só espessura, até 0,5 mm distinta.
 * É uma opção para o operador; não constitui uma tolerância de fabricação.
 */
export function proposeIcutStudyNominalThickness(
  plan: SawPlan, ref: ScmIcutReference,
): ScmIcutStudyThicknessApproval | null {
  if (!plan.sheets.length || plan.unplaced.length || plan.totalPieces !== plan.totalRequested)
    return null;
  const named = plan.sheets.filter((sheet) => matchesMaterial(sheet, ref));
  if (!named.length) return null;
  const actual = named[0]!.thickness;
  if (!named.every((sh) => Math.abs(sh.thickness - actual) <= 0.011)) return null;
  if (!Number.isFinite(actual) || !Number.isFinite(ref.thickness) ||
      Math.abs(actual - ref.thickness) <= 0.011 ||
      Math.abs(actual - ref.thickness) > SCM_ICUT_STUDY_MAX_NOMINAL_DIFFERENCE_MM + 0.000001)
    return null;
  return { actualThickness: actual, nominalThickness: ref.thickness };
}

/**
 * Recorta um plano global JÁ COMPLETO para um único material selecionado.
 * Mantém exatamente peças, coordenadas e cortes das chapas selecionadas.
 * NÃO altera a espessura, material nem rotação para forçar compatibilidade.
 * A aprovação explícita só autoriza montar XML não homologado para estudo.
 */
export function selectSawPlanForIcutMaterial(
  plan: SawPlan, ref: ScmIcutReference,
  studyApproval?: ScmIcutStudyThicknessApproval,
): SawPlan {
  assertCompleteSawPlan(plan);
  const named = plan.sheets.filter((sheet) => matchesMaterial(sheet, ref));
  if (!named.length) {
    const examples = [...new Set(plan.sheets.map((sh) => sh.material))].slice(0, 5).join(", ");
    throw new Error("O material selecionado no iCut (" + ref.description +
      ") não corresponde exatamente aos nomes do plano: " + examples +
      ". Confira a identificação das peças; não troque materiais automaticamente.");
  }
  // Nunca perder silenciosamente as chapas divergentes do MESMO material.
  // Aprovação nominal só é válida se TODAS as chapas tiverem a espessura
  // efetivamente confirmada, sem mistura de espessuras no arquivo exportado.
  const mismatch = named.filter((sh) => Math.abs(sh.thickness - ref.thickness) > 0.011);
  if (mismatch.length && !(
    studyApproval && mismatch.length === named.length &&
    named.every((sh) =>
      matchesApprovedIcutStudyThickness(sh.thickness, ref.thickness, studyApproval))
  )) {
    const found = [...new Set(named.map((sh) => sh.thickness.toLocaleString("pt-BR")))].join(", ");
    throw new Error("Espessura divergente: o iCut exige " +
      ref.thickness.toLocaleString("pt-BR") + " mm, mas o plano contém " +
      found + " mm para esse material. Confira a espessura física das peças. " +
      "Para estudo, uma diferença de até 0,5 mm pode ser declarada e confirmada explicitamente; " +
      "não haverá conversão automática.");
  }
  const chosen = named;
  // Manter índices originais no plano visual; o exportador numera programas
  // somente das chapas escolhidas.
  const area = chosen.reduce((sum, sheet) =>
    sum + sheet.items.reduce((n, item) => n + item.width * item.height, 0), 0);
  const totalPieces = chosen.reduce((n, sheet) => n + sheet.items.length, 0);
  const capacity = chosen.length *
    (plan.settings.width - 2 * (plan.settings.marginX ?? plan.settings.margin)) *
    (plan.settings.height - 2 * (plan.settings.marginY ?? plan.settings.margin));
  return {
    ...plan,
    sheets: chosen,
    totalPieces,
    totalRequested: totalPieces,
    utilization: capacity > 0 ? area / capacity * 100 : 0,
    warnings: [
      ...plan.warnings,
      "Arquivo parcial de estudo: somente material " + ref.description +
      " · nominal " + ref.thickness + " mm. Outros materiais do plano foram excluídos.",
      ...(mismatch.length ? [
        "ESPESSURA CADASTRADA DIVERGENTE — estudo exclusivamente documental: " +
        chosen[0]!.thickness + " mm no Nestor, " + ref.thickness + " mm nominal no iCut. " +
        "Não utilizar para executar cortes sem homologação e conferência da espessura física."
      ] : []),
    ],
  };
}
