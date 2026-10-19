/**
 * Gerador de etiquetas de produção (padrão de fábrica — referência ETQ).
 * Cada etiqueta identifica UMA instância de peça: cliente, projeto, módulo,
 * peça, dimensões (C x L x E), croqui com cotas e fitas de borda, chapa/material.
 * Saída em SVG (1 etiqueta) e HTML paginado A4 para impressão/PDF.
 */
import type { CNCOperation, NestingResult, Piece, Project } from "./types";
import { buildTapeRegistry, distinctTapes, pieceTapes, tapeKey, type EdgeTapes, type TapeRegistry } from "./tapes";
import { PRINT_TECHNICAL_PALETTE as PALETTE } from "./visual-palette";
import { sheetName } from "./sheet-naming";
import { detectOffcuts } from "./offcuts";
import { encodeOffcutBarcode } from "./offcut-barcode";
import QRCode from "qrcode";

export interface LabelData {
  key: string;
  client: string;
  project: string;
  module: string;
  piece: string;
  /** código original da peça (usado no código de barras) */
  code: string;
  length: number | null;
  width: number | null;
  thickness: number | null;
  material: string;
  sheetLabel: string;
  instanceLabel: string;
  banding: { top: boolean; bottom: boolean; left: boolean; right: boolean };
  /** nome da fita de cada aresta — permite fitas de cores diferentes na mesma peça */
  tapes?: EdgeTapes;
  /** cor de traço por aresta (derivada do registro de fitas do projeto) */
  tapeColors?: { top: string; bottom: string; left: string; right: string };
  /** fitas distintas usadas nesta peça (para a legenda) */
  tapeList?: { name: string; color: string }[];
  grain: string;
  /** operações CNC em coordenadas locais da peça (mm), para o croqui */
  operations: CNCOperation[];
  /** contorno real da peça (usinagem de contorno), coordenadas locais mm */
  contour?: { x: number; y: number }[] | null;
}


/** Padrão de bobina de fábrica. */
export const DEFAULT_LABEL_SIZE = { widthMm: 100, heightMm: 70 } as const;

export interface LabelOptions {
  /** desenha o croqui da peça com cotas e fitas */
  showSketch?: boolean;
  /** texto de rodapé (empresa) */
  company?: string;
  /** largura física da etiqueta (mm) */
  widthMm?: number;
  /** altura física da etiqueta (mm) */
  heightMm?: number;
  /** "roll" = bobina (1 etiqueta por página); "a4" = grade em folha A4 */
  layout?: "roll" | "a4";
  /** margem interna / espaçamento (mm) */
  marginMm?: number;
  /** distância entre etiquetas na folha A4 */
  gapMm?: number;
  /** margem da página A4 */
  pageMarginMm?: number;
  /** campos opcionais; ausente mantém todos visíveis */
  visibleFields?: Partial<Record<LabelField, boolean>>;
  /** logo em Data URL para incorporar na etiqueta e na impressão */
  logoDataUrl?: string;
  /** Deslocamentos em mm relativos à posição original; X para a direita, Y para baixo. */
  offsets?: Partial<Record<LabelElement, { x: number; y: number }>>;
  /** Tamanhos em mm do logo, QR Code e código de barras; ausente usa os padrões. */
  sizes?: LabelSizes;
}

export interface LabelSizes {
  logo?: { w?: number; h?: number };
  qrcode?: number;
  barcode?: { w?: number; h?: number };
}
export type LabelSizesConfig = { logo: { w: number; h: number }; qrcode: number; barcode: { w: number; h: number } };

/** Padrões maiores para logo, QR Code e código de barras (mm). */
export const DEFAULT_LABEL_SIZES: LabelSizesConfig = { logo: { w: 22, h: 22 }, qrcode: 20, barcode: { w: 36, h: 10 } };

/** Completa tamanhos ausentes ou inválidos com os padrões e limita valores absurdos. */
export function normalizeLabelSizes(sizes?: LabelSizes): LabelSizesConfig {
  const mm = (value: number | undefined, def: number, max: number) =>
    Number.isFinite(value) ? Math.min(max, Math.max(2, value as number)) : def;
  return {
    logo: {
      w: mm(sizes?.logo?.w, DEFAULT_LABEL_SIZES.logo.w, 200),
      h: mm(sizes?.logo?.h, DEFAULT_LABEL_SIZES.logo.h, 200),
    },
    qrcode: mm(sizes?.qrcode, DEFAULT_LABEL_SIZES.qrcode, 200),
    barcode: {
      w: mm(sizes?.barcode?.w, DEFAULT_LABEL_SIZES.barcode.w, 200),
      h: mm(sizes?.barcode?.h, DEFAULT_LABEL_SIZES.barcode.h, 60),
    },
  };
}

export const LABEL_FIELDS = ["client", "project", "module", "piece", "dimensions", "sheet", "material", "tapes", "barcode", "qrcode", "company", "logo", "sketch"] as const;
export type LabelField = (typeof LABEL_FIELDS)[number];
export const LABEL_ELEMENTS = ["client", "sheet", "instance", "project", "module", "piece", "dimensions", "material", "tapes", "company", "sketch", "logo", "barcode", "qrcode"] as const;
export type LabelElement = (typeof LABEL_ELEMENTS)[number];


function esc(s: string): string {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Cabeçalho mostra "Chapa" + número sequencial em negrito; sem número, usa o nome completo. */
function sheetLabelParts(sheetLabel: string): string {
  const match = /(\d{1,2})\s*$/.exec(sheetLabel);
  if (!match || !match[1]) return esc(sheetLabel);
  return `Chapa <tspan font-weight="700">${esc(match[1])}</tspan>`;
}

function letterFor(index: number): string {
  let n = index;
  let out = "";
  do {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
}

/** Letra de cada peça pela ordem da lista do projeto (A, B, ..., Z, AA...). */
export function pieceLetters(pieces: Piece[]): Map<string, string> {
  const letters = new Map<string, string>();
  pieces.forEach((p, i) => letters.set(p.id, letterFor(i)));
  return letters;
}

/** Código do canto superior direito da etiqueta (ex.: "2.S") — fonte única para etiqueta e caneta CNC. */
export function instanceCode(letters: Map<string, string>, pieceId: string, copyIndex: number): string {
  return `${copyIndex + 1}.${letters.get(pieceId) ?? "A"}`;
}

function moduleOf(piece: Piece): string {
  // 1) Módulo vindo do arquivo importado (SMART/Gabster: Module + LabelData.smart_03; Promob: MODULO/MODULO_DESCRICAO)
  const m = piece.module;
  if (m) {
    const num = (m.number ?? "").trim();
    const desc = (m.description ?? "").trim();
    if (num && desc) return `${num} - ${desc}`;
    if (num || desc) return num || desc;
  }
  // 2) Metadata de operação (importações legadas)
  const meta = piece.operations[0]?.metadata;
  const fromMeta = meta && (meta["modulo"] ?? meta["module"] ?? meta["MODULO"]);
  if (fromMeta) return String(fromMeta);
  return "—";
}

/** Remove códigos de fita (F0.45, E0.45, D0.45, T0.45...) da descrição exibida na etiqueta. */
function stripEdgeCodes(name: string): string {
  const stripped = name.replace(
    /(?:(?<=^|[\s\d._\-/])[FTED]\d+(?:[.,]\d+)?(?=[\s._\-/FTED]|$)[\s,]*)+/g,
    (run) => {
      const tokens = run.match(/[FTED]\d+(?:[.,]\d+)?/g) ?? [];
      return tokens.length >= 2 || (tokens.length === 1 && /[.,]/.test(tokens[0]!)) ? "" : run;
    },
  );
  return stripped.replace(/\s{2,}/g, " ").trim();
}

/** Remove macros do Promob não preenchidas (ex.: "#DESC_AMB#!#DESC_AGR#") e separadores residuais. */
function stripPromobMacros(name: string): string {
  return name
    .replace(/#[A-Za-z_]+#/g, " ")
    .replace(/[\s!|]+/g, " ")
    .trim();
}

/** Evita duplicar a descrição quando ela já aparece no código (ex.: "1401 / AILAT_GAV_DIR - AILAT_GAV_DIR"). */
function dedupePieceLabel(code: string, name: string | null | undefined): string {
  const c = (code || "").trim();
  const n = stripEdgeCodes(stripPromobMacros((name || "").trim()));
  if (!c) return n || "—";
  if (!n || n === c) return c;
  const norm = (s: string) => s.replace(/[\s_\-\/]+/g, "").toUpperCase();
  if (norm(c).includes(norm(n))) return c;
  if (norm(n).includes(norm(c))) return n;
  return `${c} - ${n}`;
}

/** Constrói a lista de etiquetas: usa o nesting quando existir (chapa real), senão a lista de peças. */
export function buildLabels(project: Project, pieces: Piece[], nesting: NestingResult | null): LabelData[] {
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const tapeReg: TapeRegistry = buildTapeRegistry(pieces);
  const s = project.settings.sheet;
  const out: LabelData[] = [];

  const base = (p: Piece, sheetLabel: string, instanceLabel: string, key: string): LabelData => ({
    key,
    client: project.client || "—",
    project: project.name || "—",
    module: moduleOf(p),
    piece: dedupePieceLabel(p.code, p.name),
    code: p.code,
    length: p.width,
    width: p.height,
    thickness: p.thickness ?? s.thickness ?? null,
    material: p.material || s.material || "—",
    sheetLabel,
    instanceLabel,
    banding: p.edgeBanding,
    tapes: pieceTapes(p),
    tapeColors: {
      top: tapeReg.color(pieceTapes(p).top),
      bottom: tapeReg.color(pieceTapes(p).bottom),
      left: tapeReg.color(pieceTapes(p).left),
      right: tapeReg.color(pieceTapes(p).right),
    },
    tapeList: distinctTapes(p).map((name) => ({ name, color: tapeReg.color(name) })),
    grain: p.grainDirection,
    operations: p.operations,
    contour: p.contour ?? null,
  });

  if (nesting && nesting.sheets.length) {
    const letters = new Map<string, string>();
    pieces.forEach((p, i) => letters.set(p.id, letterFor(i)));
    for (const sheet of nesting.sheets) {
      sheet.items.forEach((it) => {
        const p = byId.get(it.pieceId);
        if (!p) return;
        out.push(
          base(
            p,
            sheetName(sheet),
            `${it.copyIndex + 1}.${letters.get(p.id) ?? "A"}`,
            `${sheet.index}-${it.instanceId}`,
          ),
        );
      });
      // Etiquetas das sobras detectadas (mesma numeração do .TAP: SOBRA 01, 02...).
      detectOffcuts([sheet], s).forEach((d, i) => {
        const code = `SOBRA ${String(i + 1).padStart(2, "0")}`;
        out.push({
          key: `${sheet.index}-sobra-${d.key}`,
          client: project.client || "—",
          project: project.name || "—",
          module: "SOBRA",
          piece: `${code} — ${d.width} × ${d.height} mm`,
          code: `S${sheet.index}${String(i + 1).padStart(2, "0")}${d.width}${d.height}`,
          length: d.width,
          width: d.height,
          thickness: d.thickness ?? s.thickness ?? null,
          material: d.material || s.material || "—",
          sheetLabel: sheetName(sheet),
          instanceLabel: code,
          banding: { top: false, bottom: false, left: false, right: false },
          grain: "none",
          operations: [],
          contour: null,
        });
      });
    }
    return out;
  }

  pieces.forEach((p, i) => {
    const qty = Math.max(1, p.quantity || 1);
    for (let c = 0; c < qty; c++) {
      out.push(base(p, "Chapa —", `${c + 1}.${letterFor(i)}`, `${p.id}-${c}`));
    }
  });
  return out;
}

const W = 1000;

/** Altura do canvas SVG proporcional à etiqueta física (largura fixa em 1000 unidades). */
function canvasHeight(widthMm: number, heightMm: number): number {
  const ratio = heightMm > 0 && widthMm > 0 ? heightMm / widthMm : 0.5;
  return Math.round(W * ratio);
}

const HOLE_COLOR = PALETTE.hole;
const GROOVE_COLOR = PALETTE.slot;
const EDGE_COLOR = PALETTE.banding;
const GROOVE_TYPES = new Set(["SLOT", "CHANNEL", "POCKET", "RECESS", "INNER_CUT"]);
const HOLE_TYPES = new Set(["HOLE", "THROUGH_HOLE", "BLIND_HOLE", "DRILLING", "HINGE", "MINIFIX", "DOWEL"]);

/** Furos e rasgos em coordenadas locais da peça (origem inferior-esquerda), mapeados para o croqui. */
function featuresSvg(
  ops: CNCOperation[],
  x: number,
  y: number,
  h: number,
  k: number,
): string {
  const out: string[] = [];
  const px = (mm: number) => x + mm * k;
  const py = (mm: number) => y + h - mm * k;

  for (const op of ops) {
    if (op.x == null || op.y == null) continue;

    if (HOLE_TYPES.has(op.type)) {
      const r = Math.max(1.2, ((op.diameter ?? 8) / 2) * k);
      out.push(
        `<circle cx="${px(op.x).toFixed(2)}" cy="${py(op.y).toFixed(2)}" r="${r.toFixed(
          2,
        )}" fill="none" stroke="${HOLE_COLOR}" stroke-width="1.6" />`,
      );
      continue;
    }

    if (GROOVE_TYPES.has(op.type)) {
      const gw = op.width ?? 0;
      const gh = op.height ?? 0;
      if (!gw && !gh) continue;
      const horizontal = gw >= gh;
      const thickness = Math.max(1.5, (horizontal ? gh : gw) * k);
      const x1 = px(op.x);
      const y1 = py(op.y);
      const x2 = px(op.x + gw);
      const y2 = py(op.y + gh);
      const cx = (x1 + x2) / 2;
      const cy = (y1 + y2) / 2;
      const seg = horizontal
        ? { x1, y1: cy, x2, y2: cy }
        : { x1: cx, y1, x2: cx, y2 };
      out.push(
        `<line x1="${seg.x1.toFixed(2)}" y1="${seg.y1.toFixed(2)}" x2="${seg.x2.toFixed(2)}" y2="${seg.y2.toFixed(
          2,
        )}" stroke="${GROOVE_COLOR}" stroke-width="${thickness.toFixed(2)}" stroke-linecap="butt" />`,
      );
    }
  }
  return out.join("\n");
}

function sketchSvg(d: LabelData, box: { x: number; y: number; w: number; h: number }): string {
  const pw = d.length ?? 0;
  const ph = d.width ?? 0;
  if (!pw || !ph || box.h < 40) return "";
  const k = Math.min(box.w / pw, box.h / ph);
  const w = pw * k;
  const h = ph * k;
  const x = box.x + (box.w - w) / 2;
  const y = box.y + (box.h - h) / 2;
  const bands: string[] = [];
  const grainMark = (() => {
    if (d.grain !== "horizontal" && d.grain !== "vertical") return "";
    const horizontal = d.grain === "horizontal";
    const span = Math.min(horizontal ? w * 0.42 : h * 0.42, 150);
    const cx = x + w / 2;
    const cy = y + h / 2;
    const x1 = horizontal ? cx - span / 2 : cx;
    const y1 = horizontal ? cy : cy + span / 2;
    const x2 = horizontal ? cx + span / 2 : cx;
    const y2 = horizontal ? cy : cy - span / 2;
    const head = Math.min(15, Math.max(8, span * 0.12));
    const arrowHeads = horizontal
      ? `<path d="M ${(x1 + head).toFixed(2)} ${(y1 - head * 0.65).toFixed(2)} L ${x1.toFixed(2)} ${y1.toFixed(2)} L ${(x1 + head).toFixed(2)} ${(y1 + head * 0.65).toFixed(2)} M ${(x2 - head).toFixed(2)} ${(y2 - head * 0.65).toFixed(2)} L ${x2.toFixed(2)} ${y2.toFixed(2)} L ${(x2 - head).toFixed(2)} ${(y2 + head * 0.65).toFixed(2)}" />`
      : `<path d="M ${(x1 - head * 0.65).toFixed(2)} ${(y1 - head).toFixed(2)} L ${x1.toFixed(2)} ${y1.toFixed(2)} L ${(x1 + head * 0.65).toFixed(2)} ${(y1 - head).toFixed(2)} M ${(x2 - head * 0.65).toFixed(2)} ${(y2 + head).toFixed(2)} L ${x2.toFixed(2)} ${y2.toFixed(2)} L ${(x2 + head * 0.65).toFixed(2)} ${(y2 + head).toFixed(2)}" />`;
    return `<g fill="none" stroke="${PALETTE.grain}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
<line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" />
${arrowHeads}
</g>`;
  })();
  const tapeCode = (name: string | null | undefined) =>
    name && /\b(branc[oa]|white)\b/i.test(name.normalize("NFD").replace(/[\u0300-\u036f]/g, "")) ? "B1" : "B2";
  const col = (k: "top" | "bottom" | "left" | "right") => d.tapeColors?.[k] ?? EDGE_COLOR;
  const mark = (edge: "top" | "bottom" | "left" | "right", tx: number, ty: number, rotate = false) => {
    const code = tapeCode(d.tapes?.[edge]);
    const color = code === "B1" ? PALETTE.ink : col(edge);
    const transform = rotate ? ` transform="rotate(-90 ${tx.toFixed(2)} ${ty.toFixed(2)})"` : "";
    return `<text x="${tx.toFixed(2)}" y="${ty.toFixed(2)}" text-anchor="middle" dominant-baseline="middle" font-size="24" font-weight="700" fill="${color}" paint-order="stroke" stroke="${PALETTE.surface}" stroke-width="5"${transform}>${code}</text>`;
  };
  // As siglas das fitas ficam fora do contorno, seguindo o padrão da etiqueta de fábrica.
  if (d.banding.top) bands.push(mark("top", x + w / 2, y - 15));
  if (d.banding.bottom) bands.push(mark("bottom", x + w / 2, y + h + 15));
  if (d.banding.left) bands.push(mark("left", x - 15, y + h / 2, true));
  if (d.banding.right) bands.push(mark("right", x + w + 15, y + h / 2, true));

  // Usinagem de contorno: perfil real desenhado sobre o retângulo envolvente
  const contour =
    d.contour && d.contour.length >= 3
      ? `<polygon points="${d.contour
          .map((p) => `${(x + p.x * k).toFixed(2)},${(y + h - p.y * k).toFixed(2)}`)
           .join(" ")}" fill="none" stroke="${PALETTE.ink}" stroke-width="2.5" />`
      : "";

  return `<g>
<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(
    2,
   )}" fill="none" stroke="${PALETTE.ink}" stroke-width="${contour ? "1.2" : "2.5"}"${contour ? ' stroke-dasharray="8 6"' : ""} />
${contour}
${featuresSvg(d.operations, x, y, h, k)}
${grainMark}
${bands.join("\n")}
<text x="${(x + w / 2).toFixed(2)}" y="${(y - (d.banding.top ? 39 : 8)).toFixed(2)}" text-anchor="middle" font-size="26" fill="${PALETTE.ink}">${pw}</text>
<text transform="translate(${(x - (d.banding.left ? 39 : 10)).toFixed(2)} ${(y + h / 2).toFixed(
    2,
   )}) rotate(-90)" text-anchor="middle" font-size="26" fill="${PALETTE.ink}">${ph}</text>

</g>`;
}


/** Uma etiqueta em SVG, proporcional às dimensões físicas configuradas (padrão 100 x 70 mm). */
/** Padrões de barras Code 128 (valores 0-106; o último é o STOP). */
const CODE128_PATTERNS = [
  "212222","222122","222221","121223","121322","131222","122213","122312","132212","221213",
  "221312","231212","112232","122132","122231","113222","123122","123221","223211","221132",
  "221231","213212","223112","312131","311222","321122","321221","312212","322112","322211",
  "212123","212321","232121","111323","131123","131321","112313","132113","132311","211313",
  "231113","231311","112133","112331","132131","113123","113321","133121","313121","211331",
  "231131","213113","213311","213131","311123","311321","331121","312113","312311","332111",
  "314111","221411","431111","111224","111422","121124","121421","141122","141221","112214",
  "112412","122114","122411","142112","142211","241211","221114","413111","241112","134111",
  "111242","121142","121241","114212","124112","124211","411212","421112","421211","212141",
  "214121","412121","111143","111341","131141","114113","114311","411113","411311","113141",
  "114131","311141","411131","211412","211214","211232","2331112",
];

/**
 * Gera SVG de código de barras Code 128-B para o número da peça.
 * Aceita ASCII 32-126; caracteres fora da faixa são substituídos por espaço.
 */
function barcodeSvg(value: string, x: number, y: number, w: number, h: number): string {
  const clean = (value || "").trim();
  if (!clean) return "";
  const codes: number[] = [104]; // Start B
  for (const ch of clean) {
    const n = ch.charCodeAt(0);
    codes.push(n >= 32 && n <= 126 ? n - 32 : 0);
  }
  let checksum = codes[0] ?? 104;
  for (let i = 1; i < codes.length; i++) checksum += (codes[i] ?? 0) * i;
  codes.push(checksum % 103, 106); // checksum + STOP

  const modules = codes.reduce((acc, c) => acc + (c === 106 ? 13 : 11), 0);
  const mw = Math.min(2.4, w / modules);
  const totalW = modules * mw;
  const startX = x + (w - totalW);
  const rects: string[] = [];
  let cx = startX;
  for (const code of codes) {
    const pat = CODE128_PATTERNS[code] ?? "212222";
    for (let i = 0; i < pat.length; i += 2) {
      const barW = Number(pat[i]) * mw;
      rects.push(`<rect x="${cx.toFixed(2)}" y="${y}" width="${barW.toFixed(2)}" height="${h}" fill="${PALETTE.ink}" />`);
      cx += barW + Number(pat[i + 1] ?? 0) * mw;
    }
  }
  return `<g data-barcode="${esc(clean)}">${rects.join("")}</g>`;
}

/** QR Code vetorial (nível M) com o ID único da peça. */
export function qrSvg(value: string, x: number, y: number, size: number): string {
  const clean = (value || "").trim();
  if (!clean) return "";
  const qr = QRCode.create(clean, { errorCorrectionLevel: "M" });
  const n = qr.modules.size;
  const m = size / n;
  const parts: string[] = [];
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++)
      if (qr.modules.get(r, c)) parts.push(`M${(x + c * m).toFixed(2)} ${(y + r * m).toFixed(2)}h${m.toFixed(2)}v${m.toFixed(2)}h-${m.toFixed(2)}z`);
  return `<path data-qr="${esc(clean)}" d="${parts.join("")}" fill="${PALETTE.ink}" />`;
}

/** Etiqueta de sobra: SOBRA, material e medida em destaque + código de barras. */
function offcutLabelSvg(d: LabelData, H: number, margin: number, innerH: number, widthMm: number, sizes: LabelSizes): string {
  const size = normalizeLabelSizes(sizes);
  const scale = W / widthMm;
  const k = Math.min(1, Math.max(0.6, innerH / 650));
  // Não repetir a espessura se o cadastro já usa "Jequitibá Trend 25mm".
  const hasThicknessSuffix = d.thickness != null &&
    new RegExp(`\\b${d.thickness}\\s*mm\\s*/**
 * Gerador de etiquetas de produção (padrão de fábrica — referência ETQ).
 * Cada etiqueta identifica UMA instância de peça: cliente, projeto, módulo,
 * peça, dimensões (C x L x E), croqui com cotas e fitas de borda, chapa/material.
 * Saída em SVG (1 etiqueta) e HTML paginado A4 para impressão/PDF.
 */
import type { CNCOperation, NestingResult, Piece, Project } from "./types";
import { buildTapeRegistry, distinctTapes, pieceTapes, tapeKey, type EdgeTapes, type TapeRegistry } from "./tapes";
import { PRINT_TECHNICAL_PALETTE as PALETTE } from "./visual-palette";
import { sheetName } from "./sheet-naming";
import { detectOffcuts } from "./offcuts";
import { encodeOffcutBarcode } from "./offcut-barcode";
import QRCode from "qrcode";

export interface LabelData {
  key: string;
  client: string;
  project: string;
  module: string;
  piece: string;
  /** código original da peça (usado no código de barras) */
  code: string;
  length: number | null;
  width: number | null;
  thickness: number | null;
  material: string;
  sheetLabel: string;
  instanceLabel: string;
  banding: { top: boolean; bottom: boolean; left: boolean; right: boolean };
  /** nome da fita de cada aresta — permite fitas de cores diferentes na mesma peça */
  tapes?: EdgeTapes;
  /** cor de traço por aresta (derivada do registro de fitas do projeto) */
  tapeColors?: { top: string; bottom: string; left: string; right: string };
  /** fitas distintas usadas nesta peça (para a legenda) */
  tapeList?: { name: string; color: string }[];
  grain: string;
  /** operações CNC em coordenadas locais da peça (mm), para o croqui */
  operations: CNCOperation[];
  /** contorno real da peça (usinagem de contorno), coordenadas locais mm */
  contour?: { x: number; y: number }[] | null;
}


/** Padrão de bobina de fábrica. */
export const DEFAULT_LABEL_SIZE = { widthMm: 100, heightMm: 70 } as const;

export interface LabelOptions {
  /** desenha o croqui da peça com cotas e fitas */
  showSketch?: boolean;
  /** texto de rodapé (empresa) */
  company?: string;
  /** largura física da etiqueta (mm) */
  widthMm?: number;
  /** altura física da etiqueta (mm) */
  heightMm?: number;
  /** "roll" = bobina (1 etiqueta por página); "a4" = grade em folha A4 */
  layout?: "roll" | "a4";
  /** margem interna / espaçamento (mm) */
  marginMm?: number;
  /** distância entre etiquetas na folha A4 */
  gapMm?: number;
  /** margem da página A4 */
  pageMarginMm?: number;
  /** campos opcionais; ausente mantém todos visíveis */
  visibleFields?: Partial<Record<LabelField, boolean>>;
  /** logo em Data URL para incorporar na etiqueta e na impressão */
  logoDataUrl?: string;
  /** Deslocamentos em mm relativos à posição original; X para a direita, Y para baixo. */
  offsets?: Partial<Record<LabelElement, { x: number; y: number }>>;
  /** Tamanhos em mm do logo, QR Code e código de barras; ausente usa os padrões. */
  sizes?: LabelSizes;
}

export interface LabelSizes {
  logo?: { w?: number; h?: number };
  qrcode?: number;
  barcode?: { w?: number; h?: number };
}
export type LabelSizesConfig = { logo: { w: number; h: number }; qrcode: number; barcode: { w: number; h: number } };

/** Padrões maiores para logo, QR Code e código de barras (mm). */
export const DEFAULT_LABEL_SIZES: LabelSizesConfig = { logo: { w: 22, h: 22 }, qrcode: 20, barcode: { w: 36, h: 10 } };

/** Completa tamanhos ausentes ou inválidos com os padrões e limita valores absurdos. */
export function normalizeLabelSizes(sizes?: LabelSizes): LabelSizesConfig {
  const mm = (value: number | undefined, def: number, max: number) =>
    Number.isFinite(value) ? Math.min(max, Math.max(2, value as number)) : def;
  return {
    logo: {
      w: mm(sizes?.logo?.w, DEFAULT_LABEL_SIZES.logo.w, 200),
      h: mm(sizes?.logo?.h, DEFAULT_LABEL_SIZES.logo.h, 200),
    },
    qrcode: mm(sizes?.qrcode, DEFAULT_LABEL_SIZES.qrcode, 200),
    barcode: {
      w: mm(sizes?.barcode?.w, DEFAULT_LABEL_SIZES.barcode.w, 200),
      h: mm(sizes?.barcode?.h, DEFAULT_LABEL_SIZES.barcode.h, 60),
    },
  };
}

export const LABEL_FIELDS = ["client", "project", "module", "piece", "dimensions", "sheet", "material", "tapes", "barcode", "qrcode", "company", "logo", "sketch"] as const;
export type LabelField = (typeof LABEL_FIELDS)[number];
export const LABEL_ELEMENTS = ["client", "sheet", "instance", "project", "module", "piece", "dimensions", "material", "tapes", "company", "sketch", "logo", "barcode", "qrcode"] as const;
export type LabelElement = (typeof LABEL_ELEMENTS)[number];


function esc(s: string): string {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Cabeçalho mostra "Chapa" + número sequencial em negrito; sem número, usa o nome completo. */
function sheetLabelParts(sheetLabel: string): string {
  const match = /(\d{1,2})\s*$/.exec(sheetLabel);
  if (!match || !match[1]) return esc(sheetLabel);
  return `Chapa <tspan font-weight="700">${esc(match[1])}</tspan>`;
}

function letterFor(index: number): string {
  let n = index;
  let out = "";
  do {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
}

/** Letra de cada peça pela ordem da lista do projeto (A, B, ..., Z, AA...). */
export function pieceLetters(pieces: Piece[]): Map<string, string> {
  const letters = new Map<string, string>();
  pieces.forEach((p, i) => letters.set(p.id, letterFor(i)));
  return letters;
}

/** Código do canto superior direito da etiqueta (ex.: "2.S") — fonte única para etiqueta e caneta CNC. */
export function instanceCode(letters: Map<string, string>, pieceId: string, copyIndex: number): string {
  return `${copyIndex + 1}.${letters.get(pieceId) ?? "A"}`;
}

function moduleOf(piece: Piece): string {
  // 1) Módulo vindo do arquivo importado (SMART/Gabster: Module + LabelData.smart_03; Promob: MODULO/MODULO_DESCRICAO)
  const m = piece.module;
  if (m) {
    const num = (m.number ?? "").trim();
    const desc = (m.description ?? "").trim();
    if (num && desc) return `${num} - ${desc}`;
    if (num || desc) return num || desc;
  }
  // 2) Metadata de operação (importações legadas)
  const meta = piece.operations[0]?.metadata;
  const fromMeta = meta && (meta["modulo"] ?? meta["module"] ?? meta["MODULO"]);
  if (fromMeta) return String(fromMeta);
  return "—";
}

/** Remove códigos de fita (F0.45, E0.45, D0.45, T0.45...) da descrição exibida na etiqueta. */
function stripEdgeCodes(name: string): string {
  const stripped = name.replace(
    /(?:(?<=^|[\s\d._\-/])[FTED]\d+(?:[.,]\d+)?(?=[\s._\-/FTED]|$)[\s,]*)+/g,
    (run) => {
      const tokens = run.match(/[FTED]\d+(?:[.,]\d+)?/g) ?? [];
      return tokens.length >= 2 || (tokens.length === 1 && /[.,]/.test(tokens[0]!)) ? "" : run;
    },
  );
  return stripped.replace(/\s{2,}/g, " ").trim();
}

/** Remove macros do Promob não preenchidas (ex.: "#DESC_AMB#!#DESC_AGR#") e separadores residuais. */
function stripPromobMacros(name: string): string {
  return name
    .replace(/#[A-Za-z_]+#/g, " ")
    .replace(/[\s!|]+/g, " ")
    .trim();
}

/** Evita duplicar a descrição quando ela já aparece no código (ex.: "1401 / AILAT_GAV_DIR - AILAT_GAV_DIR"). */
function dedupePieceLabel(code: string, name: string | null | undefined): string {
  const c = (code || "").trim();
  const n = stripEdgeCodes(stripPromobMacros((name || "").trim()));
  if (!c) return n || "—";
  if (!n || n === c) return c;
  const norm = (s: string) => s.replace(/[\s_\-\/]+/g, "").toUpperCase();
  if (norm(c).includes(norm(n))) return c;
  if (norm(n).includes(norm(c))) return n;
  return `${c} - ${n}`;
}

/** Constrói a lista de etiquetas: usa o nesting quando existir (chapa real), senão a lista de peças. */
export function buildLabels(project: Project, pieces: Piece[], nesting: NestingResult | null): LabelData[] {
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const tapeReg: TapeRegistry = buildTapeRegistry(pieces);
  const s = project.settings.sheet;
  const out: LabelData[] = [];

  const base = (p: Piece, sheetLabel: string, instanceLabel: string, key: string): LabelData => ({
    key,
    client: project.client || "—",
    project: project.name || "—",
    module: moduleOf(p),
    piece: dedupePieceLabel(p.code, p.name),
    code: p.code,
    length: p.width,
    width: p.height,
    thickness: p.thickness ?? s.thickness ?? null,
    material: p.material || s.material || "—",
    sheetLabel,
    instanceLabel,
    banding: p.edgeBanding,
    tapes: pieceTapes(p),
    tapeColors: {
      top: tapeReg.color(pieceTapes(p).top),
      bottom: tapeReg.color(pieceTapes(p).bottom),
      left: tapeReg.color(pieceTapes(p).left),
      right: tapeReg.color(pieceTapes(p).right),
    },
    tapeList: distinctTapes(p).map((name) => ({ name, color: tapeReg.color(name) })),
    grain: p.grainDirection,
    operations: p.operations,
    contour: p.contour ?? null,
  });

  if (nesting && nesting.sheets.length) {
    const letters = new Map<string, string>();
    pieces.forEach((p, i) => letters.set(p.id, letterFor(i)));
    for (const sheet of nesting.sheets) {
      sheet.items.forEach((it) => {
        const p = byId.get(it.pieceId);
        if (!p) return;
        out.push(
          base(
            p,
            sheetName(sheet),
            `${it.copyIndex + 1}.${letters.get(p.id) ?? "A"}`,
            `${sheet.index}-${it.instanceId}`,
          ),
        );
      });
      // Etiquetas das sobras detectadas (mesma numeração do .TAP: SOBRA 01, 02...).
      detectOffcuts([sheet], s).forEach((d, i) => {
        const code = `SOBRA ${String(i + 1).padStart(2, "0")}`;
        out.push({
          key: `${sheet.index}-sobra-${d.key}`,
          client: project.client || "—",
          project: project.name || "—",
          module: "SOBRA",
          piece: `${code} — ${d.width} × ${d.height} mm`,
          code: `S${sheet.index}${String(i + 1).padStart(2, "0")}${d.width}${d.height}`,
          length: d.width,
          width: d.height,
          thickness: d.thickness ?? s.thickness ?? null,
          material: d.material || s.material || "—",
          sheetLabel: sheetName(sheet),
          instanceLabel: code,
          banding: { top: false, bottom: false, left: false, right: false },
          grain: "none",
          operations: [],
          contour: null,
        });
      });
    }
    return out;
  }

  pieces.forEach((p, i) => {
    const qty = Math.max(1, p.quantity || 1);
    for (let c = 0; c < qty; c++) {
      out.push(base(p, "Chapa —", `${c + 1}.${letterFor(i)}`, `${p.id}-${c}`));
    }
  });
  return out;
}

const W = 1000;

/** Altura do canvas SVG proporcional à etiqueta física (largura fixa em 1000 unidades). */
function canvasHeight(widthMm: number, heightMm: number): number {
  const ratio = heightMm > 0 && widthMm > 0 ? heightMm / widthMm : 0.5;
  return Math.round(W * ratio);
}

const HOLE_COLOR = PALETTE.hole;
const GROOVE_COLOR = PALETTE.slot;
const EDGE_COLOR = PALETTE.banding;
const GROOVE_TYPES = new Set(["SLOT", "CHANNEL", "POCKET", "RECESS", "INNER_CUT"]);
const HOLE_TYPES = new Set(["HOLE", "THROUGH_HOLE", "BLIND_HOLE", "DRILLING", "HINGE", "MINIFIX", "DOWEL"]);

/** Furos e rasgos em coordenadas locais da peça (origem inferior-esquerda), mapeados para o croqui. */
function featuresSvg(
  ops: CNCOperation[],
  x: number,
  y: number,
  h: number,
  k: number,
): string {
  const out: string[] = [];
  const px = (mm: number) => x + mm * k;
  const py = (mm: number) => y + h - mm * k;

  for (const op of ops) {
    if (op.x == null || op.y == null) continue;

    if (HOLE_TYPES.has(op.type)) {
      const r = Math.max(1.2, ((op.diameter ?? 8) / 2) * k);
      out.push(
        `<circle cx="${px(op.x).toFixed(2)}" cy="${py(op.y).toFixed(2)}" r="${r.toFixed(
          2,
        )}" fill="none" stroke="${HOLE_COLOR}" stroke-width="1.6" />`,
      );
      continue;
    }

    if (GROOVE_TYPES.has(op.type)) {
      const gw = op.width ?? 0;
      const gh = op.height ?? 0;
      if (!gw && !gh) continue;
      const horizontal = gw >= gh;
      const thickness = Math.max(1.5, (horizontal ? gh : gw) * k);
      const x1 = px(op.x);
      const y1 = py(op.y);
      const x2 = px(op.x + gw);
      const y2 = py(op.y + gh);
      const cx = (x1 + x2) / 2;
      const cy = (y1 + y2) / 2;
      const seg = horizontal
        ? { x1, y1: cy, x2, y2: cy }
        : { x1: cx, y1, x2: cx, y2 };
      out.push(
        `<line x1="${seg.x1.toFixed(2)}" y1="${seg.y1.toFixed(2)}" x2="${seg.x2.toFixed(2)}" y2="${seg.y2.toFixed(
          2,
        )}" stroke="${GROOVE_COLOR}" stroke-width="${thickness.toFixed(2)}" stroke-linecap="butt" />`,
      );
    }
  }
  return out.join("\n");
}

function sketchSvg(d: LabelData, box: { x: number; y: number; w: number; h: number }): string {
  const pw = d.length ?? 0;
  const ph = d.width ?? 0;
  if (!pw || !ph || box.h < 40) return "";
  const k = Math.min(box.w / pw, box.h / ph);
  const w = pw * k;
  const h = ph * k;
  const x = box.x + (box.w - w) / 2;
  const y = box.y + (box.h - h) / 2;
  const bands: string[] = [];
  const grainMark = (() => {
    if (d.grain !== "horizontal" && d.grain !== "vertical") return "";
    const horizontal = d.grain === "horizontal";
    const span = Math.min(horizontal ? w * 0.42 : h * 0.42, 150);
    const cx = x + w / 2;
    const cy = y + h / 2;
    const x1 = horizontal ? cx - span / 2 : cx;
    const y1 = horizontal ? cy : cy + span / 2;
    const x2 = horizontal ? cx + span / 2 : cx;
    const y2 = horizontal ? cy : cy - span / 2;
    const head = Math.min(15, Math.max(8, span * 0.12));
    const arrowHeads = horizontal
      ? `<path d="M ${(x1 + head).toFixed(2)} ${(y1 - head * 0.65).toFixed(2)} L ${x1.toFixed(2)} ${y1.toFixed(2)} L ${(x1 + head).toFixed(2)} ${(y1 + head * 0.65).toFixed(2)} M ${(x2 - head).toFixed(2)} ${(y2 - head * 0.65).toFixed(2)} L ${x2.toFixed(2)} ${y2.toFixed(2)} L ${(x2 - head).toFixed(2)} ${(y2 + head * 0.65).toFixed(2)}" />`
      : `<path d="M ${(x1 - head * 0.65).toFixed(2)} ${(y1 - head).toFixed(2)} L ${x1.toFixed(2)} ${y1.toFixed(2)} L ${(x1 + head * 0.65).toFixed(2)} ${(y1 - head).toFixed(2)} M ${(x2 - head * 0.65).toFixed(2)} ${(y2 + head).toFixed(2)} L ${x2.toFixed(2)} ${y2.toFixed(2)} L ${(x2 + head * 0.65).toFixed(2)} ${(y2 + head).toFixed(2)}" />`;
    return `<g fill="none" stroke="${PALETTE.grain}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
<line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" />
${arrowHeads}
</g>`;
  })();
  const tapeCode = (name: string | null | undefined) =>
    name && /\b(branc[oa]|white)\b/i.test(name.normalize("NFD").replace(/[\u0300-\u036f]/g, "")) ? "B1" : "B2";
  const col = (k: "top" | "bottom" | "left" | "right") => d.tapeColors?.[k] ?? EDGE_COLOR;
  const mark = (edge: "top" | "bottom" | "left" | "right", tx: number, ty: number, rotate = false) => {
    const code = tapeCode(d.tapes?.[edge]);
    const color = code === "B1" ? PALETTE.ink : col(edge);
    const transform = rotate ? ` transform="rotate(-90 ${tx.toFixed(2)} ${ty.toFixed(2)})"` : "";
    return `<text x="${tx.toFixed(2)}" y="${ty.toFixed(2)}" text-anchor="middle" dominant-baseline="middle" font-size="24" font-weight="700" fill="${color}" paint-order="stroke" stroke="${PALETTE.surface}" stroke-width="5"${transform}>${code}</text>`;
  };
  // As siglas das fitas ficam fora do contorno, seguindo o padrão da etiqueta de fábrica.
  if (d.banding.top) bands.push(mark("top", x + w / 2, y - 15));
  if (d.banding.bottom) bands.push(mark("bottom", x + w / 2, y + h + 15));
  if (d.banding.left) bands.push(mark("left", x - 15, y + h / 2, true));
  if (d.banding.right) bands.push(mark("right", x + w + 15, y + h / 2, true));

  // Usinagem de contorno: perfil real desenhado sobre o retângulo envolvente
  const contour =
    d.contour && d.contour.length >= 3
      ? `<polygon points="${d.contour
          .map((p) => `${(x + p.x * k).toFixed(2)},${(y + h - p.y * k).toFixed(2)}`)
           .join(" ")}" fill="none" stroke="${PALETTE.ink}" stroke-width="2.5" />`
      : "";

  return `<g>
<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(
    2,
   )}" fill="none" stroke="${PALETTE.ink}" stroke-width="${contour ? "1.2" : "2.5"}"${contour ? ' stroke-dasharray="8 6"' : ""} />
${contour}
${featuresSvg(d.operations, x, y, h, k)}
${grainMark}
${bands.join("\n")}
<text x="${(x + w / 2).toFixed(2)}" y="${(y - (d.banding.top ? 39 : 8)).toFixed(2)}" text-anchor="middle" font-size="26" fill="${PALETTE.ink}">${pw}</text>
<text transform="translate(${(x - (d.banding.left ? 39 : 10)).toFixed(2)} ${(y + h / 2).toFixed(
    2,
   )}) rotate(-90)" text-anchor="middle" font-size="26" fill="${PALETTE.ink}">${ph}</text>

</g>`;
}


/** Uma etiqueta em SVG, proporcional às dimensões físicas configuradas (padrão 100 x 70 mm). */
/** Padrões de barras Code 128 (valores 0-106; o último é o STOP). */
const CODE128_PATTERNS = [
  "212222","222122","222221","121223","121322","131222","122213","122312","132212","221213",
  "221312","231212","112232","122132","122231","113222","123122","123221","223211","221132",
  "221231","213212","223112","312131","311222","321122","321221","312212","322112","322211",
  "212123","212321","232121","111323","131123","131321","112313","132113","132311","211313",
  "231113","231311","112133","112331","132131","113123","113321","133121","313121","211331",
  "231131","213113","213311","213131","311123","311321","331121","312113","312311","332111",
  "314111","221411","431111","111224","111422","121124","121421","141122","141221","112214",
  "112412","122114","122411","142112","142211","241211","221114","413111","241112","134111",
  "111242","121142","121241","114212","124112","124211","411212","421112","421211","212141",
  "214121","412121","111143","111341","131141","114113","114311","411113","411311","113141",
  "114131","311141","411131","211412","211214","211232","2331112",
];

/**
 * Gera SVG de código de barras Code 128-B para o número da peça.
 * Aceita ASCII 32-126; caracteres fora da faixa são substituídos por espaço.
 */
function barcodeSvg(value: string, x: number, y: number, w: number, h: number): string {
  const clean = (value || "").trim();
  if (!clean) return "";
  const codes: number[] = [104]; // Start B
  for (const ch of clean) {
    const n = ch.charCodeAt(0);
    codes.push(n >= 32 && n <= 126 ? n - 32 : 0);
  }
  let checksum = codes[0] ?? 104;
  for (let i = 1; i < codes.length; i++) checksum += (codes[i] ?? 0) * i;
  codes.push(checksum % 103, 106); // checksum + STOP

  const modules = codes.reduce((acc, c) => acc + (c === 106 ? 13 : 11), 0);
  const mw = Math.min(2.4, w / modules);
  const totalW = modules * mw;
  const startX = x + (w - totalW);
  const rects: string[] = [];
  let cx = startX;
  for (const code of codes) {
    const pat = CODE128_PATTERNS[code] ?? "212222";
    for (let i = 0; i < pat.length; i += 2) {
      const barW = Number(pat[i]) * mw;
      rects.push(`<rect x="${cx.toFixed(2)}" y="${y}" width="${barW.toFixed(2)}" height="${h}" fill="${PALETTE.ink}" />`);
      cx += barW + Number(pat[i + 1] ?? 0) * mw;
    }
  }
  return `<g data-barcode="${esc(clean)}">${rects.join("")}</g>`;
}

/** QR Code vetorial (nível M) com o ID único da peça. */
export function qrSvg(value: string, x: number, y: number, size: number): string {
  const clean = (value || "").trim();
  if (!clean) return "";
  const qr = QRCode.create(clean, { errorCorrectionLevel: "M" });
  const n = qr.modules.size;
  const m = size / n;
  const parts: string[] = [];
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++)
      if (qr.modules.get(r, c)) parts.push(`M${(x + c * m).toFixed(2)} ${(y + r * m).toFixed(2)}h${m.toFixed(2)}v${m.toFixed(2)}h-${m.toFixed(2)}z`);
  return `<path data-qr="${esc(clean)}" d="${parts.join("")}" fill="${PALETTE.ink}" />`;
}

/** Etiqueta de sobra: SOBRA, material e medida em destaque + código de barras. */
function offcutLabelSvg(d: LabelData, H: number, margin: number, innerH: number, widthMm: number, sizes: LabelSizes): string {
  const size = normalizeLabelSizes(sizes);
  const scale = W / widthMm;
  const k = Math.min(1, Math.max(0.6, innerH / 650));
, "i").test(d.material);
  const mat = `${d.material}${d.thickness && !hasThicknessSuffix ? ` ${d.thickness}mm` : ""}`;
  const dim = `${d.length ?? "—"} × ${d.width ?? "—"} mm`;
  const bcW = Math.min(W - 120, size.barcode.w * scale * 1.6);
  const bcH = Math.min(innerH * 0.22, size.barcode.h * scale * 1.2);
  const bcY = innerH - 24 - bcH;
  const fit = (text: string, fs: number) => {
    const est = text.length * fs * 0.6;
    return est > W - 80 ? ` textLength="${W - 80}" lengthAdjust="spacingAndGlyphs"` : "";
  };
  // A etiqueta com os quatro campos usa somente caracteres ASCII do
  // Code128-B; mantém o nome de material original na descrição impressa.
  // Etiquetas antigas continuam sendo aceitas na tela Estoque.
  const hasDim = d.length !== null && d.width !== null &&
    Number.isFinite(d.length) && Number.isFinite(d.width);
  const value = hasDim && d.thickness !== null && Number.isFinite(d.thickness) && d.material.trim()
    ? encodeOffcutBarcode({
      width: d.length!, height: d.width!, thickness: d.thickness!, material: d.material,
    })
    : hasDim
      ? `${d.length}-${d.width}${d.thickness != null ? `-${d.thickness}` : ""}`
      : (d.code.match(/\d+/) ?? [d.code])[0];
  const client = (d.client ?? "").trim();
  const showClient = client && client !== "—";
  const titleFs = 150 * k, matFs = 64 * k, dimFs = 84 * k, cliFs = 46 * k;
  const titleY = 20 + titleFs * 0.95;
  const cliY = titleY + 30 * k + cliFs;
  const matY = (showClient ? cliY + 16 * k : titleY + 26 * k) + matFs;
  const dimY = Math.min(bcY - 24 * k, matY + 30 * k + dimFs);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" font-family="Helvetica, Arial, sans-serif">
 <svg x="${margin.toFixed(2)}" y="${margin.toFixed(2)}" width="${(W - 2 * margin).toFixed(2)}" height="${innerH.toFixed(2)}" viewBox="0 0 ${W} ${innerH.toFixed(2)}" preserveAspectRatio="none">
 <rect x="1" y="1" width="${W - 2}" height="${innerH - 2}" fill="${PALETTE.surface}" stroke="${PALETTE.ink}" stroke-width="4" />
 <rect x="1" y="1" width="${W - 2}" height="${(titleY + 22 * k).toFixed(1)}" fill="${PALETTE.ink}" />
 <text x="${W / 2}" y="${titleY.toFixed(1)}" text-anchor="middle" font-size="${titleFs.toFixed(1)}" font-weight="900" letter-spacing="12" fill="${PALETTE.surface}">SOBRA</text>
 <text x="${W / 2}" y="${cliY.toFixed(1)}" text-anchor="middle" font-size="${cliFs.toFixed(1)}" font-weight="600" fill="${PALETTE.ink}"${showClient ? fit(client, cliFs) : ""}>${esc(showClient ? client : "")}</text>
 <text x="${W / 2}" y="${matY.toFixed(1)}" text-anchor="middle" font-size="${matFs.toFixed(1)}" font-weight="800" fill="${PALETTE.ink}"${fit(mat, matFs)}>${esc(mat)}</text>
 <text x="${W / 2}" y="${dimY.toFixed(1)}" text-anchor="middle" font-size="${dimFs.toFixed(1)}" font-weight="700" fill="${PALETTE.ink}"${fit(dim, dimFs)}>${esc(dim)}</text>
 ${barcodeSvg(value, (W - bcW) / 2, bcY, bcW, bcH)}
 </svg>
</svg>`;
}

export function labelSvg(d: LabelData, options: LabelOptions = {}): string {
  const {
    showSketch = true,
    company = "",
    logoDataUrl = "",
    widthMm = DEFAULT_LABEL_SIZE.widthMm,
    heightMm = DEFAULT_LABEL_SIZE.heightMm,
    marginMm = 2,
    visibleFields = {},
    offsets = {},
    sizes = {},
  } = options;
  const H = canvasHeight(widthMm, heightMm);
  const margin = Math.min(Math.max(0, marginMm / widthMm * W), W * 0.25, H * 0.25);
  const innerH = H - 2 * margin;
  const visible = (field: LabelField) => visibleFields[field] !== false;
  const positioned = (element: LabelElement, content: string): string => {
    if (!content) return "";
    const offset = offsets[element];
    const x = Number.isFinite(offset?.x) ? (offset?.x ?? 0) * W / widthMm : 0;
    const y = Number.isFinite(offset?.y) ? (offset?.y ?? 0) * W / widthMm : 0;
    if (!x && !y) return content;
    return `<g data-label-element="${element}" transform="translate(${x.toFixed(2)} ${y.toFixed(2)})">${content}</g>`;
  };
  if (d.module === "SOBRA") return offcutLabelSvg(d, H, margin, innerH, widthMm, sizes);
  const compact = Math.min(1, Math.max(0.66, innerH / 650));
  const line = 52 * compact;
  let rowY = 44 * compact;
  const headerY = rowY;
  rowY += 18 * compact;
  const rows: string[] = [];
  const fittedText = (text: string, x: number, y: number, size: number) => {
    const estimatedWidth = [...text].reduce((sum, ch) => sum + (/[MW@]/.test(ch) ? 0.8 : /[il1 .,:]/.test(ch) ? 0.3 : 0.55) * size, 0);
    const available = W - x - 40;
    const fit = estimatedWidth > available ? ` textLength="${available}" lengthAdjust="spacingAndGlyphs"` : "";
    return `<text x="${x}" y="${y.toFixed(1)}" font-size="${size.toFixed(1)}" font-weight="700" fill="${PALETTE.ink}"${fit}>${esc(text)}</text>`;
  };
  const addRow = (field: LabelField, caption: string, value: string, size = 36) => {
    if (!visible(field)) return;
    rowY += line;
    rows.push(positioned(field, fittedText(`${caption}: ${value}`, 24, rowY, size * compact)));
  };
  const dim = `${d.length ?? "—"} x ${d.width ?? "—"} x ${d.thickness ?? "—"}`;
  const moduleText = (d.module ?? "").trim() || "—";
  addRow("project", "Projeto", d.project);
  addRow("module", "Módulo", moduleText, moduleText.length > 18 ? 27 : 36);
  addRow("piece", "Peça", d.piece);
  if (visible("dimensions")) {
    rowY += 68 * compact;
    rows.push(positioned("dimensions", fittedText(dim, 24, rowY, 61 * compact)));
  }
  const sketchTop = rowY + 95 * compact;
  const qrcodeVisible = visible("qrcode");
  const barcodeVisible = visible("barcode");
  const barcodeValue = (d.code.match(/\d+/) ?? [d.code])[0];
  const size = normalizeLabelSizes(sizes);
  const scale = W / widthMm;
  const logoW = size.logo.w * scale;
  const bcW = size.barcode.w * scale;
  const bcH = size.barcode.h * scale;
  const qrU = size.qrcode * scale;
  // Bloco inferior direito: código de barras ancorado à direita, QR Code acima dele
  // (recuado à esquerda quando o logo é largo) e logo ancorado à direita.
  const bcX = W - 70 - bcW;
  const bcY = innerH - 22 - bcH;
  const logoX = W - 70 - logoW;
  const logoH = Math.max(
    0,
    Math.min(size.logo.h * scale, innerH - sketchTop - 30, barcodeVisible ? Math.max(60, bcY - sketchTop - 10) : Infinity),
  );
  const qrX = Math.min(bcX, logoX - 10 - qrU);
  const qrY = barcodeVisible ? bcY - 10 - qrU : innerH - 22 - qrU;
  const safeLogo = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[a-z0-9+/=\s]+$/i.test(logoDataUrl)
    ? logoDataUrl.replace(/\s/g, "")
    : "";
  const limits: number[] = [];
  if (qrcodeVisible) limits.push(qrX);
  if (barcodeVisible) limits.push(bcX);
  if (safeLogo) limits.push(logoX);
  const sketchRight = limits.length ? Math.min(...limits) - 10 : W - 310;
  const sketchBox = {
    x: 70,
    y: sketchTop,
    w: Math.max(200, Math.min(620, sketchRight - 70)),
    h: Math.max(0, innerH - sketchTop - (barcodeVisible ? 115 : 40)),
  };

  // Legenda de fitas no canto inferior esquerdo: lista todas as fitas distintas
  // com sua classificação B1 (branca) / B2 (colorida).
  const tapeCodeOf = (name: string | null | undefined) =>
    name && /\b(branc[oa]|white)\b/i.test(name.normalize("NFD").replace(/[\u0300-\u036f]/g, "")) ? "B1" : "B2";
  const seenName = new Set<string>();
  const legendParts: string[] = [];
  for (const t of d.tapeList ?? []) {
    if (!t.name) continue;
    const key = tapeKey(t.name);
    if (seenName.has(key)) continue;
    seenName.add(key);
    legendParts.push(`${tapeCodeOf(t.name)}: ${t.name}`);
  }
  const legend = legendParts.length ? legendParts.join("  |  ") : "";

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" font-family="Helvetica, Arial, sans-serif">
 <svg x="${margin.toFixed(2)}" y="${margin.toFixed(2)}" width="${(W - 2 * margin).toFixed(2)}" height="${innerH.toFixed(2)}" viewBox="0 0 ${W} ${innerH.toFixed(2)}" preserveAspectRatio="none">
 <rect x="1" y="1" width="${W - 2}" height="${innerH - 2}" fill="${PALETTE.surface}" stroke="${PALETTE.ink}" stroke-width="2" />
  ${visible("client") ? positioned("client", `<text x="24" y="${headerY.toFixed(1)}" font-size="${(34 * compact).toFixed(1)}" fill="${PALETTE.ink}">Cliente: ${esc(d.client)}</text>`) : ""}
  ${visible("sheet") ? positioned("sheet", `<text x="${W - 170}" y="${headerY.toFixed(1)}" text-anchor="end" font-size="${(34 * compact).toFixed(1)}" fill="${PALETTE.ink}">${sheetLabelParts(d.sheetLabel)}</text>`) + positioned("instance", `<text x="${W - 64}" y="${headerY.toFixed(1)}" text-anchor="end" font-size="${(34 * compact).toFixed(1)}" font-weight="600" fill="${PALETTE.ink}">${esc(d.instanceLabel)}</text>`) : ""}
 <line x1="24" y1="${(headerY + 12 * compact).toFixed(1)}" x2="${W - 24}" y2="${(headerY + 12 * compact).toFixed(1)}" stroke="${PALETTE.ink}" stroke-width="2" />
 ${rows.join("\n")}
  ${showSketch && visible("sketch") ? positioned("sketch", sketchSvg(d, sketchBox)) : ""}
  ${safeLogo && visible("logo") ? positioned("logo", `<image href="${safeLogo}" x="${logoX.toFixed(1)}" y="${sketchTop.toFixed(1)}" width="${logoW.toFixed(1)}" height="${logoH.toFixed(1)}" preserveAspectRatio="xMidYMid meet" />`) : ""}
  ${visible("material") ? positioned("material", `<text transform="translate(${W - 26} ${innerH - 30}) rotate(-90)" font-size="26" fill="${PALETTE.ink}">${esc(d.material)}${
    d.thickness ? ` ${d.thickness}mm` : ""
  }</text>`) : ""}
  ${legend && visible("tapes") ? positioned("tapes", `<text x="24" y="${innerH - 18}" font-size="22" fill="${PALETTE.muted}">${esc(legend)}</text>`) : ""}
  ${visible("barcode") ? positioned("barcode", barcodeSvg(barcodeValue, bcX, bcY, bcW, bcH)) : ""}
  ${visible("qrcode") ? positioned("qrcode", qrSvg(d.code, qrX, qrY, qrU)) : ""}
  ${company && visible("company") ? positioned("company", `<text x="${W - 90}" y="${innerH - 18}" text-anchor="end" font-size="28" font-weight="700" fill="${PALETTE.ink}">${esc(company)}</text>`) : ""}
 </svg>
</svg>`;
}

/**
 * HTML para impressão.
 * - modo "roll" (padrão): uma etiqueta por página do tamanho físico exato (bobina 100 x 70 mm).
 * - modo "a4": grade de etiquetas em folha A4 retrato.
 */
export function labelsHtml(labels: LabelData[], options: LabelOptions = {}): string {
  const {
    widthMm = DEFAULT_LABEL_SIZE.widthMm,
    heightMm = DEFAULT_LABEL_SIZE.heightMm,
    layout = "roll",
    marginMm = 2,
    gapMm = 2,
    pageMarginMm = 6,
  } = options;

  const style =
    layout === "roll"
      ? `@page{size:${widthMm}mm ${heightMm}mm;margin:0}
html,body{margin:0;padding:0;background:#fff}
.label{width:${widthMm}mm;height:${heightMm}mm;box-sizing:border-box;overflow:hidden;page-break-after:always;break-after:page}
.label:last-child{page-break-after:auto;break-after:auto}
svg{width:100%;height:100%;display:block}`
      : `@page{size:A4 portrait;margin:${pageMarginMm}mm}
html,body{margin:0;padding:0;background:#fff}
.sheet{display:grid;grid-template-columns:repeat(auto-fill,${widthMm}mm);grid-auto-rows:${heightMm}mm;gap:${gapMm}mm;justify-content:center}
.label{width:${widthMm}mm;height:${heightMm}mm;box-sizing:border-box;overflow:hidden}
svg{width:100%;height:100%;display:block}`;

  const cells = labels.map((l) => `<div class="label">${labelSvg(l, options)}</div>`).join("\n");
  const body = labels.length
    ? layout === "roll"
      ? cells
      : `<section class="sheet">${cells}</section>`
    : "<p>Nenhuma etiqueta.</p>";

  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<title>Etiquetas de produção ${widthMm} x ${heightMm} mm</title>
<style>${style}</style></head><body>${body}</body></html>`;
}

