/**
 * Parser de pós-processadores no formato Vectric/Aspire (.pp).
 * Lê POST_NAME, FILE_EXTENSION, LINE_ENDING, numeração de linha, VARs
 * (modo A = sempre, C = só quando muda; escala "1.3" = 3 casas decimais)
 * e os blocos begin HEADER / FOOTER / RAPID_MOVE / FEED_MOVE /
 * CW_ARC_MOVE / CCW_ARC_MOVE / TOOLCHANGE / NEW_SEGMENT.
 * Gera um PostProcessor compatível com o gerador de .TAP.
 */
import type { PostProcessor } from "./raizen-post";
import type { CncTool } from "./types";

export interface PpVariable {
  mode: "A" | "C";
  decimals: number;
  /** Letra impressa antes do valor (campo de formato da VAR, ex.: X, F, S). */
  letter: string;
}

export interface ParsedVectricPp {
  name: string;
  extension: string;
  lineEnding: string;
  lineNumbering: { start: number; increment: number; maximum: number } | null;
  vars: Record<string, PpVariable>;
  blocks: Record<string, string[]>;
}

/** Variáveis que o sistema sabe preencher. Qualquer outra bloqueia a importação. */
const KNOWN_VARS = new Set([
  "N", "X", "Y", "Z", "I", "J", "F", "FC", "FP", "S", "T",
  "TOOLNAME", "TOOL_DIA", "SAFEZ", "XH", "YH", "ZH",
  "XMIN", "XMAX", "YMIN", "YMAX", "ZMIN", "ZMAX",
  "FILENAME", "DATE", "TIME", "XLENGTH", "YLENGTH", "ZLENGTH",
  "TOOLPATH_NAME", "TOOLPATH_NOTES", "TOOL_NOTES", "DWELL", "POST_NAME",
]);

const REQUIRED_BLOCKS = ["HEADER", "RAPID_MOVE", "FEED_MOVE", "CW_ARC_MOVE", "CCW_ARC_MOVE", "TOOLCHANGE"];

const unquote = (v: string) => v.trim().replace(/^"|"$/g, "");

function parseLineEnding(v: string): string {
  return v.replace(/\[(\d+)\]/g, (_, code) => String.fromCharCode(Number(code)));
}

export function parseVectricPp(source: string): ParsedVectricPp {
  let name = "";
  let extension = "tap";
  let lineEnding = "\r\n";
  let lnStart: number | null = null;
  let lnInc = 1;
  let lnMax = 999999;
  const vars: Record<string, PpVariable> = {};
  const blocks: Record<string, string[]> = {};
  let current: string | null = null;

  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("+")) continue;
    const begin = /^begin\s+(\w+)/i.exec(line);
    if (begin) {
      current = begin[1]!.toUpperCase();
      blocks[current] ??= [];
      continue;
    }
    if (current) {
      // Uma linha inteiramente entre aspas é um registro Vectric; linhas mistas
      // (como G100T"[T]"[X]) e sem aspas são registros literais do pós.
      blocks[current]!.push(/^"[^"]*"$/.test(line) ? line.slice(1, -1) : line);
      continue;
    }
    const varMatch = /^VAR\s+(\w+)\s*=\s*\[(\w+)\|([AC])\|([A-Z]?)[^|\]]*\|(\d+)(?:\.(\d+))?\]/i.exec(line);
    if (varMatch) {
      const token = varMatch[2]!.toUpperCase();
      vars[token] = {
        mode: varMatch[3]!.toUpperCase() as "A" | "C",
        letter: (varMatch[4] || token[0]!).toUpperCase(),
        decimals: varMatch[6] ? Number(varMatch[6]) : 0,
      };
      continue;
    }
    const kv = /^(\w+)\s*=\s*(.*)$/.exec(line);
    if (!kv) continue;
    const key = kv[1]!.toUpperCase();
    const val = kv[2]!.trim();
    if (key === "POST_NAME") name = unquote(val);
    else if (key === "FILE_EXTENSION") extension = unquote(val).replace(/^\./, "").toLowerCase() || "tap";
    else if (key === "LINE_ENDING") lineEnding = parseLineEnding(unquote(val));
    else if (key === "LINE_NUMBER_START") lnStart = Number(val);
    else if (key === "LINE_NUMBER_INCREMENT") lnInc = Number(val) || 1;
    else if (key === "LINE_NUMBER_MAXIMUM") lnMax = Number(val) || 999999;
  }

  if (!name) throw new Error("POST_NAME ausente — não é um pós-processador Vectric válido.");
  const missing = REQUIRED_BLOCKS.filter((b) => !blocks[b]?.length);
  if (missing.length) throw new Error(`Blocos obrigatórios ausentes no pós: ${missing.join(", ")}.`);
  const unknown = new Set<string>();
  for (const tpl of Object.values(blocks).flat())
    for (const m of tpl.matchAll(/\[(\w+)\]/g)) {
      const token = m[1]!.toUpperCase();
      if (!/^\d+$/.test(token) && !KNOWN_VARS.has(token)) unknown.add(token);
    }
  if (unknown.size) throw new Error(`Variáveis não suportadas pelo sistema: ${[...unknown].map((t) => `[${t}]`).join(", ")}.`);

  return {
    name,
    extension,
    lineEnding,
    lineNumbering: lnStart !== null ? { start: lnStart, increment: lnInc, maximum: lnMax } : null,
    vars,
    blocks,
  };
}

export interface PostContext {
  filename?: string;
  tools?: CncTool[];
  safeZ?: number;
  sheet?: { width: number; height: number; thickness: number | null };
  bounds?: { xmin: number; xmax: number; ymin: number; ymax: number; zmin: number; zmax: number };
}

/** Cria um PostProcessor a partir de um .pp Vectric já analisado. */
export function vectricPostProcessor(pp: ParsedVectricPp): PostProcessor {
  let n = pp.lineNumbering?.start ?? 1;
  const lastOut: Record<string, number | string> = {};
  let ctx: PostContext = {};
  let position = { x: 0, y: 0, z: 0 };
  let segmentName: string | undefined;
  let lastTool = 0;
  let lastSpindle = 0;

  const fmt = (token: string, value: number | string): string => {
    if (typeof value === "string") return value;
    const v = pp.vars[token];
    // Variável sem VAR declarada (ex.: [T] em "M6 T[T]"): valor puro, sem letra.
    if (!v) return Number.isInteger(value) ? String(value) : value.toFixed(3);
    const d = v.decimals;
    const s = value.toFixed(d);
    const zero = (0).toFixed(d);
    return `${v.letter}${s === `-${zero}` ? zero : s}`;
  };

  const render = (block: string, values: Record<string, number | string | undefined>): string[] => {
    const out: string[] = [];
    for (const tpl of pp.blocks[block] ?? []) {
      let line = tpl;
      // [91]/[93] são caracteres literais '['/']' no formato Vectric.
      for (const m of tpl.matchAll(/\[(\w+)\]/g)) {
        const token = m[1]!.toUpperCase();
        if (/^\d+$/.test(token)) continue;
        if (token === "N") continue;
        const v = values[token];
        if (v === undefined && !["X", "Y", "Z", "F", "FC", "FP", "I", "J"].includes(token))
          throw new Error(`Valor [${token}] indisponível para o pós ${pp.name}.`);
        const omit = v === undefined || (pp.vars[token]?.mode === "C" && lastOut[token] === v);
        line = line.replace(m[0], omit ? "" : fmt(token, v!));
        if (v !== undefined) lastOut[token] = v;
      }
      line = line.replace(/\[(\d+)\]/g, (_, code) => String.fromCharCode(Number(code)));
      line = line.replace(/\s{2,}/g, " ").trim();
      if (tpl.includes("[N]")) {
        line = line.replace("[N]", `N${n}`);
        n += pp.lineNumbering?.increment ?? 1;
        if (pp.lineNumbering && n > pp.lineNumbering.maximum) n = pp.lineNumbering.start;
      }
      out.push(line);
    }
    return out;
  };

  const base = (tool: number, spindle: number): Record<string, number | string | undefined> => {
    const t = ctx.tools?.find((x) => x.number === tool);
    const now = new Date();
    const pad = (v: number) => String(v).padStart(2, "0");
    return {
      T: tool,
      S: spindle,
      TOOLNAME: (t?.description ?? `T${tool}`).replace(/[()]/g, ""),
      TOOL_DIA: t?.diameter,
      SAFEZ: ctx.safeZ,
      XH: 0,
      YH: 0,
      ZH: ctx.safeZ,
      XMIN: ctx.bounds?.xmin,
      XMAX: ctx.bounds?.xmax,
      YMIN: ctx.bounds?.ymin,
      YMAX: ctx.bounds?.ymax,
      ZMIN: ctx.bounds?.zmin,
      ZMAX: ctx.bounds?.zmax,
      XLENGTH: ctx.sheet?.width,
      YLENGTH: ctx.sheet?.height,
      ZLENGTH: ctx.sheet?.thickness ?? undefined,
      FILENAME: ctx.filename,
      DATE: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
      TIME: `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`,
      TOOLPATH_NAME: segmentName ?? ctx.filename ?? pp.name,
      TOOLPATH_NOTES: "",
      TOOL_NOTES: "",
      DWELL: 0,
      POST_NAME: pp.name,
    };
  };

  // Vectric: FIRST_* é usado quando o tipo de movimento muda (ex.: G0 → G1),
  // pois os blocos seguintes podem omitir o código G (modal).
  let lastMotion = "";
  let lastFeed: number | undefined;
  const motion = (kind: string, first: string, normal: string, vals: Record<string, number | string | undefined>, f?: number) => {
    const needFirst = lastMotion !== kind || (f !== undefined && f !== lastFeed);
    const block = needFirst && pp.blocks[first]?.length ? first : normal;
    const tpl = (pp.blocks[block] ?? []).join(" ");
    const line = render(block, vals)[0] ?? "";
    if (/\[F[CP]?\]/i.test(tpl) && f !== undefined) lastFeed = f;
    lastMotion = kind;
    return line;
  };

  const post: PostProcessor = {
    name: pp.name,
    extension: pp.extension,
    lineEnding: pp.lineEnding,
    header: (t, s) => { lastTool = t; lastSpindle = s; lastMotion = ""; position = { x: 0, y: 0, z: ctx.safeZ ?? 0 }; return render("HEADER", { ...base(t, s), X: position.x, Y: position.y, Z: position.z }); },
    toolChange: (t, s) => { lastTool = t; lastSpindle = s; lastMotion = ""; return render("TOOLCHANGE", { ...base(t, s), X: position.x, Y: position.y, Z: position.z }); },
    segment: (name) => {
      segmentName = name;
      return pp.blocks["NEW_SEGMENT"]?.length ? render("NEW_SEGMENT", { ...base(lastTool, lastSpindle), X: position.x, Y: position.y, Z: position.z }) : [];
    },
    rapid: (x, y, z) => { position = { x, y, z: z ?? position.z }; return motion("G0", "RAPID_MOVE", "RAPID_MOVE", { X: x, Y: y, Z: z ?? undefined }); },
    feed: (x, y, z, f) => { position = { x, y, z }; return motion("G1", "FIRST_FEED_MOVE", "FEED_MOVE", { X: x, Y: y, Z: z, F: f, FC: f, FP: f }, f); },
    arc: (cw, x, y, i, j, f) => {
      position = { ...position, x, y };
      return cw
        ? motion("G2", "FIRST_CW_ARC_MOVE", "CW_ARC_MOVE", { X: x, Y: y, I: i, J: j, F: f, FC: f }, f)
        : motion("G3", "FIRST_CCW_ARC_MOVE", "CCW_ARC_MOVE", { X: x, Y: y, I: i, J: j, F: f, FC: f }, f);
    },
    footer: () => render("FOOTER", base(0, 0)),
    endMark: "",
    emitOriginComment: false,
  };
  post.setContext = (c: PostContext) => {
    ctx = { ...ctx, ...c };
  };
  return post;
}
