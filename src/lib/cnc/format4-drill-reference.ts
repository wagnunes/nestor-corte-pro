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
