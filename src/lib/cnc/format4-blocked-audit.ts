/** Relatório diagnóstico dos bloqueios F4Integrate.
 * Não altera a geração dos comandos nem libera qualquer operação de máquina.
 */
import type { F4gExport } from "./format4-f4g";

export interface Format4BlockerAuditRow {
  pieceCode: string;
  category: string;
  nextAction: string;
  reason: string;
}

export function classifyFormat4Blocker(reason: string): Pick<Format4BlockerAuditRow,"category"|"nextAction"> {
  if(reason.includes("F4G_TOOLBOX_SEM_CORRESPONDENCIA"))return {
    category:"FERRAMENTA_TOOLBOX_OUTFIT_SEM_VINCULO",
    nextAction:"Conferir diâmetro, tipo, posição Outfit, UL, RPM/avanço e identificação da broca no F4Toolbox; não gerar G81 sem vínculo",
  };
  if(reason.includes("F4G_FERRAMENTAL_NAO_VALIDADO"))return {
    category:"PARAMETROS_TOOLBOX_DIVERGENTES",
    nextAction:"Confrontar S/F e parâmetros gerados com o Toolbox atual; verificar Outfit e simulação antes de gerar novamente",
  };
  if (reason.includes("[F4G_15MM_PARCIAL_NAO_HOMOLOGADO]")) return {
    category:"FURO_PARCIAL_15MM_NAO_HOMOLOGADO",
    nextAction:"Conferir posição XY e interseção Ø15; solicitar amostra F4G de furo parcial e validar BD_15/V105, Z0, fixação e simulação na H100 antes de liberar",
  };
  if (reason.includes("THROUGH_HOLE Ø3") && reason.includes("não homologados")) return {
    category:"PASSANTE_3MM_COMANDO_NAO_HOMOLOGADO",
    nextAction:"Broca Ø3 informada como disponível: validar sintaxe G81 passante, Z0/LL, Outfit e simulação no F4Integrate",
  };
  if (reason.includes("[NO_LIBRARY_DRILL]")) {
    if (/broca passante Ø3(?:\.0+)? mm/.test(reason)) return {
      category:"PASSANTE_3MM_NAO_HOMOLOGADO",
      nextAction:"Confirmar broca passante Ø3, UL/LL, Outfit, Z0 e sintaxe G81 específica antes de gerar programa",
    };
    if (/broca passante Ø100(?:\.0+)? mm/.test(reason)) return {
      category:"PASSANTE_100MM_REVISAR_TIPO",
      nextAction:"Revisar classificação da operação Ø100 mm: possível recorte ou furação especial; não converter automaticamente",
    };
    return {category:"BROCA_SEM_REFERENCIA",nextAction:"Conferir biblioteca, ferramenta física e posição no Outfit"};
  }
  if (reason.includes("face unknown") || reason.includes("face desconhecida")) return {
    category:"FACE_NAO_CONFIRMADA",
    nextAction:"Confirmar individualmente face e origem de coordenadas antes de exportar",
  };
  if (reason.includes("CHANNEL") || reason.includes("G231")) return {
    category:"CANAL_G231_SEM_PROVA",
    nextAction:"Comparar geometria com comando F4G original ativo; sem prova, não sintetizar percurso",
  };
  if (reason.includes("Parâmetro de contorno W")) return {
    category:"CONTORNO_W_SEM_REFERENCIA",
    nextAction:"Conferir espessura e parâmetro W em amostra Felder equivalente antes de mapear",
  };
  if (reason.includes("INNER_CUT")) return {
    category:"RECORTE_INTERNO_NAO_HOMOLOGADO",
    nextAction:"Validar percurso interno com referência F4G original e simulação",
  };
  if (reason.includes("Contorno irregular")) return {
    category:"CONTORNO_IRREGULAR",
    nextAction:"Validar geometria real e estratégia de contorno; não substituir por retângulo",
  };
  return {category:"OUTRA_OPERACAO_BLOQUEADA",nextAction:"Revisar operação e evidências antes de converter"};
}

export function auditFormat4Blocked(result: Pick<F4gExport,"blocked">): Format4BlockerAuditRow[] {
  return result.blocked.map(({code,reason}) => ({
    pieceCode:code,reason,...classifyFormat4Blocker(reason),
  }));
}
