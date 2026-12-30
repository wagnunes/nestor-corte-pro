/** Tipos do módulo "Exportar para CNC" (.TAP). Tudo em mm, coordenadas da chapa, Z zero = mesa. */
import type { SheetOrigin } from "../coordinates";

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
  /** Ângulo incluído de uma fresa V-bit explicitamente cadastrada. */
  vBitAngle?: number;
}

export type CncOpKind =
  | "DRILL"
  | "BORE"
  | "SLOT"
  | "CHANNEL"
  | "POCKET"
  | "MARK"
  | "BEVEL"
  | "INNER_CUT"
  | "OUTER_CUT";

export const CNC_OP_KINDS = ["DRILL", "BORE", "SLOT", "CHANNEL", "POCKET", "MARK", "INNER_CUT", "OUTER_CUT"] as const;

export const CNC_OP_LABELS: Record<CncOpKind, string> = {
  DRILL: "Furo (broca)",
  BORE: "Furo interpolado",
  SLOT: "Rasgo",
  CHANNEL: "Canal",
  POCKET: "Pocket / rebaixo",
  MARK: "Marcação",
  BEVEL: "Chanfro 45° (V-bit)",
  INNER_CUT: "Recorte interno",
  OUTER_CUT: "Corte externo",
};

export interface CustomPost {
  id: string;
  name: string;
  extension: string;
  /** Texto original do .pp importado, salvo no projeto. */
  source: string;
  /** Coordenadas negativas a partir do zero (sem espelhar eixos); ausente = padrão pelo nome (TURBO_DUO). */
  negativeCoords?: boolean;
}

export interface CncSettings {
  machineName: string;
  /** Nome do pós ativo ("RAIZEN SOLID TAF" ou o POST_NAME do .pp importado). */
  postProcessor: string;
  /** Pós-processadores .pp importados (Vectric/Aspire), salvos no projeto. */
  customPosts?: CustomPost[];
  /** Pós ativo; ausente/null = Raizen embutido. */
  activePostId?: string | null;
  /** Exclusivo do pós Turbo Duo DNA Aspire / NK280B: executa furos próximos
   * SEQUENCIALMENTE com troca convencional M6; nenhuma broca simultânea.
   * Ausente/desligado = ordem de fábrica; habilitação depende de simulação.
   */
  turboDuoSequentialDrilling?: { enabled: boolean; radiusMm: number };
  /** Derivado do pós ativo na geração (não salvar): coordenadas negativas a partir do zero. */
  negativeCoords?: boolean;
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
  /** ferramenta que usa rampa (padrão T3) — legado; usar rampTools */
  rampTool?: number;
  /** ferramentas que usam rampa (várias); ausente = [rampTool ?? 3] */
  rampTools?: number[];
  /** distância da rampa ao longo do percurso (mm) */
  rampDistance?: number;

  /** Peças com área abaixo deste limite (m²) são cortadas em duas passagens (película). */
  smallPieceArea?: number;
  /** Espessura da película deixada na 1ª passagem (mm acima da mesa). */
  onionSkin?: number;
  smallPieceTwoPass?: boolean;

  tools: CncTool[];
  toolFor: Record<Exclude<CncOpKind, "BEVEL">, number | null>;
  /** Ferramenta por camada da chapa (ex.: "02_FUROS_D15_P13" → 606). Tem prioridade sobre toolFor. */
  toolByLayer: Record<string, number | null>;
  /** Furo Ø35: "BORE" = interpolado com fresa; "DRILL" = broca caneco Ø35. */
  hole35Mode: "BORE" | "DRILL";
  /** Esvaziamento de POCKET: "OFFSET" = anéis concêntricos (padrão); "RASTER" = zigue-zague. */
  pocketStrategy?: "OFFSET" | "RASTER";
  /** Direção do corte no pocket offset: true = subir (climb, padrão); false = convencional. */
  pocketClimb?: boolean;
  /** Ferramenta escolhida para o furo Ø35 (broca Ø35 ou fresa < Ø35, conforme o modo); null = automática. */
  hole35Tool?: number | null;
  /** Fresa de corte (externo/recorte interno) para chapas com espessura ≥ thickCutMinThickness; null = padrão normal. */
  thickCutTool?: number | null;
  /** Espessura mínima (mm) para usar thickCutTool; ausente = 25. */
  thickCutMinThickness?: number;
  /** Ponto zero da chapa no .TAP e nas leituras de tela; ausente = inferior esquerdo. */
  sheetOrigin?: SheetOrigin;
  /** Corte por linha única entre peças grandes retangulares (padrão desligado). */
  commonLineEnabled?: boolean;
  /** Área mínima (mm²) de cada peça para compartilhar aresta; ausente = 350.000. */
  commonLineMinArea?: number;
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
  // Sem lista padrão embutida: o operador importa um .vtdb ou cadastra manualmente.
  tools: [],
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
  channelCenterEntry?: boolean;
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
  /** Divisória compartilhada (linha única): usinada antes dos contornos externos. */
  commonLine?: boolean;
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
  pieceId?: string;
  manufacturingBlocker?: import("../manufacturing-gate").ManufacturingBlocker;
}
