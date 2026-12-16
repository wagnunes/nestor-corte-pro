/** PDFs de produção gerados no navegador a partir dos mesmos SVGs das telas. */
import { PDFDocument } from "pdf-lib";
import {
  DEFAULT_LABEL_SIZE,
  DEFAULT_LABEL_SIZES,
  labelSvg,
  normalizeLabelSizes,
  type LabelData,
  type LabelOptions,
} from "./labels";
import { sheetPlanSvg } from "./plan-sheet";
import type { NestingResult, Piece, Project } from "./types";

export const LABEL_CONFIG_STORAGE_KEY = "cncnestpro.labelConfig";

const A4_WIDTH_MM = 210;
const A4_HEIGHT_MM = 297;
const PLAN_MARGIN_MM = 6;
const RASTER_DPI = 200;
const PT_PER_MM = 72 / 25.4;

const points = (mm: number) => mm * PT_PER_MM;
const finitePositive = (value: number | undefined, fallback: number) =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
const finiteNonNegative = (value: number | undefined, fallback: number) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;

export function normalizePackageLabelOptions(options: LabelOptions = {}): LabelOptions {
  const widthMm = Math.max(20, finitePositive(options.widthMm, DEFAULT_LABEL_SIZE.widthMm));
  const heightMm = Math.max(20, finitePositive(options.heightMm, DEFAULT_LABEL_SIZE.heightMm));
  return {
    showSketch: typeof options.showSketch === "boolean" ? options.showSketch : true,
    company: typeof options.company === "string" ? options.company.trim() : "",
    widthMm,
    heightMm,
    layout: options.layout === "a4" ? "a4" : "roll",
    marginMm: Math.min(
      finiteNonNegative(options.marginMm, 2),
      Math.min(widthMm, heightMm) / 4,
    ),
    gapMm: finiteNonNegative(options.gapMm, 2),
    pageMarginMm: finiteNonNegative(options.pageMarginMm, 6),
    visibleFields: options.visibleFields && typeof options.visibleFields === "object" ? options.visibleFields : {},
    logoDataUrl: typeof options.logoDataUrl === "string" ? options.logoDataUrl : "",
    offsets: options.offsets && typeof options.offsets === "object" ? options.offsets : {},
    sizes: normalizeLabelSizes(options.sizes ?? DEFAULT_LABEL_SIZES),
  };
}

/** Lê a última configuração da tela Etiquetas somente durante a ação de exportação. */
export function readPackageLabelOptions(storage: Pick<Storage, "getItem">): LabelOptions {
  try {
    const raw = storage.getItem(LABEL_CONFIG_STORAGE_KEY);
    if (!raw) return normalizePackageLabelOptions();
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return normalizePackageLabelOptions();
    }
    return normalizePackageLabelOptions(parsed as LabelOptions);
  } catch {
    return normalizePackageLabelOptions();
  }
}

export type SvgRasterizer = (svg: string, widthMm: number, heightMm: number) => Promise<Uint8Array>;

/** Rasteriza em 200 dpi para preservar textos, QR/código de barras e o desenho no PDF. */
async function rasterizeSvg(svg: string, widthMm: number, heightMm: number): Promise<Uint8Array> {
  const scale = RASTER_DPI / 25.4;
  const width = Math.max(1, Math.round(widthMm * scale));
  const height = Math.max(1, Math.round(heightMm * scale));
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Não foi possível preparar a imagem do PDF.");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((value) => {
        if (value) resolve(value);
        else reject(new Error("Não foi possível gerar a imagem do PDF."));
      }, "image/png");
    });
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}

function preparePdf(title: string, client: string): Promise<PDFDocument> {
  return PDFDocument.create().then((pdf) => {
    pdf.setTitle(title);
    pdf.setAuthor(client || "NÃO INFORMADO");
    pdf.setCreator("Nestor Corte Pro");
    pdf.setProducer("Nestor Corte Pro");
    pdf.setSubject("Documentos de produção do plano de corte");
    return pdf;
  });
}

interface A4Placement {
  label: LabelData;
  xMm: number;
  yMm: number;
}

function layoutLabelsA4(labels: LabelData[], options: LabelOptions): A4Placement[][] {
  const width = options.widthMm ?? DEFAULT_LABEL_SIZE.widthMm;
  const height = options.heightMm ?? DEFAULT_LABEL_SIZE.heightMm;
  const gap = options.gapMm ?? 2;
  const margin = options.pageMarginMm ?? 6;
  const availableWidth = A4_WIDTH_MM - margin * 2;
  const availableHeight = A4_HEIGHT_MM - margin * 2;
  if (width > availableWidth || height > availableHeight || availableWidth <= 0 || availableHeight <= 0) {
    throw new Error("A etiqueta não cabe na folha A4 com a margem configurada. Revise a configuração em Etiquetas.");
  }
  const columns = Math.max(1, Math.floor((availableWidth + gap) / (width + gap)));
  const rows = Math.max(1, Math.floor((availableHeight + gap) / (height + gap)));
  const perPage = columns * rows;
  const gridWidth = columns * width + (columns - 1) * gap;
  const startX = margin + (availableWidth - gridWidth) / 2;
  const pages: A4Placement[][] = [];

  labels.forEach((label, index) => {
    const pageIndex = Math.floor(index / perPage);
    const slot = index % perPage;
    const column = slot % columns;
    const row = Math.floor(slot / columns);
    const page = pages[pageIndex] ?? [];
    page.push({
      label,
      xMm: startX + column * (width + gap),
      yMm: A4_HEIGHT_MM - margin - (row + 1) * height - row * gap,
    });
    pages[pageIndex] = page;
  });
  return pages;
}

export async function buildLabelsPdf(
  labels: LabelData[],
  inputOptions: LabelOptions = {},
  rasterize: SvgRasterizer = rasterizeSvg,
): Promise<Uint8Array> {
  if (!labels.length) throw new Error("Nenhuma etiqueta disponível para exportar.");
  const options = normalizePackageLabelOptions(inputOptions);
  const width = options.widthMm ?? DEFAULT_LABEL_SIZE.widthMm;
  const height = options.heightMm ?? DEFAULT_LABEL_SIZE.heightMm;
  const pdf = await preparePdf("Etiquetas de produção", labels[0]?.client ?? "");

  if (options.layout === "a4") {
    for (const placements of layoutLabelsA4(labels, options)) {
      const page = pdf.addPage([points(A4_WIDTH_MM), points(A4_HEIGHT_MM)]);
      for (const placement of placements) {
        const svg = labelSvg(placement.label, options);
        const image = await pdf.embedPng(await rasterize(svg, width, height));
        page.drawImage(image, {
          x: points(placement.xMm),
          y: points(placement.yMm),
          width: points(width),
          height: points(height),
        });
      }
    }
  } else {
    for (const label of labels) {
      const page = pdf.addPage([points(width), points(height)]);
      const image = await pdf.embedPng(await rasterize(labelSvg(label, options), width, height));
      page.drawImage(image, { x: 0, y: 0, width: points(width), height: points(height) });
    }
  }
  return pdf.save();
}

function svgViewBox(svg: string): { width: number; height: number } {
  const match = /viewBox="0\s+0\s+([\d.]+)\s+([\d.]+)"/.exec(svg);
  const width = Number(match?.[1]);
  const height = Number(match?.[2]);
  if (!(width > 0) || !(height > 0)) throw new Error("O desenho do plano não possui dimensões válidas.");
  return { width, height };
}

/** O pacote completo sempre omite fitas de borda, mantendo as usinagens visíveis. */
export async function buildCutPlanPdf(
  project: Project,
  pieces: Piece[],
  nesting: NestingResult,
  rasterize: SvgRasterizer = rasterizeSvg,
): Promise<Uint8Array> {
  if (!nesting.sheets.length) throw new Error("Nenhuma chapa disponível para o plano de corte.");
  const pdf = await preparePdf("Plano de corte — sem fitas de borda", project.client);
  const availableWidth = A4_WIDTH_MM - PLAN_MARGIN_MM * 2;
  const availableHeight = A4_HEIGHT_MM - PLAN_MARGIN_MM * 2;

  for (const sheet of nesting.sheets) {
    const svg = sheetPlanSvg(project, pieces, sheet, nesting.sheets.length, {
      showOperations: true,
      showBanding: false,
    });
    const viewBox = svgViewBox(svg);
    const fit = Math.min(availableWidth / viewBox.width, availableHeight / viewBox.height);
    const width = viewBox.width * fit;
    const height = viewBox.height * fit;
    const image = await pdf.embedPng(await rasterize(svg, width, height));
    const page = pdf.addPage([points(A4_WIDTH_MM), points(A4_HEIGHT_MM)]);
    page.drawImage(image, {
      x: points((A4_WIDTH_MM - width) / 2),
      y: points((A4_HEIGHT_MM - height) / 2),
      width: points(width),
      height: points(height),
    });
  }
  return pdf.save();
}
