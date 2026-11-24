/**
 * SCM/Tecmatic iCut (GeekSystem CutPlanning) — integração PILOTO.
 * Formato extraído de um arquivo real .cutplanning. A estrutura XML é fiel
 * ao exemplar, mas o significado de todos os comandos do controlador NÃO
 * está homologado. Exportação deliberadamente RESTRITA a cortes de duas fases,
 * faixas X físicas (comandos Y), comprimentos Y físicos (comandos X).
 *
 * NUNCA usar diretamente para acionar a seccionadora sem simulação técnica,
 * aferição das cotas e autorização do fabricante/operador.
 */
import type { SawPlan } from "./seccionadora";
import { assertCompleteSawPlan } from "./seccionadora-export";

const ROOT = "com.geeksystem.cutplanning.cutplan";
const MATERIAL = ROOT + ".material";
const PROGRAM = MATERIAL + ".program";
const CUT = PROGRAM + ".cut";

export interface ScmIcutReference {
  projectCode: string;
  version: string;
  materialCode: string;
  color: string;
  description: string;
  materialType: string;
  width: number;
  length: number;
  thickness: number;
  stackmax: number;
  /** RY (eixo transversal na linguagem iCut), margem física X. */
  trimX: number;
  /** RX (eixo longitudinal na linguagem iCut), margem física Y. */
  trimY: number;
  /** RU/RV/RS constantes no exemplar; não há campo de kerf no XML. */
  kerf: number;
  programCount: number;
  cutCount: number;
  types: Record<string, number>;
}
/** Equivalência APENAS de separadores/maiúsculas/acentos, sem aproximação.
 * A espessura é sempre verificada separadamente.
 */
const normalizedMaterialName = (name: string) => name.normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");
export function matchesIcutMaterialName(name: string, ref: ScmIcutReference): boolean {
  const actual = normalizedMaterialName(name);
  return actual.length > 0 &&
    (actual === normalizedMaterialName(ref.materialType) ||
     actual === normalizedMaterialName(ref.description));
}
const near = (a: number, b: number) => Number.isFinite(a) && Math.abs(a - b) <= 0.011;
const decimal = (v: number) => v.toFixed(2);
const attr = (v: string | number) => String(v).replace(/&/g, "&amp;")
  .replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/'/g, "&apos;");
const attrs = (tag: string): Record<string, string> => {
  const values: Record<string, string> = {};
  for (const m of tag.matchAll(/([A-Za-z][\w-]*)="([^"]*)"/g)) {
    const key = m[1], value = m[2];
    if (key !== undefined && value !== undefined) values[key] = value;
  }
  return values;
};
const numberAttr = (a: Record<string, string>, k: string) => {
  const n = Number(a[k]);
  if (!a[k] || !Number.isFinite(n)) throw new Error("Referência SCM sem número válido: " + k);
  return n;
};
const single = (nums: number[], label: string): number => {
  const first = nums[0];
  if (first === undefined || !nums.every((n) => near(n, first)))
    throw new Error("Referência SCM com parâmetro ausente ou divergente: " + label);
  return first;
};

/** Validação do nome somente; conteúdo ainda exige inspeção estática. */
export function isScmIcutReferenceFilename(filename: string): boolean {
  return /\.(cutplanning|xml)$/i.test(filename);
}

/** Inspeção estática de uma referência real. Não faz upload nem executa o XML. */
export function inspectScmIcutReference(xml: string): ScmIcutReference {
  if (xml.length < 150 || xml.length > 3_000_000) throw new Error("Arquivo .cutplanning ausente ou excessivamente grande.");
  if (/<!DOCTYPE|<!ENTITY|<script\b/i.test(xml)) throw new Error("XML com entidades/DTD não permitido.");
  const rootMatch = xml.match(new RegExp("<" + ROOT.replaceAll(".", "\\.") + "\\s[^>]*>"));
  const matMatch = xml.match(new RegExp("<" + MATERIAL.replaceAll(".", "\\.") + "\\s[^>]*>"));
  const programs = [...xml.matchAll(new RegExp("<" + PROGRAM.replaceAll(".", "\\.") + "\\s[^>]*>", "g"))];
  const cutNodes = [...xml.matchAll(new RegExp("<" + CUT.replaceAll(".", "\\.") + "\\s[^>]*/>", "g"))];
  if (!rootMatch || !matMatch || !xml.trim().endsWith("</" + ROOT + ">") || !programs.length || !cutNodes.length)
    throw new Error("Estrutura de CutPlanning/iCut não reconhecida.");
  if ((xml.match(new RegExp("</" + PROGRAM.replaceAll(".", "\\.") + ">", "g")) ?? []).length !== programs.length ||
      (xml.match(new RegExp("</" + MATERIAL.replaceAll(".", "\\.") + ">", "g")) ?? []).length !== 1)
    throw new Error("Referência .cutplanning com estrutura incompleta.");
  const root = attrs(rootMatch[0]), material = attrs(matMatch[0]);
  const cuts = cutNodes.map((m) => attrs(m[0]));
  const cutTypes: Record<string, number> = {};
  for (const c of cuts) {
    const type = c["type"];
    if (type === undefined || !/^(RY|RX|RP|RU|RV|RS|X|Y|P|U|V|S|X\*|Y\*|P\*|U\*|V\*|S\*)$/.test(type))
      throw new Error("Tipo de comando desconhecido na referência: " + (type ?? "?"));
    cutTypes[type] = (cutTypes[type] ?? 0) + 1;
    numberAttr(c, "value");
  }
  const values = (types: string[]) => cuts.filter((c) => types.includes(c["type"] ?? "")).map((c) => numberAttr(c, "value"));
  const trimX = single(values(["RY"]), "RY / refilo transversal");
  const trimY = single(values(["RX"]), "RX / refilo longitudinal");
  const kerf = single(values(["RU", "RV", "RS"]), "RU/RV/RS / espessura de serra");
  const width = numberAttr(material, "width");
  const length = numberAttr(material, "lenght");
  const thickness = numberAttr(material, "thickness");
  const stackmax = numberAttr(material, "stackmax");
  if (![width,length,thickness,kerf].every((n) => n > 0) || trimX < kerf || trimY < kerf || !Number.isInteger(stackmax) || stackmax <= 0)
    throw new Error("Medidas de refilo/serra da referência são incompatíveis.");
  if (programs.some((m) => !near(numberAttr(attrs(m[0]), "width"), width) ||
      !near(numberAttr(attrs(m[0]), "lenght"), length) ||
      !near(numberAttr(attrs(m[0]), "thickness"), thickness)))
    throw new Error("Referência contém programas com dimensões diferentes.");
  return {
    projectCode: root["code"] ?? "", version: root["version"] ?? "",
    materialCode: material["code"] ?? "", color: material["color"] ?? "",
    description: material["description"] ?? "", materialType: material["type"] ?? "",
    width, length, thickness, stackmax, trimX, trimY, kerf,
    programCount: programs.length, cutCount: cuts.length, types: cutTypes,
  };
}

/** Libera somente a comparação documental de um plano novo de duas etapas.
 * Os comandos avançados da referência NÃO são copiados nem reproduzidos.
 * O parâmetro padrão continua conservador para consumidores existentes.
 */
/** Confirmação local e exata, somente para XML de ESTUDO. Não altera as peças. */
export interface ScmIcutStudyThicknessApproval {
  actualThickness: number;
  nominalThickness: number;
}
export const SCM_ICUT_STUDY_MAX_NOMINAL_DIFFERENCE_MM = 0.5;

/** Não autoriza fabricação: mantém no XML a espessura nominal da referência.
 * Exige que a divergência física seja declarada e conferida pelo operador.
 */
export function matchesApprovedIcutStudyThickness(
  actual: number, nominal: number,
  approval?: ScmIcutStudyThicknessApproval,
): boolean {
  return !!approval && Number.isFinite(actual) && Number.isFinite(nominal) &&
    Number.isFinite(approval.actualThickness) && Number.isFinite(approval.nominalThickness) &&
    Math.abs(actual - approval.actualThickness) <= 0.011 &&
    Math.abs(nominal - approval.nominalThickness) <= 0.011 &&
    actual > 0 && nominal > 0 &&
    Math.abs(actual - nominal) > 0.011 &&
    Math.abs(actual - nominal) <= SCM_ICUT_STUDY_MAX_NOMINAL_DIFFERENCE_MM + 0.000001;
}

export interface ScmIcutPilotOptions {
  allowComplexReferenceForStudy?: boolean;
  studyThicknessApproval?: ScmIcutStudyThicknessApproval | undefined;
}

function validatePilot(
  plan: SawPlan, ref: ScmIcutReference, projectCode: string,
  options: ScmIcutPilotOptions,
): void {
  assertCompleteSawPlan(plan);
  if (!/^[A-Za-z0-9_-]{1,48}$/.test(projectCode))
    throw new Error("Código do projeto iCut deve conter apenas letras, números, _ ou -.");
  if (!ref.materialCode.trim() || !ref.materialType.trim() || !ref.version.trim())
    throw new Error("Identificação/material/versão ausentes na referência iCut.");
  // A estrutura de um arquivo de referência não autoriza a reprodução de
  // suas operações avançadas. Com opt-in explícito, usa-se SOMENTE cabeçalho
  // (material, espessura, largura de serra e refilos), nunca seus movimentos.
  const supported = new Set(["RY", "RX", "RU", "RV", "RS", "X", "Y"]);
  const additional = Object.entries(ref.types)
    .filter(([type, count]) => count > 0 && !supported.has(type))
    .map(([type]) => type);
  if (additional.length && !options.allowComplexReferenceForStudy)
    throw new Error("Referência possui operações não homologadas para o piloto de duas etapas: " +
      additional.sort().join(", ") + ". Uso exclusivo para estudo requer confirmação explícita.");
  if (!near(plan.settings.width, ref.width) || !near(plan.settings.height, ref.length) ||
      !near(plan.settings.kerf, ref.kerf) ||
      !near(plan.settings.marginX ?? plan.settings.margin, ref.trimX) ||
      !near(plan.settings.marginY ?? plan.settings.margin, ref.trimY))
    throw new Error("Dimensões, largura da serra ou refilos não coincidem com o arquivo iCut. Aplique os parâmetros do exemplo e reotimize.");
  for (const sh of plan.sheets) {
    if (sh.direction !== "X")
      throw new Error("Exportador piloto SCM aceita somente faixas físicas X. Reotimize com orientação X.");
    if (!near(sh.width, ref.width) || !near(sh.height, ref.length))
      throw new Error("A chapa difere das dimensões da referência SCM.");
    if (!near(sh.thickness, ref.thickness) &&
        !matchesApprovedIcutStudyThickness(sh.thickness, ref.thickness, options.studyThicknessApproval))
      throw new Error("Espessura física diferente da espessura nominal iCut. Confirme a divergência para estudo ou corrija as peças.");
    if (!matchesIcutMaterialName(sh.material, ref))
      throw new Error("Material " + sh.material + " não corresponde ao material da referência SCM.");
    for (const strip of sh.strips) {
      if (!near(strip.x, ref.trimX + sh.strips.slice(0, strip.index - 1)
        .reduce((v, s) => v + s.width + ref.kerf, 0)))
        throw new Error("Faixas não contíguas ou refilo X diferente da referência.");
      let current = ref.trimY;
      for (const item of strip.items) {
        if (!near(item.y, current) || !near(item.x, strip.x) || !near(item.width, strip.width) ||
            item.y + item.height > sh.height - ref.trimY + 0.01)
          throw new Error("Sequência interna da faixa não representa cortes simples em 2 fases.");
        current += item.height + ref.kerf;
      }
    }
  }
}
function xmlCut(id: number, type: string, value: number) {
  return `<${CUT} id="${id}" iswaste="false" quantity="1" type="${type}" value="${decimal(value)}" />`;
}

/**
 * SAÍDA DE ESTUDO, NÃO HOMOLOGADA. O exemplar demonstra sequências Y, RX, X
 * (faixa seguida de cortes transversais), mas não prova a semântica de todos
 * os estados da interface nem a compatibilidade do controlador da máquina.
 * Não sintetizar U/V/S, pois são cortes de terceira fase sem especificação.
 */
export function buildScmIcutPilotXml(
  plan: SawPlan, ref: ScmIcutReference, projectCode: string,
  options: ScmIcutPilotOptions = {},
): string {
  validatePilot(plan, ref, projectCode, options);
  const programs = plan.sheets.map((sheet, index) => {
    let id = 0;
    const nodes = [xmlCut(++id, "RY", ref.trimX)];
    for (const strip of sheet.strips) {
      nodes.push(xmlCut(++id, "Y", strip.width));
      nodes.push(xmlCut(++id, "RX", ref.trimY));
      for (const item of strip.items) nodes.push(xmlCut(++id, "X", item.height));
    }
    const attributes = [
      `cutted="0"`, `done="false"`, `id="${index + 1}"`, `iswaste="false"`,
      `lenght="${decimal(ref.length)}"`, `number="${index + 1}"`, `quantity="1"`,
      `stacking="${ref.stackmax}"`, `thickness="${decimal(ref.thickness)}"`,
      `waste="0"`, `width="${decimal(ref.width)}"`,
    ].join(" ");
    return `<${PROGRAM} ${attributes}>${nodes.join("")}</${PROGRAM}>`;
  });
  const declaredDifference = !!options.studyThicknessApproval &&
    plan.sheets.some((sheet) => Math.abs(sheet.thickness - ref.thickness) > 0.011);
  const description = declaredDifference
    ? "ESTUDO_NAO_HOMOLOGADO_SEM_CORTE_ESPESSURA_NOMINAL_DIVERGENTE"
    : "ESTUDO_NAO_HOMOLOGADO_SEM_CORTE";
  return `<?xml version="1.0" encoding="UTF-8" standalone="no"?>` +
    `<${ROOT} code="${attr(projectCode)}" description="${description}" id="1" version="${attr(ref.version)}">` +
    `<${MATERIAL} code="${attr(ref.materialCode)}" color="${attr(ref.color)}" description="${attr(ref.description)}" id="1"` +
    ` lenght="${decimal(ref.length)}" stackmax="${ref.stackmax}" thickness="${decimal(ref.thickness)}"` +
    ` type="${attr(ref.materialType)}" width="${decimal(ref.width)}">` +
    programs.join("") + `</${MATERIAL}></${ROOT}>`;
}
