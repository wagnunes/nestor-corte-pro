/**
 * Mapa complementar e NÃO EXECUTÁVEL entre os cortes X do arquivo piloto iCut
 * e as peças originais do Nestor. O XML de estudo não tem IDs de peças.
 * As ordens referem-se à EMISSÃO do XML pelo Nestor, não a uma sequência
 * de operações homologada pelo iCut ou pelo controlador da seccionadora.
 */
import type { SawPlan } from "./seccionadora";
import {
  buildScmIcutPilotXml,
  type ScmIcutPilotOptions, type ScmIcutReference,
} from "./scm-icut";

function csvField(value: string | number): string {
  const raw = String(value);
  const safe = typeof value === "string" && /^\s*[=+@-]/.test(raw) ? "'" + raw : raw;
  return '"' + safe.replaceAll('"', '""') + '"';
}
const rounded = (n: number) => Number(n.toFixed(3));

/** Não reconstrói os IDs a partir do XML: gera a rastreabilidade do próprio
 * plano ainda em memória, após aplicar as mesmas validações do exportador.
 */
export function scmIcutPilotPieceMapCsv(
  plan: SawPlan, ref: ScmIcutReference, projectCode: string,
  options: ScmIcutPilotOptions = {},
): string {
  // Verifica material, espessura/aceite, refilos, serra, geometria,
  // orientação e ausência de peças não posicionadas antes de listar peças.
  buildScmIcutPilotXml(plan, ref, projectCode, options);
  const rows: Array<Array<string | number>> = [[
    "Projeto_iCut_Estudo", "Programa_iCut_Estudo", "Chapa_Original_Nestor",
    "Faixa", "Comando_X_XML", "Ordem_Peca_Na_Faixa", "Codigo_Peca",
    "ID_Unico_Peca", "Copia", "Material_Nestor",
    "Espessura_Cadastrada_mm", "Espessura_Nominal_iCut_mm",
    "Largura_X_mm", "Comprimento_Y_mm", "X_Nestor_mm", "Y_Nestor_mm",
    "Rotacao_graus", "Situacao",
  ]];
  for (const [index, sheet] of plan.sheets.entries()) {
    let commandId = 1; // RY antes da primeira faixa, igual ao serializer XML.
    for (const strip of sheet.strips) {
      commandId += 2; // Y da faixa + RX pré-refilo correspondente.
      for (const [order, item] of strip.items.entries()) {
        commandId++; // X correspondente à peça no XML piloto.
        rows.push([
          projectCode, index + 1, sheet.index, strip.index, commandId,
          order + 1, item.code, item.pieceId, item.copyIndex,
          sheet.material, rounded(sheet.thickness), rounded(ref.thickness),
          rounded(item.width), rounded(item.height),
          rounded(item.x), rounded(item.y), item.rotation,
          "ESTUDO_NAO_HOMOLOGADO_SEM_COMANDO_DE_MAQUINA",
        ]);
      }
    }
  }
  return "\uFEFF" + rows.map((row) => row.map(csvField).join(";")).join("\r\n") + "\r\n";
}
