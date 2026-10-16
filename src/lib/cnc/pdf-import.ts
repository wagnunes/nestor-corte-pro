/**
 * Importação de PDF (plano/lista de peças Promob · Corte Certo · Gabster).
 * Regra de fabricação: peças nomeadas "Porta" recebem dois furos de dobradiça
 * Ø35 × 13 mm (eixo X a 117,5 mm da esquerda e da direita · eixo Y a 22,5 mm).
 * Extrai texto por linha (agrupamento por coordenada Y) e interpreta a tabela
 * "# | Compr. | Largura | Quant. | Rotação | Nome | PA".
 * Nunca inventa valores: ausência => null / NÃO INFORMADO.
 */
import type { Face, Piece } from "./types";
import { NOT_INFORMED } from "./types";
import { parseNumber, uid } from "./parser";
import type { PromobResult } from "./promob";
import type { Mask } from "./pdf-marks";
import { analyzeMarks, removeEdgeBandMarks, removeRules } from "./pdf-marks";

async function loadPdfjs() {
  const pdfjs = await import("pdfjs-dist");
  const workerUrl = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  return pdfjs;
}

export interface PdfExtraction {
  lines: string[];
  /** "TEXTO" = camada de texto do PDF · "OCR" = PDF vetorizado/digitalizado */
  method: "TEXTO" | "OCR";
  pages: number;
}

/** Extrai o texto do PDF preservando linhas; usa OCR quando não há camada de texto. */
export async function extractPdfLines(
  data: ArrayBuffer,
  onProgress?: (msg: string) => void,
): Promise<PdfExtraction> {
  const pdfjs = await loadPdfjs();
  const doc = await pdfjs.getDocument({ data }).promise;
  const lines: string[] = [];
  /** posição (página + Y do PDF) de cada linha de texto, para a leitura das fitas */
  const textRows: { page: number; y: number; index: number }[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    // Agrupamento por linha com tolerância proporcional à altura da fonte:
    // muitos geradores (Promob/Corte Certo) desalinham as células da mesma linha
    // em 1–4 pt, o que quebra o agrupamento por Y arredondado.
    const items: { x: number; y: number; h: number; s: string }[] = [];
    for (const item of content.items) {
      const it = item as { str?: string; transform?: number[]; height?: number };
      if (!it.str || !it.str.trim() || !it.transform) continue;
      items.push({
        x: it.transform[4]!,
        y: it.transform[5]!,
        h: Math.abs(it.transform[3] ?? 0) || it.height || 10,
        s: it.str,
      });
    }
    items.sort((a, b) => b.y - a.y);
    const rows: { y: number; items: typeof items }[] = [];
    for (const it of items) {
      const row = rows[rows.length - 1];
      const tol = Math.max(3, it.h * 0.6);
      if (row && Math.abs(row.y - it.y) <= tol) {
        row.items.push(it);
        row.y = (row.y * (row.items.length - 1) + it.y) / row.items.length;
      } else {
        rows.push({ y: it.y, items: [it] });
      }
    }
    for (const row of rows) {
      const text = row.items
        .sort((a, b) => a.x - b.x)
        .map((t) => t.s)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      if (text) {
        textRows.push({ page: p, y: row.y, index: lines.length });
        lines.push(text);
      }
    }
  }

  if (isPdfPieceList(lines)) {
    // A camada de texto não traz os sublinhados (fita de borda): eles são
    // desenhados como vetores. Rasteriza a página e faz a leitura profunda das
    // marcas, casando cada linha de texto com a linha da grade pelo Y.
    onProgress?.("Lendo marcas de fita de borda…");
    await attachEdgeBands(doc, lines, textRows);

    // SketchCut desenha "beige_matt 15 mm" como vetor no topo da página: não
    // existe na camada de texto. Se o cabeçalho não trouxe material/espessura,
    // faz OCR só da faixa acima da tabela da 1ª página.
    const probe = parsePdfPieceList(lines, "probe");
    if (!probe.environment || probe.sheet.thickness === null) {
      onProgress?.("Lendo material e espessura do cabeçalho…");
      const headerRow = textRows.find((r) => r.page === 1 && /Compr\.?.*Largura/i.test(lines[r.index] ?? ""));
      const extra = await ocrPageTop(doc, headerRow?.y ?? null).catch(() => [] as string[]);
      if (extra.length > 0) lines.unshift(...extra);
    }

    // Páginas sem nenhuma linha de peça na camada de texto (ex.: 2ª página
    // vetorizada, ou página com poucas linhas) são forçadas via OCR.
    const rowsByPage = new Map<number, number>();
    for (const r of textRows) {
      if (parsePieceRow(lines[r.index] ?? "") !== null)
        rowsByPage.set(r.page, (rowsByPage.get(r.page) ?? 0) + 1);
    }
    const missing: number[] = [];
    for (let p = 1; p <= doc.numPages; p++) if (!rowsByPage.get(p)) missing.push(p);
    if (missing.length > 0) {
      const extra = await ocrPages(doc, missing, doc.numPages, onProgress);
      if (extra.length > 0) lines.push(...extra);
    }
    return { lines, method: "TEXTO", pages: doc.numPages };
  }

  // PDF vetorizado (texto desenhado como curvas) => OCR guiado pela grade da tabela
  onProgress?.("PDF sem camada de texto — executando OCR da tabela…");
  const allPages = Array.from({ length: doc.numPages }, (_, i) => i + 1);
  const ocrLines = await ocrPages(doc, allPages, doc.numPages, onProgress);
  return { lines: ocrLines, method: "OCR", pages: doc.numPages };
}

type PdfDoc = { numPages: number; getPage: (n: number) => Promise<unknown> };

/**
 * OCR das páginas indicadas. Cada página é lida pela grade da tabela; quando a
 * grade não é detectada (páginas com poucas linhas, tabela sem bordas ou
 * continuação da lista sem cabeçalho) recorre ao OCR do bloco inteiro, para que
 * nenhuma página seja descartada silenciosamente.
 */
async function ocrPages(
  doc: unknown,
  pages: number[],
  totalPages: number,
  onProgress?: (msg: string) => void,
): Promise<string[]> {
  const document = doc as PdfDoc;
  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker("por");
  const out: string[] = [];
  let seqRow = 0;
  try {
    for (const p of pages) {
      onProgress?.(`OCR página ${p}/${totalPages}…`);
      const page = (await document.getPage(p)) as unknown as {
        getViewport: (o: { scale: number }) => { width: number; height: number };
        render: (o: unknown) => { promise: Promise<void> };
      };
      const viewport = page.getViewport({ scale: 4 });
      const canvas = document_createCanvas(viewport.width, viewport.height);
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("Canvas indisponível para renderizar o PDF.");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: ctx, viewport } as never).promise;

      const pageLines: string[] = [];
      const grid = buildGrid(ctx, canvas.width, canvas.height);
      if (grid) {
        // cabeçalho (Ordem / Material / Espessura) fica acima da tabela e também
        // precisa de OCR: sem camada de texto ele seria perdido
        const headerLines = await ocrHeaderLines(worker, ctx, {
          // largura total da página: "Espessura" costuma ficar à direita, fora da tabela
          x: 0,
          y: 0,
          w: canvas.width,
          h: Math.max(0, grid.tableTop - 6),
        });
        pageLines.push(...headerLines);
        let rowsRead = 0;
        for (const row of grid.rows) {
          const cells: string[] = [];
          for (let c = 0; c < Math.min(grid.cols.length, 6); c++) {
            const box = { ...grid.cols[c]!, y: row.y, h: row.h };
            const numeric = c <= 3;
            let text = "";
            if (!isCellBlank(ctx, box)) {
              text = numeric ? await ocrNumericCell(worker, ctx, box) : await ocrCell(worker, ctx, box, false);
            }
            cells.push(text);
          }
          // sem Compr. ou Largura legíveis não é linha de peça (cabeçalho/rodapé)
          if (!cells[1] || !cells[2]) continue;
          // leitura profunda: sublinhados sob a medida = fita de borda naquela cota
          // (1 traço = uma face fitada · 2 traços = ambas as faces)
          const fbLen = grid.cols[1] ? countUnderlines(ctx, { ...grid.cols[1], y: row.y, h: row.h }) : 0;
          const fbWid = grid.cols[2] ? countUnderlines(ctx, { ...grid.cols[2], y: row.y, h: row.h }) : 0;
          // o número da peça vem da ordem das linhas: o "#" impresso é sublinhado e
          // confunde o OCR, a sequência da tabela é sempre confiável
          seqRow += 1;
          rowsRead += 1;
          const line = `${seqRow}. ${cells[1]} ${cells[2]} ${cells[3] || "1"} ${cells[4] ?? ""} ${cells[5] ?? ""}`
            .replace(/\s+/g, " ")
            .trim();
          pageLines.push(fbLen || fbWid ? `${line} @FB=${fbLen},${fbWid}` : line);
        }
        if (rowsRead === 0) {
          // grade encontrada mas nenhuma linha de peça: força a leitura livre
          const fallback = await ocrFullPage(worker, ctx, canvas.width, canvas.height);
          pageLines.push(...fallback);
        }
      } else {
        onProgress?.(`OCR página ${p}/${totalPages} — leitura livre (tabela sem grade)…`);
        const fallback = await ocrFullPage(worker, ctx, canvas.width, canvas.height);
        pageLines.push(...fallback);
      }
      out.push(...pageLines);
    }
  } finally {
    await worker.terminate();
  }
  return out;
}

function document_createCanvas(w: number, h: number): HTMLCanvasElement {
  const canvas = globalThis.document.createElement("canvas");
  canvas.width = Math.ceil(w);
  canvas.height = Math.ceil(h);
  return canvas;
}

/** OCR da faixa superior da 1ª página (acima da linha de títulos da tabela). */
async function ocrPageTop(doc: unknown, headerPdfY: number | null): Promise<string[]> {
  const page = (await (doc as PdfDoc).getPage(1)) as unknown as {
    getViewport: (o: { scale: number }) => { width: number; height: number };
    render: (o: unknown) => { promise: Promise<void> };
  };
  const scale = 4;
  const viewport = page.getViewport({ scale });
  const canvas = document_createCanvas(viewport.width, viewport.height);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return [];
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, canvasContext: ctx, viewport } as never).promise;
  const pageH = viewport.height / scale;
  // Y do PDF cresce para cima; topo da página até um pouco acima dos títulos
  const bottom = headerPdfY !== null ? (pageH - headerPdfY - 14) * scale : canvas.height * 0.15;
  const h = Math.max(60, Math.min(canvas.height * 0.3, bottom));
  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker("por");
  try {
    return await ocrHeaderLines(worker, ctx, { x: 0, y: 0, w: canvas.width, h: Math.floor(h) });
  } finally {
    await (worker as { terminate: () => Promise<unknown> }).terminate();
  }
}

/** OCR de toda a página, em blocos verticais, sem depender da grade da tabela. */
async function ocrFullPage(
  worker: unknown,
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
): Promise<string[]> {
  const bands = 3;
  const out: string[] = [];
  for (let i = 0; i < bands; i++) {
    const y = Math.floor((h / bands) * i);
    const bh = Math.floor(h / bands);
    const lines = await ocrHeaderLines(worker, ctx, { x: 0, y, w, h: bh });
    out.push(...lines);
  }
  return out;
}

interface Box {
  x: number;
  w: number;
  y: number;
  h: number;
}

/** máscara de pixels escuros da página renderizada */
function darkMask(ctx: CanvasRenderingContext2D, w: number, h: number): Uint8Array {
  const px = ctx.getImageData(0, 0, w, h).data;
  const mask = new Uint8Array(w * h);
  for (let i = 0, j = 0; j < mask.length; i += 4, j++) {
    const lum = px[i]! * 0.299 + px[i + 1]! * 0.587 + px[i + 2]! * 0.114;
    mask[j] = lum < 160 ? 1 : 0;
  }
  return mask;
}

/** agrupa índices consecutivos e devolve o centro de cada grupo */
function centers(indices: number[]): number[] {
  const out: number[] = [];
  let start = -1;
  let prev = -2;
  for (const i of indices) {
    if (i !== prev + 1) {
      if (start >= 0) out.push(Math.round((start + prev) / 2));
      start = i;
    }
    prev = i;
  }
  if (start >= 0) out.push(Math.round((start + prev) / 2));
  return out;
}

/**
 * Detecta a grade da tabela a partir das réguas impressas.
 * Estratégia robusta (funciona em PDFs "Print To PDF"/SketchCut, Promob, Gabster):
 * 1) localiza as réguas verticais mais longas da página — elas delimitam a faixa
 *    vertical da tabela, mesmo quando existem réguas horizontais de cabeçalho
 *    fora dela (Ordem / Material / Espessura);
 * 2) dentro dessa faixa, procura as réguas horizontais restritas à largura da
 *    tabela (e não à largura da página).
 */
function buildGrid(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
): {
  rows: { y: number; h: number }[];
  cols: { x: number; w: number }[];
  tableTop: number;
  tableLeft: number;
  tableRight: number;
} | null {
  const mask = darkMask(ctx, w, h);

  // ---- réguas verticais: maior corrida contínua de pixels escuros por coluna
  const runLen = new Int32Array(w);
  const runY0 = new Int32Array(w);
  const runY1 = new Int32Array(w);
  for (let x = 0; x < w; x++) {
    let run = 0;
    let start = 0;
    for (let y = 0; y < h; y++) {
      if (mask[y * w + x]) {
        if (run === 0) start = y;
        run += 1;
        if (run > runLen[x]!) {
          runLen[x] = run;
          runY0[x] = start;
          runY1[x] = y;
        }
      } else {
        run = 0;
      }
    }
  }
  let longest = 0;
  for (let x = 0; x < w; x++) if (runLen[x]! > longest) longest = runLen[x]!;
  // tolerante a páginas curtas (poucas linhas): a régua vertical é bem menor
  if (longest < Math.max(24, h * 0.008)) return null;
  const candidates: number[] = [];
  const y0s: number[] = [];
  const y1s: number[] = [];
  for (let x = 0; x < w; x++) {
    if (runLen[x]! < longest * 0.6) continue;
    candidates.push(x);
    y0s.push(runY0[x]!);
    y1s.push(runY1[x]!);
  }
  const vLines = centers(candidates);
  if (vLines.length < 3) return null;
  const median = (arr: number[]) => {
    const s = [...arr].sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)]!;
  };
  const bandTop = median(y0s);
  const bandBottom = median(y1s);
  if (bandBottom - bandTop < 14) return null;

  const left = vLines[0]!;
  const right = vLines[vLines.length - 1]!;
  const tableW = right - left;
  if (tableW < w * 0.2) return null;

  // ---- réguas horizontais dentro da faixa e da largura da tabela
  const hIdx: number[] = [];
  const from = Math.max(0, bandTop - 4);
  const to = Math.min(h - 1, bandBottom + 4);
  for (let y = from; y <= to; y++) {
    let dark = 0;
    for (let x = left; x <= right; x++) if (mask[y * w + x]) dark++;
    if (dark > tableW * 0.7) hIdx.push(y);
  }
  const hLines = centers(hIdx);
  if (hLines.length < 2) return null;

  const cols: { x: number; w: number }[] = [];
  for (let i = 0; i < vLines.length - 1; i++) {
    const x = vLines[i]! + 3;
    const cw = vLines[i + 1]! - vLines[i]! - 6;
    if (cw > 12) cols.push({ x, w: cw });
  }
  const rows: { y: number; h: number }[] = [];
  for (let i = 0; i < hLines.length - 1; i++) {
    const y = hLines[i]! + 3;
    const rh = hLines[i + 1]! - hLines[i]! - 6;
    if (rh > 10) rows.push({ y, h: rh });
  }
  if (rows.length < 1 || cols.length < 3) return null;
  return { rows, cols, tableTop: hLines[0]!, tableLeft: left, tableRight: right };
}

function isCellBlank(ctx: CanvasRenderingContext2D, box: Box): boolean {
  const px = ctx.getImageData(box.x, box.y, box.w, box.h).data;
  let dark = 0;
  for (let i = 0; i < px.length; i += 4) {
    const lum = px[i]! * 0.299 + px[i + 1]! * 0.587 + px[i + 2]! * 0.114;
    if (lum < 160) dark++;
  }
  return dark < (box.w * box.h) / 400;
}

/**
 * Leitura profunda dos sublinhados: conta os grupos horizontais de traço
 * desenhados sob a medida (indicação de fita de borda). Usa a mesma análise de
 * componentes da leitura numérica, portanto o resultado é idêntico em qualquer
 * resolução/fonte. Um grupo = uma face fitada · dois grupos = ambas as faces.
 */
function countUnderlines(ctx: CanvasRenderingContext2D, box: Box): number {
  const mask = rawCellMask(ctx, box);
  if (!mask) return 0;
  removeRules(mask);
  return analyzeMarks(mask).underlineGroups;
}

/**
 * PDFs com camada de texto: os sublinhados de fita de borda são vetores e não
 * aparecem no texto. Rasteriza cada página, detecta a grade da tabela e anexa
 * `@FB=<Compr.>,<Largura>` às linhas de peça, casando texto e grade pelo Y.
 * Falhas de rasterização nunca interrompem a importação.
 */
async function attachEdgeBands(
  doc: { numPages: number; getPage: (n: number) => Promise<unknown> },
  lines: string[],
  textRows: { page: number; y: number; index: number }[],
): Promise<void> {
  const pieceRows = textRows.filter((r) => parsePieceRow(lines[r.index] ?? "") !== null);
  if (pieceRows.length === 0) return;
  const pages = [...new Set(pieceRows.map((r) => r.page))];
  for (const p of pages) {
    try {
      const page = (await doc.getPage(p)) as unknown as {
        getViewport: (o: { scale: number }) => { width: number; height: number; convertToViewportPoint: (x: number, y: number) => number[] };
        render: (o: unknown) => { promise: Promise<void> };
      };
      const viewport = page.getViewport({ scale: 4 });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: ctx, viewport } as never).promise;
      const grid = buildGrid(ctx, canvas.width, canvas.height);
      if (!grid) continue;
      for (const r of pieceRows.filter((x) => x.page === p)) {
        const vy = viewport.convertToViewportPoint(0, r.y)[1]!;
        const gr = grid.rows.find((row) => vy >= row.y - 8 && vy <= row.y + row.h + 8);
        if (!gr) continue;
        const fbLen = grid.cols[1] ? countUnderlines(ctx, { ...grid.cols[1], y: gr.y, h: gr.h }) : 0;
        const fbWid = grid.cols[2] ? countUnderlines(ctx, { ...grid.cols[2], y: gr.y, h: gr.h }) : 0;
        if (fbLen || fbWid) lines[r.index] = `${lines[r.index]} @FB=${fbLen},${fbWid}`;
      }
    } catch {
      // sem canvas/rasterização disponível: segue apenas com a camada de texto
      return;
    }
  }
}




/** OCR do cabeçalho acima da tabela (Ordem / Material / Espessura). */
async function ocrHeaderLines(
  worker: unknown,
  ctx: CanvasRenderingContext2D,
  region: { x: number; y: number; w: number; h: number },
): Promise<string[]> {
  const wk = worker as OcrWorker;
  if (region.w < 40 || region.h < 20) return [];
  const zoom = 2;
  const c = document.createElement("canvas");
  c.width = region.w * zoom;
  c.height = region.h * zoom;
  const cctx = c.getContext("2d");
  if (!cctx) return [];
  cctx.fillStyle = "#ffffff";
  cctx.fillRect(0, 0, c.width, c.height);
  cctx.imageSmoothingEnabled = false;
  cctx.drawImage(ctx.canvas, region.x, region.y, region.w, region.h, 0, 0, c.width, c.height);
  await wk.setParameters({ tessedit_pageseg_mode: "6", tessedit_char_whitelist: "" });
  const { data } = await wk.recognize(c);
  return data.text
    .split(/\n+/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter((l) => l.length > 2);
}




type OcrWorker = {
  recognize: (img: HTMLCanvasElement) => Promise<{ data: { text: string; confidence?: number } }>;
  setParameters: (p: Record<string, unknown>) => Promise<unknown>;
};

/** Binariza o recorte da célula por Otsu (sem remover nada). */
function rawCellMask(ctx: CanvasRenderingContext2D, box: Box): Mask | null {
  const { x, y, w, h } = box;
  if (w <= 0 || h <= 0) return null;
  const px = ctx.getImageData(x, y, w, h).data;
  const lum = new Float32Array(w * h);
  let min = 255;
  let max = 0;
  for (let i = 0, j = 0; j < lum.length; i += 4, j++) {
    const l = px[i]! * 0.299 + px[i + 1]! * 0.587 + px[i + 2]! * 0.114;
    lum[j] = l;
    if (l < min) min = l;
    if (l > max) max = l;
  }
  // Otsu sobre o histograma local (independe do contraste do PDF)
  const hist = new Array<number>(256).fill(0);
  for (let j = 0; j < lum.length; j++) hist[Math.round(lum[j]!)]! += 1;
  const total = lum.length;
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t]!;
  let sumB = 0;
  let wB = 0;
  let best = 0;
  let thr = 160;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]!;
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t]!;
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) {
      best = between;
      thr = t;
    }
  }
  if (max - min < 25) return null; // célula uniforme => sem tinta
  const data = new Uint8Array(w * h);
  for (let j = 0; j < data.length; j++) data[j] = lum[j]! <= thr ? 1 : 0;
  return { data, w, h };
}

/**
 * Recorta a célula, apaga réguas da tabela e marcas de fita de borda
 * ("_1450_", "= = ="), preservando os dígitos. Sem isso o OCR lê o sublinhado
 * como dígito extra (ex.: "_800_" viraria 2800).
 */
function cellBitmap(
  ctx: CanvasRenderingContext2D,
  box: Box,
): { mask: Uint8Array; w: number; h: number } | null {
  const m = rawCellMask(ctx, box);
  if (!m) return null;
  removeRules(m);
  removeEdgeBandMarks(m);
  return { mask: m.data, w: m.w, h: m.h };
}




/** Canvas em preto e branco com a tinta recortada e ampliada para a altura alvo. */
function inkCanvas(
  bmp: { mask: Uint8Array; w: number; h: number },
  targetHeight: number,
  bold: boolean,
): HTMLCanvasElement | null {
  const { mask, w, h } = bmp;
  let x0 = w;
  let x1 = -1;
  let y0 = h;
  let y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!mask[y * w + x]) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (x1 < 0 || y1 - y0 < 4) return null;
  const cw = x1 - x0 + 1;
  const ch = y1 - y0 + 1;
  const zoom = Math.max(1, Math.round(targetHeight / ch));
  const pad = Math.round(targetHeight * 0.4);
  const out = document.createElement("canvas");
  out.width = cw * zoom + pad * 2;
  out.height = ch * zoom + pad * 2;
  const octx = out.getContext("2d");
  if (!octx) return null;
  octx.fillStyle = "#ffffff";
  octx.fillRect(0, 0, out.width, out.height);
  octx.fillStyle = "#000000";
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      if (!mask[(y + y0) * w + (x + x0)]) continue;
      const s = bold ? zoom + 1 : zoom;
      octx.fillRect(pad + x * zoom, pad + y * zoom, s, s);
    }
  }
  return out;
}

/**
 * OCR numérico de alta precisão: várias renderizações (tamanhos e espessuras) e
 * dois modos de segmentação, com votação ponderada pela confiança do Tesseract.
 * Só aceita valores plausíveis de marcenaria (inteiros de 1 a 5 dígitos).
 */
async function ocrNumericCell(
  worker: unknown,
  ctx: CanvasRenderingContext2D,
  box: Box,
): Promise<string> {
  const w = worker as OcrWorker;
  const bmp = cellBitmap(ctx, box);
  if (!bmp) return "";
  const variants: HTMLCanvasElement[] = [];
  for (const [height, bold] of [
    [64, false],
    [96, false],
    [96, true],
    [128, false],
  ] as [number, boolean][]) {
    const c = inkCanvas(bmp, height, bold);
    if (c) variants.push(c);
  }
  if (variants.length === 0) return "";

  const votes = new Map<string, number>();
  for (const psm of ["7", "8"]) {
    await w.setParameters({
      tessedit_pageseg_mode: psm,
      tessedit_char_whitelist: "0123456789",
      classify_bln_numeric_mode: "1",
      user_defined_dpi: "300",
    });
    for (const canvas of variants) {
      const { data } = await w.recognize(canvas);
      const digits = data.text.replace(/\D/g, "");
      if (!digits || digits.length > 5) continue;
      const value = Number(digits);
      if (!Number.isFinite(value) || value <= 0 || value > 99999) continue;
      const conf = Math.max(1, data.confidence ?? 50);
      votes.set(digits, (votes.get(digits) ?? 0) + conf);
    }
  }
  if (votes.size === 0) return "";
  let bestKey = "";
  let bestScore = -1;
  for (const [k, score] of votes) {
    if (score > bestScore) {
      bestScore = score;
      bestKey = k;
    }
  }
  return bestKey;
}


/** OCR de uma única célula: imagem isolada e ampliada => leitura confiável. */
async function ocrCell(
  worker: unknown,
  ctx: CanvasRenderingContext2D,
  box: Box,
  numeric: boolean,
): Promise<string> {
  const w = worker as OcrWorker;
  const pad = 8;
  const zoom = 2;
  const cell = document.createElement("canvas");
  cell.width = (box.w + pad * 2) * zoom;
  cell.height = (box.h + pad * 2) * zoom;
  const cctx = cell.getContext("2d");
  if (!cctx) return "";
  cctx.fillStyle = "#ffffff";
  cctx.fillRect(0, 0, cell.width, cell.height);
  cctx.imageSmoothingEnabled = false;
  cctx.drawImage(
    ctx.canvas,
    box.x,
    box.y,
    box.w,
    box.h,
    pad * zoom,
    pad * zoom,
    box.w * zoom,
    box.h * zoom,
  );
  // remove os sublinhados de conferência da tabela (viram ruído para o OCR)
  const ci = cctx.getImageData(0, 0, cell.width, cell.height);
  const cp = ci.data;
  for (let y = 0; y < cell.height; y++) {
    let dark = 0;
    for (let x = 0; x < cell.width; x++) {
      const i = (y * cell.width + x) * 4;
      if (cp[i]! * 0.299 + cp[i + 1]! * 0.587 + cp[i + 2]! * 0.114 < 160) dark++;
    }
    if (dark > cell.width * 0.4) {
      for (let x = 0; x < cell.width; x++) {
        const i = (y * cell.width + x) * 4;
        cp[i] = 255;
        cp[i + 1] = 255;
        cp[i + 2] = 255;
      }
    }
  }
  cctx.putImageData(ci, 0, 0);
  await w.setParameters({
    tessedit_pageseg_mode: "7",
    tessedit_char_whitelist: numeric ? "0123456789.," : "",
  });
  const { data } = await w.recognize(cell);
  const text = data.text.replace(/[|_—–]+/g, " ").replace(/\s+/g, " ").trim();
  if (!numeric) return text;
  // sublinhados da tabela podem virar pontuação: mantém apenas dígitos
  return text.replace(/[^\d.,]/g, "").replace(/[.,]+$/, "");
}

/** Cabeçalho da tabela em variações de layout (pt-BR e en). */
export function isPieceTableHeader(line: string): boolean {
  const l = line.toLowerCase();
  const hasLen = /(compr|comp\.|comprimento|length|altura|medida)/.test(l);
  const hasWid = /(largur|larg\.|width)/.test(l);
  const hasQty = /(quant|qtde|qtd|qte|qty|pç|pcs|peças)/.test(l);
  return (hasLen && hasWid) || (hasLen && hasQty) || (hasWid && hasQty);
}

export function isPdfPieceList(lines: string[]): boolean {
  const rows = lines.filter((l) => parsePieceRow(l) !== null).length;
  if (rows >= 3) return true;
  // listas curtas (1–2 peças) são válidas quando o cabeçalho da tabela está presente
  return rows >= 1 && lines.some(isPieceTableHeader);
}

// tolerante a ruído de OCR: "12. 750 625 1 Não Porta" / "12) 750 625 1"
const ROW =
  /^[|\s]*(\d{1,4})\s*[.,;:)\]]?\s+(\d{1,5}(?:[.,]\d+)?)\s+(\d{1,5}(?:[.,]\d+)?)\s+(\d{1,4})\b\s*(Sim|N[aãáà]o|Yes|No)?\s*(.*)$/i;

// "12. 750 x 625 2 Porta" · "750x625 - 2" (dimensões separadas por x/X/×)
const ROW_X =
  /^[|\s]*(?:(\d{1,4})\s*[.,;:)\]]\s+)?(\d{2,5}(?:[.,]\d+)?)\s*[x×*]\s*(\d{2,5}(?:[.,]\d+)?)\s*(?:[-–|]\s*)?(?:(\d{1,4})\b)?\s*(Sim|N[aãáà]o|Yes|No)?\s*(.*)$/i;

// sem índice: "750 625 2 Não Porta" (exige quantidade plausível e dimensões reais)
const ROW_NOIDX =
  /^[|\s]*(\d{2,5}(?:[.,]\d+)?)\s+(\d{2,5}(?:[.,]\d+)?)\s+(\d{1,3})\b\s*(Sim|N[aãáà]o|Yes|No)?\s*(.*)$/i;

interface PieceRow {
  index: string | null;
  width: number;
  height: number;
  quantity: number;
  rotation: string;
  rest: string;
}

const plausible = (v: number | null) => v !== null && v >= 10 && v <= 6000;

/** Interpreta uma linha de tabela de peças aceitando variações de layout. */
export function parsePieceRow(line: string): PieceRow | null {
  if (isPieceTableHeader(line)) return null;
  const build = (
    idx: string | undefined,
    a: string,
    b: string,
    q: string | undefined,
    rot: string | undefined,
    rest: string | undefined,
  ): PieceRow | null => {
    const width = parseNumber(a);
    const height = parseNumber(b);
    if (!plausible(width) || !plausible(height)) return null;
    const quantity = q ? (parseNumber(q) ?? 1) : 1;
    return {
      index: idx ?? null,
      width: width!,
      height: height!,
      quantity: quantity > 0 ? quantity : 1,
      rotation: (rot ?? "").toLowerCase(),
      rest: (rest ?? "").replace(/[□■☐×xX]\s*$/, "").trim(),
    };
  };

  const mx = ROW_X.exec(line);
  if (mx) {
    const r = build(mx[1], mx[2]!, mx[3]!, mx[4], mx[5], mx[6]);
    if (r) return r;
  }
  const m = ROW.exec(line);
  if (m) {
    const r = build(m[1], m[2]!, m[3]!, m[4], m[5], m[6]);
    if (r) return r;
  }
  const mn = ROW_NOIDX.exec(line);
  if (mn) {
    const r = build(undefined, mn[1]!, mn[2]!, mn[3], mn[4], mn[5]);
    if (r) return r;
  }
  return null;
}

/** Interpreta as linhas extraídas do PDF no modelo interno de peças. */
/**
 * Normaliza um nome de peça vindo de OCR: remove acentos, unifica separadores,
 * corrige confusões clássicas de OCR (l/I/1, 0/O, 5/S, rn/m) e colapsa espaços.
 */
export function normalizePieceName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/rn/g, "m")
    .replace(/[|!1]/g, "l")
    .replace(/0/g, "o")
    .replace(/5/g, "s")
    .replace(/[^a-z]+/g, " ")
    .trim();
}

/**
 * Reconhece "Lateral de gaveta" e suas variações reais de lista de corte:
 * "LAT. GAVETA", "Laterais gaveta", "Gaveta - lateral", "Lat Esq Gav.",
 * "LATERAL GAVETÃO", com ou sem acento, pontuação ou erro de OCR.
 */
export function isDrawerSideName(name: string): boolean {
  const n = normalizePieceName(name);
  if (!n) return false;
  // "gaveta", "gav", "gavetao", "gaveteiro" (OCR pode cortar letras finais)
  const hasDrawer = /\bgav\w*\b/.test(n);
  // "lateral", "laterais", "lat", "lt", "later" — inclui grafias truncadas
  const hasSide = /\b(l[a@]t\w*|lterl|ltral)\b/.test(n);
  return hasDrawer && hasSide;
}

export function parsePdfPieceList(lines: string[], fileName: string): PromobResult {
  const warnings: string[] = [];
  const pieces: Piece[] = [];
  let material = NOT_INFORMED;
  let thickness: number | null = null;
  let order = "";

  // Cabeçalho SketchCut: valores numa linha acima dos rótulos ("beige_matt  15 mm  SketchCut").
  for (const line of lines) {
    if (/Compr\.?.*Largura/i.test(line) || parsePieceRow(line)) break;
    if (/(Material|Espessura|Ordem|Data)\s*:/i.test(line)) continue;
    const mVal = /^\s*([A-Za-zÀ-ú][\wÀ-ú .\-]*?)\s+(\d{1,2}(?:[.,]\d+)?)\s*mm\b/i.exec(line);
    if (mVal) {
      const v = parseNumber(mVal[2]!);
      const name = mVal[1]!.replace(/\bSketchCut\b/gi, "").trim();
      if (name && material === NOT_INFORMED) material = name;
      if (v !== null && v >= 3 && v <= 50 && thickness === null) thickness = v;
      break;
    }
  }

  for (const line of lines) {
    if (material === NOT_INFORMED) {
      const mMat =
        /(?:Material|Chapa|Placa|Mat\.)\s*:?\s*([^:;|]*?)(?:\s+(?:Espessura|Esp\.?|Cor)\b|$)/i.exec(line);
      if (mMat?.[1]?.trim()) material = mMat[1].trim();
    }
    if (thickness === null) {
      const mEsp = /(?:Espessura|Esp\.?|Thickness)\s*(?:\(mm\))?\s*:?\s*([\d.,]+)/i.exec(line);
      if (mEsp?.[1]) thickness = parseNumber(mEsp[1]);
    }
    if (thickness === null) {
      // "MDF Branco 15 mm" / "MDP 18mm"
      const mInline = /\b(\d{1,2}(?:[.,]\d)?)\s*mm\b/i.exec(line);
      if (mInline?.[1]) {
        const v = parseNumber(mInline[1]);
        if (v !== null && v >= 3 && v <= 50) thickness = v;
      }
    }
    if (!order) {
      const mOrd =
        /(?:Ordem|Pedido|O\.?S\.?|Projeto|Cliente|Ambiente)\s*:?\s*([A-Za-z0-9_\-/ ]{2,40})/i.exec(line);
      if (mOrd?.[1]) order = mOrd[1].trim();
    }
  }

  let index = 0;
  let bandedPieces = 0;
  let doorPieces = 0;
  let drawerSides = 0;
  for (const raw of lines) {
    // marcador da leitura profunda dos sublinhados: @FB=<traços Compr.>,<traços Largura>
    const mFb = /@FB=(\d),(\d)\s*$/.exec(raw);
    const line = mFb ? raw.replace(/@FB=\d,\d\s*$/, "").trim() : raw;
    const row = parsePieceRow(line);
    if (!row) continue;
    index += 1;
    const nLen = mFb ? Number(mFb[1]) : 0;
    const nWid = mFb ? Number(mFb[2]) : 0;
    const edgeBanding = {
      // sublinhado sob Compr. => fita nas bordas de comprimento (topo/base)
      top: nLen >= 1,
      bottom: nLen >= 2,
      // sublinhado sob Largura => fita nas bordas de largura (esquerda/direita)
      left: nWid >= 1,
      right: nWid >= 2,
    };
    if (nLen || nWid) bandedPieces += 1;
    const pieceId = uid("pc");
    const piece: Piece = {
      id: pieceId,
      code: `PDF_${(row.index ?? String(index)).padStart(3, "0")}`,
      name: row.rest || NOT_INFORMED,
      material,
      thickness,
      width: row.width,
      height: row.height,
      quantity: row.quantity,
      grainDirection: "unknown",
      // "Rotação: Não" => peça não pode girar no nesting
      rotationLocked: /^(n[aã]o|no)$/.test(row.rotation),
      edgeBanding,
      face: "unknown" as Face,
      operations: [],
      origin: { file: fileName, line: index, jsonPath: null },
    };
    // Regra de fabricação: nome "Porta" => furos de dobradiça (Ø35 × 13 mm),
    // sempre sobre a MAIOR dimensão da peça, quantidade por faixa (mm):
    //   até 900 => 2 furos · 910–1500 => 3 (um central) · 1510–2000 => 4 ·
    //   2010–2700 => 5. Eixos a 117,5 mm de cada extremidade do lado maior,
    //   intermediários igualmente distribuídos, a 22,5 mm da aresta do lado menor.
    const w = piece.width ?? 0;
    const h = piece.height ?? 0;
    const maior = Math.max(w, h);
    const hingeCount =
      maior <= 900 ? 2 : maior <= 1500 ? 3 : maior <= 2000 ? 4 : maior <= 2700 ? 5 : 0;
    if (/\bporta(s)?\b/i.test(piece.name) && hingeCount > 0 && maior >= 235) {
      doorPieces += 1;
      // Porta em pé (altura >= largura): furos na vertical. Deitada: na horizontal.
      const alongX = w > h;
      const OFFSET = 117.5;
      const EDGE = 22.5;
      const coords: Array<[number, number, string]> = [];
      for (let i = 0; i < hingeCount; i++) {
        const t = i / (hingeCount - 1);
        const pos = OFFSET + (maior - 2 * OFFSET) * t;
        if (alongX) coords.push([pos, EDGE, `X = ${pos} mm`]);
        else coords.push([EDGE, pos, `Y = ${pos} mm`]);
      }
      piece.operations = coords.map(([x, y, referencia]) => ({
        id: uid("op"),
        pieceId,
        type: "HINGE" as const,
        x: Math.round(x * 10) / 10,
        y: Math.round(y * 10) / 10,
        width: null,
        height: null,
        diameter: 35,
        depth: 13,
        angle: 0,
        face: "TOP" as Face,
        tool: "BROCA 35mm (dobradiça)",
        metadata: { origem: "REGRA_PDF_PORTA", referencia },
      }));
    }
    // Regra de fabricação: "Lateral de gaveta" => rasgo de fundo
    // (largura 7 mm × profundidade 8 mm), correndo de ponta a ponta na dimensão
    // que corresponde a uma das medidas padrão de gaveta
    // (250/300/350/400/450/500/550/600 mm), independente da posição da peça.
    // O eixo do rasgo fica a 15 mm da borda perpendicular.
    if (isDrawerSideName(piece.name) && piece.width && piece.height) {
      const GAVETA_SIZES = [250, 300, 350, 400, 450, 500, 550, 600];
      const w = piece.width;
      const h = piece.height;
      // tolerância de ±3 mm: listas reais trazem 498/502 para a gaveta de 500
      const near = (v: number) => GAVETA_SIZES.some((s) => Math.abs(s - v) <= 3);
      const wMatch = near(w);
      const hMatch = near(h);
      // prefere a dimensão de medida padrão; se ambas ou nenhuma casarem,
      // o rasgo corre na MAIOR dimensão (comprimento da lateral da gaveta)
      const alongX = wMatch !== hMatch ? wMatch : w >= h;

      drawerSides += 1;
      const GROOVE_OFFSET = 15;
      const GROOVE_W = 7;
      const start = Math.round((GROOVE_OFFSET - GROOVE_W / 2) * 10) / 10;
      const dimLabel = alongX
        ? `largura ${w} mm`
        : `altura ${h} mm`;
      piece.operations.push({
        id: uid("op"),
        pieceId,
        type: "SLOT" as const,
        x: alongX ? 0 : start,
        y: alongX ? start : 0,
        width: alongX ? w : GROOVE_W,
        height: alongX ? GROOVE_W : h,
        diameter: null,
        depth: 8,
        angle: 0,
        face: "TOP" as Face,
        tool: "FRESA 7mm (fundo de gaveta)",
        metadata: {
          origem: "REGRA_PDF_LATERAL_GAVETA",
          referencia: `Eixo do rasgo a ${GROOVE_OFFSET} mm da borda, correndo na ${dimLabel}, largura ${GROOVE_W} mm, profundidade 8 mm`,
        },
      });
    }
    pieces.push(piece);
  }

  if (drawerSides > 0) {
    warnings.push(
      `Regra de fabricação aplicada: ${drawerSides} peça(s) "Lateral de gaveta" receberam rasgo de fundo 7 × 8 mm na dimensão padrão (250/300/350/400/450/500/550/600 mm), eixo a 15 mm da borda, independente da posição da peça.`,
    );
  }
  if (doorPieces > 0) {
    warnings.push(
      `Regra de fabricação aplicada: ${doorPieces} peça(s) "Porta" receberam furos de dobradiça Ø35 × 13 mm por faixa de tamanho (≤900 mm = 2 · 910–1500 = 3 · 1510–2000 = 4 · 2010–2700 = 5), sobre a maior dimensão (eixos a 117,5 mm das extremidades, intermediários distribuídos, 22,5 mm da aresta).`,
    );
  }
  if (pieces.length === 0) warnings.push("Nenhuma linha de peça reconhecida no PDF.");
  if (bandedPieces > 0) {
    warnings.push(
      `Leitura profunda dos sublinhados: fita de borda identificada em ${bandedPieces} de ${pieces.length} linhas (1 traço = 1 face · 2 traços = ambas as faces). Confira as faces na aba Peças.`,
    );
  }
  warnings.push(
    "PDF é lista de corte: contornos e fresas devem vir do CSV/JSON. Furos de dobradiça são gerados pela regra de fabricação de portas (quando aplicável).",
  );


  return {
    pieces,
    warnings,
    structure: [
      `peças (${pieces.length})`,
      `quantidade total (${pieces.reduce((a, p) => a + p.quantity, 0)})`,
      thickness !== null ? `espessura (${thickness} mm)` : "espessura (NÃO INFORMADO)",
    ],
    client: order,
    environment: material === NOT_INFORMED ? "" : material,
    sheet: { width: null, height: null, thickness },
  };
}
