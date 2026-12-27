/**
 * Importador do formato .rhex (SMART / Gabster — exportação de plano de corte).
 *
 * Estrutura real do arquivo:
 *   {
 *     "Materials": [{ Code, Description, XLength, YLength, Thickness, Texture }],
 *     "Parts": [{
 *        ClientCode, Client, Project, Module, MaterialCode, Description, Quantity,
 *        XLength, YLength, Contour ou Contours, Borders{Left,Right,Top,Bottom},
 *        LabelData{ smart_xx: { Description, Value } },
 *        Jobs: [
 *          { Face, ToolDiameter, Depth, Cross, Strategy, CenterX, CenterY, Radius }            // furo
 *          { Face, ToolDiameter, Depth, Cross, Strategy, CenterX, CenterY, XLength, YLength }  // rasgo/rebaixo
 *        ]
 *     }]
 *   }
 *
 * Convenções aplicadas (iguais às do restante do sistema):
 *  - mm, origem no canto inferior-esquerdo da peça;
 *  - furos: x,y = centro; diâmetro = Radius × 2;
 *  - rasgos/rebaixos: x,y = canto inferior-esquerdo do AABB, width/height = extensões;
 *  - Face "Upper" → TOP, "Lower"/"Bottom" → BOTTOM;
 *  - nada é inventado: valor ausente permanece null / NÃO INFORMADO.
 */
import { encodePoints, isRectangularContour, smoothContour, type ContourVertex } from "./geometry";
import { orientPieceToGrainY, uid } from "./parser";
import { NOT_INFORMED } from "./types";
import type { CNCOperation, EdgeBanding, Face, OperationType, Piece } from "./types";
import { buildTapeRegistry, hasMixedTapes, normalizeTapeName, type EdgeTapes } from "./tapes";
import type { PromobResult } from "./promob";
import { RHEX_VBIT_BEVEL_PENDING } from "./rhex-vbit-bevel";

interface RhexMaterial {
  Code?: string;
  Description?: string;
  XLength?: number;
  YLength?: number;
  Thickness?: number;
  Texture?: boolean;
}

interface RhexJob {
  Face?: string;
  ToolDiameter?: number;
  Depth?: number;
  Cross?: boolean;
  Strategy?: string;
  CenterX?: number;
  CenterY?: number;
  Radius?: number;
  XLength?: number;
  YLength?: number;
  Vertices?: RhexOutline["Vertices"];
}

type RhexOutline = { Vertices?: { X?: number; Y?: number; Curve?: boolean; Bulge?: number }[] };

interface RhexPart {
  ClientCode?: string;
  Client?: string;
  Project?: string;
  Module?: string;
  MaterialCode?: string;
  Description?: string;
  Quantity?: number;
  XLength?: number;
  YLength?: number;
  Contour?: RhexOutline | null;
  Contours?: RhexOutline[] | null;
  Borders?: Record<string, unknown>;
  LabelData?: Record<string, { Description?: string; Value?: string }>;
  Jobs?: RhexJob[];
}

interface RhexFile {
  Materials?: RhexMaterial[];
  Parts?: RhexPart[];
}

const numOrNull = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;

/** Módulo da peça: prioriza LabelData.smart_03 (Value = número, Description = nome), cai para part.Module. */
function moduleOfPart(part: RhexPart): { number: string | null; description: string | null } | null {
  const smart = part.LabelData?.["smart_03"];
  const smartNum = (smart?.Value ?? "").trim();
  // smart_03.Description é o NOME do campo ("Estrutura"), não a descrição do módulo.
  const descField = Object.values(part.LabelData ?? {}).find((f) =>
    /^(m[oó]dulo|descri[cç][aã]o do m[oó]dulo|modulo_desc)$/i.test((f?.Description ?? "").trim()));
  const smartDesc = (descField?.Value ?? "").trim();
  const modNum = (part.Module ?? "").trim();
  const number = smartNum || modNum || null;
  const description = smartDesc || null;
  if (!number && !description) return null;
  return { number, description };
}

/* ---------------------------------------------------------------------------
 * Detecção automática de unidade / escala
 *
 * O .rhex não declara a unidade. Alguns exportadores gravam cm, metros,
 * polegadas ou décimos de milímetro. Como todo o sistema trabalha em mm,
 * medimos a mediana da maior dimensão das peças e escolhemos o fator que
 * coloca as peças na faixa plausível de marcenaria (150 mm a 3400 mm),
 * sem nunca deixar nenhuma peça acima de 6000 mm.
 * ------------------------------------------------------------------------- */

export interface RhexScale {
  /** fator aplicado a todas as medidas do arquivo */
  factor: number;
  unit: "mm" | "cm" | "m" | "in" | "0.1mm";
  /** mediana da maior dimensão das peças, já convertida para mm */
  medianMm: number | null;
}

const SCALE_CANDIDATES: { factor: number; unit: RhexScale["unit"] }[] = [
  { factor: 1, unit: "mm" },
  { factor: 10, unit: "cm" },
  { factor: 25.4, unit: "in" },
  { factor: 1000, unit: "m" },
  { factor: 0.1, unit: "0.1mm" },
];

const PLAUSIBLE_MIN = 150;
const PLAUSIBLE_MAX = 3400;
const HARD_MAX = 6000;

const median = (values: number[]): number | null => {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
};

export function detectRhexScale(data: unknown): RhexScale {
  const file = (data ?? {}) as RhexFile;
  const maxDims: number[] = [];
  for (const p of file.Parts ?? []) {
    const w = numOrNull(p?.XLength);
    const h = numOrNull(p?.YLength);
    const m = Math.max(w ?? 0, h ?? 0);
    if (m > 0) maxDims.push(m);
  }
  const med = median(maxDims);
  if (med === null) return { factor: 1, unit: "mm", medianMm: null };

  const best = SCALE_CANDIDATES.find((c) => {
    const medScaled = med * c.factor;
    if (medScaled < PLAUSIBLE_MIN || medScaled > PLAUSIBLE_MAX) return false;
    const biggest = Math.max(...maxDims) * c.factor;
    // a maior peça de um projeto de marcenaria fica entre 300 mm e o limite físico da chapa
    return biggest >= 300 && biggest <= HARD_MAX;
  });
  const chosen = best ?? { factor: 1, unit: "mm" as const };
  return { factor: chosen.factor, unit: chosen.unit, medianMm: med * chosen.factor };
}

export function isRhexData(data: unknown): boolean {
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  const d = data as RhexFile;
  if (!Array.isArray(d.Parts) || d.Parts.length === 0) return false;
  const p = d.Parts[0] as Record<string, unknown>;
  return (
    typeof p === "object" &&
    p !== null &&
    "XLength" in p &&
    "YLength" in p &&
    ("MaterialCode" in p || "Borders" in p || "Jobs" in p)
  );
}


/** Apenas rótulos inequivocamente explícitos; nunca inferir pela posição do furo. */
/** Reconhece faces laterais explícitas do RHEX.
 * Furos Left/Right são excluídos no importador (sem furação horizontal
 * homologada); as demais operações ainda podem conservar a orientação. */
function lateralFaceOf(raw: unknown): "LEFT" | "RIGHT" | null {
  const s = typeof raw === "string" ? raw.trim().toUpperCase() : "";
  if (s === "LEFT") return "LEFT";
  if (s === "RIGHT") return "RIGHT";
  return null;
}

function faceOf(raw: unknown): Face {
  const s = typeof raw === "string" ? raw.trim().toUpperCase() : "";
  if (s.startsWith("UP") || s === "TOP" || s === "SUP" || s === "SUPERIOR") return "TOP";
  if (s.startsWith("LOW") || s.startsWith("BOT") || s.startsWith("UND") || s === "INF" || s === "INFERIOR" || s === "DOWN")
    return "BOTTOM";
  return "unknown";
}

/* ---------------------------------------------------------------------------
 * Fitas de borda no .rhex
 *
 * O SMART/Gabster preenche Borders com um texto em TODAS as bordas, mesmo
 * quando a peça não recebe fita: nesse caso grava o nome/cor do material da
 * chapa (ex.: "Branco TX", "Amendoeira Bold"). A fita real sempre declara a
 * espessura do rolo (ex.: "Branco 0.45mm", "Ameixa Negra 0.45mm").
 *
 * Regras (nada é inventado — só interpretamos o que o arquivo declara):
 *  1. vazio / "sem fita" / "nao" / "vazio" / "0" / "-"  → sem fita;
 *  2. nome com espessura em mm                          → fita real;
 *  3. se o arquivo declara espessura em alguma borda, nomes sem espessura são
 *     placeholders de material → sem fita;
 *  4. se nenhum nome do arquivo traz espessura (exportadores antigos), um nome
 *     que coincida com a descrição de um material é placeholder; os demais
 *     valem como fita.
 * ------------------------------------------------------------------------- */

const BORDER_KEYS = ["Top", "Bottom", "Left", "Right"] as const;

const NO_TAPE_WORDS = /^(sem\s*fita|s\/\s*fita|nao|n[ãa]o|n\/a|none|null|vazio|empty|0|-|--)$/i;

const TAPE_THICKNESS = /(?:^|[\s(])\d+(?:[.,]\d+)?\s*mm\b/i;

const normTape = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

const canon = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/** remove a espessura do fim da descrição do material: "Branco TX 15mm" → "branco tx" */
const materialBase = (s: string) => canon(s.replace(/\b\d+(?:[.,]\d+)?\s*mm\b/gi, ""));

export interface RhexBandingRules {
  /** nomes aceitos como fita real (canônicos) */
  tapes: Set<string>;
  /** nomes descartados (placeholders de material / sem fita) com contagem de bordas */
  ignored: Map<string, number>;
  /** true quando o arquivo declara espessura de fita em pelo menos uma borda */
  hasThickness: boolean;
}

export function analyzeRhexBanding(data: unknown): RhexBandingRules {
  const file = (data ?? {}) as RhexFile;
  const counts = new Map<string, { raw: string; n: number }>();
  for (const part of file.Parts ?? [])
    for (const key of BORDER_KEYS) {
      const raw = normTape(part?.Borders?.[key]);
      if (!raw || NO_TAPE_WORDS.test(raw)) continue;
      const c = counts.get(canon(raw)) ?? { raw, n: 0 };
      c.n += 1;
      counts.set(canon(raw), c);
    }

  const hasThickness = [...counts.values()].some((c) => TAPE_THICKNESS.test(c.raw));
  const materialNames = new Set(
    (file.Materials ?? []).flatMap((m) => {
      const d = normTape(m?.Description);
      return d ? [canon(d), materialBase(d)] : [];
    }),
  );

  const tapes = new Set<string>();
  const ignored = new Map<string, number>();
  for (const [key, c] of counts) {
    const isTape = hasThickness
      ? TAPE_THICKNESS.test(c.raw)
      : !materialNames.has(key) && !materialNames.has(materialBase(c.raw));
    if (isTape) tapes.add(key);
    else ignored.set(c.raw, c.n);
  }
  return { tapes, ignored, hasThickness };
}

/** Resolve, por aresta, se há fita e QUAL fita (nome/cor) — permite fitas diferentes na mesma peça. */
function bandingOf(
  borders: Record<string, unknown> | undefined,
  rules: RhexBandingRules,
): { banding: EdgeBanding; tapes: EdgeTapes } {
  const on = (k: (typeof BORDER_KEYS)[number]): { on: boolean; name: string | null } => {
    const raw = normTape(borders?.[k]);
    if (!raw) return { on: borders?.[k] === true, name: null };
    if (NO_TAPE_WORDS.test(raw)) return { on: false, name: null };
    const isTape = rules.tapes.has(canon(raw));
    return { on: isTape, name: isTape ? (normalizeTapeName(raw) ?? null) : null };
  };
  const t = on("Top");
  const b = on("Bottom");
  const l = on("Left");
  const r = on("Right");
  return {
    banding: { top: t.on, bottom: b.on, left: l.on, right: r.on },
    tapes: { top: t.name, bottom: b.name, left: l.name, right: r.name },
  };
}


function holeKind(depth: number | null, cross: boolean, thickness: number | null): OperationType {
  if (cross) return "THROUGH_HOLE";
  if (depth === null || thickness === null) return "HOLE";
  return depth >= thickness - 0.01 ? "THROUGH_HOLE" : "BLIND_HOLE";
}

const round4 = (v: number) => Math.round(v * 1e4) / 1e4;

/** aplica o fator de escala detectado, preservando null */
const scaled = (v: number | null, k: number): number | null =>
  v === null ? null : k === 1 ? v : round4(v * k);

function jobToOp(job: RhexJob, pieceId: string, thickness: number | null, k: number): CNCOperation | null {
  const depth = scaled(numOrNull(job.Depth), k);
  const cx = scaled(numOrNull(job.CenterX), k);
  const cy = scaled(numOrNull(job.CenterY), k);
  const cross = job.Cross === true;
  const tool = scaled(numOrNull(job.ToolDiameter), k);
  const base = {
    id: uid("op"),
    pieceId,
    depth,
    face: faceOf(job.Face),
    tool: tool && tool > 0 ? `Ø${tool}` : null,
    metadata: {
      strategy: typeof job.Strategy === "string" ? job.Strategy : null,
      cross,
      source: "rhex",
      // O texto original da face é essencial para investigar exportadores SMART
      // que usem convenções diferentes. Não converter unknown para TOP.
      rhexRawFace: typeof job.Face === "string" ? job.Face : null,
      rhexLateralFace: lateralFaceOf(job.Face),
    } as CNCOperation["metadata"],
  };

  const radius = scaled(numOrNull(job.Radius), k);
  if (radius !== null && radius > 0) {
    return {
      ...base,
      type: holeKind(depth, cross, thickness),
      x: cx,
      y: cy,
      width: null,
      height: null,
      diameter: round4(radius * 2),
      angle: null,
    };
  }

  const w = scaled(numOrNull(job.XLength), k);
  const h = scaled(numOrNull(job.YLength), k);
  if (w === null || h === null) return null;
  const minSide = Math.min(w, h);
  const type: OperationType = cross ? "INNER_CUT" : minSide <= 20 ? "CHANNEL" : "POCKET";
  return {
    ...base,
    type,
    x: cx !== null ? round4(cx - w / 2) : null,
    y: cy !== null ? round4(cy - h / 2) : null,
    width: w,
    height: h,
    diameter: null,
    angle: type === "CHANNEL" ? (w >= h ? 0 : 90) : null,
  };
}

/* ---------------------------------------------------------------------------
 * Usinagem de contorno (.rhex)
 *
 * O SMART/Gabster descreve o contorno real da peça em Contour ou Contours (Vertices /
 * Points), em coordenadas locais e na mesma unidade das demais medidas, e pode
 * declarar um Job de contorno (Strategy "Contour"/"Contorno"/"Perfil") sem
 * Radius nem X/YLength — antes esse Job era descartado como "sem geometria".
 *
 * Regras aplicadas:
 *  - vértices convertidos pelo fator de escala e transladados para a origem
 *    inferior-esquerda da peça (mínimo = 0);
 *  - vértices repetidos e o fechamento duplicado são removidos;
 *  - contorno igual ao retângulo da peça não gera operação (corte normal);
 *  - contorno especial gera OUTER_CUT com o polígono em metadata.points;
 *  - profundidade do Job quando existir; caso contrário a espessura da peça
 *    (corte passante). Nada é inventado: sem dado, permanece null.
 * ------------------------------------------------------------------------- */

const CONTOUR_STRATEGY = /contorn|contour|perfil|profile|outline|shape|usinagem\s*de\s*contorno/i;

const CURVE_KEYS = ["Curve", "IsCurve", "Arc", "Bulge", "Radius"];

function verticesOf(contour: unknown): Record<string, unknown>[] {
  if (!contour) return [];
  if (Array.isArray(contour)) return contour as Record<string, unknown>[];
  const o = contour as Record<string, unknown>;
  for (const key of ["Vertices", "Vertexes", "Vertices2D", "Points", "Nodes", "Contour"]) {
    const v = o[key];
    if (Array.isArray(v)) return v as Record<string, unknown>[];
  }
  return [];
}

const coord = (v: Record<string, unknown>, keys: string[]): number | null => {
  for (const k of keys) {
    const n = numOrNull(v[k]);
    if (n !== null) return n;
  }
  return null;
};

export interface RhexContour {
  /** polígono fechado e já suavizado (sem repetir o primeiro ponto), origem inferior-esquerda */
  points: { x: number; y: number }[];
  /** vértices originais do arquivo (sem densificação) */
  vertices: { x: number; y: number }[];
  /** true quando coincide com o retângulo da peça */
  rectangular: boolean;
  /** vértices marcados como curva no arquivo */
  curves: number;
  /** dimensões do retângulo envolvente do contorno */
  bbox: { width: number; height: number };
}

const BULGE_KEYS = ["Bulge", "bulge", "Arc", "ArcFactor", "Curvature"];

export function extractRhexContour(
  part: RhexPart,
  k: number,
  width: number | null,
  height: number | null,
): RhexContour | null {
  const legacy = verticesOf(part.Contour);
  const outlines = Array.isArray(part.Contours) ? part.Contours : [];
  // A single outer profile maps directly to Piece.contour. Several unlabelled rings are ambiguous.
  const raw = legacy.length >= 3 ? legacy : outlines.length === 1 ? verticesOf(outlines[0]) : [];
  if (raw.length < 3) return null;

  const pts: (ContourVertex & { sourceCurve: boolean })[] = [];
  for (const v of raw) {
    const x = coord(v, ["X", "x", "PosX", "CoordX"]);
    const y = coord(v, ["Y", "y", "PosY", "CoordY"]);
    if (x === null || y === null) continue;
    const bulgeKey = BULGE_KEYS.find((key) => typeof v[key] === "number" && Math.abs(v[key] as number) > 1e-6);
    const isCurve = CURVE_KEYS.some(
      (key) => v[key] === true || (typeof v[key] === "number" && Math.abs(v[key] as number) > 1e-6),
    );
    pts.push({
      x: scaled(x, k)!,
      y: scaled(y, k)!,
      curve: isCurve,
      sourceCurve: isCurve,
      bulge: bulgeKey ? (v[bulgeKey] as number) : null,
    });
  }
  if (pts.length < 3) return null;

  // origem inferior-esquerda
  const minX = Math.min(...pts.map((p) => p.x));
  const minY = Math.min(...pts.map((p) => p.y));
  const moved = pts.map((p) => ({ ...p, x: round4(p.x - minX), y: round4(p.y - minY) }));

  // Primeiro classifica cada segmento no fluxo original. O SMART usa pares de
  // pontos coincidentes false/true para abrir/fechar uma curva; removê-los antes
  // desta etapa fazia a spline invadir as retas vizinhas e deformar o perfil.
  const clean: ContourVertex[] = [];
  for (let i = 0; i < moved.length; i++) {
    const p = moved[i]!;
    const next = moved[(i + 1) % moved.length]!;
    const last = clean[clean.length - 1];
    const curveToNext =
      Math.hypot(next.x - p.x, next.y - p.y) >= 0.01 && p.sourceCurve && next.sourceCurve;
    if (last && Math.abs(last.x - p.x) < 0.01 && Math.abs(last.y - p.y) < 0.01) {
      // O segundo ponto coincidente carrega o estado do trecho seguinte.
      last.curve = last.curve === true || p.sourceCurve;
      last.curveToNext = curveToNext;
      // Ponto Curve=false entre coincidentes separa duas curvas distintas:
      // cada uma vira um arco próprio (sem fundir em uma spline única).
      if (!p.sourceCurve) last.arcBreak = true;
      if (p.bulge !== null && p.bulge !== undefined) last.bulge = p.bulge;
      continue;
    }
    clean.push({
      x: p.x,
      y: p.y,
      curve: p.sourceCurve,
      curveToNext,
      arcBreak: !p.sourceCurve,
      bulge: p.bulge ?? null,
    });
  }
  const first = clean[0]!;
  const last = clean[clean.length - 1]!;
  if (clean.length > 3 && Math.abs(first.x - last.x) < 0.01 && Math.abs(first.y - last.y) < 0.01) clean.pop();
  if (clean.length < 3) return null;

  // A curva de fechamento pode começar depois de duplicatas coincidentes.
  const firstRaw = moved.find((p) => Math.abs(p.x - first.x) < 0.01 && Math.abs(p.y - first.y) < 0.01);
  const lastRaw = [...moved].reverse().find((p) => Math.abs(p.x - last.x) < 0.01 && Math.abs(p.y - last.y) < 0.01);
  last.curveToNext = lastRaw?.sourceCurve === true && firstRaw?.sourceCurve === true;

  // Compatibilidade com exportadores antigos que marcam somente um vértice,
  // sem os pares coincidentes usados pelo SMART atual.
  if (!clean.some((p) => p.curveToNext === true) && clean.some((p) => p.curve === true)) {
    for (let i = 0; i < clean.length; i++) {
      const current = clean[i]!;
      const next = clean[(i + 1) % clean.length]!;
      current.curveToNext = current.curve === true || next.curve === true;
    }
  }

  const vertices = clean.map((p) => ({ x: p.x, y: p.y }));
  // curvas suaves: bulge → arco circular; vértice marcado → spline Catmull-Rom
  const curves = clean.filter((p) => p.curveToNext === true || (p.bulge !== null && p.bulge !== undefined)).length;
  const dense = curves > 0 ? smoothContour(clean, true).map((p) => ({ x: round4(p.x), y: round4(p.y) })) : vertices;

  const bw = round4(Math.max(...dense.map((p) => p.x)));
  const bh = round4(Math.max(...dense.map((p) => p.y)));
  const rectangular = curves === 0 && isRectangularContour(vertices, width ?? bw, height ?? bh);

  return { points: dense, vertices, rectangular, curves, bbox: { width: bw, height: bh } };
}


/** Job de contorno: perfil da peça, sem furo (Radius) nem retângulo interno. */
function isContourJob(job: RhexJob, k: number, width: number | null, height: number | null): boolean {
  if (numOrNull(job.Radius) !== null) return false;
  const w = scaled(numOrNull(job.XLength), k);
  const h = scaled(numOrNull(job.YLength), k);
  const strategy = typeof job.Strategy === "string" ? job.Strategy : "";
  if (w === null && h === null) return true;
  if (!CONTOUR_STRATEGY.test(strategy)) return false;
  // Strategy de contorno com retângulo do tamanho da peça = perfil externo
  const near = (a: number | null, b: number | null) => a !== null && b !== null && Math.abs(a - b) <= 1;
  return near(w, width) && near(h, height);
}

function contourOp(
  pieceId: string,
  points: { x: number; y: number }[],
  job: RhexJob | null,
  thickness: number | null,
  k: number,
  derived: boolean,
): CNCOperation {
  const depth = job ? scaled(numOrNull(job.Depth), k) : null;
  const tool = job ? scaled(numOrNull(job.ToolDiameter), k) : null;
  const w = round4(Math.max(...points.map((p) => p.x)) - Math.min(...points.map((p) => p.x)));
  const h = round4(Math.max(...points.map((p) => p.y)) - Math.min(...points.map((p) => p.y)));
  return {
    id: uid("op"),
    pieceId,
    type: "OUTER_CUT",
    x: round4(Math.min(...points.map((p) => p.x))),
    y: round4(Math.min(...points.map((p) => p.y))),
    width: w,
    height: h,
    diameter: null,
    depth: depth ?? thickness,
    angle: null,
    face: job ? faceOf(job.Face) : "unknown",
    tool: tool && tool > 0 ? `Ø${tool}` : null,
    metadata: {
      source: "rhex",
      contour: true,
      derived,
      points: encodePoints(points),
      vertices: points.length,
      strategy: job && typeof job.Strategy === "string" ? job.Strategy : null,
      cross: job ? job.Cross === true : true,
    },
  };
}




export const DEFAULT_GRAIN_MATERIALS = ["Savana"];

const normName = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const materialFamily = (name: string) => normName(name)
  .replace(/[\s_-]*\(?\d+(?:[.,]\d+)?\s*mm\)?$/, "")
  .replace(/[\s_-]+/g, "");
const RHEX_WITHOUT_GRAIN = ["Off White Suave", "Beton Matt", "Beton Matte", "Beton Mate", "Betomate"].map(materialFamily);
const RHEX_WITH_GRAIN = new Set(["Jequitibá Trend", "Jiquitibá Trend"].map(materialFamily));

export interface RhexOptions {
  /** Nomes (trechos) de materiais que sempre têm veio. Ausente = DEFAULT_GRAIN_MATERIALS. */
  grainMaterials?: string[] | undefined;
  /** Famílias adicionais sem veio, comparadas sem o sufixo de espessura. */
  noGrainMaterials?: string[] | undefined;
}

export function parseRhex(data: unknown, fileName: string, options: RhexOptions = {}): PromobResult {
  const file = (data ?? {}) as RhexFile;
  const grainList = (options.grainMaterials ?? DEFAULT_GRAIN_MATERIALS).map(normName).filter(Boolean);
  const noGrain = new Set([...RHEX_WITHOUT_GRAIN, ...(options.noGrainMaterials ?? []).map(materialFamily).filter(Boolean)]);
  const inGrainList = (desc: string | undefined) => {
    const n = normName(desc ?? "");
    return !!n && grainList.some((g) => n.includes(g));
  };
  // A regra por família é aplicada antes da normalização da geometria em Y.
  // Para as demais famílias, preserva a lista do projeto e a indicação do SMART.
  const grouped = new Map<string, RhexMaterial[]>();
  for (const m of file.Materials ?? []) if (m?.Code) grouped.set(String(m.Code), [...(grouped.get(String(m.Code)) ?? []), m]);
  const materials = new Map<string, RhexMaterial>();
  const conflictNotes: string[] = [];
  for (const [code, list] of grouped) {
    const base = list[0]!;
    const family = materialFamily(base.Description ?? "");
    const listed = inGrainList(base.Description);
    const declared = list.some((m) => m.Texture === true);
    const conflict = declared && list.some((m) => m.Texture !== true);
    const brancoTx = /branco\s*_?tx/.test(normName(base.Description ?? "").replace(/_/g, " "));
    const fixed = brancoTx || noGrain.has(family) ? false : RHEX_WITH_GRAIN.has(family) ? true : null;
    const texture = fixed ?? (listed || declared);
    const source = fixed !== null ? "regra por material" : listed ? "lista de materiais com veio" : "indicação do arquivo";
    if (conflict) {
      conflictNotes.push(
        `Material "${(base.Description ?? code).trim()}" (código ${code}) aparece duplicado com e sem veio, importado ${texture ? "COM" : "SEM"} veio pela ${source}.`,
      );
    } else if (fixed !== null && fixed !== declared) {
      conflictNotes.push(`Material "${(base.Description ?? code).trim()}" (código ${code}) importado ${texture ? "COM" : "SEM"} veio pela regra por material.`);
    }
    materials.set(code, { ...base, Texture: texture });
  }

  const scale = detectRhexScale(data);
  const k = scale.factor;

  const warnings: string[] = [...conflictNotes];
  if (k !== 1)
    warnings.push(
      `Unidade detectada automaticamente: ${scale.unit} — todas as medidas foram convertidas para mm (fator ${k}).`,
    );

  const banding = analyzeRhexBanding(data);
  for (const [name, n] of banding.ignored)
    warnings.push(
      `Fita "${name}" ignorada em ${n} borda(s): ${
        banding.hasThickness
          ? "sem espessura de rolo — o arquivo grava o nome do material nas bordas sem fita."
          : "corresponde à descrição do material da chapa, não a uma fita."
      }`,
    );



  const pieces: Piece[] = [];
  let holes = 0;
  let ignoredLateralHoles = 0;
  let rects = 0;
  let contours = 0;
  let client = "";
  let environment = "";
  const thicknessUse = new Map<number, number>();

  (file.Parts ?? []).forEach((part, index) => {
    const mat = part.MaterialCode ? materials.get(String(part.MaterialCode)) : undefined;
    const thickness = scaled(numOrNull(mat?.Thickness), k);
    const width = scaled(numOrNull(part.XLength), k);
    const height = scaled(numOrNull(part.YLength), k);
    // Código da peça = ID único do arquivo (LabelData.smart_14 "ID_Unico"); sem ele, cai para Módulo / Descrição.
    const uniqueId = (part.LabelData?.["smart_14"]?.Value ?? "").trim();
    const code = uniqueId || [part.Module, part.Description].filter(Boolean).join(" / ") || `PEÇA_${index + 1}`;
    const pieceId = uid("pc");
    const quantity = numOrNull(part.Quantity) ?? 1;

    client ||= (part.Client ?? "").trim();
    environment ||= (part.Project ?? "").trim();

    const contour = extractRhexContour(part, k, width, height);
    const unresolvedOutline = !contour && Array.isArray(part.Contours) && part.Contours.length > 0;
    if (unresolvedOutline) {
      warnings.push(`Peça ${code}: campo Contours sem perímetro externo identificável. Confira o perfil antes de usar o plano de corte.`);
    }
    const contourPoints =
      contour && !contour.rectangular
        ? contour.points
        : width !== null && height !== null
          ? [
              { x: 0, y: 0 },
              { x: width, y: 0 },
              { x: width, y: height },
              { x: 0, y: height },
            ]
          : null;

    const operations: CNCOperation[] = [];
    const route = Object.values(part.LabelData ?? {}).find((field) =>
      typeof field?.Description === "string" && normName(field.Description) === "roteiro",
    )?.Value ?? part.LabelData?.["smart_04"]?.Value;
    const bevel: CNCOperation | null = typeof route === "string" && /(?:^|[^A-Z0-9])45GINF(?=$|[^A-Z0-9])/i.test(route)
      ? {
          id: uid("op"), pieceId, type: "CUSTOM", face: "unknown", tool: null,
          x: null, y: null, width: null, height: null, diameter: null, depth: null, angle: null,
          metadata: { source: "rhex", rhexMachining: "45GINF", rhexRoute: route, bevelAngle: 45 },
        }
      : null;
    if (bevel) {
      operations.push(bevel);
      warnings.push(`Peça ${code}: ${RHEX_VBIT_BEVEL_PENDING}`);
    }
    let contourJobs = 0;
    for (const [jobIndex, job] of (part.Jobs ?? []).entries()) {
      // O marcador observado no SMART é uma linha sem profundidade nem
      // ferramenta. Preserve-o como referência, sem promovê-lo a perímetro.
      const vertices = job.Vertices;
      if (bevel && job.Strategy === "Center" && job.Depth === 0 && job.ToolDiameter === 0 &&
          job.Cross === true && job.Face === "Upper" && job.Radius == null &&
          job.XLength == null && job.YLength == null && vertices?.length === 2 &&
          vertices.every((v) => v?.Y === 0 && !v.Curve && !v.Bulge) &&
          vertices.some((v) => v.X === 0) && vertices.some((v) => v.X === part.XLength)) {
        bevel.metadata["rhexBevelReference"] = JSON.stringify(job);
        continue;
      }
      if (isContourJob(job, k, width, height)) {
        if (unresolvedOutline) continue;
        if (!contourPoints) {
          warnings.push(`Peça ${code}: usinagem de contorno declarada, mas sem contorno nem dimensões no arquivo.`);
          continue;
        }
        operations.push(contourOp(pieceId, contourPoints, job, thickness, k, false));
        contourJobs++;
        contours++;
        continue;
      }
      const op = jobToOp(job, pieceId, thickness, k);
      if (!op) {
        warnings.push(`Peça ${code}: operação sem geometria reconhecível (sem Radius nem X/YLength).`);
        continue;
      }
      const lateral = op.metadata["rhexLateralFace"];
      // A tela RHEX original separa ESQUERDO/DIREITO → FUROS. Esses furos
      // representam furação horizontal nas bordas, NÃO furos da face A.
      // Remover somente esses furos ANTES de adicioná-los à peça: eles não
      // entram no editor, no nesting ou em qualquer arquivo CNC posterior.
      // O RHEX original não é alterado; o aviso preserva a referência do Job.
      if (op.diameter !== null && (lateral === "LEFT" || lateral === "RIGHT")) {
        ignoredLateralHoles++;
        const side = lateral === "LEFT" ? "ESQUERDA" : "DIREITA";
        warnings.push(
          `Peça ${code}, Job ${jobIndex + 1}: furo lateral ${side} Ø${op.diameter} mm, profundidade ${op.depth ?? "não informada"} mm, ignorado na importação RHEX (furação horizontal; não incluído no projeto).`,
        );
        continue;
      }
      // Preservar o índice original do Job dos itens realmente importados.
      op.metadata["rhexJobIndex"] = jobIndex;
      if (op.face === "unknown") {
        if (lateral === "LEFT" || lateral === "RIGHT")
          warnings.push(`Peça ${code}, Job ${jobIndex + 1}: usinagem lateral ${lateral} não é furo e foi mantida para revisão, sem face homologada.`);
        else
          warnings.push(`Peça ${code}, Job ${jobIndex + 1}: face RHEX não reconhecida (${JSON.stringify(job.Face ?? null)}); operação mantida sem face homologada.`);
      }
      if (op.diameter !== null) holes++;
      else rects++;
      operations.push(op);
    }

    // Contorno especial sem Job de contorno: gera o perfil de corte a partir do polígono.
    if (contour && !contour.rectangular && contourJobs === 0) {
      operations.push(contourOp(pieceId, contour.points, null, thickness, k, true));
      contours++;
    }

    if (contour && !contour.rectangular) {
      warnings.push(
        `Peça ${code}: usinagem de contorno com ${contour.points.length} vértices${
          contour.curves ? ` (${contour.curves} com curva)` : ""
        } — dimensões envolventes do perfil: ${contour.bbox.width} × ${
          contour.bbox.height
        } mm.`,
      );
      if (
        width !== null &&
        height !== null &&
        (Math.abs(contour.bbox.width - width) > 1 || Math.abs(contour.bbox.height - height) > 1)
      )
        warnings.push(
          `Peça ${code}: contorno (${contour.bbox.width} × ${contour.bbox.height} mm) difere das dimensões declaradas (${width} × ${height} mm) — confira antes de usinar.`,
        );
    }

    if (width === null || height === null) warnings.push(`Peça ${code}: dimensões ausentes no arquivo.`);
    if (thickness === null)
      warnings.push(`Peça ${code}: material "${part.MaterialCode ?? "?"}" sem espessura na lista de materiais.`);
    else thicknessUse.set(thickness, (thicknessUse.get(thickness) ?? 0) + quantity);

    const edges = bandingOf(part.Borders, banding);
    pieces.push(orientPieceToGrainY({
      id: pieceId,
      code,
      name: (part.Description ?? "").trim() || NOT_INFORMED,
      material: (mat?.Description ?? "").trim() || NOT_INFORMED,
      thickness,
      width,
      height,
      quantity,
      // No SMART o veio segue o comprimento da chapa (XLength ≥ YLength).
      // Como a chapa do sistema é vertical, essas peças giram para o veio ficar em Y.
      grainDirection: !mat?.Texture
        ? "none"
        : (numOrNull(mat.XLength) ?? 0) >= (numOrNull(mat.YLength) ?? 0)
          ? "horizontal"
          : "vertical",
      rotationLocked: mat?.Texture === true,
      edgeBanding: edges.banding,
      edgeTapes: edges.tapes,
      module: moduleOfPart(part),
      face: "unknown",
      operations,
      contour: contour && !contour.rectangular ? contour.points : null,
      origin: { file: fileName, line: null, jsonPath: `Parts[${index}]` },
      felderLabelProject: (part.Project ?? "").trim() || null,
    }));
  });

  for (const p of pieces.filter(hasMixedTapes))
    warnings.push(
      `Peça ${p.code}: fitas de bordas diferentes na mesma peça (${
        [...new Set(Object.entries(p.edgeTapes ?? {}).filter(([, v]) => v).map(([, v]) => v as string))].join(" | ")
      }).`,
    );

  // Chapa: espessura predominante entre as peças; dimensões do material correspondente.
  let mainThickness: number | null = null;
  let best = -1;
  for (const [t, n] of thicknessUse) if (n > best) ((best = n), (mainThickness = t));
  const mainMaterial =
    (file.Materials ?? []).find((m) => scaled(numOrNull(m.Thickness), k) === mainThickness) ?? file.Materials?.[0];

  const materialLabel = pieces.find((p) => p.thickness === mainThickness)?.material ?? NOT_INFORMED;

  // Chapa: se o material traz tamanho em outra unidade, aplica o mesmo tipo de correção.
  const sheetW = scaled(numOrNull(mainMaterial?.XLength), k);
  const sheetH = scaled(numOrNull(mainMaterial?.YLength), k);

  return {
    pieces,
    warnings,
    structure: [
      `materiais (${materials.size})`,
      `peças (${pieces.length})`,
      `furos (${holes})`,
      `furos laterais ignorados (${ignoredLateralHoles})`,
      `rasgos/rebaixos (${rects})`,
      `contornos (${contours})`,
      `fitas (${pieces.reduce(
        (n, p) => n + Number(p.edgeBanding.top) + Number(p.edgeBanding.bottom) + Number(p.edgeBanding.left) + Number(p.edgeBanding.right),
        0,
      )} bordas em ${pieces.filter((p) => Object.values(p.edgeBanding).some(Boolean)).length} peças)`,
      `fitas distintas (${
        buildTapeRegistry(pieces).list.map((t) => t.name).join(" | ") || "—"
      })`,
      `espessuras (${[...thicknessUse.keys()].sort((a, b) => a - b).join(" / ") || "—"} mm)`,

      `unidade (${scale.unit}${k === 1 ? "" : ` → mm ×${k}`})`,
    ],
    sheet: { width: sheetW, height: sheetH, thickness: mainThickness },
    client: client || NOT_INFORMED,
    environment: environment || materialLabel,
  };
}

/**
 * Consolida vários arquivos .rhex em um único projeto:
 *  - peças de todos os arquivos (cada uma mantém sua origem);
 *  - materiais/espessuras somados para escolher a chapa predominante;
 *  - avisos prefixados pelo nome do arquivo.
 */
export function parseRhexBatch(files: { data: unknown; name: string }[], options: RhexOptions = {}): PromobResult {
  const results = files.map((f) => ({ name: f.name, res: parseRhex(f.data, f.name, options) }));
  const valid = results.filter((r) => r.res.pieces.length > 0);
  if (valid.length === 0)
    return {
      pieces: [],
      warnings: results.flatMap((r) => r.res.warnings.map((w) => `${r.name}: ${w}`)),
      structure: [],
      sheet: { width: null, height: null, thickness: null },
      client: NOT_INFORMED,
      environment: NOT_INFORMED,
    };
  if (valid.length === 1) return valid[0]!.res;

  const pieces = valid.flatMap((r) => r.res.pieces);
  const warnings = valid.flatMap((r) => r.res.warnings.map((w) => `${r.name}: ${w}`));

  // espessura predominante por quantidade total de peças
  const use = new Map<number, number>();
  for (const p of pieces) if (p.thickness !== null) use.set(p.thickness, (use.get(p.thickness) ?? 0) + p.quantity);
  let mainThickness: number | null = null;
  let best = -1;
  for (const [t, n] of use) if (n > best) ((best = n), (mainThickness = t));

  const sheetSource =
    valid.find((r) => r.res.sheet.thickness === mainThickness && r.res.sheet.width && r.res.sheet.height) ??
    valid.find((r) => r.res.sheet.width && r.res.sheet.height);

  const materials = new Set(pieces.map((p) => p.material).filter((m) => m && m !== NOT_INFORMED));
  const clients = [...new Set(valid.map((r) => r.res.client).filter((c) => c && c !== NOT_INFORMED))];
  const environments = [...new Set(valid.map((r) => r.res.environment).filter((e) => e && e !== NOT_INFORMED))];

  return {
    pieces,
    warnings,
    structure: [
      `arquivos (${valid.length})`,
      `materiais (${materials.size})`,
      `peças (${pieces.length})`,
      `furos (${pieces.reduce((n, p) => n + p.operations.filter((o) => o.diameter !== null).length, 0)})`,
      `rasgos/rebaixos (${pieces.reduce(
        (n, p) => n + p.operations.filter((o) => o.diameter === null && o.type !== "OUTER_CUT").length,
        0,
      )})`,
      `contornos (${pieces.reduce((n, p) => n + p.operations.filter((o) => o.type === "OUTER_CUT").length, 0)})`,
      `espessuras (${[...use.keys()].sort((a, b) => a - b).join(" / ") || "—"} mm)`,
    ],
    sheet: {
      width: sheetSource?.res.sheet.width ?? null,
      height: sheetSource?.res.sheet.height ?? null,
      thickness: mainThickness,
    },
    client: clients.join(" + ") || NOT_INFORMED,
    environment: environments.join(" + ") || NOT_INFORMED,
  };
}

