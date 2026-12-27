/**
 * Modelo interno padronizado do CNC NEST PRO.
 * Todas as dimensões em milímetros, precisão interna total (sem arredondamento).
 * Sistema cartesiano das chapas: origem inferior-esquerda, X+ à direita,
 * Y+ para cima e Z+ acima da mesa.
 */

export const NOT_INFORMED = "NÃO INFORMADO";

export type OperationType =
  | "CUT"
  | "HOLE"
  | "THROUGH_HOLE"
  | "BLIND_HOLE"
  | "SLOT"
  | "CHANNEL"
  | "POCKET"
  | "RECESS"
  | "INNER_CUT"
  | "OUTER_CUT"
  | "MARK"
  | "REFERENCE"
  | "DRILLING"
  | "HINGE"
  | "MINIFIX"
  | "DOWEL"
  | "CUSTOM";

export const OPERATION_TYPES: OperationType[] = [
  "CUT",
  "HOLE",
  "THROUGH_HOLE",
  "BLIND_HOLE",
  "SLOT",
  "CHANNEL",
  "POCKET",
  "RECESS",
  "INNER_CUT",
  "OUTER_CUT",
  "MARK",
  "REFERENCE",
  "DRILLING",
  "HINGE",
  "MINIFIX",
  "DOWEL",
  "CUSTOM",
];

export type GrainDirection = "horizontal" | "vertical" | "none" | "unknown";
export type Face = "TOP" | "BOTTOM" | "unknown";
export type Rotation = 0 | 90 | 180 | 270;

export interface EdgeBanding {
  top: boolean;
  bottom: boolean;
  left: boolean;
  right: boolean;
}

export interface CNCOperation {
  id: string;
  pieceId: string;
  type: OperationType;
  /** canto inferior esquerdo / centro (para furos), em coordenadas locais da peça */
  x: number | null;
  y: number | null;
  width: number | null;
  height: number | null;
  diameter: number | null;
  depth: number | null;
  angle: number | null;
  face: Face;
  tool: string | null;
  metadata: Record<string, string | number | boolean | null>;
}

export interface PieceOrigin {
  /** arquivo de origem */
  file: string;
  /** linha do CSV (1-based) ou índice do JSON */
  line: number | null;
  jsonPath: string | null;
}

/** Auditoria de decisões explícitas sobre usinagens F4G não interpretadas.
 * Mantida na peça mesmo se a operação descartada deixar de existir.
 */
export interface F4gManualResolutionHistory {
  at: string;
  action: "DISCARDED" | "CONVERTED";
  operationId: string;
  originalType: "CUSTOM";
  originalCommandType: string;
  originalCommand: string;
  sourceFile: string;
  sourceLine: number | null;
  convertedType?: "HOLE" | "CHANNEL";
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  diameter?: number;
  depth?: number;
}

export interface Piece {
  id: string;
  code: string;
  name: string;
  material: string;
  thickness: number | null;
  /** width = eixo X local (comprimento no plano da chapa) */
  width: number | null;
  /** height = eixo Y local */
  height: number | null;
  quantity: number;
  grainDirection: GrainDirection;
  /** Grupo de continuidade visual do veio; ordem transversal à direção do veio.
   * Apenas peças retangulares, quantidade 1, mesmo material e espessura.
   * Persistido com o projeto; não altera o arquivo CNC diretamente.
   */
  grainGroup?: { id: string; order: number };
  rotationLocked: boolean;
  edgeBanding: EdgeBanding;
  /**
   * Nome/cor da fita de cada aresta (ex.: "FITA BRANCO TX 22x0,45").
   * Permite fitas DIFERENTES na mesma peça. null = fita sem identificação.
   */
  edgeTapes?: { top: string | null; bottom: string | null; left: string | null; right: string | null } | null;
  /**
   * Módulo da peça conforme o arquivo importado (ex.: SMART/Gabster:
   * number = part.Module ou LabelData.smart_03.Value; description = smart_03.Description).
   * null = arquivo não informou módulo.
   */
  module?: { number: string | null; description: string | null } | null;
  /** Projeto individual declarado na planilha Felder, exclusivo das etiquetas F4G. */
  felderLabelProject?: string | null;
  /** Código Angle e etiquetas XLSX originais para exportar sem perder a configuração Felder. */
  felderSheetAngle?: number | null;
  felderSheetLabels?: Record<string, string | null>;
  face: Face;
  operations: CNCOperation[];
  /** Furos horizontais para conferência, nas coordenadas originais de cada borda SMART. */
  rhexEdgeHoles?: import("./rhex-machining-face").RhexEdgeHole[];
  /** Histórico persistente de decisões manuais sobre operações F4G CUSTOM. */
  f4gManualResolutionHistory?: F4gManualResolutionHistory[];
  /**
   * Contorno real da peça (usinagem de contorno), em coordenadas locais mm,
   * origem inferior-esquerda. null/ausente = peça retangular simples.
   */
  contour?: { x: number; y: number }[] | null;
  origin: PieceOrigin;
}

export interface SheetSpec {
  width: number;
  height: number;
  margin: number;
  gap: number;
  /** GAP para chapas com espessura ≥ thickGapMinThickness; ausente = 9 mm. */
  thickGap?: number;
  /** Espessura mínima (mm) para usar thickGap; ausente = 25. */
  thickGapMinThickness?: number;
  /** Área mínima (mm²) para guardar sobra; ausente = 250000. */
  offcutMinArea?: number;
  /** Menor lado (mm) para fixar e reaproveitar a sobra; ausente = 100. */
  offcutMinSide?: number;
  material: string;
  thickness: number | null;
}

export interface ProjectSettings {
  /** Precisão dimensional na planilha Felder: default exato; inteiro somente por opção explícita. */
  felderXlsxDimensionMode?: "EXACT_MM"|"LEGACY_INTEGER";
  sheet: SheetSpec;
  unit: "mm";
  origin: "bottom-left";
  scale: "1:1";
  precision: number;
  allowRotation: boolean;
  grainMandatory: boolean;
  dogbone: "OFF" | "AUTO" | "MANUAL";
  defaultToolDiameter: number;
  /** Regra do Z do corte total (01_CORTE): espessura real da peça ou profundidade do operador. */
  cutDepthMode?: "PIECE_THICKNESS" | "OPERATOR";
  /** Profundidade de corte total definida pelo operador (mm, positiva). */
  operatorCutDepth?: number | null;
  /** Configuração da exportação CNC (.TAP / pós Raizen). Ausente = padrões. */
  cnc?: import("./cnc/types").CncSettings;
  /** Marcação com caneta na CNC. Ausente = padrões. */
  penMarking?: Partial<import("../penMarking").PenMarkingSettings>;
  /** Qualidade do nesting: rápido (20 combinações) ou avançado (com busca local). Ausente = avançado. */
  nestingQuality?: "fast" | "advanced";
  /** Controle das sobras geradas para CNC e estoque, incluindo seleção por chapa.
   * Ausente = todos (comportamento legado). Independente de usar sobras do estoque.
   * "material" com nome vazio não gera nenhuma sobra, sem selecionar material arbitrário.
   */
  offcutGeneration?: { mode: "all" | "material" | "none" | "sheets"; material?: string; excludedSheetKeys?: string[] };
  /** Materiais (nome, sem distinção de maiúsculas) em que peças do mesmo tamanho são agrupadas no nesting. Ausente/vazio = desligado. */
  groupSameSizeMaterials?: string[];
  /** Trechos de nomes de materiais que sempre têm veio na importação. Ausente = ["Savana"]. */
  grainMaterials?: string[];
  /** Famílias adicionais que entram sem veio pelo importador RHEX. */
  rhexNoGrainMaterials?: string[];
  /** Controle de veio salvo por material e espessura no projeto. */
  materialGrainRules?: Record<string, { enabled: boolean; axis: "COMP" | "PROF" }>;
  /** Preferências independentes do otimizador guilhotinado de seccionadoras. */
  seccionadora?: Partial<import("./seccionadora").SawSettings>;
  /** Calibração visual 3D das texturas por material (chave normalizada). Só aparência. */
  textureCalibrations?: Record<string, import("./scene-appearance").SceneMaterialCalibration>;
}

export interface Tool {
  id: string;
  name: string;
  diameter: number;
  type: "FRESA" | "BROCA" | "V-BIT" | "SERRA";
  length: number;
  radius: number;
  application: string;
}

export interface Project {
  /** Snapshot documental F4Toolbox/Outfit: não autoriza execução CNC. */
  felderToolchain?: import("./format4-toolchain").Format4ToolchainSnapshot;
  id: string;
  /** Identifica o projeto da peça na etiqueta de uma reposição. */
  replacementOf?: { name: string; projectId: string | null };
  /** Desenho arquitetônico da aba Construção de Ambientes. */
  environmentConstruction?: import("./parametric-walls").EnvironmentConstruction;
  name: string;
  client: string;
  projectRef: string;
  responsible: string;
  date: string;
  notes: string;
  settings: ProjectSettings;
  version: number;
}

export type Severity = "CRITICAL" | "ERROR" | "WARNING" | "INFO";
export type ValidationStatus = "VALID" | "WARNING" | "ERROR" | "CRITICAL";

export interface Issue {
  id: string;
  severity: Severity;
  code: string;
  message: string;
  pieceId?: string;
  pieceCode?: string;
  operationId?: string;
  sheetIndex?: number;
}

export interface PlacedPiece {
  instanceId: string;
  pieceId: string;
  code: string;
  /** posição do canto inferior esquerdo na chapa */
  x: number;
  y: number;
  rotation: Rotation;
  /** dimensões efetivas depois da rotação */
  width: number;
  height: number;
  copyIndex: number;
}

export interface NestedSheet {
  index: number;
  /** sequência desta chapa dentro da mesma nomenclatura importada e espessura */
  materialIndex?: number;
  /** largura física no eixo X positivo, em mm */
  width: number;
  /** altura física no eixo Y positivo, em mm */
  height: number;
  /** espessura das peças desta chapa (peças de espessuras diferentes nunca dividem chapa) */
  thickness: number | null;
  /** material das peças desta chapa */
  material: string | null;
  items: PlacedPiece[];
  usedArea: number;
  usableArea: number;
  utilization: number;
  /** Presente quando a chapa é uma sobra do estoque (id da sobra). */
  offcutId?: string;
}

export interface NestingResult {
  sheets: NestedSheet[];
  unplaced: { pieceId: string; code: string; reason: string }[];
  totalPieces: number;
  averageUtilization: number;
  createdAt: string;
}

export interface AuditReport {
  piecesReceived: number;
  piecesProcessed: number;
  operationsReceived: number;
  operationsProcessed: number;
  lossPieces: number;
  lossOperations: number;
  critical: boolean;
  notes: string[];
}

export interface ProjectVersion {
  version: number;
  createdAt: string;
  author: string;
  changes: string;
  pieceCount: number;
  sheetCount: number;
  utilization: number;
}
