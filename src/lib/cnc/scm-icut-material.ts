/**
 * Escopo de referência SCM iCut por material.
 *
 * Projetos iCut podem conter materiais com espessuras e chapas distintas.
 * Selecionar uma seção gera somente um arquivo DOCUMENTAL de estudo, sem
 * misturar peças/chapas de outra seção ou reproduzir comandos iCut.
 */
import type { SawPlan, SawSheet } from "./seccionadora";
import type { ScmIcutReference } from "./scm-icut";
import { inspectScmIcutCatalog } from "./scm-icut-catalog";
import { inspectScmIcutReference } from "./scm-icut";
import { assertCompleteSawPlan } from "./seccionadora-export";

const ROOT = "com.geeksystem.cutplanning.cutplan";
const MATERIAL = ROOT + ".material";
const escapeRegex = (x: string) => x.replace(/[^A-Za-z0-9_]/g, "\\$&");
const normalized = (x: string) => x.normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");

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

const matchesMaterial = (sheet: SawSheet, ref: ScmIcutReference): boolean => {
  const actual = normalized(sheet.material);
  return actual.length > 0 &&
    (actual === normalized(ref.materialType) || actual === normalized(ref.description));
};

/**
 * Recorta um plano global JÁ COMPLETO para um único material selecionado.
 * Mantém exatamente peças, coordenadas e cortes das chapas selecionadas.
 * Não altera a espessura, material nem rotação para forçar compatibilidade.
 */
export function selectSawPlanForIcutMaterial(plan: SawPlan, ref: ScmIcutReference): SawPlan {
  assertCompleteSawPlan(plan);
  const named = plan.sheets.filter((sheet) => matchesMaterial(sheet, ref));
  if (!named.length) {
    const examples = [...new Set(plan.sheets.map((sh) => sh.material))].slice(0, 5).join(", ");
    throw new Error("O material selecionado no iCut (" + ref.description +
      ") não corresponde exatamente aos nomes do plano: " + examples +
      ". Confira a identificação das peças; não troque materiais automaticamente.");
  }
  const chosen = named.filter((sh) => Math.abs(sh.thickness - ref.thickness) <= 0.011);
  if (!chosen.length) {
    const found = [...new Set(named.map((sh) => sh.thickness.toLocaleString("pt-BR")))].join(", ");
    throw new Error("Espessura divergente: o iCut exige " +
      ref.thickness.toLocaleString("pt-BR") + " mm, mas o plano contém " +
      found + " mm para esse material. Corrija as peças na origem e reotimize; não converta automaticamente.");
  }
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
      " · " + ref.thickness + " mm. Outros materiais/espessuras do plano foram excluídos.",
    ],
  };
}
