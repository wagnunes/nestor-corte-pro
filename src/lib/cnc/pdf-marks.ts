/**
 * Heurísticas puras (sem canvas / DOM) para separar TINTA DE DÍGITO de MARCAS DE
 * FITA DE BORDA (sublinhados contínuos "_1450_" e tracejados "= = =") em células
 * de tabela rasterizadas de PDFs de lista de corte.
 *
 * Todas as medidas são relativas à altura do glifo detectado na própria célula,
 * portanto o comportamento é o mesmo em 150, 300 ou 600 dpi e independe da fonte
 * (fina, negrito, condensada).
 */

export interface Mask {
  data: Uint8Array;
  w: number;
  h: number;
}

export interface Component {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  w: number;
  h: number;
  area: number;
  pixels: number[];
}

export interface GlyphMetrics {
  /** altura mediana dos componentes altos (corpo dos dígitos) */
  glyphHeight: number;
  /** menor y do corpo dos dígitos */
  glyphTop: number;
  /** maior y do corpo dos dígitos */
  glyphBottom: number;
  /** espessura de traço estimada (altura mediana das marcas finas) */
  strokeHeight: number;
}

export type MarkKind = "glyph" | "underline" | "overline" | "speck";

export function makeMask(w: number, h: number): Mask {
  return { data: new Uint8Array(w * h), w, h };
}

/** Componentes conexos (8-vizinhança) dos pixels marcados. */
export function connectedComponents(mask: Mask): Component[] {
  const { data, w, h } = mask;
  const label = new Int32Array(w * h).fill(-1);
  const comps: Component[] = [];
  const stack: number[] = [];
  for (let i = 0; i < data.length; i++) {
    if (!data[i] || label[i]! >= 0) continue;
    const comp: Component = { x0: w, x1: 0, y0: h, y1: 0, w: 0, h: 0, area: 0, pixels: [] };
    const id = comps.length;
    comps.push(comp);
    label[i] = id;
    stack.push(i);
    while (stack.length) {
      const p = stack.pop()!;
      const px = p % w;
      const py = (p - px) / w;
      comp.pixels.push(p);
      if (px < comp.x0) comp.x0 = px;
      if (px > comp.x1) comp.x1 = px;
      if (py < comp.y0) comp.y0 = py;
      if (py > comp.y1) comp.y1 = py;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = px + dx;
          const ny = py + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const n = ny * w + nx;
          if (data[n] && label[n]! < 0) {
            label[n] = id;
            stack.push(n);
          }
        }
      }
    }
    comp.w = comp.x1 - comp.x0 + 1;
    comp.h = comp.y1 - comp.y0 + 1;
    comp.area = comp.pixels.length;
  }
  return comps;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/**
 * Estima o corpo dos dígitos. Usa a mediana das alturas dos componentes que
 * chegam a pelo menos 60% do mais alto — assim uma marca de fita muito larga
 * nunca é confundida com glifo, e um "1" fino continua contando como dígito.
 */
export function glyphMetrics(comps: Component[]): GlyphMetrics {
  if (comps.length === 0) return { glyphHeight: 0, glyphTop: 0, glyphBottom: 0, strokeHeight: 0 };
  const tallest = Math.max(...comps.map((c) => c.h));
  const tall = comps.filter((c) => c.h >= tallest * 0.6);
  const glyphHeight = median(tall.map((c) => c.h)) || tallest;
  const glyphTop = Math.min(...tall.map((c) => c.y0));
  const glyphBottom = Math.max(...tall.map((c) => c.y1));
  const thin = comps.filter((c) => c.h < glyphHeight * 0.4);
  const strokeHeight = median(thin.map((c) => c.h)) || Math.max(1, Math.round(glyphHeight * 0.12));
  return { glyphHeight, glyphTop, glyphBottom, strokeHeight };
}

/**
 * Classifica um componente. Uma marca de fita precisa satisfazer, ao mesmo tempo:
 *  - ser BAIXA em relação ao dígito (altura <= 35% do corpo do glifo);
 *  - ser ALONGADA na horizontal (largura >= 1,8 × altura) — descarta vírgulas,
 *    pontos e pedaços de dígito quebrado pela binarização;
 *  - ser MACIÇA (densidade >= 55% do retângulo) — descarta restos de serifa e
 *    ruído de compressão JPEG;
 *  - estar FORA do corpo do número: totalmente abaixo da base dos dígitos
 *    (sublinhado) ou totalmente acima do topo (barra superior).
 * Isso elimina os falsos positivos que apagavam o traço do "4"/"7" ou o meio do
 * "0" em fontes finas, e continua removendo o sublinhado em qualquer resolução.
 */
export function classifyComponent(c: Component, m: GlyphMetrics): MarkKind {
  const gH = m.glyphHeight;
  if (gH < 5) return "glyph"; // recorte sem glifo confiável: não mexer
  const density = c.area / Math.max(1, c.w * c.h);
  if (c.area <= Math.max(2, Math.round((gH * 0.1) ** 2)) && c.h <= Math.max(1, gH * 0.18)) {
    return "speck";
  }
  const low = c.h <= Math.max(1, gH * 0.35);
  const elongated = c.w >= c.h * 1.8;
  const solid = density >= 0.55;
  if (!(low && elongated && solid)) return "glyph";
  const slack = Math.max(1, gH * 0.12);
  if (c.y0 >= m.glyphBottom - slack) return "underline";
  if (c.y1 <= m.glyphTop + slack) return "overline";
  return "glyph";
}

export interface MarkAnalysis {
  metrics: GlyphMetrics;
  glyphs: Component[];
  marks: Component[];
  specks: Component[];
  /** grupos horizontais distintos de sublinhado (0, 1 ou 2 faces fitadas) */
  underlineGroups: number;
}

/** Analisa a célula sem alterar a máscara. */
export function analyzeMarks(mask: Mask): MarkAnalysis {
  const comps = connectedComponents(mask);
  const metrics = glyphMetrics(comps);
  const glyphs: Component[] = [];
  const marks: Component[] = [];
  const specks: Component[] = [];
  const underlines: Component[] = [];
  for (const c of comps) {
    const kind = classifyComponent(c, metrics);
    if (kind === "glyph") glyphs.push(c);
    else if (kind === "speck") specks.push(c);
    else {
      marks.push(c);
      if (kind === "underline") underlines.push(c);
    }
  }
  return { metrics, glyphs, marks, specks, underlineGroups: countUnderlineGroups(underlines, metrics) };
}

/**
 * Agrupa as marcas por faixa vertical. Tanto linhas CONTÍNUAS quanto TRACEJADAS
 * contam como fita de borda: segmentos de um mesmo traço (mesmo y) ficam na
 * mesma faixa, e duas linhas empilhadas — mesmo próximas — contam como duas
 * faixas (2 faces fitadas). A tolerância vertical é da ordem da espessura do
 * traço, não do corpo do glifo, para não fundir traços vizinhos.
 * Uma faixa exige cobertura horizontal mínima para não contar respingo isolado.
 */
export function countUnderlineGroups(underlines: Component[], m: GlyphMetrics): number {
  if (underlines.length === 0 || m.glyphHeight < 5) return 0;
  const stroke = Math.max(1, m.strokeHeight);
  const tol = Math.max(1, Math.min(stroke * 1.2, m.glyphHeight * 0.15));
  const sorted = [...underlines].sort((a, b) => a.y0 - b.y0);
  const bands: Component[][] = [];
  for (const c of sorted) {
    const last = bands[bands.length - 1];
    const lastY = last ? Math.max(...last.map((x) => x.y0)) : -Infinity;
    if (last && Math.abs(c.y0 - lastY) <= tol) last.push(c);
    else bands.push([c]);
  }
  let groups = 0;
  for (const band of bands) {
    const span = Math.max(...band.map((c) => c.x1)) - Math.min(...band.map((c) => c.x0)) + 1;
    const ink = band.reduce((s, c) => s + c.w, 0);
    if (span >= m.glyphHeight * 1.2 && ink >= span * 0.35) groups += 1;
  }
  return Math.min(groups, 2);
}


/**
 * Remove réguas de tabela (linhas/colunas cheias) que entraram no recorte.
 * O limiar horizontal é alto de propósito: um sublinhado contínuo de fita de
 * borda pode ocupar 55–85% da largura da célula e NÃO pode ser apagado aqui,
 * senão a fita deixa de ser detectada. Réguas reais atravessam a célula inteira.
 */
export function removeRules(mask: Mask, hRatio = 0.92, vRatio = 0.75): void {
  const { data, w, h } = mask;
  for (let y = 0; y < h; y++) {
    let run = 0;
    let maxRun = 0;
    for (let x = 0; x < w; x++) {
      run = data[y * w + x] ? run + 1 : 0;
      if (run > maxRun) maxRun = run;
    }
    if (maxRun > w * hRatio) for (let x = 0; x < w; x++) data[y * w + x] = 0;
  }
  for (let x = 0; x < w; x++) {
    let run = 0;
    let maxRun = 0;
    for (let y = 0; y < h; y++) {
      run = data[y * w + x] ? run + 1 : 0;
      if (run > maxRun) maxRun = run;
    }
    if (maxRun > h * vRatio) for (let y = 0; y < h; y++) data[y * w + x] = 0;
  }
}

/**
 * Apaga as marcas de fita e o ruído da máscara, preservando os dígitos.
 * Retorna a análise feita (inclui quantos grupos de sublinhado existiam).
 */
export function removeEdgeBandMarks(mask: Mask): MarkAnalysis {
  const analysis = analyzeMarks(mask);
  for (const c of [...analysis.marks, ...analysis.specks]) {
    for (const p of c.pixels) mask.data[p] = 0;
  }
  return analysis;
}
