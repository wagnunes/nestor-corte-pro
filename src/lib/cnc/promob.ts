/**
 * Importador do formato de marcenaria Promob / Corte Certo (BETOI):
 *  - CSV: uma linha por PONTO do contorno, agrupado por ID_UNICO, com a coluna CNC
 *    contendo um JSON embutido ({ Holes, Grooves, AligmentFaceNormal }).
 *  - JSON: array de peças com CONTORNO, FUROS e FRESAS.
 *
 * Nada é inventado: valores ausentes permanecem null / NÃO INFORMADO.
 */
import { orientPieceToGrainY, parseNumber, uid, type CsvTable } from "./parser";
import { NOT_INFORMED } from "./types";
import type { CNCOperation, EdgeBanding, Face, GrainDirection, Piece } from "./types";

export interface PromobResult {
  pieces: Piece[];
  warnings: string[];
  structure: string[];
  sheet: { width: number | null; height: number | null; thickness: number | null };
  client: string;
  environment: string;
}

const REQUIRED_CSV = ["ID_UNICO", "COMPRIMENTO", "PROFUNDIDADE"];

const norm = (s: string) => s.replace(/^\uFEFF/, "").trim().toUpperCase();

export function isPromobCsv(headers: string[]): boolean {
  const H = headers.map(norm);
  return REQUIRED_CSV.every((r) => H.includes(r)) && (H.includes("CNC") || H.includes("PONTO X ITEM"));
}

export function isPromobJson(data: unknown): boolean {
  if (!Array.isArray(data) || data.length === 0) return false;
  const f = data[0] as Record<string, unknown>;
  return typeof f === "object" && f !== null && "ID_UNICO" in f && "COMPRIMENTO" in f;
}

/** Monta o módulo da peça a partir das colunas MODULO / MODULO_DESCRICAO (ausentes = null). */
function moduleFrom(num: string, desc: string): { number: string | null; description: string | null } | null {
  const number = num.trim() || null;
  const description = desc.trim() || null;
  if (!number && !description) return null;
  return { number, description };
}

function strField(o: Record<string, unknown>, k: string): string {
  const v = o[k];
  return typeof v === "string" || typeof v === "number" ? String(v) : "";
}

function grainFromVeio(raw: string | number | null | undefined): GrainDirection {
  const n = parseNumber(raw ?? null);
  if (n === null) return "unknown";
  if (n === 0) return "none";
  if (n === 1) return "horizontal";
  if (n === 2) return "vertical";
  return "unknown";
}

function faceFromNormal(c: number | null, b: number | null): Face {
  if (c !== null && c > 0) return "TOP";
  if (c !== null && c < 0) return "BOTTOM";
  if (b !== null) return "unknown";
  return "unknown";
}

function faceFromLabel(raw: unknown): Face {
  if (typeof raw === "number") {
    if (raw > 0) return "TOP";
    if (raw < 0) return "BOTTOM";
    return "unknown";
  }
  const s = typeof raw === "string" ? raw.trim().toUpperCase() : "";
  if (!s) return "unknown";
  if (s.startsWith("SUP") || s === "TOP" || s === "S" || s === "T" || s === "1" || s === "+1") return "TOP";
  if (s.startsWith("INF") || s === "BOTTOM" || s === "I" || s === "B" || s === "-1") return "BOTTOM";
  return "unknown";
}

/**
 * Resolução única de face para CSV e JSON (furos e rasgos).
 * Ordem: rótulo textual (FACE/LADO/Face) → FaceNormal.C (sinal) → desconhecido.
 * Nunca inventa: sem informação legível retorna "unknown".
 */
const FACE_LABEL_KEYS = ["FACE", "Face", "face", "LADO", "Lado", "SIDE", "Side", "FACE_USINAGEM"];
const FACE_NORMAL_KEYS = ["FaceNormal", "FACE_NORMAL", "FaceNormalVector", "NORMAL"];

function resolveFace(o: Record<string, unknown>): { face: Face; source: string } {
  for (const k of FACE_LABEL_KEYS) {
    if (o[k] !== undefined && o[k] !== null && o[k] !== "") {
      const f = faceFromLabel(o[k]);
      if (f !== "unknown") return { face: f, source: `label:${k}` };
    }
  }
  for (const k of FACE_NORMAL_KEYS) {
    const fn = o[k];
    if (fn && typeof fn === "object") {
      const r = fn as Record<string, unknown>;
      const f = faceFromNormal(num(r["C"] ?? r["c"] ?? r["Z"] ?? r["z"]), num(r["B"] ?? r["b"]));
      if (f !== "unknown") return { face: f, source: `FaceNormal:${k}` };
    }
  }
  return { face: "unknown", source: NOT_INFORMED };
}


function holeType(depth: number | null, thickness: number | null) {
  if (depth === null || thickness === null) return "HOLE" as const;
  return depth >= thickness - 0.01 ? ("THROUGH_HOLE" as const) : ("BLIND_HOLE" as const);
}

/** Deriva as fitas de borda a partir dos segmentos do contorno marcados com FITA. */
function edgesFromContour(
  pts: { x: number | null; y: number | null; fita: string }[],
  width: number | null,
  height: number | null,
): EdgeBanding {
  const eb: EdgeBanding = { top: false, bottom: false, left: false, right: false };
  const near = (a: number | null, b: number | null) => a !== null && b !== null && Math.abs(a - b) <= 1;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    if (!a.fita.trim()) continue;
    if (near(a.y, 0) && near(b.y, 0)) eb.bottom = true;
    else if (near(a.y, height) && near(b.y, height)) eb.top = true;
    else if (near(a.x, 0) && near(b.x, 0)) eb.left = true;
    else if (near(a.x, width) && near(b.x, width)) eb.right = true;
  }
  return eb;
}

/** Extrai a coleção de rasgos aceitando as variantes de nome conhecidas. */
function groovesFrom(o: Record<string, unknown>): Record<string, unknown>[] {
  const keys = ["Grooves", "GROOVES", "FRESAS", "Fresas", "Millings", "Slots", "RASGOS", "Canais"];
  for (const k of keys) {
    const v = o[k];
    if (Array.isArray(v) && v.length > 0) return v as Record<string, unknown>[];
  }
  return [];
}

interface EmbeddedCnc {
  Holes?: Record<string, unknown>[];
  Grooves?: Record<string, unknown>[];
  AligmentFaceNormal?: Record<string, number>;
}

function num(v: unknown): number | null {
  return parseNumber(typeof v === "number" || typeof v === "string" ? v : null);
}

function holesToOps(
  holes: Record<string, unknown>[],
  pieceId: string,
  thickness: number | null,
): CNCOperation[] {
  return holes.map((h) => {
    const depth = num(h["Depth"] ?? h["Z"]);
    const { face, source } = resolveFace(h);
    return {
      id: uid("op"),
      pieceId,
      type: holeType(depth, thickness),
      x: num(h["X"]),
      y: num(h["Y"]),
      width: null,
      height: null,
      diameter: num(h["Diameter"] ?? h["DIAM"]),
      depth,
      angle: null,
      face,
      tool: null,
      metadata: { faceSource: source },
    } satisfies CNCOperation;
  });

}

/** Lê um ponto de várias formas: {X,Y} | {x,y} | [x,y] | "x;y". */
function point(v: unknown): { x: number | null; y: number | null } | null {
  if (v === null || v === undefined) return null;
  if (Array.isArray(v)) return { x: num(v[0]), y: num(v[1]) };
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    const x = num(o["X"] ?? o["x"]);
    const y = num(o["Y"] ?? o["y"]);
    if (x === null && y === null) return null;
    return { x, y };
  }
  if (typeof v === "string") {
    const parts = v.split(/[;,\s]+/).filter(Boolean);
    if (parts.length >= 2) return { x: num(parts[0]!), y: num(parts[1]!) };
  }
  return null;
}

const firstNum = (o: Record<string, unknown>, keys: string[]): number | null => {
  for (const k of keys) {
    const v = num(o[k]);
    if (v !== null) return v;
  }
  return null;
};

/**
 * Rasgos / fresas (Grooves | FRESAS | RASGOS | Millings).
 *
 * CONVENÇÃO ÚNICA DE PLANO DE CORTE (aplicada antes do nesting/DXF):
 *  - origem no canto inferior-esquerdo da peça, eixos X (comprimento) e Y (largura), mm;
 *  - `x`,`y` = canto inferior-esquerdo do retângulo envolvente (AABB) do rasgo já
 *    considerando a largura da ferramenta (o eixo do canal fica no centro do AABB);
 *  - `width` = extensão em X, `height` = extensão em Y (nunca comprimento/largura soltos);
 *  - `angle` = 0 para canais alinhados a X, 90 para alinhados a Y, ângulo real (0..180)
 *    para oblíquos, com os extremos do eixo preservados em `metadata`;
 *  - face resolvida por `resolveFace` (SUP/INF, TOP/BOTTOM, ±1 ou FaceNormal.C).
 *
 * Variantes de entrada aceitas: StartPoint/EndPoint, X1/Y1–X2/Y2, X/Y + Length/Width
 * e polilinhas Points/PONTOS (um segmento por par de pontos).
 */
function groovesToOps(
  grooves: Record<string, unknown>[],
  pieceId: string,
  thickness: number | null,
  warnings?: string[],
  pieceCode?: string,
): CNCOperation[] {
  const ops: CNCOperation[] = [];

  const push = (
    g: Record<string, unknown>,
    x: number | null,
    y: number | null,
    w: number | null,
    h: number | null,
    angle: number | null,
    extra: Record<string, unknown> = {},
  ) => {
    const depth = firstNum(g, ["Depth", "DEPTH", "Z", "PROFUNDIDADE", "PROF", "Prof"]);
    const through = depth !== null && thickness !== null && depth >= thickness - 0.01;
    let type: CNCOperation["type"] = "CHANNEL";
    if (through) type = "INNER_CUT";
    else if (w !== null && h !== null && w > 0 && h > 0) {
      const ratio = Math.max(w, h) / Math.min(w, h);
      type = ratio >= 2 ? "SLOT" : "POCKET";
    } else type = "SLOT";

    const { face, source } = resolveFace(g);

    ops.push({
      id: uid("op"),
      pieceId,
      type,
      x,
      y,
      width: w,
      height: h,
      diameter: firstNum(g, ["ToolDiameter", "Diameter", "DIAM", "FERRAMENTA_DIAM"]),
      depth,
      angle,
      face,
      tool: typeof g["Tool"] === "string" ? (g["Tool"] as string) : null,
      metadata: { faceSource: source, convention: "AABB_BL_MM", ...extra },
    });
  };

  /** Normaliza um segmento (eixo do canal) + largura da ferramenta para o AABB padrão. */
  const pushSegment = (
    g: Record<string, unknown>,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    toolW: number | null,
  ) => {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    const half = (toolW ?? 0) / 2;
    let angle = (Math.atan2(dy, dx) * 180) / Math.PI;
    if (angle < 0) angle += 180;

    let minX: number;
    let minY: number;
    let w: number | null;
    let h: number | null;

    if (Math.abs(dy) < 0.01) {
      angle = 0;
      minX = Math.min(x1, x2);
      minY = Math.min(y1, y2) - half;
      w = len;
      h = toolW;
    } else if (Math.abs(dx) < 0.01) {
      angle = 90;
      minX = Math.min(x1, x2) - half;
      minY = Math.min(y1, y2);
      w = toolW;
      h = len;
    } else {
      // oblíquo: AABB do retângulo girado (eixo + largura da ferramenta)
      const ux = dx / (len || 1);
      const uy = dy / (len || 1);
      const px = -uy * half;
      const py = ux * half;
      const xs = [x1 + px, x1 - px, x2 + px, x2 - px];
      const ys = [y1 + py, y1 - py, y2 + py, y2 - py];
      minX = Math.min(...xs);
      minY = Math.min(...ys);
      w = Math.max(...xs) - minX;
      h = Math.max(...ys) - minY;
    }

    push(g, minX, minY, w === null ? null : w, h === null ? null : h, angle, {
      axis: { x1, y1, x2, y2 },
      axisLength: Number(len.toFixed(3)),
      toolWidth: toolW,
    });
  };

  for (const g of grooves) {
    const start = point(g["StartPoint"] ?? g["Start"] ?? g["PONTO_INICIAL"] ?? g["INICIO"]);
    const end = point(g["EndPoint"] ?? g["End"] ?? g["PONTO_FINAL"] ?? g["FIM"]);
    const x1 = start?.x ?? firstNum(g, ["X1", "XI", "StartX", "X"]);
    const y1 = start?.y ?? firstNum(g, ["Y1", "YI", "StartY", "Y"]);
    const x2 = end?.x ?? firstNum(g, ["X2", "XF", "EndX"]);
    const y2 = end?.y ?? firstNum(g, ["Y2", "YF", "EndY"]);
    const toolW = firstNum(g, ["Width", "WIDTH", "LARGURA", "LARG", "Thickness", "ESPESSURA"]);
    const declaredLen = firstNum(g, ["Length", "LENGTH", "COMPRIMENTO", "COMP", "Height", "ALTURA"]);
    const declaredAngle = firstNum(g, ["Angle", "ANG", "ANGULO"]);

    const pts = Array.isArray(g["Points"] ?? g["PONTOS"])
      ? ((g["Points"] ?? g["PONTOS"]) as unknown[]).map(point).filter(Boolean)
      : [];

    if (pts.length >= 2) {
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i]!;
        const b = pts[i + 1]!;
        if (a.x === null || a.y === null || b.x === null || b.y === null) {
          warnings?.push(
            `Peça ${pieceCode ?? ""}: polilinha de rasgo com ponto incompleto — segmento ignorado.`,
          );
          continue;
        }
        pushSegment(g, a.x, a.y, b.x, b.y, toolW);
      }
      continue;
    }

    if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
      pushSegment(g, x1, y1, x2, y2, toolW);
      continue;
    }

    // X/Y + dimensões declaradas: converte em eixo e reaproveita a mesma normalização
    if (x1 !== null && y1 !== null && declaredLen !== null && toolW !== null) {
      const ang = declaredAngle ?? 0;
      const rad = (ang * Math.PI) / 180;
      pushSegment(
        g,
        x1,
        y1,
        x1 + declaredLen * Math.cos(rad),
        y1 + declaredLen * Math.sin(rad),
        toolW,
      );
      continue;
    }

    if (x1 !== null && y1 !== null && (declaredLen !== null || toolW !== null)) {
      const w = declaredLen ?? toolW;
      const h = toolW ?? declaredLen;
      push(g, x1, y1, w, h, declaredAngle ?? 0, { toolWidth: toolW });
      continue;
    }

    warnings?.push(
      `Peça ${pieceCode ?? ""}: rasgo/fresa sem geometria reconhecida — registrado sem coordenadas.`,
    );
    push(g, null, null, toolW, declaredLen, declaredAngle);
  }

  return ops;
}



/** CSV Promob: agrupa linhas de pontos por ID_UNICO e monta as peças. */
export function parsePromobCsv(table: CsvTable, fileName: string): PromobResult {
  const H = table.headers.map(norm);
  const col = (name: string) => H.indexOf(name);
  const cell = (row: string[], name: string) => {
    const i = col(name);
    return i >= 0 ? (row[i] ?? "").trim() : "";
  };

  const warnings: string[] = [];
  const groups = new Map<
    string,
    { rows: string[][]; firstLine: number; pts: { x: number | null; y: number | null; fita: string }[] }
  >();

  table.rows.forEach((row, r) => {
    const id = cell(row, "ID_UNICO") || `LINHA_${r + 2}`;
    const g = groups.get(id) ?? { rows: [], firstLine: r + 2, pts: [] };
    g.rows.push(row);
    g.pts.push({
      x: parseNumber(cell(row, "PONTO X ITEM")),
      y: parseNumber(cell(row, "PONTO Y ITEM")),
      fita: cell(row, "FITA"),
    });
    groups.set(id, g);
  });

  let sheetW: number | null = null;
  let sheetH: number | null = null;
  let sheetT: number | null = null;
  let client = "";
  let environment = "";
  let holeCount = 0;
  let grooveCount = 0;

  const pieces: Piece[] = [];
  for (const [id, g] of groups) {
    const row = g.rows[0]!;
    const width = parseNumber(cell(row, "COMPRIMENTO"));
    const height = parseNumber(cell(row, "PROFUNDIDADE"));
    const thickness = parseNumber(cell(row, "ESP_CHAPA"));
    sheetW ??= parseNumber(cell(row, "COMP_CHAPA"));
    sheetH ??= parseNumber(cell(row, "PROF_CHAPA"));
    sheetT ??= thickness;
    client ||= cell(row, "CLIENTE");
    environment ||= cell(row, "AMBIENTE");

    const pieceId = uid("pc");
    let operations: CNCOperation[] = [];
    const cncRaw = cell(row, "CNC");
    if (cncRaw) {
      try {
        const cnc = JSON.parse(cncRaw) as EmbeddedCnc & Record<string, unknown>;
        const holes = Array.isArray(cnc.Holes) ? cnc.Holes : [];
        const grooves = groovesFrom(cnc);
        holeCount += holes.length;
        grooveCount += grooves.length;
        operations = [
          ...holesToOps(holes, pieceId, thickness),
          ...groovesToOps(grooves, pieceId, thickness, warnings, id),
        ];
      } catch {
        warnings.push(`Peça ${id}: coluna CNC com JSON inválido — operações não importadas.`);
      }
    }

    pieces.push(orientPieceToGrainY({
      id: pieceId,
      code: id,
      name: cell(row, "DESCRICAO") || NOT_INFORMED,
      material: cell(row, "CHAPA") || cell(row, "COR_1C") || NOT_INFORMED,
      thickness,
      width,
      height,
      quantity: parseNumber(cell(row, "QUANTIDADE")) ?? 1,
      grainDirection: grainFromVeio(cell(row, "VEIO")),
      rotationLocked: false,
      edgeBanding: edgesFromContour(g.pts, width, height),
      module: moduleFrom(cell(row, "ESTRUTURA") || cell(row, "MODULO"), cell(row, "MODULO_DESC") || cell(row, "MODULO_DESCRICAO")),
      face: "unknown",
      operations,
      origin: { file: fileName, line: g.firstLine, jsonPath: null },
    }));

    if (width === null || height === null)
      warnings.push(`Peça ${id}: dimensões ausentes (COMPRIMENTO/PROFUNDIDADE).`);
  }

  return {
    pieces,
    warnings,
    structure: [
      `peças (${pieces.length})`,
      `pontos de contorno (${table.rows.length})`,
      `furos (${holeCount})`,
      `canais/fresas (${grooveCount})`,
    ],
    sheet: { width: sheetW, height: sheetH, thickness: sheetT },
    client,
    environment,
  };
}

/** JSON Promob: array de peças com CONTORNO / FUROS / FRESAS. */
export function parsePromobJson(data: unknown, fileName: string): PromobResult {
  const arr = (Array.isArray(data) ? data : []) as Record<string, unknown>[];
  const warnings: string[] = [];
  let holeCount = 0;
  let millCount = 0;
  let contourPts = 0;
  let sheetW: number | null = null;
  let sheetH: number | null = null;
  let sheetT: number | null = null;
  let client = "";
  let environment = "";

  const pieces: Piece[] = arr.map((p, i) => {
    const pieceId = uid("pc");
    const thickness = num(p["ESP_CHAPA"]);
    const width = num(p["COMPRIMENTO"]);
    const height = num(p["PROFUNDIDADE"]);
    sheetW ??= num(p["COMP_CHAPA"]);
    sheetH ??= num(p["PROF_CHAPA"]);
    sheetT ??= thickness;
    client ||= typeof p["CLIENTE"] === "string" ? (p["CLIENTE"] as string) : "";
    environment ||= typeof p["AMBIENTE"] === "string" ? (p["AMBIENTE"] as string) : "";

    const furos = (Array.isArray(p["FUROS"]) ? p["FUROS"] : []) as Record<string, unknown>[];
    const fresas = groovesFrom(p);
    const contorno = (Array.isArray(p["CONTORNO"]) ? p["CONTORNO"] : []) as Record<string, unknown>[];
    holeCount += furos.length;
    millCount += fresas.length;
    contourPts += contorno.length;

    if (width === null || height === null)
      warnings.push(`Peça ${String(p["ID_UNICO"] ?? i)}: dimensões ausentes no JSON.`);

    void contorno;
    const fitaAlt = num(p["FITA_ALT"]);
    const hasFita = fitaAlt !== null && fitaAlt > 0;

    return orientPieceToGrainY({
      id: pieceId,
      code: String(p["ID_UNICO"] ?? `JSON_${i}`),
      name: typeof p["DESCRICAO"] === "string" ? (p["DESCRICAO"] as string) : NOT_INFORMED,
      material:
        (typeof p["CHAPA"] === "string" && (p["CHAPA"] as string)) ||
        (typeof p["COR_1C"] === "string" && (p["COR_1C"] as string)) ||
        NOT_INFORMED,
      thickness,
      width,
      height,
      quantity: num(p["QUANTIDADE"]) ?? 1,
      grainDirection: grainFromVeio(p["VEIO"] as number | string | null),
      rotationLocked: false,
      edgeBanding: {
        top: hasFita && num(p["LAM_1C"]) === 1,
        bottom: hasFita && num(p["LAM_2C"]) === 1,
        left: hasFita && num(p["LAM_1P"]) === 1,
        right: hasFita && num(p["LAM_2P"]) === 1,
      },
      module: moduleFrom(strField(p, "ESTRUTURA") || strField(p, "MODULO"), strField(p, "MODULO_DESC") || strField(p, "MODULO_DESCRICAO")),
      face: p["HAS_FUROS_INF"] === true && p["HAS_FUROS_SUP"] !== true ? "BOTTOM" : "unknown",
      operations: [...holesToOps(furos, pieceId, thickness), ...groovesToOps(fresas, pieceId, thickness, warnings, String(p["ID_UNICO"] ?? i))],
      origin: { file: fileName, line: null, jsonPath: `[${i}]` },
      
    } satisfies Piece);
  });

  return {
    pieces,
    warnings,
    structure: [
      `peças (${pieces.length})`,
      `contornos (${contourPts} pontos)`,
      `furos (${holeCount})`,
      `fresas (${millCount})`,
    ],
    sheet: { width: sheetW, height: sheetH, thickness: sheetT },
    client,
    environment,
  };
}
