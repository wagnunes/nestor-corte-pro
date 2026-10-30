/**
 * Perfil de REFERÊNCIA: informações visíveis nas capturas do F4Integrate.
 * NÃO configura ferramentas nem escreve parâmetros no F4G.
 * O perfil real deve ser confirmado com F4Toolbox/F4Parameter da máquina.
 */
export interface Format4ObservedSetting {
  id: string;
  description: string;
  displayValue: string;
  unit?: string;
  source: "CAPTURA_F4INTEGRATE";
  approvedForMachining: false;
}
export const FORMAT4_H100_PROFILE = {
  id: "format4-profit-h100-observed",
  name: "FORMAT-4 profit H100 — referência de capturas",
  destination: "F4Integrate/F4Create",
  machiningApproved: false,
  status: "REFERENCIA_NAO_HOMOLOGADA",
  drillingHead: "DH16_H100",
  spindle: "Spindle_with_C_H100",
  drillingSlots: Array.from({length: 12}, (_,i) => `V${101+i}`),
  additionalSlots: ["OH1", "SX1", "SY1"],
  magazinesObserved: ["A1", "L1", "L2", "R1", "F1"],
  measurements: [
    {id:"max-milling-feed", description:"Limite de interpolação exibido", displayValue:"25",unit:"m/min",source:"CAPTURA_F4INTEGRATE",approvedForMachining:false},
    {id:"drilling-entry", description:"Entrada de furação vertical/horizontal exibida",displayValue:"2",unit:"m/min",source:"CAPTURA_F4INTEGRATE",approvedForMachining:false},
    {id:"side-drilling-entry",description:"Entrada de furação lateral exibida",displayValue:"5",unit:"m/min",source:"CAPTURA_F4INTEGRATE",approvedForMachining:false},
    {id:"spindle-rpm",description:"Rotação da fresa exibida",displayValue:"24000",unit:"rpm",source:"CAPTURA_F4INTEGRATE",approvedForMachining:false},
    {id:"drill-rpm",description:"Rotação do mandril exibida",displayValue:"6000",unit:"rpm",source:"CAPTURA_F4INTEGRATE",approvedForMachining:false},
    {id:"tool-clearance",description:"Distância de segurança mostrada para fresa/serra",displayValue:"10",unit:"mm",source:"CAPTURA_F4INTEGRATE",approvedForMachining:false},
  ] satisfies Format4ObservedSetting[],
  unresolved: [
    "Correspondência entre cada posição V101–V112 e diâmetro/alcance efetivo da broca",
    "Ferramenta real associada ao código T1004 e aos comandos G241",
    "Orientação física AD1 e offsets no F4Integrate",
    "Equivalência de avanços, rotações e alturas de segurança ao perfil da máquina instalada",
    "Semântica operacional dos parâmetros W13/W16 e de G90G81",
    "Aceite e simulação do pacote F4G + XLSX no F4Integrate",
  ],
} as const;
