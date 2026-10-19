/**
 * Gerador do "Diagrama de corte de peças em chapa de madeira" no padrão
 * de plano de corte de fábrica (cabeçalho + mapa da chapa com cotas por peça).
 * Saída em SVG (unidades em mm no viewBox) — usada no visualizador e no PDF.
 */
import { decodePoints, round } from "./geometry";
import { coordinateAxesSvg, sheetPointToSvg, sheetRectToSvg } from "./coordinates";
import { toSheet } from "./dxf";
import { cutoutContours, outerContour } from "./nesting-shapes";
import { buildTapeRegistry, pieceTapes, type TapeRegistry } from "./tapes";
import type { NestedSheet, NestingResult, Piece, PlacedPiece, Project, ProjectSettings } from "./types";
import { PRINT_TECHNICAL_PALETTE as PALETTE } from "./visual-palette";
import { groupSheetsByMaterial, sheetName } from "./sheet-naming";

const PASTELS = ["#dceff1", "#e4f1ea", "#f8ead5", "#ece6f3", "#f5e2e2", "#e4edf5"];

function esc(s: string): string {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export function pieceColor(code: string): string {
  return PASTELS[hash(code) % PASTELS.length]!;
}

/** rótulo de instância no padrão "1.L" (cópia . letra sequencial da peça) */
function letterFor(index: number): string {
  let n = index;
  let out = "";
  do {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
}

export interface PlanHeader {
  client: string;
  project: string;
  sheetLabel: string;
  finish: string;
  description: string;
  material: string;
  supplier: string;
  dimension: string;
  cutSettings: string;
  dateTime: string;
  pieces: number;
  utilization: number;
  pageLabel: string;
}

export function sheetHeader(project: Project, sheet: NestedSheet, total: number): PlanHeader {
  const s = project.settings.sheet;
  const th = sheet.thickness ?? s.thickness ?? 0;
  const material = sheet.material || s.material || "—";
  return {
    client: project.client || "—",
    project: project.name || "—",
    sheetLabel: sheetName(sheet),
    finish: material.toLowerCase().replace(/\s+/g, "_"),
    description: `${material} — Ref.: ${project.projectRef || "—"}`,
    material,
    supplier: "",
    dimension: `${s.width} x ${s.height} x ${th}`,
    cutSettings: `Nesting — GAP ${s.gap} mm`,
    dateTime: `${project.date} — V${project.version}`,
    pieces: sheet.items.length,
    utilization: sheet.utilization,
    pageLabel: `${sheet.index}/${total}`,
  };
}

const HOLE_TYPES = new Set(["HOLE", "THROUGH_HOLE", "BLIND_HOLE", "DRILLING", "HINGE", "MINIFIX", "DOWEL"]);
const OP_COLORS = { hole: PALETTE.hole, holeBlind: PALETTE.mark, slot: PALETTE.slot, pocket: PALETTE.pocket, mark: PALETTE.muted };
const EDGE_COLOR = PALETTE.banding;

export interface PlanOptions {
  /** desenha furos e rasgos/canaletas/usinagens sobre cada peça */
  showOperations?: boolean;
  /** desenha as fitas de borda (linhas tracejadas vermelhas) em cada peça */
  showBanding?: boolean;
}

/** A mesma transformação local→chapa usada na emissão do DXF. */
function pieceMapper(piece: Piece, it: PlacedPiece) {
  return (lx: number, ly: number): [number, number] => {
    const p = toSheet(it, piece, lx, ly);
    return [p.x, p.y];
  };
}

/** Forma física da peça; o vazio só existe quando o recorte é comprovadamente passante. */
function pieceShape(piece: Piece, it: PlacedPiece, settings: ProjectSettings, ox: number, oy: number, sheetHeight: number): string {
  const rings = [outerContour(piece, it), ...cutoutContours(piece, it, settings)];
  return rings.map((ring) => ring.map((p, index) => {
    const screen = sheetPointToSvg(p, sheetHeight, { x: ox, y: oy });
    return `${index === 0 ? "M" : "L"}${round(screen.x, 2)} ${round(screen.y, 2)}`;
  }).join(" ") + " Z").join(" ");
}


/** Desenha as operações CNC de uma peça na posição/rotação em que ela foi encaixada. */
function operationsSvg(
  piece: Piece,
  it: PlacedPiece,
  ox: number,
  oy: number,
  sheetHeight: number,
  thickness: number | null,
): string {
  if (!piece.operations.length) return "";
  const pw = piece.width ?? 0;
  const ph = piece.height ?? 0;
  // local (mm, origem inferior-esquerda da peça) -> coordenadas da chapa
  const map = pieceMapper(piece, it);
  const toSvg = (lx: number, ly: number): [number, number] => {
    const [sx, sy] = map(lx, ly);
    const screen = sheetPointToSvg({ x: sx, y: sy }, sheetHeight, { x: ox, y: oy });
    return [screen.x, screen.y];
  };

  const out: string[] = [];
  for (const op of piece.operations) {
    if (op.type === "CUT" || op.type === "OUTER_CUT") continue;
    const through = thickness !== null && op.depth !== null ? op.depth >= thickness - 0.05 : op.type === "THROUGH_HOLE";
    const polygon = decodePoints(op.metadata?.["points"]);
    if (polygon.length >= 3) {
      const pts = polygon.map((p) => toSvg(p.x, p.y)).map(([x, y]) => `${round(x, 2)},${round(y, 2)}`).join(" ");
      const isPocket = op.type === "POCKET" || op.type === "RECESS" || op.type === "INNER_CUT";
      const color = isPocket ? OP_COLORS.pocket : OP_COLORS.slot;
      out.push(`<polygon points="${pts}" fill="${isPocket && !through ? `${color}1f` : "none"}" stroke="${color}" stroke-width="2.2"${through ? "" : ' stroke-dasharray="14 8"'}/>`);
      continue;
    }
    if (HOLE_TYPES.has(op.type) && op.diameter && op.x !== null && op.y !== null) {
      const [cx, cy] = toSvg(op.x, op.y);
      const r = Math.max(1.2, op.diameter / 2);
      const color = through ? OP_COLORS.hole : OP_COLORS.holeBlind;
      out.push(
        `<circle cx="${round(cx, 2)}" cy="${round(cy, 2)}" r="${round(r, 2)}" fill="${
          through ? "none" : color + "22"
        }" stroke="${color}" stroke-width="2.2"/>` +
          `<line x1="${round(cx - r - 3, 2)}" y1="${round(cy, 2)}" x2="${round(cx + r + 3, 2)}" y2="${round(
            cy,
            2,
          )}" stroke="${color}" stroke-width="1.2"/>` +
          `<line x1="${round(cx, 2)}" y1="${round(cy - r - 3, 2)}" x2="${round(cx, 2)}" y2="${round(
            cy + r + 3,
            2,
          )}" stroke="${color}" stroke-width="1.2"/>`,
      );
      continue;
    }
    if (op.x === null || op.y === null || op.width === null || op.height === null) continue;
    const pts = [
      toSvg(op.x, op.y),
      toSvg(op.x + op.width, op.y),
      toSvg(op.x + op.width, op.y + op.height),
      toSvg(op.x, op.y + op.height),
    ]
      .map(([a, b]) => `${round(a, 2)},${round(b, 2)}`)
      .join(" ");
    if (op.type === "MARK" || op.type === "REFERENCE") {
      const [ax, ay] = toSvg(op.x, op.y);
      const [bx, by] = toSvg(op.x + op.width, op.y + op.height);
      out.push(`<line x1="${round(ax, 2)}" y1="${round(ay, 2)}" x2="${round(bx, 2)}" y2="${round(by, 2)}" stroke="${OP_COLORS.mark}" stroke-width="1.6" stroke-dasharray="12 8"/>`);
      continue;
    }
    const isPocket = op.type === "POCKET" || op.type === "RECESS";
    if (!isPocket) {
      // Rasgo/canal: linha única na espessura real do rasgo, cor cinza
      const horizontal = op.width >= op.height;
      const groove = Math.min(op.width, op.height);
       const radius = groove / 2;
       const [x1, y1] = horizontal
         ? toSvg(op.x + radius, op.y + op.height / 2)
         : toSvg(op.x + op.width / 2, op.y + radius);
       const [x2, y2] = horizontal
         ? toSvg(op.x + op.width - radius, op.y + op.height / 2)
         : toSvg(op.x + op.width / 2, op.y + op.height - radius);
      out.push(
        `<line x1="${round(x1, 2)}" y1="${round(y1, 2)}" x2="${round(x2, 2)}" y2="${round(y2, 2)}" stroke="${OP_COLORS.slot}" stroke-width="${round(
          Math.max(1.5, groove),
          2,
        )}" stroke-linecap="round"/>`,
      );
      continue;
    }
    out.push(
      `<polygon points="${pts}" fill="${through ? "none" : `${OP_COLORS.pocket}1f`}" stroke="${OP_COLORS.pocket}" stroke-width="2.2"${
        through ? "" : ' stroke-dasharray="14 8"'
      }/>`,
    );
  }
  return out.length ? `<g>${out.join("")}</g>` : "";
}

/**
 * Fita de borda: linha tracejada vermelha desenhada sobre a aresta REAL da peça,
 * mapeada com a rotação do encaixe (coordenadas locais -> chapa).
 * A linha é recuada para dentro da peça (metade da espessura do traço) e
 * encurtada nos cantos onde há fita adjacente, evitando sobreposição e mantendo
 * fidelidade à posição física de cada fita.
 */
function bandingSvg(
  piece: Piece,
  it: PlacedPiece,
  ox: number,
  oy: number,
  sheetHeight: number,
  tapeReg?: TapeRegistry,
): string {
  const b = piece.edgeBanding;
  if (!b.top && !b.bottom && !b.left && !b.right) return "";
  const pw = piece.width ?? it.width;
  const ph = piece.height ?? it.height;
  const map = pieceMapper(piece, it);
  const toSvg = (lx: number, ly: number): [number, number] => {
    const [sx, sy] = map(lx, ly);
    const screen = sheetPointToSvg({ x: sx, y: sy }, sheetHeight, { x: ox, y: oy });
    return [screen.x, screen.y];
  };
  const SW = 6; // espessura do traço em mm (visual)
  const inset = SW / 2 + 1.5;
  const lines: string[] = [];
  const tapes = pieceTapes(piece);
  const edge = (x1: number, y1: number, x2: number, y2: number, color: string) => {
    const [ax, ay] = toSvg(x1, y1);
    const [bx, by] = toSvg(x2, y2);
    lines.push(
      `<line x1="${round(ax, 2)}" y1="${round(ay, 2)}" x2="${round(bx, 2)}" y2="${round(
        by,
        2,
      )}" stroke="${color}" stroke-width="${SW}" stroke-linecap="butt" stroke-dasharray="26 14"/>`,
    );
  };
  // recuos nas extremidades quando a aresta vizinha também tem fita
  const l = b.left ? inset : 0;
  const r = b.right ? inset : 0;
  const t = b.top ? inset : 0;
  const bo = b.bottom ? inset : 0;
  const col = (k: "top" | "bottom" | "left" | "right") =>
    tapeReg ? tapeReg.color(tapes[k]) : EDGE_COLOR;
  if (b.bottom) edge(l, inset, pw - r, inset, col("bottom"));
  if (b.top) edge(l, ph - inset, pw - r, ph - inset, col("top"));
  if (b.left) edge(inset, bo, inset, ph - t, col("left"));
  if (b.right) edge(pw - inset, bo, pw - inset, ph - t, col("right"));
  return `<g>${lines.join("")}</g>`;
}

const HEADER_H = 240;

const PAD_X = 130;
const PAD_BOTTOM = 170;
const AXIS_R = 180;

/** Gera o SVG completo de uma chapa (cabeçalho + diagrama), coordenadas em mm. */
export function sheetPlanSvg(
  project: Project,
  pieces: Piece[],
  sheet: NestedSheet,
  totalSheets: number,
  options: PlanOptions = {},
): string {
  const showOps = options.showOperations !== false;
  const showBanding = options.showBanding !== false;
  const h = sheetHeader(project, sheet, totalSheets);
  const m = project.settings.sheet.margin;
  const W = sheet.width + PAD_X * 2 + AXIS_R;
  const H = sheet.height + HEADER_H + PAD_BOTTOM;
  const ox = PAD_X;
  const oy = HEADER_H;

  const tapeReg = buildTapeRegistry(pieces);
  const codeOrder = new Map<string, number>();
  pieces.forEach((p, i) => codeOrder.set(p.code, i));

  const flipY = (y: number, hh: number) => sheetRectToSvg(0, y, 0, hh, sheet.height, { x: ox, y: oy }).y;

  const body = sheet.items
    .map((it) => {
      const x = ox + it.x;
      const y = flipY(it.y, it.height);
      const piece = pieces.find((p) => p.id === it.pieceId);
      const name = piece?.name || it.code;
      const tag = `${it.copyIndex}.${letterFor(codeOrder.get(it.code) ?? 0)}`;
      const fill = pieceColor(it.code);
      const small = it.width < 220 || it.height < 220;
      const cx = x + it.width / 2;
      const cy = y + it.height / 2;
      const nameSize = Math.max(18, Math.min(58, Math.min((it.width - 110) / (name.length * 0.6), it.height * 0.45)));
      const dimSize = Math.max(20, Math.min(64, Math.min(it.width * 0.13, it.height * 0.13)));

      const banding = showBanding && piece ? bandingSvg(piece, it, ox, oy, sheet.height, tapeReg) : "";


      const dimText = `${round(it.width, 1)} X ${round(it.height, 1)}`;
      const vertical = it.height >= it.width;
      const smallLabel = vertical
         ? `<text x="${cx - 20}" y="${cy}" transform="rotate(-90 ${cx - 20} ${cy})" text-anchor="middle" font-size="24" fill="${PALETTE.ink}">${esc(
            dimText,
          )}</text>
           <text x="${cx + 20}" y="${cy}" transform="rotate(-90 ${cx + 20} ${cy})" text-anchor="middle" font-size="24" fill="${PALETTE.ink}">${esc(
             name,
           )}</text>`
        : `<text x="${cx}" y="${cy - 6}" text-anchor="middle" font-size="24" fill="${PALETTE.ink}">${esc(dimText)}</text>
           <text x="${cx}" y="${cy + 24}" text-anchor="middle" font-size="24" fill="${PALETTE.ink}">${esc(name)}</text>`;

      const label = small
        ? smallLabel
        : `<text x="${cx}" y="${cy + nameSize * 0.35}" text-anchor="middle" font-size="${nameSize}" fill="${PALETTE.ink}">${esc(
            name,
          )}</text>
           <text x="${x + 32 + dimSize * 0.35}" y="${cy}" transform="rotate(-90 ${x + 32 + dimSize * 0.35} ${cy})" text-anchor="middle" font-size="${dimSize}" fill="${PALETTE.ink}">${round(
             it.height,
             1,
           )}</text>
           <text x="${cx}" y="${y + it.height - 26}" text-anchor="middle" font-size="${dimSize}" fill="${PALETTE.ink}">${round(
             it.width,
             1,
           )}</text>`;

      const ops =
        showOps && piece
          ? operationsSvg(piece, it, ox, oy, sheet.height, piece.thickness ?? project.settings.sheet.thickness)
          : "";
       const clipId = `clip_${sheet.index}_${it.instanceId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
       const irregular = !!piece?.contour && piece.contour.length >= 3;
       const shape = piece ? pieceShape(piece, it, project.settings, ox, oy, sheet.height) : `M${x} ${y} h${it.width} v${it.height} h${-it.width} Z`;
       return `<g><clipPath id="${clipId}"><path d="${shape}" clip-rule="evenodd"/></clipPath>
 ${irregular ? `<rect x="${x}" y="${y}" width="${it.width}" height="${it.height}" fill="none" stroke="${PALETTE.muted}" stroke-width="2" stroke-dasharray="18 12"/>` : ""}
 <path d="${shape}" fill="${fill}" fill-rule="evenodd" stroke="${PALETTE.ink}" stroke-width="3.5"/>
<g clip-path="url(#${clipId})">
 <text x="${x + 10}" y="${y + 34}" font-size="26" fill="${PALETTE.ink}">${esc(tag)}</text>
${label}</g>
${ops}
${banding}</g>`;

    })
    .join("\n");

  const hx = PAD_X;
  const hRight = W - PAD_X;
  const midX = Math.round(W * 0.5);
  const headerLines = [
    `<text x="${hx}" y="76" font-size="46" fill="${PALETTE.ink}" font-weight="bold">${esc(h.client)}</text>`,
    `<text x="${hx}" y="134" font-size="38" fill="${PALETTE.ink}">Projeto: ${esc(h.project)} — ${esc(h.sheetLabel)}</text>`,
    `<text x="${hx}" y="192" font-size="36" fill="${PALETTE.ink}">${esc(h.material)} ${esc(h.dimension)} mm</text>`,
    `<text x="${midX}" y="192" font-size="36" fill="${PALETTE.ink}" text-anchor="middle">${h.pieces} peças · ${round(
      h.utilization,
      2,
    )
      .toFixed(2)
      .replace(".", ",")}% aproveitamento</text>`,
    `<text x="${hRight}" y="192" font-size="36" fill="${PALETTE.ink}" text-anchor="end">${esc(h.dateTime)}</text>`,
  ].join("\n");

  // Legenda de fitas: aparece só quando o projeto usa mais de uma fita (cores distintas).
  const tapeLegend =
    showBanding && tapeReg.multi
      ? `<g>${tapeReg.list
          .map((t, i) => {
            const lx = hx + i * 460;
            return `<line x1="${lx}" y1="${oy - 26}" x2="${lx + 70}" y2="${
              oy - 26
            }" stroke="${t.color}" stroke-width="8" stroke-dasharray="20 12"/><text x="${
              lx + 84
             }" y="${oy - 14}" font-size="30" fill="${PALETTE.ink}">${esc(t.name)}</text>`;
          })
          .join("")}</g>`
      : "";

  const axes = coordinateAxesSvg({
    originX: ox + 38,
    originY: oy + sheet.height - 38,
    size: 72,
    xColor: PALETTE.banding,
    yColor: PALETTE.slot,
    zColor: PALETTE.hole,
    textColor: PALETTE.ink,
  });

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" height="100%" preserveAspectRatio="xMidYMid meet" font-family="Helvetica, Arial, sans-serif">
<rect width="${W}" height="${H}" fill="${PALETTE.canvas}"/>
${headerLines}
${tapeLegend}

<rect x="${ox}" y="${oy}" width="${sheet.width}" height="${sheet.height}" fill="${PALETTE.surface}" stroke="${PALETTE.ink}" stroke-width="5"/>
<rect x="${ox + m}" y="${oy + m}" width="${sheet.width - m * 2}" height="${
    sheet.height - m * 2
  }" fill="none" stroke="${PALETTE.muted}" stroke-width="2" stroke-dasharray="16 10"/>
${body}
${axes}
<text x="${ox + sheet.width / 2}" y="${oy + sheet.height + 90}" text-anchor="middle" font-size="40" fill="${PALETTE.ink}">${
    sheet.width
  } (REFILO ESQUERDO: ${m} | REFILO DIREITO: ${m})</text>
<text x="${ox + sheet.width + 110}" y="${oy + sheet.height / 2}" transform="rotate(-90 ${
    ox + sheet.width + 110
  } ${oy + sheet.height / 2})" text-anchor="middle" font-size="40" fill="${PALETTE.ink}">${
    sheet.height
  } (REFILO INFERIOR: ${m} | REFILO SUPERIOR: ${m})</text>
<text x="${hRight}" y="${H - 40}" text-anchor="end" font-size="36" fill="${PALETTE.muted}">${esc(h.pageLabel)}</text>
</svg>`;
}

/** Cada página contém apenas um material/espessura, em duas linhas de três chapas. */
export function planPrintPages(sheets: NestedSheet[]) {
  return groupSheetsByMaterial(sheets).flatMap((group) => {
    const pages = [];
    for (let start = 0; start < group.sheets.length; start += 6) {
      const batch = group.sheets.slice(start, start + 6);
      pages.push({
        material: group.material,
        thickness: group.thickness,
        quantity: group.sheets.length,
        continuation: start > 0,
        rows: [batch.slice(0, 3), batch.slice(3)].filter((row) => row.length > 0),
      });
    }
    return pages;
  });
}

export function planHtml(
  project: Project,
  pieces: Piece[],
  nesting: NestingResult,
  options: PlanOptions = {},
): string {
  const pages = planPrintPages(nesting.sheets)
    .map((group) => `<section class="page">
<header><h1>${esc(group.material)} · ${group.thickness === null ? "NÃO INFORMADO" : `${group.thickness} mm`} — ${group.quantity} chapa(s)${group.continuation ? " (continuação)" : ""}</h1>
<p>${esc(project.name)} · ${esc(project.client || "NÃO INFORMADO")}</p></header>
<div class="rows">${group.rows.map((row) => `<div class="sheet-row">${row.map((s) => `<figure><figcaption>${esc(sheetName(s))} · ${s.width} × ${s.height} mm · ${s.items.length} peças · ${round(s.utilization, 2)}%</figcaption>${sheetPlanSvg(project, pieces, s, nesting.sheets.length, options)}</figure>`).join("")}</div>`).join("")}</div>
</section>`)
    .join("\n");
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<title>Plano de corte — ${esc(project.name)}</title>
<style>
@page{size:A4 landscape;margin:6mm}
html,body{margin:0;padding:0;background:${PALETTE.canvas};color:${PALETTE.ink};font-family:Helvetica,Arial,sans-serif}
.page{page-break-after:always;break-after:page;box-sizing:border-box;width:100%;height:197mm;display:flex;flex-direction:column;gap:3mm}
.page:last-child{page-break-after:auto}
header{flex:none;border-bottom:1px solid ${PALETTE.muted};padding-bottom:2mm}
h1{font-size:14px;line-height:1.3;margin:0;overflow-wrap:anywhere}
p{font-size:10px;margin:1mm 0 0;overflow-wrap:anywhere}
.rows{display:grid;grid-template-rows:repeat(2,minmax(0,1fr));gap:3mm;flex:1;min-height:0}
.sheet-row{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4mm;min-height:0;break-inside:avoid}
figure{margin:0;min-width:0;min-height:0;display:flex;flex-direction:column;gap:1mm;break-inside:avoid}
figcaption{font-size:10px;line-height:1.3;overflow-wrap:anywhere;flex:none}
svg{width:100%;height:100%;min-height:0;flex:1;display:block}
@media screen{body{max-width:285mm;margin:auto}.page{padding:6mm;height:209mm}}
</style></head><body>${pages}</body></html>`;
}
