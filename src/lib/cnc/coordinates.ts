/**
 * Convenção cartesiana única do CNC NEST PRO.
 *
 * Modelo físico (mm): origem no canto inferior esquerdo da chapa,
 * X+ para a direita, Y+ para cima e Z+ acima da mesa.
 * SVG/canvas usam Y crescente para baixo, portanto a inversão de Y acontece
 * exclusivamente nestas funções de apresentação.
 */
export const SHEET_COORDINATE_SYSTEM = {
  unit: "mm",
  origin: "bottom-left",
  xPositive: "right",
  yPositive: "up",
  zPositive: "above-table",
} as const;

export interface SheetPoint {
  x: number;
  y: number;
}

/** Canto da chapa usado como ponto zero na saída .TAP e nas leituras de tela. */
export type SheetOrigin = "bl" | "br" | "tl" | "tr";

export const SHEET_ORIGIN_LABELS: Record<SheetOrigin, string> = {
  bl: "Inferior esquerdo",
  br: "Inferior direito",
  tl: "Superior esquerdo",
  tr: "Superior direito",
};

/**
 * Converte um ponto do modelo interno (origem inferior esquerda) para o
 * ponto zero escolhido. Espelha X e/ou Y conforme o canto; Z nunca muda.
 */
export function transformForOrigin(x: number, y: number, width: number, height: number, origin: SheetOrigin = "bl"): SheetPoint {
  return {
    x: origin === "br" || origin === "tr" ? width - x : x,
    y: origin === "tl" || origin === "tr" ? height - y : y,
  };
}

/**
 * Coordenada de máquina a partir do canto escolhido. Modo positivo espelha os eixos
 * (transformForOrigin); modo negativo só desloca: X = x − W / Y = y − H nos cantos
 * opostos, mantendo o sentido dos eixos (ex.: TurboDuo).
 */
export function toMachineXY(x: number, y: number, width: number, height: number, origin: SheetOrigin = "bl", negative = false): SheetPoint {
  if (!negative) return transformForOrigin(x, y, width, height, origin);
  return {
    x: origin === "br" || origin === "tr" ? x - width : x,
    y: origin === "tl" || origin === "tr" ? y - height : y,
  };
}

/** Inversa de toMachineXY: coordenada de máquina → física (origem inferior esquerda). */
export function fromMachineXY(x: number, y: number, width: number, height: number, origin: SheetOrigin = "bl", negative = false): SheetPoint {
  if (!negative) return transformForOrigin(x, y, width, height, origin);
  return {
    x: origin === "br" || origin === "tr" ? x + width : x,
    y: origin === "tl" || origin === "tr" ? y + height : y,
  };
}

/** Verdadeiro quando o ponto zero espelha exatamente um eixo (inverte o sentido dos arcos). */
export function originMirrorsArcs(origin: SheetOrigin = "bl"): boolean {
  return origin !== "bl" && origin !== "tr";
}

export interface ScreenOffset {
  x: number;
  y: number;
}

const ZERO_OFFSET: ScreenOffset = { x: 0, y: 0 };

/** Converte um ponto cartesiano da chapa para SVG, preservando X e invertendo somente Y. */
export function sheetPointToSvg(point: SheetPoint, maxY: number, offset: ScreenOffset = ZERO_OFFSET): SheetPoint {
  return { x: offset.x + point.x, y: offset.y + maxY - point.y };
}

/** Converte a caixa inferior-esquerda da chapa para a caixa superior-esquerda usada pelo SVG. */
export function sheetRectToSvg(
  x: number,
  y: number,
  width: number,
  height: number,
  maxY: number,
  offset: ScreenOffset = ZERO_OFFSET,
) {
  return { x: offset.x + x, y: offset.y + maxY - y - height, width, height };
}

/** Converte um ponto SVG de volta para coordenadas cartesianas da chapa. */
export function svgPointToSheet(point: SheetPoint, maxY: number, offset: ScreenOffset = ZERO_OFFSET): SheetPoint {
  return { x: point.x - offset.x, y: maxY - (point.y - offset.y) };
}

/** Caminho SVG de pontos reais da chapa. */
export function sheetPathToSvgPath(points: SheetPoint[], maxY: number): string {
  return points
    .map((point, index) => {
      const screen = sheetPointToSvg(point, maxY);
      return `${index ? "L" : "M"}${screen.x} ${screen.y}`;
    })
    .join(" ");
}

interface AxisSvgOptions {
  originX: number;
  originY: number;
  size: number;
  xColor: string;
  yColor: string;
  zColor: string;
  textColor: string;
}

/** Indicador vetorial X/Y/Z para documentos SVG exportados. */
export function coordinateAxesSvg(options: AxisSvgOptions & { origin?: SheetOrigin }): string {
  const { originX: x, originY: y, size: s, xColor, yColor, zColor, textColor } = options;
  const origin = options.origin ?? "bl";
  // dx: sentido de X+ na tela; dy: sentido de Y+ na tela (-1 = para cima no SVG).
  const dx = origin === "br" || origin === "tr" ? -1 : 1;
  const dy = origin === "tl" || origin === "tr" ? 1 : -1;
  const sw = Math.max(2, s * 0.045);
  const font = Math.max(12, s * 0.18);
  const xe = x + dx * s;
  const ye = y + dy * s;
  const xAnchor = dx > 0 ? "start" : "end";
  return `<g aria-label="Origem X0 Y0 no canto ${SHEET_ORIGIN_LABELS[origin].toLowerCase()}; setas X+ e Y+ apontam para dentro da chapa; Z positivo acima da mesa" fill="none" stroke-linecap="round" stroke-linejoin="round">
  <circle cx="${x}" cy="${y}" r="${sw * 1.2}" fill="${textColor}" stroke="none"/>
  <path d="M ${x} ${y} H ${xe}" stroke="${xColor}" stroke-width="${sw}"/>
  <path d="M ${xe} ${y} l ${-dx * s * 0.13} ${-s * 0.08} m ${dx * s * 0.13} ${s * 0.08} l ${-dx * s * 0.13} ${s * 0.08}" stroke="${xColor}" stroke-width="${sw}"/>
  <path d="M ${x} ${y} V ${ye}" stroke="${yColor}" stroke-width="${sw}"/>
  <path d="M ${x} ${ye} l ${-s * 0.08} ${-dy * s * 0.13} m ${s * 0.08} ${dy * s * 0.13} l ${s * 0.08} ${-dy * s * 0.13}" stroke="${yColor}" stroke-width="${sw}"/>
  <text x="${xe + dx * font * 0.2}" y="${y + font * 0.35}" text-anchor="${xAnchor}" fill="${xColor}" stroke="none" font-size="${font}" font-weight="700">X+</text>
  <text x="${x + dx * font * 0.18}" y="${ye + (dy < 0 ? font * 0.35 : font * 0.9)}" text-anchor="${xAnchor}" fill="${yColor}" stroke="none" font-size="${font}" font-weight="700">Y+</text>
  <text x="${x + dx * s * 0.44}" y="${y + dy * s * 0.48}" text-anchor="${xAnchor}" fill="${zColor}" stroke="none" font-size="${font * 0.78}" font-weight="700">Z+ acima</text>
  <text x="${x + dx * font * 0.18}" y="${y - dy * font * 0.9}" text-anchor="${xAnchor}" fill="${textColor}" stroke="none" font-size="${font * 0.78}">0,0</text>
 </g>`;
}

/**
 * Coordenada exata (mm) de uma peça a partir do ponto zero escolhido: canto do
 * retângulo da peça mais próximo do zero, medido a partir desse canto da chapa.
 */
export function pieceOriginCoordinate(
  item: { x: number; y: number; width: number; height: number },
  sheet: { width: number; height: number },
  origin: SheetOrigin = "bl",
): SheetPoint {
  const right = origin === "br" || origin === "tr";
  const top = origin === "tl" || origin === "tr";
  return transformForOrigin(right ? item.x + item.width : item.x, top ? item.y + item.height : item.y, sheet.width, sheet.height, origin);
}