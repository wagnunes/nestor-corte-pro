/**
 * parserService — leitura de CSV e JSON com detecção de delimitador, cabeçalhos
 * e mapeamento de colunas. Nunca inventa valores: ausência => null / NÃO INFORMADO.
 */
import type {
  CNCOperation,
  Face,
  GrainDirection,
  OperationType,
  Piece,
} from "./types";
import { NOT_INFORMED, OPERATION_TYPES } from "./types";
import { normalizeTapeName } from "./tapes";

export interface CsvTable {
  delimiter: string;
  encoding: string;
  headers: string[];
  rows: string[][];
}

const DELIMITERS = [";", ",", "\t", "|"];

export function detectDelimiter(sample: string): string {
  const firstLines = sample.split(/\r?\n/).filter(Boolean).slice(0, 5);
  let best = ";";
  let bestScore = -1;
  for (const d of DELIMITERS) {
    const counts = firstLines.map((l) => l.split(d).length - 1);
    const min = Math.min(...counts);
    const score = min > 0 ? min * 10 + counts.reduce((a, b) => a + b, 0) : -1;
    if (score > bestScore) {
      bestScore = score;
      best = d;
    }
  }
  return best;
}

export function detectEncoding(text: string): string {
  return /\uFFFD/.test(text) ? "ISO-8859-1 (suspeito)" : "UTF-8";
}

function splitLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else quoted = !quoted;
    } else if (ch === delimiter && !quoted) {
      out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

export function parseCsv(text: string, delimiter?: string): CsvTable {
  const clean = text.replace(/^\uFEFF/, "");
  const d = delimiter ?? detectDelimiter(clean);
  const lines = clean.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const headers = lines.length ? splitLine(lines[0]!, d) : [];
  const rows = lines.slice(1).map((l) => splitLine(l, d));
  return { delimiter: d, encoding: detectEncoding(clean), headers, rows };
}

export type PieceField =
  | "code"
  | "name"
  | "width"
  | "height"
  | "thickness"
  | "quantity"
  | "material"
  | "grainDirection"
  | "edgeTop"
  | "edgeBottom"
  | "edgeLeft"
  | "edgeRight"
  | "ignore";

export const PIECE_FIELD_LABELS: Record<PieceField, string> = {
  code: "Código",
  name: "Nome",
  width: "Comprimento (X)",
  height: "Largura (Y)",
  thickness: "Espessura",
  quantity: "Quantidade",
  material: "Material",
  grainDirection: "Veio",
  edgeTop: "Fita topo",
  edgeBottom: "Fita base",
  edgeLeft: "Fita esquerda",
  edgeRight: "Fita direita",
  ignore: "Ignorar",
};

const HEADER_HINTS: { field: PieceField; patterns: RegExp[] }[] = [
  { field: "code", patterns: [/^c[oó]d/i, /^id$/i, /ref/i] },
  { field: "name", patterns: [/nome/i, /descri/i, /^name$/i] },
  { field: "width", patterns: [/compr/i, /^length$/i, /^x$/i, /^width$/i] },
  { field: "height", patterns: [/largur/i, /^height$/i, /^y$/i, /^depth$/i] },
  { field: "thickness", patterns: [/espess/i, /thick/i] },
  { field: "quantity", patterns: [/^qt/i, /quant/i, /^qty$/i] },
  { field: "material", patterns: [/materi/i] },
  { field: "grainDirection", patterns: [/veio/i, /grain/i] },
  { field: "edgeTop", patterns: [/fita.*(top|sup)/i, /edge.*top/i] },
  { field: "edgeBottom", patterns: [/fita.*(bot|inf|base)/i, /edge.*bottom/i] },
  { field: "edgeLeft", patterns: [/fita.*(esq|left)/i, /edge.*left/i] },
  { field: "edgeRight", patterns: [/fita.*(dir|right)/i, /edge.*right/i] },
];

export function autoMapHeaders(headers: string[]): PieceField[] {
  const used = new Set<PieceField>();
  return headers.map((h) => {
    for (const hint of HEADER_HINTS) {
      if (used.has(hint.field)) continue;
      if (hint.patterns.some((p) => p.test(h.trim()))) {
        used.add(hint.field);
        return hint.field;
      }
    }
    return "ignore" as PieceField;
  });
}

export function parseNumber(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  const s = raw.trim();
  if (!s) return null;
  const normalized = s.replace(/\s|mm/gi, "").replace(/\.(?=\d{3}\b)/g, "").replace(",", ".");
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

function parseGrain(raw: string | undefined): GrainDirection {
  if (!raw) return "unknown";
  const s = raw.trim().toLowerCase();
  if (/^(h|horiz|x|comprimento|length)/.test(s)) return "horizontal";
  if (/^(v|vert|y|largura|width)/.test(s)) return "vertical";
  if (/^(n|sem|none|nao|não|-)/.test(s)) return "none";
  return "unknown";
}

/**
 * Regra do sistema: o veio permanece sempre no eixo Y da chapa.
 * Peças importadas com veio horizontal (ao longo de X) são giradas 90° no
 * momento da importação: largura/altura trocam, operações e contorno são
 * rotacionados ((x,y) → (h−y, x)) e as fitas de borda acompanham o giro.
 */
export function orientPieceToGrainY(piece: Piece): Piece {
  if (piece.grainDirection !== "horizontal") return piece;
  const w = piece.width;
  const h = piece.height;
  if (w === null || h === null)
    return { ...piece, grainDirection: "vertical", edgeTapes: piece.edgeTapes ?? null, contour: piece.contour ?? null };
  const rot = (x: number, y: number) => ({ x: h - y, y: x });
  return {
    ...piece,
    width: h,
    height: w,
    grainDirection: "vertical",
    // (x,y) → (h−y, x): y=0 (baixo) vai para x=h (direita); y=h (cima) para x=0 (esquerda).
    edgeBanding: {
      top: piece.edgeBanding.right,
      bottom: piece.edgeBanding.left,
      left: piece.edgeBanding.top,
      right: piece.edgeBanding.bottom,
    },
    edgeTapes: piece.edgeTapes
      ? {
          top: piece.edgeTapes.right,
          bottom: piece.edgeTapes.left,
          left: piece.edgeTapes.top,
          right: piece.edgeTapes.bottom,
        }
      : (piece.edgeTapes ?? null),
    contour: piece.contour ? piece.contour.map((pt) => rot(pt.x, pt.y)) : (piece.contour ?? null),
    operations: piece.operations.map((op) => {
      // Retângulos: (x,y) é o canto inferior-esquerdo; após o giro esse canto
      // vira o inferior-direito, então desconta-se a altura da operação.
      const isRect = op.width !== null && op.height !== null;
      const p = isRect
        ? { x: h - (op.y ?? 0) - (op.height ?? 0), y: op.x ?? 0 }
        : rot(op.x ?? 0, op.y ?? 0);
      return {
        ...op,
        ...p,
        width: op.height,
        height: op.width,
        angle: op.angle === null ? null : (op.angle + 90) % 180,
      };
    }),
  };
}

function parseBool(raw: string | undefined): boolean {
  if (!raw) return false;
  return /^(1|s|sim|x|y|yes|true|v)$/i.test(raw.trim());
}

let seq = 0;
export function uid(prefix: string): string {
  seq += 1;
  return `${prefix}_${Date.now().toString(36)}${seq.toString(36)}`;
}

export function csvToPieces(
  table: CsvTable,
  mapping: PieceField[],
  fileName: string,
): Piece[] {
  const idx = (f: PieceField) => mapping.indexOf(f);
  const get = (row: string[], f: PieceField): string | undefined => {
    const i = idx(f);
    return i >= 0 ? row[i] : undefined;
  };
  return table.rows.map((row, r) => {
    const code = (get(row, "code") ?? "").trim();
    return {
      id: uid("pc"),
      code: code || `LINHA_${r + 2}`,
      name: (get(row, "name") ?? "").trim() || NOT_INFORMED,
      material: (get(row, "material") ?? "").trim() || NOT_INFORMED,
      thickness: parseNumber(get(row, "thickness") ?? null),
      width: parseNumber(get(row, "width") ?? null),
      height: parseNumber(get(row, "height") ?? null),
      quantity: parseNumber(get(row, "quantity") ?? null) ?? 1,
      grainDirection: parseGrain(get(row, "grainDirection")),
      rotationLocked: false,
      edgeBanding: {
        top: parseBool(get(row, "edgeTop")),
        bottom: parseBool(get(row, "edgeBottom")),
        left: parseBool(get(row, "edgeLeft")),
        right: parseBool(get(row, "edgeRight")),
      },
      edgeTapes: {
        top: normalizeTapeName(get(row, "edgeTop")),
        bottom: normalizeTapeName(get(row, "edgeBottom")),
        left: normalizeTapeName(get(row, "edgeLeft")),
        right: normalizeTapeName(get(row, "edgeRight")),
      },
      face: "unknown" as Face,
      operations: [],
      origin: { file: fileName, line: r + 2, jsonPath: null },
    } satisfies Piece;
  }).map(orientPieceToGrainY);
}

export interface JsonParseResult {
  pieces: Piece[];
  warnings: string[];
  structure: string[];
}

type Json = Record<string, unknown>;

function asArray(value: unknown): Json[] {
  return Array.isArray(value) ? (value.filter((v) => typeof v === "object" && v) as Json[]) : [];
}

function str(v: unknown): string | undefined {
  return typeof v === "string" ? v : typeof v === "number" ? String(v) : undefined;
}

function normalizeOperationType(raw: string | undefined): OperationType | null {
  if (!raw) return null;
  const s = raw.trim().toUpperCase().replace(/[\s-]+/g, "_");
  if ((OPERATION_TYPES as string[]).includes(s)) return s as OperationType;
  const map: Record<string, OperationType> = {
    FURO: "HOLE",
    FURACAO: "DRILLING",
    FURO_PASSANTE: "THROUGH_HOLE",
    FURO_CEGO: "BLIND_HOLE",
    RASGO: "SLOT",
    CANAL: "CHANNEL",
    REBAIXO: "POCKET",
    CAVIDADE: "POCKET",
    RECORTE: "INNER_CUT",
    RECORTE_INTERNO: "INNER_CUT",
    CONTORNO: "OUTER_CUT",
    MARCACAO: "MARK",
    MARCAÇÃO: "MARK",
    CORTE: "CUT",
    REFERENCIA: "REFERENCE",
    DOBRADICA: "HINGE",
    CAVILHA: "DOWEL",
  };
  return map[s] ?? null;
}

function parseFace(raw: string | undefined): Face {
  if (!raw) return "unknown";
  const s = raw.trim().toUpperCase();
  if (/^(TOP|SUP|A|FRENTE|FRONT)/.test(s)) return "TOP";
  if (/^(BOT|INF|B|COSTA|BACK)/.test(s)) return "BOTTOM";
  return "unknown";
}

/** Interpreta JSON de projeto. Aceita { pieces | pecas | parts } e operações aninhadas. */
export function parseProjectJson(raw: string, fileName: string): JsonParseResult {
  const data = JSON.parse(raw) as Json;
  const warnings: string[] = [];
  const structure: string[] = [];

  const piecesRaw =
    asArray(data["pieces"]).length > 0
      ? asArray(data["pieces"])
      : asArray(data["pecas"]).length > 0
        ? asArray(data["pecas"])
        : asArray(data["parts"]);

  if (piecesRaw.length === 0) warnings.push("Nenhuma coleção de peças reconhecida no JSON.");
  structure.push(`peças (${piecesRaw.length})`);

  const pieces: Piece[] = piecesRaw.map((p, i) => {
    const pieceId = uid("pc");
    const opsRaw: Json[] = [
      ...asArray(p["operations"]),
      ...asArray(p["operacoes"]),
      ...asArray(p["holes"]).map((h) => ({ ...h, type: h["type"] ?? "HOLE" })),
      ...asArray(p["furos"]).map((h) => ({ ...h, type: h["type"] ?? "HOLE" })),
      ...asArray(p["slots"]).map((h) => ({ ...h, type: h["type"] ?? "SLOT" })),
      ...asArray(p["rasgos"]).map((h) => ({ ...h, type: h["type"] ?? "SLOT" })),
      ...asArray(p["pockets"]).map((h) => ({ ...h, type: h["type"] ?? "POCKET" })),
      ...asArray(p["channels"]).map((h) => ({ ...h, type: h["type"] ?? "CHANNEL" })),
      ...asArray(p["recortes"]).map((h) => ({ ...h, type: h["type"] ?? "INNER_CUT" })),
      ...asArray(p["marks"]).map((h) => ({ ...h, type: h["type"] ?? "MARK" })),
    ];

    const operations: CNCOperation[] = opsRaw.map((o, j) => {
      const type = normalizeOperationType(str(o["type"]) ?? str(o["tipo"]));
      if (!type)
        warnings.push(
          `Peça ${str(p["code"]) ?? i} operação ${j}: tipo não reconhecido, registrado como CUSTOM.`,
        );
      return {
        id: uid("op"),
        pieceId,
        type: type ?? "CUSTOM",
        x: parseNumber(str(o["x"]) ?? null),
        y: parseNumber(str(o["y"]) ?? null),
        width: parseNumber(str(o["width"]) ?? str(o["largura"]) ?? null),
        height: parseNumber(str(o["height"]) ?? str(o["altura"]) ?? str(o["comprimento"]) ?? null),
        diameter: parseNumber(str(o["diameter"]) ?? str(o["diametro"]) ?? null),
        depth: parseNumber(str(o["depth"]) ?? str(o["profundidade"]) ?? null),
        angle: parseNumber(str(o["angle"]) ?? null),
        face: parseFace(str(o["face"])),
        tool: str(o["tool"]) ?? null,
        metadata: {},
      } satisfies CNCOperation;
    });

    const eb = (p["edgeBanding"] ?? p["fita"]) as Json | undefined;
    return {
      id: pieceId,
      code: str(p["code"]) ?? str(p["codigo"]) ?? `JSON_${i}`,
      name: str(p["name"]) ?? str(p["nome"]) ?? NOT_INFORMED,
      material: str(p["material"]) ?? NOT_INFORMED,
      thickness: parseNumber(str(p["thickness"]) ?? str(p["espessura"]) ?? null),
      width: parseNumber(str(p["width"]) ?? str(p["comprimento"]) ?? str(p["length"]) ?? null),
      height: parseNumber(str(p["height"]) ?? str(p["largura"]) ?? null),
      quantity: parseNumber(str(p["quantity"]) ?? str(p["qtd"]) ?? null) ?? 1,
      grainDirection: parseGrain(str(p["grainDirection"]) ?? str(p["veio"])),
      rotationLocked: p["rotationLocked"] === true,
      edgeBanding: {
        top: !!eb?.["top"] && !!normalizeTapeName(eb["top"] as unknown) || eb?.["top"] === true,
        bottom: !!eb?.["bottom"] && !!normalizeTapeName(eb["bottom"] as unknown) || eb?.["bottom"] === true,
        left: !!eb?.["left"] && !!normalizeTapeName(eb["left"] as unknown) || eb?.["left"] === true,
        right: !!eb?.["right"] && !!normalizeTapeName(eb["right"] as unknown) || eb?.["right"] === true,
      },
      edgeTapes: {
        top: normalizeTapeName(eb?.["top"] as unknown),
        bottom: normalizeTapeName(eb?.["bottom"] as unknown),
        left: normalizeTapeName(eb?.["left"] as unknown),
        right: normalizeTapeName(eb?.["right"] as unknown),
      },
      face: parseFace(str(p["face"])),
      operations,
      origin: { file: fileName, line: null, jsonPath: `pieces[${i}]` },
    } satisfies Piece;
  }).map(orientPieceToGrainY);

  structure.push(`operações (${pieces.reduce((a, p) => a + p.operations.length, 0)})`);
  return { pieces, warnings, structure };
}

