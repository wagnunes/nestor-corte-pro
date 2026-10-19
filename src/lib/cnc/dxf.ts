/**
 * dxfService — geração de DXF R12 ASCII (entidades LWPOLYLINE/POLYLINE, CIRCLE,
 * ARC, LINE, TEXT) em escala 1:1, unidade mm, compatível com Vectric Aspire.
 * Não gera toolpath: apenas geometria nominal em layers separadas.
 */
import { createSlot, decodePoints, type Geometry } from "./geometry";
import type { CNCOperation, NestedSheet, Piece, PlacedPiece, ProjectSettings, Rotation } from "./types";
import { detectOffcuts } from "./offcuts";

export const DXF_LAYERS = [
  "00_CHAPA",
  "01_CORTE",
  "02_FUROS",
  "03_RASGOS",
  "04_CANAIS",
  "05_RECORTES",
  "06_MARCACOES",
  "09_VEIO",
  "10_POCKETS",
  "12_FACE_BOTTOM",
  "13_SOBRA",
] as const;

export type DxfLayer = (typeof DXF_LAYERS)[number];

/** Camada de corte das sobras detectadas no nesting. */
export const OFFCUT_LAYER = "13_SOBRA" as const;

export type DxfEntityType = "LINE" | "POLYLINE" | "CIRCLE" | "ARC" | "TEXT";

export interface DxfDepthLayerPreview {
  layer: string;
  entityCount: number;
  entityTypes: Partial<Record<DxfEntityType, number>>;
  zValues: number[];
}

export interface DxfMissingDepthOperation {
  operationId: string;
  pieceId: string;
  pieceCode: string;
  operationType: CNCOperation["type"];
  layer: string;
  affectedCopies: number;
}

export interface DxfDepthPreview {
  layers: DxfDepthLayerPreview[];
  missingDepthOperations: DxfMissingDepthOperation[];
  totalEntities: number;
}

const LAYER_COLORS: Record<DxfLayer, number> = {
  "00_CHAPA": 8,
  "01_CORTE": 7,
  "02_FUROS": 1,
  "03_RASGOS": 3,
  "04_CANAIS": 4,
  "05_RECORTES": 5,
  "06_MARCACOES": 6,
  "09_VEIO": 30,
  "10_POCKETS": 40,
  "12_FACE_BOTTOM": 171,
  "13_SOBRA": 2,
};

export function layerForOperation(type: CNCOperation["type"]): DxfLayer {
  switch (type) {
    case "CUT":
    case "OUTER_CUT":
      return "01_CORTE";
    case "HOLE":
    case "THROUGH_HOLE":
    case "BLIND_HOLE":
    case "DRILLING":
    case "MINIFIX":
    case "DOWEL":
    case "HINGE":
      return "02_FUROS";
    case "SLOT":
      return "03_RASGOS";
    case "CHANNEL":
      return "04_CANAIS";
    case "INNER_CUT":
    case "RECESS":
      return "05_RECORTES";
    case "MARK":
    case "REFERENCE":
      return "06_MARCACOES";
    case "POCKET":
      return "10_POCKETS";
    default:
      return "01_CORTE";
  }
}

/**
 * Construtor de DXF R12 (AC1009) estritamente conforme:
 * - POLYLINE/VERTEX/SEQEND (LWPOLYLINE só existe a partir do R14 e é recusada
 *   por importadores R12 estritos como o do Vectric Aspire).
 * - Nenhum marcador de subclasse (código 100), inexistente no R12.
 * - Tabelas LTYPE, LAYER e STYLE declaradas antes das entidades.
 * - $EXTMIN/$EXTMAX calculados a partir da geometria real.
 */
class DxfBuilder {
  constructor(readonly holeMap: HoleLayerMap = new Map()) {}

  private entities: string[] = [];
  private entityRecords: { type: DxfEntityType; layer: string; z: number }[] = [];
  private minX = Infinity;
  private minY = Infinity;
  private maxX = -Infinity;
  private maxY = -Infinity;

  private push(...lines: (string | number)[]) {
    for (const l of lines) this.entities.push(String(l));
  }

  private track(x: number, y: number) {
    if (x < this.minX) this.minX = x;
    if (y < this.minY) this.minY = y;
    if (x > this.maxX) this.maxX = x;
    if (y > this.maxY) this.maxY = y;
  }

  line(layer: string, x1: number, y1: number, x2: number, y2: number, z = 0) {
    if (Math.hypot(x2 - x1, y2 - y1) < 1e-6) return; // sem segmentos de tamanho zero
    this.entityRecords.push({ type: "LINE", layer, z });
    this.track(x1, y1);
    this.track(x2, y2);
    this.push(
      "0", "LINE", "8", layer, "62", "256", "6", "CONTINUOUS",
      "10", n(x1), "20", n(y1), "30", n(z),
      "11", n(x2), "21", n(y2), "31", n(z),
    );
  }

  polyline(layer: string, points: { x: number; y: number }[], closed: boolean, z = 0) {
    const pts = dedupe(points, closed);
    if (pts.length < 2) return;
    this.entityRecords.push({ type: "POLYLINE", layer, z });
    this.push(
      "0", "POLYLINE", "8", layer, "62", "256", "6", "CONTINUOUS",
      "66", "1", // vértices seguem
      "10", "0.0", "20", "0.0", "30", n(z),
      "70", closed ? "1" : "0",
    );
    for (const p of pts) {
      this.track(p.x, p.y);
      this.push("0", "VERTEX", "8", layer, "10", n(p.x), "20", n(p.y), "30", n(z), "70", "0");
    }
    this.push("0", "SEQEND", "8", layer);
  }

  circle(layer: string, cx: number, cy: number, r: number, z = 0) {
    if (r <= 1e-6) return;
    this.entityRecords.push({ type: "CIRCLE", layer, z });
    this.track(cx - r, cy - r);
    this.track(cx + r, cy + r);
    this.push(
      "0", "CIRCLE", "8", layer, "62", "256", "6", "CONTINUOUS",
      "10", n(cx), "20", n(cy), "30", n(z), "40", n(r),
    );
  }

  arc(layer: string, cx: number, cy: number, r: number, a1: number, a2: number, z = 0) {
    if (r <= 1e-6) return;
    const s = norm360(a1);
    const e = norm360(a2);
    // arco de 360° não é representável: emite círculo
    if (Math.abs(s - e) < 1e-9) {
      this.circle(layer, cx, cy, r, z);
      return;
    }
    this.entityRecords.push({ type: "ARC", layer, z });
    this.track(cx - r, cy - r);
    this.track(cx + r, cy + r);
    this.push(
      "0", "ARC", "8", layer, "62", "256", "6", "CONTINUOUS",
      "10", n(cx), "20", n(cy), "30", n(z), "40", n(r),
      "50", n(s), "51", n(e),
    );
  }

  text(layer: string, x: number, y: number, height: number, value: string) {
    const h = Math.max(1, height);
    this.entityRecords.push({ type: "TEXT", layer, z: 0 });
    this.track(x, y);
    this.track(x + value.length * h * 0.7, y + h);
    this.push(
      "0", "TEXT", "8", layer, "62", "256",
      "10", n(x), "20", n(y), "30", "0.0",
      "40", n(h), "1", sanitizeText(value),
      "50", "0.0", "41", "1.0", "51", "0.0", "7", "STANDARD",
      "71", "0", "72", "0",
      "11", n(x), "21", n(y), "31", "0.0",
    );
  }

  geometry(layer: string, g: Geometry) {
    if (g.kind === "polyline") this.polyline(layer, g.points, g.closed);
    else if (g.kind === "circle") this.circle(layer, g.center.x, g.center.y, g.radius);
    else this.arc(layer, g.center.x, g.center.y, g.radius, g.startAngle, g.endAngle);
  }

  extents(): { minX: number; minY: number; maxX: number; maxY: number } {
    if (!Number.isFinite(this.minX)) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
    return { minX: this.minX, minY: this.minY, maxX: this.maxX, maxY: this.maxY };
  }

  /** Todas as camadas: fixas + camadas dinâmicas (furos por diâmetro/profundidade). */
  allLayers(): string[] {
    const dynamic = Array.from(new Set(this.entityRecords.map((r) => r.layer)))
      .filter((l) => !(DXF_LAYERS as readonly string[]).includes(l))
      .sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true }));
    const out: string[] = [];
    for (const l of DXF_LAYERS) {
      out.push(l);
      if (l === "02_FUROS") out.push(...dynamic.filter((d) => /^\d+_FUROS/.test(d)));
    }
    out.push(...dynamic.filter((d) => !/^\d+_FUROS/.test(d)));
    return out;
  }

  depthPreview(): DxfDepthLayerPreview[] {
    return this.allLayers().flatMap((layer) => {
      const records = this.entityRecords.filter((record) => record.layer === layer);
      if (!records.length) return [];
      const entityTypes: Partial<Record<DxfEntityType, number>> = {};
      for (const record of records) entityTypes[record.type] = (entityTypes[record.type] ?? 0) + 1;
      return [{
        layer,
        entityCount: records.length,
        entityTypes,
        zValues: Array.from(new Set(records.map((record) => record.z))).sort((a, b) => a - b),
      }];
    });
  }

  build(): string {
    const ex = this.extents();
    const header = [
      "0", "SECTION", "2", "HEADER",
      "9", "$ACADVER", "1", "AC1009",
      "9", "$HANDLING", "70", "0",
      "9", "$INSBASE", "10", "0.0", "20", "0.0", "30", "0.0",
      "9", "$EXTMIN", "10", n(ex.minX), "20", n(ex.minY), "30", "0.0",
      "9", "$EXTMAX", "10", n(ex.maxX), "20", n(ex.maxY), "30", "0.0",
      "9", "$LIMMIN", "10", n(ex.minX), "20", n(ex.minY),
      "9", "$LIMMAX", "10", n(ex.maxX), "20", n(ex.maxY),
      "9", "$INSUNITS", "70", "4", // 4 = milímetros
      "9", "$MEASUREMENT", "70", "1", // 1 = métrico
      "9", "$LUNITS", "70", "2", // decimal
      "9", "$LUPREC", "70", "3", // 0,001 mm
      "9", "$AUNITS", "70", "0",
      "9", "$AUPREC", "70", "4",
      "9", "$FILLMODE", "70", "1",
      "9", "$THICKNESS", "40", "0.0",
      "9", "$TEXTSIZE", "40", "10.0",
      "9", "$CELTYPE", "6", "CONTINUOUS",
      "9", "$CECOLOR", "62", "256",
      "9", "$CLAYER", "8", "0",
      "0", "ENDSEC",
    ];

    const tables: string[] = ["0", "SECTION", "2", "TABLES"];
    // LTYPE — CONTINUOUS deve existir antes de ser referenciado pelas layers
    tables.push(
      "0", "TABLE", "2", "LTYPE", "70", "1",
      "0", "LTYPE", "2", "CONTINUOUS", "70", "0", "3", "Solid line", "72", "65", "73", "0", "40", "0.0",
      "0", "ENDTAB",
    );
    // LAYER — inclui a layer "0" obrigatória
    const layers = this.allLayers();
    tables.push("0", "TABLE", "2", "LAYER", "70", String(layers.length + 1));
    tables.push("0", "LAYER", "2", "0", "70", "0", "62", "7", "6", "CONTINUOUS");
    for (const l of layers)
      tables.push("0", "LAYER", "2", l, "70", "0", "62", String(LAYER_COLORS[baseLayerOf(l)]), "6", "CONTINUOUS");
    tables.push("0", "ENDTAB");
    // STYLE — STANDARD para as entidades TEXT
    tables.push(
      "0", "TABLE", "2", "STYLE", "70", "1",
      "0", "STYLE", "2", "STANDARD", "70", "0", "40", "0.0", "41", "1.0", "50", "0.0",
      "71", "0", "42", "2.5", "3", "txt", "4", "",
      "0", "ENDTAB",
    );
    tables.push("0", "ENDSEC");

    // BLOCKS vazia: exigida por importadores estritos
    const blocks = ["0", "SECTION", "2", "BLOCKS", "0", "ENDSEC"];
    const body = ["0", "SECTION", "2", "ENTITIES", ...this.entities, "0", "ENDSEC", "0", "EOF"];
    return [...header, ...tables, ...blocks, ...body].join("\r\n") + "\r\n";
  }
}

function n(v: number): string {
  // precisão de coordenadas: 0,001 mm no arquivo, sem arredondar cálculos internos
  const r = Math.round((Number.isFinite(v) ? v : 0) * 1000) / 1000;
  return (r === 0 ? 0 : r).toFixed(3);
}

function norm360(a: number): number {
  const m = a % 360;
  return m < 0 ? m + 360 : m;
}

function sanitizeText(v: string): string {
  // R12 não aceita quebras de linha nem caracteres de controle em TEXT
  return v.replace(/[\r\n]+/g, " ").slice(0, 255);
}

function dedupe(points: { x: number; y: number }[], closed = false) {
  const out = points.filter(
    (p, i) => i === 0 || Math.hypot(p.x - points[i - 1]!.x, p.y - points[i - 1]!.y) > 1e-6,
  );
  // em polyline fechada o último ponto não deve repetir o primeiro (flag 70=1 já fecha)
  if (closed && out.length > 2) {
    const f = out[0]!;
    const l = out[out.length - 1]!;
    if (Math.hypot(f.x - l.x, f.y - l.y) < 1e-6) out.pop();
  }
  return out;
}


/**
 * Transforma coordenada local da peça para a chapa, considerando rotação.
 * Entrada e saída usam origem inferior-esquerda, X+ à direita e Y+ para cima.
 */
export function toSheet(
  placed: PlacedPiece,
  piece: Piece,
  lx: number,
  ly: number,
): { x: number; y: number } {
  const pw = piece.width ?? 0;
  const ph = piece.height ?? 0;
  const rot: Rotation = placed.rotation;
  switch (rot) {
    case 90:
      return { x: placed.x + (ph - ly), y: placed.y + lx };
    case 180:
      return { x: placed.x + (pw - lx), y: placed.y + (ph - ly) };
    case 270:
      return { x: placed.x + ly, y: placed.y + (pw - lx) };
    default:
      return { x: placed.x + lx, y: placed.y + ly };
  }
}

/** Camadas de usinagem que recebem Z = -profundidade (corte total usa a espessura). */
const MACHINING_LAYERS: ReadonlySet<DxfLayer> = new Set<DxfLayer>([
  "01_CORTE",
  "02_FUROS",
  "03_RASGOS",
  "04_CANAIS",
  "05_RECORTES",
  "10_POCKETS",
  "12_FACE_BOTTOM",
]);

export function layerUsesMachiningDepth(layer: string): boolean {
  return MACHINING_LAYERS.has(baseLayerOf(layer));
}

/** Camada base (fixa) de um nome de camada, ex. "03_FUROS_D8_P12" → "02_FUROS". */
export function baseLayerOf(layer: string): DxfLayer {
  if (/^\d+_FUROS/.test(layer)) return "02_FUROS";
  return (DXF_LAYERS as readonly string[]).includes(layer) ? (layer as DxfLayer) : "01_CORTE";
}

/** Número em formato seguro para nome de camada R12 (só A-Z, 0-9, _ e -): 8.5 → "8-5". */
function layerNum(v: number): string {
  return String(Math.round(v * 100) / 100).replace(".", "-");
}

/**
 * Mapa de numeração sequencial das camadas de furo: chave "D{d}_P{p}" →
 * número da camada (02, 03, 04...). Construído por conjunto de peças para
 * que a numeração seja estável em toda a chapa/plano.
 */
export type HoleLayerMap = ReadonlyMap<string, number>;

/** Chave do par diâmetro/profundidade usada no mapa de camadas de furo. */
function holeKey(op: CNCOperation): string {
  const d = op.diameter !== null && op.diameter > 0 ? layerNum(op.diameter) : "SEM";
  const p = op.depth !== null && op.depth > 0 ? layerNum(op.depth) : "SEM";
  return `D${d}_P${p}`;
}

/**
 * Numera as camadas de furo em sequência a partir de 02, ordenadas por
 * diâmetro e depois profundidade (valores ausentes — "SEM" — por último).
 */
/** Ø >35 só vira recorte passante se a PROFUNDIDADE atravessar a espessura.
 * Um furo cego grande precisa manter o fundo de material e não pode
 * desaparecer do volume 3D nem receber corte atravessando a mesa.
 * Sem espessura conhecida, não inventar uma passagem (falha segura).
 */
export const LARGE_HOLE_MIN_DIAMETER = 35;
export function isLargeHoleCut(op: CNCOperation, pieceThickness?: number | null): boolean {
  if (layerForOperation(op.type) !== "02_FUROS" || op.diameter === null ||
      op.diameter <= LARGE_HOLE_MIN_DIAMETER + 0.05) return false;
  if (op.type === "BLIND_HOLE") return false;
  if (pieceThickness === null || pieceThickness === undefined || !(pieceThickness > 0) ||
      op.depth === null || !Number.isFinite(op.depth)) return false;
  return op.depth >= pieceThickness - 0.01;
}

export function buildHoleLayerMap(pieces: Piece[]): HoleLayerMap {
  const keys = new Set<string>();
  for (const piece of pieces)
    for (const op of piece.operations)
      if (layerForOperation(op.type) === "02_FUROS" &&
          (op.diameter === null || op.diameter <= LARGE_HOLE_MIN_DIAMETER + 0.05)) keys.add(holeKey(op));
  const sorted = Array.from(keys).sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true }));
  const map = new Map<string, number>();
  sorted.forEach((key, i) => map.set(key, i + 2));
  return map;
}

/**
 * Camada efetiva da operação. Furos ficam em camada própria por diâmetro e
 * profundidade, numeradas em sequência a partir de 02 conforme o mapa da
 * chapa: "02_FUROS_D15_P13", "03_FUROS_D35_P13", etc. Sem mapa (uso isolado),
 * o primeiro par usa 02. Valores ausentes aparecem como "SEM".
 */
export function layerNameForOperation(op: CNCOperation, holeMap?: HoleLayerMap, pieceThickness?: number | null): string {
  const base = layerForOperation(op.type);
  if (base !== "02_FUROS") return base;
  if (op.diameter !== null && op.diameter > LARGE_HOLE_MIN_DIAMETER + 0.05)
    return isLargeHoleCut(op, pieceThickness) ? "05_RECORTES" : "10_POCKETS";
  const key = holeKey(op);
  const seq = holeMap?.get(key) ?? 2;
  return `${String(seq).padStart(2, "0")}_FUROS_${key}`;
}

/** Z da entidade: negativo da profundidade para usinagem (corte usa a espessura), 0 para referências. */
function machiningZ(layer: string, op: CNCOperation): number {
  if (!layerUsesMachiningDepth(layer)) return 0;
  const d = op.depth;
  return d !== null && d > 0 ? -d : 0;
}

function emitOperation(b: DxfBuilder, op: CNCOperation, placed: PlacedPiece, piece: Piece) {
  const layer = layerNameForOperation(op, b.holeMap, piece.thickness);
  const map = (x: number, y: number) => toSheet(placed, piece, x, y);
  const faceLayer: DxfLayer | null = op.face === "BOTTOM" ? "12_FACE_BOTTOM" : null;
  const z = machiningZ(layer, op);
  const faceZ = faceLayer ? machiningZ(faceLayer, op) : 0;

  // Usinagem de contorno da própria peça: já emitida como perfil de corte da chapa.
  if (op.type === "OUTER_CUT" && op.metadata?.["contour"] === true) return;

  // Recorte com polígono explícito (metadata.points)
  const poly = decodePoints(op.metadata?.["points"]);
  if (poly.length >= 3) {
    b.polyline(layer, poly.map((p) => map(p.x, p.y)), true, z);
    if (faceLayer) b.polyline(faceLayer, poly.map((p) => map(p.x, p.y)), true, faceZ);
    return;
  }


  if (op.diameter !== null && op.x !== null && op.y !== null) {
    const c = map(op.x, op.y);
    b.circle(layer, c.x, c.y, op.diameter / 2, z);
    if (faceLayer) b.circle(faceLayer, c.x, c.y, op.diameter / 2, faceZ);
    return;
  }
  if (op.x === null || op.y === null || op.width === null || op.height === null) return;

  if (op.type === "SLOT" || op.type === "CHANNEL") {
    for (const g of createSlot(op.x, op.y, op.width, op.height)) {
      if (g.kind === "polyline") b.polyline(layer, g.points.map((p) => map(p.x, p.y)), false, z);
      else {
        const c = map(g.center.x, g.center.y);
        const delta = placed.rotation;
        if (g.kind === "arc") b.arc(layer, c.x, c.y, g.radius, g.startAngle + delta, g.endAngle + delta, z);
        else b.circle(layer, c.x, c.y, g.radius, z);
      }
    }
    return;
  }
  if (op.type === "MARK" || op.type === "REFERENCE") {
    const a = map(op.x, op.y);
    const bb = map(op.x + op.width, op.y + op.height);
    b.line(layer, a.x, a.y, bb.x, bb.y, z);
    return;
  }
  const corners = [
    map(op.x, op.y),
    map(op.x + op.width, op.y),
    map(op.x + op.width, op.y + op.height),
    map(op.x, op.y + op.height),
  ];
  b.polyline(layer, corners, true, z);
  if (faceLayer) b.polyline(faceLayer, corners, true, faceZ);
}

/** Desenha uma chapa completa no builder, deslocada em (dx, dy). */
function fillSheet(
  b: DxfBuilder,
  sheet: NestedSheet,
  pieces: Piece[],
  settings: ProjectSettings,
  dx = 0,
  dy = 0,
) {
  const byId = new Map(pieces.map((p) => [p.id, p]));

  // Chapa
  b.polyline("00_CHAPA", [
    { x: dx, y: dy },
    { x: dx + sheet.width, y: dy },
    { x: dx + sheet.width, y: dy + sheet.height },
    { x: dx, y: dy + sheet.height },
  ], true);

  for (const raw of sheet.items) {
    const piece = byId.get(raw.pieceId);
    if (!piece) continue;
    const item: PlacedPiece = { ...raw, x: raw.x + dx, y: raw.y + dy };
    // contorno de corte: perfil real da peça quando o arquivo trouxe contorno.
    // Corte total atravessa a chapa → Z = -espessura da peça (quando informada).
    const contour = piece.contour;
    const cutZ = throughCutZ(piece, settings);
    if (contour && contour.length >= 3) {
      b.polyline(
        "01_CORTE",
        contour.map((p) => toSheet(item, piece, p.x, p.y)),
        true,
        cutZ,
      );
    } else {
      b.polyline("01_CORTE", [
        { x: item.x, y: item.y },
        { x: item.x + item.width, y: item.y },
        { x: item.x + item.width, y: item.y + item.height },
        { x: item.x, y: item.y + item.height },
      ], true, cutZ);
    }
    // veio
    if (piece.grainDirection === "horizontal" || piece.grainDirection === "vertical") {
      const cx = item.x + item.width / 2;
      const cy = item.y + item.height / 2;
      const len = Math.min(item.width, item.height) * 0.3;
      const horizontal =
        (piece.grainDirection === "horizontal") === (item.rotation === 0 || item.rotation === 180);
      if (horizontal) b.line("09_VEIO", cx - len, cy, cx + len, cy);
      else b.line("09_VEIO", cx, cy - len, cx, cy + len);
    }
    for (const op of piece.operations) emitOperation(b, op, item, piece);
  }

  // Sobras detectadas: contorno de corte passante na camada 13_SOBRA.
  const th = sheet.thickness ?? settings.sheet?.thickness ?? null;
  const offZ = th !== null && th > 0 ? -th : 0;
  if (settings.sheet) {
    for (const d of detectOffcuts([sheet], settings.sheet)) {
      b.polyline(OFFCUT_LAYER, [
        { x: dx + d.x, y: dy + d.y },
        { x: dx + d.x + d.width, y: dy + d.y },
        { x: dx + d.x + d.width, y: dy + d.y + d.height },
        { x: dx + d.x, y: dy + d.y + d.height },
      ], true, offZ);
    }
  }
}

export function generateSheetDxf(
  sheet: NestedSheet,
  pieces: Piece[],
  settings: ProjectSettings,
): string {
  const b = new DxfBuilder(buildHoleLayerMap(pieces));
  fillSheet(b, sheet, pieces, settings);
  return b.build();
}

export function generateFullPlanDxf(
  sheets: NestedSheet[],
  pieces: Piece[],
  settings: ProjectSettings,
): string {
  // Chapas lado a lado com espaçamento, mantendo escala 1:1 e origem inferior-esquerda.
  const spacing = 200;
  const b = new DxfBuilder(buildHoleLayerMap(pieces));
  let dx = 0;
  for (const s of sheets) {
    fillSheet(b, s, pieces, settings, dx, 0);
    dx += s.width + spacing;
  }
  return b.build();
}

/**
 * Prévia calculada pelo mesmo builder que escreve o DXF. Assim, contagens,
 * tipos de entidade e valores Z refletem exatamente o arquivo que será gerado.
 */
export function analyzeFullPlanDxfDepth(
  sheets: NestedSheet[],
  pieces: Piece[],
  settings: ProjectSettings,
): DxfDepthPreview {
  const b = new DxfBuilder(buildHoleLayerMap(pieces));
  let dx = 0;
  for (const sheet of sheets) {
    fillSheet(b, sheet, pieces, settings, dx, 0);
    dx += sheet.width + 200;
  }

  const copiesByPiece = new Map<string, number>();
  for (const sheet of sheets)
    for (const item of sheet.items) copiesByPiece.set(item.pieceId, (copiesByPiece.get(item.pieceId) ?? 0) + 1);

  const missingDepthOperations: DxfMissingDepthOperation[] = [];
  for (const piece of pieces) {
    const affectedCopies = copiesByPiece.get(piece.id) ?? 0;
    if (!affectedCopies) continue;
    for (const operation of piece.operations) {
      const layer = layerNameForOperation(operation, b.holeMap);
      if (!layerUsesMachiningDepth(layer) || operation.depth !== null) continue;
      missingDepthOperations.push({
        operationId: operation.id,
        pieceId: piece.id,
        pieceCode: piece.code,
        operationType: operation.type,
        layer,
        affectedCopies,
      });
    }
  }

  const layers = b.depthPreview();
  return {
    layers,
    missingDepthOperations,
    totalEntities: layers.reduce((total, layer) => total + layer.entityCount, 0),
  };
}


/** DXF de uma peça isolada (geometria nominal, origem no canto inferior esquerdo). */
export function generatePieceDxf(piece: Piece): string {
  const b = new DxfBuilder(buildHoleLayerMap([piece]));
  const w = piece.width ?? 0;
  const h = piece.height ?? 0;
  // Perfil real da peça (RHEX/DXF com contorno); retângulo só quando não há contorno.
  const contour = piece.contour && piece.contour.length >= 3 ? piece.contour : null;
  b.polyline(
    "01_CORTE",
    contour ?? [
      { x: 0, y: 0 },
      { x: w, y: 0 },
      { x: w, y: h },
      { x: 0, y: h },
    ],
    true,
  );
  const fake: PlacedPiece = {
    instanceId: piece.id,
    pieceId: piece.id,
    code: piece.code,
    x: 0,
    y: 0,
    rotation: 0,
    width: w,
    height: h,
    copyIndex: 1,
  };
  for (const op of piece.operations) emitOperation(b, op, fake, piece);
  return b.build();
}

/** Profundidade (positiva) do corte total conforme a regra ativa; null quando não definida. */
export function throughCutDepth(piece: Piece, settings: ProjectSettings): number | null {
  if (settings.cutDepthMode === "OPERATOR") {
    const d = settings.operatorCutDepth;
    return d !== null && d !== undefined && d > 0 ? d : null;
  }
  return piece.thickness !== null && piece.thickness > 0 ? piece.thickness : null;
}

function throughCutZ(piece: Piece, settings: ProjectSettings): number {
  const d = throughCutDepth(piece, settings);
  return d === null ? 0 : -d;
}
