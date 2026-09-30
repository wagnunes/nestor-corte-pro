/** Tipos do módulo "Exportar para CNC" (.TAP). Tudo em mm, coordenadas da chapa, Z zero = mesa. */

export interface CncTool {
  number: number;
  description: string;
  diameter: number;
  spindle: number;
  /** avanço de corte (mm/min) */
  feed: number;
  /** avanço de mergulho (mm/min) */
  plungeFeed: number;
  /** profundidade máxima por passada (mm); 0 = passada única */
  passDepth: number;
}

export type CncOpKind =
  | "DRILL"
  | "BORE"
  | "SLOT"
  | "CHANNEL"
  | "POCKET"
  | "MARK"
  | "INNER_CUT"
  | "OUTER_CUT";

export const CNC_OP_KINDS: CncOpKind[] = ["DRILL", "BORE", "SLOT", "CHANNEL", "POCKET", "MARK", "INNER_CUT", "OUTER_CUT"];

export const CNC_OP_LABELS: Record<CncOpKind, string> = {
  DRILL: "Furo (broca)",
  BORE: "Furo interpolado",
  SLOT: "Rasgo",
  CHANNEL: "Canal",
  POCKET: "Pocket / rebaixo",
  MARK: "Marcação",
  INNER_CUT: "Recorte interno",
  OUTER_CUT: "Corte externo",
};

export interface CncSettings {
  machineName: string;
  postProcessor: "RAIZEN SOLID TAF";
  unit: "mm";
  /** altura de segurança absoluta (Z zero = mesa) */
  safeZ: number;
  /** altura de retração antes da troca de ferramenta */
  toolChangeZ: number;
  /** sobrecorte abaixo da chapa no corte total */
  throughOvercut: number;
  /** compensação (mm) para dentro no recorte interno; padrão 3 mm */
  innerCutOffset: number;
  /** Rampa suave (Vectric "Suave") na entrada dos contornos fechados */
  rampEnabled?: boolean;
  /** ferramenta que usa rampa (padrão T3) */
  rampTool?: number;
  /** distância da rampa ao longo do percurso (mm) */
  rampDistance?: number;

  /** Peças com área abaixo deste limite (m²) são cortadas em duas passagens (película). */
  smallPieceArea?: number;
  /** Espessura da película deixada na 1ª passagem (mm acima da mesa). */
  onionSkin?: number;
  smallPieceTwoPass?: boolean;

  tools: CncTool[];
  toolFor: Record<CncOpKind, number | null>;
  /** Ferramenta por camada da chapa (ex.: "02_FUROS_D15_P13" → 606). Tem prioridade sobre toolFor. */
  toolByLayer: Record<string, number | null>;
  /** Furo Ø35: "BORE" = interpolado com fresa; "DRILL" = broca caneco Ø35. */
  hole35Mode: "BORE" | "DRILL";
  author: string;
}

export const DEFAULT_CNC_SETTINGS: CncSettings = {
  machineName: "RAIZEN MACHINE",
  postProcessor: "RAIZEN SOLID TAF",
  unit: "mm",
  safeZ: 20.08,
  toolChangeZ: 35.32,
  throughOvercut: 0.2,
  innerCutOffset: 3,
  rampEnabled: true,
  rampTool: 3,
  rampDistance: 40,
  smallPieceArea: 0.1,
  onionSkin: 1,
  smallPieceTwoPass: true,

  author: "Wagner Nunes",
  // Ferramentas importadas do banco FERRAMENTAS.vtdb (grupo RYZEN — Vectric).
  // O arquivo não armazena avanços/rotação; esses valores são padrões editáveis.
  tools: [
    { number: 1, description: "BROCA 5MM 202", diameter: 5, spindle: 16000, feed: 600, plungeFeed: 600, passDepth: 0 },
    { number: 2, description: "FRESA 6MM (rasgos)", diameter: 6, spindle: 16000, feed: 3000, plungeFeed: 500, passDepth: 0 },
    { number: 8, description: "FRESA 6MM (pockets)", diameter: 6, spindle: 18000, feed: 5000, plungeFeed: 500, passDepth: 0 },
    { number: 3, description: "FRESA T3 6MM (corte)", diameter: 6, spindle: 21000, feed: 7500, plungeFeed: 500, passDepth: 0 },
    { number: 101, description: "BROCA 3MM 101", diameter: 3, spindle: 16000, feed: 600, plungeFeed: 600, passDepth: 0 },
    { number: 4, description: "BROCA NP 8MM", diameter: 8, spindle: 16000, feed: 600, plungeFeed: 600, passDepth: 0 },
    { number: 606, description: "BROCA 15MM 606", diameter: 15, spindle: 12000, feed: 500, plungeFeed: 500, passDepth: 0 },
    { number: 35, description: "BROCA CANECO 35MM", diameter: 35, spindle: 6000, feed: 400, plungeFeed: 400, passDepth: 0 },
    { number: 5, description: "FRESA 8MM", diameter: 8, spindle: 16000, feed: 4000, plungeFeed: 500, passDepth: 0 },
    { number: 6, description: "FRESA CURVA MDF 59,3MM", diameter: 59.3, spindle: 12000, feed: 3000, plungeFeed: 400, passDepth: 0 },
    { number: 7, description: "FRESA CAVA 45MM", diameter: 45, spindle: 12000, feed: 3000, plungeFeed: 400, passDepth: 0 },
    { number: 9, description: "FRESA 50MM LIMPEZA", diameter: 50, spindle: 12000, feed: 4000, plungeFeed: 400, passDepth: 0 },
    { number: 10, description: "V-BIT CORTE 45 (32MM 90°)", diameter: 32, spindle: 18000, feed: 3000, plungeFeed: 400, passDepth: 0 },
  ],
  toolFor: {
    DRILL: 1,
    BORE: 8,
    SLOT: 2,
    CHANNEL: 2,
    POCKET: 8,
    MARK: 8,
    INNER_CUT: 3,
    OUTER_CUT: 3,
  },
  toolByLayer: {},
  hole35Mode: "BORE",
};

export interface Pt {
  x: number;
  y: number;
}

export type Seg =
  | { kind: "line"; x: number; y: number }
  | { kind: "arc"; x: number; y: number; cx: number; cy: number; cw: boolean };

export interface CncPath {
  start: Pt;
  segs: Seg[];
  closed: boolean;
}

export interface CncOperation {
  id: string;
  /** Identifica a cópia da peça nesta chapa. */
  instanceId?: string;
  kind: CncOpKind;
  layer: string;
  pieceCode: string;
  operationId: string | null;
  tool: number | null;
  /** profundidade positiva a partir do topo */
  depth: number | null;
  /** Z final de usinagem (absoluto) */
  zCut: number;
  diameter: number | null;
  point?: Pt;
  paths: CncPath[];
  /** Contorno nominal antes da compensação, usado para auditoria visual do recorte interno. */
  nominalPaths?: CncPath[];
  /** Peça pequena (corte externo em duas passagens). */
  small?: boolean;
  /** Níveis Z explícitos de usinagem (sobrepõem passDepth). */
  levels?: number[];
}

export type CncMove =
  | { g: "G00" | "G1"; x: number; y: number; z: number | null; f?: number | undefined; tool: number; kind?: CncOpKind | undefined; operationId?: string | undefined; pass?: number | undefined }
  | { g: "G2" | "G3"; x: number; y: number; i: number; j: number; f?: number | undefined; tool: number; fromX: number; fromY: number; kind?: CncOpKind | undefined; operationId?: string | undefined; pass?: number | undefined };

export interface CncIssue {
  level: "ERROR" | "WARNING";
  message: string;
  pieceCode?: string;
  operationId?: string | null;
}
