/** Catálogo de REFERÊNCIA extraído de Parameters.rar/Machine/Tools/Tools.sqlite
 * e Outfit.sqlite. Os cadastros NÃO comprovam ferramental instalado e não
 * devem alimentar seleção automática de T, Z, F, S ou de lado da peça.
 *
 * Fonte de UL: campo UsableLength; LL: LanceLength (somente passantes).
 * V101..V112: nomes do Outfit, NÃO resolução de disponibilidade em tempo real.
 */
export type Format4DrillKind = "BLIND" | "THROUGH";
export interface Format4LibraryDrill {
  id: string;
  kind: Format4DrillKind;
  diameterMm: number;
  usableLengthMm: number | null;
  lancetLengthMm: number | null;
}
export const FORMAT4_REFERENCE_DRILLS: readonly Format4LibraryDrill[] = [
  {id:"BD_4",kind:"BLIND",diameterMm:4,usableLengthMm:50,lancetLengthMm:null},
  {id:"BD_5",kind:"BLIND",diameterMm:5,usableLengthMm:50,lancetLengthMm:null},
  {id:"BD_6",kind:"BLIND",diameterMm:6,usableLengthMm:50,lancetLengthMm:null},
  {id:"BD_8",kind:"BLIND",diameterMm:8,usableLengthMm:50,lancetLengthMm:null},
  {id:"BD_15",kind:"BLIND",diameterMm:15,usableLengthMm:50,lancetLengthMm:null},
  {id:"BD_35",kind:"BLIND",diameterMm:35,usableLengthMm:50,lancetLengthMm:null},
  {id:"TD_4",kind:"THROUGH",diameterMm:4,usableLengthMm:25,lancetLengthMm:5},
  {id:"TD_5",kind:"THROUGH",diameterMm:5,usableLengthMm:45,lancetLengthMm:5},
  {id:"TD_6",kind:"THROUGH",diameterMm:6,usableLengthMm:45,lancetLengthMm:5},
  {id:"TD_8",kind:"THROUGH",diameterMm:8,usableLengthMm:50,lancetLengthMm:5},
  {id:"ATD_6",kind:"THROUGH",diameterMm:6.2,usableLengthMm:67,lancetLengthMm:4},
];
/**
 * BD_15 fornecida em tool15mm.json: rpm de trabalho 4000, avanço 2000.
 * Usado APENAS como referência F/S do G81D15 parcial em F4G piloto
 * quando não há catálogo+Outfit selecionados no projeto. Não é prova
 * de máquina atualizada, estabilidade na borda ou instalação física.
 */
export const FORMAT4_REFERENCE_BD15_PILOT = {
  toolId:"BD_15",
  diameterMm:15,
  workingRpm:4000,
  workingFeedMmMin:2000,
  minRpm:3000,
  maxRpm:6000,
  usableLengthMm:50,
  source:"tool15mm.json (cadastro documental fornecido pelo operador)",
} as const;
/** Substituição informada pelo operador em 15/11/2026: broca Ø4 da V104 será
 * substituída por Ø3 NA MESMA POSIÇÃO física da profit H100.
 * A referência histórica de Tools.sqlite/Outfit.sqlite permanece intocada.
 * NÃO presumir ID da nova broca, família cega/passante, UL, LL, Z0 ou
 * parâmetros de corte a partir do cadastro antigo de Ø4.
 */
export const FORMAT4_H100_V104_REPLACEMENT = {
  slot:"V104",
  previousToolId:"CTD_4",
  previousDiameterMm:4,
  declaredNewDiameterMm:3,
  previousKind:"THROUGH" as const,
  newToolKindVerified:false,
  newToolId:null,
  newUsableLengthMm:null,
  newLancetLengthMm:null,
  newZ0Validated:false,
  physicalReplacementReportedByOperator:true,
  programmedInF4ToolboxVerified:false,
  machiningApproved:false,
} as const;
/**
 * Herança automática DOCUMENTAL solicitada para furo CEGO Ø3:
 * parâmetros da antiga TD_4/CTD_4 Ø4 registrada na posição V104.
 * Não converte o tipo físico ThroughDrill em BlindDrill, nem atesta nova
 * ferramenta montada. A Ø3 usa o diâmetro da operação original.
 * Referência física (UL/LL, haste, Z0) exige conferência antes de execução.
 */
export const FORMAT4_V104_LEGACY_BLIND_3MM = {
  slot:"V104",
  sourceToolId:"TD_4",
  sourceOutfitId:"CTD_4",
  sourceKind:"THROUGH" as const,
  sourceDiameterMm:4,
  targetDiameterMm:3,
  targetOperationType:"BLIND_HOLE" as const,
  proposedToolId:"TD_3_V104_REFERENCIA",
  usableLengthMm:25,
  lanceLengthMm:5,
  shaftLengthMm:40,
  shaftDiameterMm:10,
  totalLengthFromConeMm:70,
  minRpm:3000,
  maxRpm:6000,
  workingRpm:6000,
  entryFeedMmMin:2000,
  workingFeedMmMin:2000,
  exitFeedMmMin:2000,
  dwellTimeSeconds:0,
  source:"Tools.sqlite TD_4 / Outfit.sqlite V104 histórico",
  status:"HERDADO_PARA_PILOTO_SEM_HOMOLOGACAO" as const,
  actualToolKindVerified:false,
  z0Validated:false,
  machiningApproved:false,
} as const;

/** Nomes encontrados em Outfit.sqlite Aggregate_Outfit_def, não prova de montagem. */
export const FORMAT4_REFERENCE_OUTFIT = [
  {slot:"V101",toolId:"CBD_8",kind:"BLIND",diameterMm:8},
  {slot:"V102",toolId:"CBD_5",kind:"BLIND",diameterMm:5},
  {slot:"V104",toolId:"CTD_4",kind:"THROUGH",diameterMm:4},
  {slot:"V105",toolId:"CBD_15",kind:"BLIND",diameterMm:15},
  {slot:"V106",toolId:"CBD_5",kind:"BLIND",diameterMm:5},
  {slot:"V107",toolId:"CBD_5",kind:"BLIND",diameterMm:5},
  {slot:"V108",toolId:"CBD_5",kind:"BLIND",diameterMm:5},
  {slot:"V112",toolId:"CBD_35",kind:"BLIND",diameterMm:35},
] as const;
export const FORMAT4_DRILL_REFERENCE = {
  source: "Parameters.rar / Tools.sqlite + Outfit.sqlite / F4DrillDowel Help",
  z0Validated: false,
  actualMachineInventoryValidated: false,
  approvedForMachining: false,
  cutterT1004: {
    type: "CylindricCut" as const, diameterMm:6,workLengthMm:22,
    /** Fresa NÃO é automaticamente uma broca. */
    drill: false,
  },
} as const;
