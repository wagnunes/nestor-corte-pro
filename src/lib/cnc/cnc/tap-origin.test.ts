import { describe, expect, it } from "vitest";
import { generateTap } from "./tap-generator";
import { RaizenPostProcessor } from "./raizen-post";
import { TEST_CNC_SETTINGS } from "./test-tools";
import type { CncOperation } from "./types";
import { transformForOrigin } from "../coordinates";

const SHEET = { width: 1840, height: 2740 };

const rectOp: CncOperation = {
  id: "op1",
  kind: "OUTER_CUT",
  layer: "CORTE",
  pieceCode: "P1",
  operationId: null,
  tool: 3,
  depth: null,
  zCut: -0.2,
  diameter: null,
  paths: [
    {
      start: { x: 100, y: 200 },
      closed: true,
      segs: [
        { kind: "line", x: 500, y: 200 },
        { kind: "line", x: 500, y: 600 },
        { kind: "line", x: 100, y: 600 },
        { kind: "line", x: 100, y: 200 },
      ],
    },
  ],
};

const arcOp: CncOperation = {
  id: "op2",
  kind: "INNER_CUT",
  layer: "RECORTE",
  pieceCode: "P2",
  operationId: null,
  tool: 3,
  depth: null,
  zCut: -0.2,
  diameter: null,
  paths: [
    {
      start: { x: 300, y: 300 },
      closed: true,
      segs: [{ kind: "arc", x: 300, y: 300, cx: 350, cy: 300, cw: true }],
    },
  ],
};

describe("ponto zero da chapa no .TAP", () => {
  it("inferior esquerdo (padrão) mantém as coordenadas", () => {
    const g = generateTap([rectOp], { ...TEST_CNC_SETTINGS, rampEnabled: false }, RaizenPostProcessor, SHEET);
    expect(g.text).toContain("X100.000Y200.000");
    expect(g.text).toContain("( PONTO ZERO: INFERIOR ESQUERDO )");
  });

  it("inferior direito espelha X (W − x) e mantém Y", () => {
    const g = generateTap([rectOp], { ...TEST_CNC_SETTINGS, rampEnabled: false, sheetOrigin: "br" }, RaizenPostProcessor, SHEET);
    expect(g.text).toContain(`X${(1840 - 100).toFixed(3)}Y200.000`);
    expect(g.text).toContain(`X${(1840 - 500).toFixed(3)}Y600.000`);
    expect(g.text).toContain("( PONTO ZERO: INFERIOR DIREITO )");
  });

  it("superior esquerdo espelha Y (H − y) e mantém X", () => {
    const g = generateTap([rectOp], { ...TEST_CNC_SETTINGS, rampEnabled: false, sheetOrigin: "tl" }, RaizenPostProcessor, SHEET);
    expect(g.text).toContain(`X100.000Y${(2740 - 200).toFixed(3)}`);
    expect(g.text).toContain(`X500.000Y${(2740 - 600).toFixed(3)}`);
  });

  it("superior direito espelha os dois eixos", () => {
    const g = generateTap([rectOp], { ...TEST_CNC_SETTINGS, rampEnabled: false, sheetOrigin: "tr" }, RaizenPostProcessor, SHEET);
    expect(g.text).toContain(`X${(1840 - 100).toFixed(3)}Y${(2740 - 200).toFixed(3)}`);
    expect(g.text).toContain(`X${(1840 - 500).toFixed(3)}Y${(2740 - 600).toFixed(3)}`);
  });

  it("espelhar um eixo troca G2 por G3 e ajusta I/J; espelhar os dois mantém o sentido", () => {
    const base = generateTap([arcOp], { ...TEST_CNC_SETTINGS, rampEnabled: false }, RaizenPostProcessor, SHEET);
    expect(base.text).toContain("G2");
    const br = generateTap([arcOp], { ...TEST_CNC_SETTINGS, rampEnabled: false, sheetOrigin: "br" }, RaizenPostProcessor, SHEET);
    expect(br.text).toContain("G3");
    expect(br.text).not.toContain("G2");
    // centro cx=350 → 1840-350=1490; início x=300 → 1540; I = 1490-1540 = -50
    expect(br.text).toContain("I-50.000");
    const tr = generateTap([arcOp], { ...TEST_CNC_SETTINGS, rampEnabled: false, sheetOrigin: "tr" }, RaizenPostProcessor, SHEET);
    expect(tr.text).toContain("G2");
    expect(tr.text).not.toContain("G3");
  });

  it("os movimentos da prévia carregam as mesmas coordenadas transformadas do arquivo", () => {
    const g = generateTap([rectOp], { ...TEST_CNC_SETTINGS, rampEnabled: false, sheetOrigin: "br" }, RaizenPostProcessor, SHEET);
    const first = g.moves.find((m) => m.g === "G1")!;
    expect(first.x).toBe(1840 - 100);
    expect(first.y).toBe(200);
  });
});

describe("transformForOrigin", () => {
  it("cobre os quatro cantos", () => {
    expect(transformForOrigin(10, 20, 100, 200, "bl")).toEqual({ x: 10, y: 20 });
    expect(transformForOrigin(10, 20, 100, 200, "br")).toEqual({ x: 90, y: 20 });
    expect(transformForOrigin(10, 20, 100, 200, "tl")).toEqual({ x: 10, y: 180 });
    expect(transformForOrigin(10, 20, 100, 200, "tr")).toEqual({ x: 90, y: 180 });
  });
});

describe("coordenadas negativas (TurboDuo)", () => {
  it("superior direito sai negativo, sem espelhar nem trocar G2/G3", () => {
    const cnc = { ...TEST_CNC_SETTINGS, rampEnabled: false, sheetOrigin: "tr" as const, negativeCoords: true };
    const g = generateTap([rectOp, arcOp], cnc, RaizenPostProcessor, SHEET);
    expect(g.text).toContain(`X${(100 - 1840).toFixed(3)}Y${(200 - 2740).toFixed(3)}`);
    expect(g.text).toContain("G2");
    expect(g.text).not.toMatch(/G3X/);
  });
  it("exportSheetTap detecta TURBO_DUO pelo nome e aplica aos limites", async () => {
    const { postUsesNegativeCoords } = await import("./cnc-exporter");
    expect(postUsesNegativeCoords({ name: "TURBO_DUO_DNA_ASPIRE" })).toBe(true);
    expect(postUsesNegativeCoords({ name: "TURBO_DUO_DNA_ASPIRE", negativeCoords: false })).toBe(false);
    expect(postUsesNegativeCoords({ name: "Outro" })).toBe(false);
  });
});
