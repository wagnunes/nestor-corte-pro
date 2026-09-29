import { describe, expect, it } from "vitest";
import {
  analyzeMarks,
  makeMask,
  removeEdgeBandMarks,
  removeRules,
  type Mask,
} from "./pdf-marks";
import fixtures from "./__fixtures__/pdf-cells.json";

// ---------------------------------------------------------------------------
// Amostras REAIS: células "Compr." e "Largura" extraídas de branco_tx.pdf
// (com marcas de fita de borda) e teste.pdf (sem marcas), rasterizadas a
// 150, 300 e 600 dpi. Cada amostra é a máscara binária da célula.
// ---------------------------------------------------------------------------

interface Cell {
  pdf: string;
  dpi: number;
  row: number;
  col: number;
  w: number;
  h: number;
  bits: string;
}

const cells = fixtures as Cell[];

function toMask(cell: Cell): Mask {
  const bytes = Uint8Array.from(atob(cell.bits), (c) => c.charCodeAt(0));
  const data = new Uint8Array(cell.w * cell.h);
  for (let i = 0; i < data.length; i++) {
    data[i] = (bytes[i >> 3]! >> (7 - (i & 7))) & 1;
  }
  return { data, w: cell.w, h: cell.h };
}

/** valor impresso e nº de grupos de fita esperados por célula (conferido visualmente) */
const EXPECTED: Record<string, { value: string; bands: number }> = {
  "branco_tx-1-1": { value: "1450", bands: 1 },
  "branco_tx-1-2": { value: "552", bands: 1 },
  "branco_tx-2-1": { value: "500", bands: 2 },
  "branco_tx-2-2": { value: "130", bands: 0 },
  "branco_tx-3-1": { value: "800", bands: 2 },
  "branco_tx-3-2": { value: "350", bands: 2 },
  "teste-1-1": { value: "540", bands: 0 },
  "teste-1-2": { value: "1982", bands: 0 },
  "teste-2-1": { value: "695", bands: 0 },
  "teste-2-2": { value: "852", bands: 0 },
  "teste-3-1": { value: "750", bands: 0 },
  "teste-3-2": { value: "550", bands: 0 },
};

describe("marcas de fita em PDFs reais", () => {
  it("cobre as três resoluções das duas amostras", () => {
    expect(cells.length).toBe(36);
    expect(new Set(cells.map((c) => c.dpi))).toEqual(new Set([150, 300, 600]));
  });

  for (const cell of cells) {
    const key = `${cell.pdf}-${cell.row}-${cell.col}`;
    const exp = EXPECTED[key]!;
    const label = `${cell.pdf} ${cell.dpi}dpi linha ${cell.row} col ${cell.col} ("${exp.value}")`;

    it(`${label}: preserva os dígitos e remove só as marcas`, () => {
      const mask = toMask(cell);
      removeRules(mask);
      const before = analyzeMarks(mask);
      // um componente por dígito: nenhum dígito é apagado nem fundido
      expect(before.glyphs.length).toBe(exp.value.length);

      const inkBefore = mask.data.reduce((s, v) => s + v, 0);
      removeEdgeBandMarks(mask);
      const inkAfter = mask.data.reduce((s, v) => s + v, 0);
      expect(inkAfter).toBeLessThanOrEqual(inkBefore);
      // após a limpeza sobra exatamente a tinta dos dígitos
      const after = analyzeMarks(mask);
      expect(after.glyphs.length).toBe(exp.value.length);
      expect(after.marks.length).toBe(0);
      expect(after.underlineGroups).toBe(0);
      // os dígitos perdem no máximo 5% da tinta (nenhuma serifa apagada)
      if (exp.bands === 0) expect(inkAfter).toBeGreaterThan(inkBefore * 0.95);
    });

    it(`${label}: conta ${exp.bands} grupo(s) de fita`, () => {
      const mask = toMask(cell);
      removeRules(mask);
      expect(analyzeMarks(mask).underlineGroups).toBe(exp.bands);
    });
  }
});

// ---------------------------------------------------------------------------
// Casos sintéticos: independência de resolução, peso de fonte e posição.
// ---------------------------------------------------------------------------

function rect(mask: Mask, x: number, y: number, w: number, h: number) {
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const px = x + dx;
      const py = y + dy;
      if (px >= 0 && py >= 0 && px < mask.w && py < mask.h) mask.data[py * mask.w + px] = 1;
    }
  }
}

/** "8" estilizado: dois traços verticais + três horizontais (altura = gH) */
function digit(mask: Mask, x: number, y: number, gH: number, stroke: number) {
  const dw = Math.round(gH * 0.55);
  rect(mask, x, y, stroke, gH);
  rect(mask, x + dw, y, stroke, gH);
  rect(mask, x, y, dw + stroke, stroke);
  rect(mask, x, y + Math.round(gH / 2), dw + stroke, stroke);
  rect(mask, x, y + gH - stroke, dw + stroke, stroke);
}

/** desenha "888" com espaçamento suficiente para não fundir os componentes */
function number3(mask: Mask, gH: number, stroke: number, top: number) {
  const advance = Math.round(gH * 0.55) + stroke + Math.max(3, Math.round(gH * 0.3));
  for (let i = 0; i < 3; i++) digit(mask, Math.round(gH * 0.3) + i * advance, top, gH, stroke);
  return { advance, left: Math.round(gH * 0.3) };
}

describe("heurística sintética em várias escalas e pesos", () => {
  for (const gH of [14, 28, 56]) {
    for (const stroke of [Math.max(1, Math.round(gH * 0.08)), Math.round(gH * 0.2)]) {
      const scale = `gH=${gH} traço=${stroke}`;
      const W = gH * 6;

      it(`${scale}: número sem marca não gera fita`, () => {
        const mask = makeMask(W, gH * 2);
        number3(mask, gH, stroke, Math.round(gH * 0.3));
        const a = analyzeMarks(mask);
        expect(a.glyphs.length).toBe(3);
        expect(a.underlineGroups).toBe(0);
        expect(a.marks.length).toBe(0);
      });

      it(`${scale}: sublinhado contínuo = 1 grupo e é removido`, () => {
        const mask = makeMask(W, gH * 2);
        const { advance, left } = number3(mask, gH, stroke, Math.round(gH * 0.3));
        rect(mask, left, Math.round(gH * 1.5), advance * 3, stroke);
        const a = removeEdgeBandMarks(mask);
        expect(a.underlineGroups).toBe(1);
        expect(a.glyphs.length).toBe(3);
        expect(analyzeMarks(mask).marks.length).toBe(0);
      });

      it(`${scale}: tracejado "= = =" em duas faixas = 2 grupos`, () => {
        const mask = makeMask(W, gH * 3);
        const { advance, left } = number3(mask, gH, stroke, Math.round(gH * 0.3));
        const y0 = Math.round(gH * 1.5);
        for (const y of [y0, y0 + Math.max(3, Math.round(gH * 0.4))]) {
          for (let s = 0; s < 3; s++) {
            rect(mask, left + s * advance, y, Math.round(gH * 0.55), stroke);
          }
        }
        const a = analyzeMarks(mask);
        expect(a.underlineGroups).toBe(2);
        expect(a.glyphs.length).toBe(3);
      });
    }
  }


  it("não confunde ruído isolado com fita", () => {
    const gH = 30;
    const mask = makeMask(gH * 4, gH * 2);
    for (let i = 0; i < 3; i++) digit(mask, gH * 0.4 + i * gH * 0.9, gH * 0.3, gH, 3);
    rect(mask, Math.round(gH * 0.5), Math.round(gH * 1.6), 4, 2); // respingo curto
    expect(analyzeMarks(mask).underlineGroups).toBe(0);
  });

  it("réguas da tabela não contam como fita", () => {
    const gH = 30;
    const mask = makeMask(gH * 4, gH * 2);
    for (let i = 0; i < 3; i++) digit(mask, gH * 0.4 + i * gH * 0.9, gH * 0.3, gH, 3);
    rect(mask, 0, mask.h - 2, mask.w, 2); // régua inferior da célula
    removeRules(mask);
    expect(analyzeMarks(mask).underlineGroups).toBe(0);
  });

  // regressão: sublinhado contínuo largo (60–85% da célula) era apagado por
  // removeRules e a fita de borda deixava de ser reconhecida
  for (const ratio of [0.6, 0.75, 0.85]) {
    it(`sublinhado contínuo ocupando ${ratio * 100}% da célula sobrevive a removeRules`, () => {
      const gH = 30;
      const mask = makeMask(gH * 6, gH * 3);
      for (let i = 0; i < 3; i++) digit(mask, gH * 0.4 + i * gH * 0.9, gH * 0.3, gH, 3);
      rect(mask, Math.round(gH * 0.3), Math.round(gH * 1.6), Math.round(mask.w * ratio), 3);
      removeRules(mask);
      const a = analyzeMarks(mask);
      expect(a.glyphs.length).toBe(3);
      expect(a.underlineGroups).toBe(1);
    });
  }

  it("célula vazia ou minúscula não gera falso positivo", () => {
    expect(analyzeMarks(makeMask(20, 10)).underlineGroups).toBe(0);
    const tiny = makeMask(8, 6);
    rect(tiny, 1, 4, 6, 1);
    expect(analyzeMarks(tiny).underlineGroups).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Amostras enviadas pelo cliente: "754" com DUAS linhas contínuas empilhadas e
// "800" com tracejado "= = =" em duas faixas. Ambas são fita de borda.
// ---------------------------------------------------------------------------
describe("linhas contínuas e tracejadas horizontais contam como fita", () => {
  for (const gH of [14, 28, 56]) {
    const stroke = Math.max(1, Math.round(gH * 0.1));
    const W = gH * 6;

    it(`gH=${gH}: duas linhas contínuas empilhadas = 2 grupos`, () => {
      const mask = makeMask(W, gH * 3);
      const { advance, left } = number3(mask, gH, stroke, Math.round(gH * 0.3));
      const y0 = Math.round(gH * 1.4);
      for (const y of [y0, y0 + stroke * 2]) rect(mask, left, y, advance * 3, stroke);
      expect(analyzeMarks(mask).underlineGroups).toBe(2);
    });

    it(`gH=${gH}: uma linha contínua = 1 grupo`, () => {
      const mask = makeMask(W, gH * 3);
      const { advance, left } = number3(mask, gH, stroke, Math.round(gH * 0.3));
      rect(mask, left, Math.round(gH * 1.4), advance * 3, stroke);
      expect(analyzeMarks(mask).underlineGroups).toBe(1);
    });

    it(`gH=${gH}: tracejado "= = =" empilhado = 2 grupos`, () => {
      const mask = makeMask(W, gH * 3);
      const { advance, left } = number3(mask, gH, stroke, Math.round(gH * 0.3));
      const y0 = Math.round(gH * 1.4);
      for (const y of [y0, y0 + stroke * 2]) {
        for (let s = 0; s < 3; s++) rect(mask, left + s * advance, y, Math.round(gH * 0.55), stroke);
      }
      expect(analyzeMarks(mask).underlineGroups).toBe(2);
    });
  }
});
