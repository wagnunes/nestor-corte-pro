/**
 * Perfis de referência Ø3 mm derivados de TD_4/CTD_4 Ø4 (V104 histórico).
 *
 * Uma broca Ø4 não comprova geometria nem tipo físico de uma Ø3: os dois
 * cenários CEGO/PASSANTE são ALTERNATIVAS DOCUMENTAIS, nunca duas ferramentas
 * simultaneamente montadas na posição V104.
 *
 * Este arquivo NÃO altera Toolbox/Outfit do projeto nem libera G81 de produção.
 */
import {FORMAT4_V104_LEGACY_BLIND_3MM} from "./format4-drill-reference";
import type {Format4ThroughStudyRow} from "./format4-through-study";
import type {Format4ThroughEditorDraft} from "./format4-through-editor";

export interface Format4ThreeMmClonedProfile {
  profile:"CEGO"|"PASSANTE";
  slot:"V104";
  toolId:string;
  sourceToolId:"TD_4";
  sourceOutfitId:"CTD_4";
  sourceDiameterMm:4;
  diameterMm:3;
  usableLengthMm:25;
  lanceLengthMm:5;
  shaftLengthMm:40;
  shaftDiameterMm:10;
  totalLengthFromConeMm:70;
  minRpm:3000;
  maxRpm:6000;
  workingRpm:6000;
  entryFeedMmMin:2000;
  workingFeedMmMin:2000;
  exitFeedMmMin:2000;
  dwellTimeSeconds:0;
  provenance:string;
  status:"COPIA_DOCUMENTAL_4MM_PARA_3MM_SEM_HOMOLOGACAO";
  machineApproved:false;
}

const source=FORMAT4_V104_LEGACY_BLIND_3MM;
/** Copia nominal de TODOS os parâmetros disponíveis na referência legada. */
export function format4ThreeMmClonedProfiles():Format4ThreeMmClonedProfile[]{
  return (["CEGO","PASSANTE"] as const).map(profile=>({
    profile,
    slot:source.slot,
    toolId:profile==="CEGO"?"BD_3_V104_COPIA_REFERENCIA":"TD_3_V104_COPIA_REFERENCIA",
    sourceToolId:source.sourceToolId,
    sourceOutfitId:source.sourceOutfitId,
    sourceDiameterMm:source.sourceDiameterMm,
    diameterMm:source.targetDiameterMm,
    usableLengthMm:source.usableLengthMm,
    lanceLengthMm:source.lanceLengthMm,
    shaftLengthMm:source.shaftLengthMm,
    shaftDiameterMm:source.shaftDiameterMm,
    totalLengthFromConeMm:source.totalLengthFromConeMm,
    minRpm:source.minRpm,
    maxRpm:source.maxRpm,
    workingRpm:source.workingRpm,
    entryFeedMmMin:source.entryFeedMmMin,
    workingFeedMmMin:source.workingFeedMmMin,
    exitFeedMmMin:source.exitFeedMmMin,
    dwellTimeSeconds:source.dwellTimeSeconds,
    provenance:source.source,
    status:"COPIA_DOCUMENTAL_4MM_PARA_3MM_SEM_HOMOLOGACAO",
    machineApproved:false,
  }));
}
const csv=(v:unknown)=>'"'+String(v??"").replace(/"/g,'""')+'"';

/** Dados de comparação. Não é importação automática no F4Toolbox. */
export function format4ThreeMmCloneCsv():string {
  const head=[
    "perfil","slot","tool_id_proposto","ferramenta_origem","outfit_origem",
    "diametro_origem_mm","diametro_proposto_mm","ul_herdado_mm",
    "ll_herdado_mm","comprimento_haste_herdado_mm","diametro_haste_herdado_mm",
    "comprimento_total_herdado_mm","rpm_min_herdado","rpm_max_herdado",
    "rpm_trabalho_herdado","avanco_entrada_herdado_mm_min",
    "avanco_trabalho_herdado_mm_min","avanco_saida_herdado_mm_min",
    "pausa_herdada_s","fonte","status","aprovado_para_maquina",
  ];
  const rows=format4ThreeMmClonedProfiles().map(p=>[
    p.profile,p.slot,p.toolId,p.sourceToolId,p.sourceOutfitId,
    p.sourceDiameterMm,p.diameterMm,p.usableLengthMm,p.lanceLengthMm,
    p.shaftLengthMm,p.shaftDiameterMm,p.totalLengthFromConeMm,p.minRpm,
    p.maxRpm,p.workingRpm,p.entryFeedMmMin,p.workingFeedMmMin,
    p.exitFeedMmMin,p.dwellTimeSeconds,p.provenance,p.status,"NAO",
  ]);
  return [head.map(csv).join(";"),...rows.map(r=>r.map(csv).join(";"))].join("\r\n");
}

/** Usa draftTools (não tools) para evitar cadastro ativo acidental. */
export function format4ThreeMmCloneJson():string {
  return JSON.stringify({
    purpose:"COMPARACAO_DOCUMENTAL_NAO_IMPORTAR_NA_MAQUINA",
    source:"TD_4 / CTD_4 / V104 histórico",
    alternativesNotSimultaneous:true,
    z0Validated:false,
    throughG81Validated:false,
    physicalToolValidated:false,
    releasedForProduction:0,
    draftTools:format4ThreeMmClonedProfiles(),
  },null,2);
}

/**
 * Toda operação passante Ø3, qualquer face, mesmo em peça com outro bloqueio,
 * tem registro e vínculo com o rascunho exportado para edição (F4G ou TXT).
 */
export function format4ThreeMmReviewReleaseCsv(
  rows:readonly Format4ThroughStudyRow[],
  drafts:readonly Format4ThroughEditorDraft[],
):string {
  const head=[
    "peca","id_peca","operacao","face_original","diametro_mm","profundidade_mm",
    "arquivo_edicao","tipo_arquivo","perfil_origem","status_exportacao",
    "status_execucao",
  ];
  const byIndex=new Map(drafts.map(d=>[d.sourceIndex,d]));
  const eligible=rows.filter(r=>r.diameterMm!==null&&
    Number.isFinite(r.diameterMm)&&Math.abs(r.diameterMm-3)<=0.001);
  return [head.map(csv).join(";"),...eligible.map(row=>{
    const draft=byIndex.get(row.sourceIndex);
    return [
      row.pieceCode,row.pieceId,row.operationId,row.face,row.diameterMm,row.depthMm,
      draft?"F4G_PASSANTES_TODOS_EDICAO/"+draft.filename:"",draft?.kind??"SEM_ARQUIVO",
      "TD_4/CTD_4_V104_COPIA_DOCUMENTAL",
      draft?"LIBERADO_PARA_EXPORTACAO_DE_REVISAO":"ARQUIVO_REVISAO_NAO_GERADO",
      "NAO_LIBERADO_PARA_EXECUCAO_CNC",
    ].map(csv).join(";");
  })].join("\r\n");
}
