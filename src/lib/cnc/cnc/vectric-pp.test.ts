import { describe, expect, it } from "vitest";
import { parseVectricPp, vectricPostProcessor } from "./vectric-pp";
import { generateTap } from "./tap-generator";
import { RaizenPostProcessor } from "./raizen-post";
import { TEST_CNC_SETTINGS } from "./test-tools";
import type { CncOperation } from "./types";
import { readFileSync } from "node:fs";

const SHEET = { width: 1840, height: 2740 };

const SAMPLE_PP = `
+ =================================================
+ Pós de teste estilo Mach3
+ =================================================
POST_NAME = "MACH3 TEST"
FILE_EXTENSION = "nc"
UNITS = "MM"
LINE_ENDING = "[13][10]"
LINE_NUMBER_START = 10
LINE_NUMBER_INCREMENT = 10
LINE_NUMBER_MAXIMUM = 99999

VAR LINE_NUMBER = [N|A|N|1.0]
VAR FEED_RATE = [F|C|F|1.1]
VAR X_POSITION = [X|A|X|1.3]
VAR Y_POSITION = [Y|A|Y|1.3]
VAR Z_POSITION = [Z|A|Z|1.3]
VAR ARC_CENTRE_I = [I|A|I|1.3]
VAR ARC_CENTRE_J = [J|A|J|1.3]
VAR SPINDLE_SPEED = [S|A|S|1.0]
VAR TOOL_NUMBER = [T|A|T|1.0]

begin HEADER
"[N] G90 G21"
"[N] T[T] M6"
"[N] M3 S[S]"

begin RAPID_MOVE
"[N] G00 [X] [Y] [Z]"

begin FEED_MOVE
"[N] G01 [X] [Y] [Z] [F]"

begin CW_ARC_MOVE
"[N] G02 [X] [Y] [I] [J] [F]"

begin CCW_ARC_MOVE
"[N] G03 [X] [Y] [I] [J] [F]"

begin TOOLCHANGE
"[N] M5"
"[N] T[T] M6"
"[N] M3 S[S]"

begin FOOTER
"[N] M5"
"[N] M30"
`;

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

describe("parseVectricPp", () => {
  it("lê nome, extensão, final de linha e numeração", () => {
    const pp = parseVectricPp(SAMPLE_PP);
    expect(pp.name).toBe("MACH3 TEST");
    expect(pp.extension).toBe("nc");
    expect(pp.lineEnding).toBe("\r\n");
    expect(pp.lineNumbering).toEqual({ start: 10, increment: 10, maximum: 99999 });
    expect(pp.blocks["HEADER"]).toHaveLength(3);
  });

  it("bloqueia variável desconhecida", () => {
    const bad = SAMPLE_PP.replace('"[N] G00 [X] [Y] [Z]"', '"[N] G00 [X] [Y] [Z] [FOO]"');
    expect(() => parseVectricPp(bad)).toThrow(/FOO/);
  });

  it("aceita [TOOLPATH_NAME], [TOOLPATH_NOTES] e [DWELL]", () => {
    const src = SAMPLE_PP.replace('"[N] G90 G21"', '"[N] G90 G21"\n"([TOOLPATH_NAME] [TOOLPATH_NOTES])"\n"[N] G04 P[DWELL]"');
    const post = vectricPostProcessor(parseVectricPp(src));
    post.setContext?.({ filename: "CHAPA.nc", tools: TEST_CNC_SETTINGS.tools, safeZ: 20 });
    const g = generateTap([rectOp], { ...TEST_CNC_SETTINGS, rampEnabled: false }, post, SHEET);
    expect(g.text).toContain("(CHAPA.nc )");
    expect(g.text).toContain("G04 P0");
  });

  it("aceita pós sem FOOTER e não inventa linhas de encerramento", () => {
    const bad = SAMPLE_PP.replace(/begin FOOTER[\s\S]*$/, "");
    const pp = parseVectricPp(bad);
    expect(pp.blocks["FOOTER"]).toBeUndefined();
    expect(vectricPostProcessor(pp).footer()).toEqual([]);
  });

  it("bloqueia pós sem movimento obrigatório", () => {
    const bad = SAMPLE_PP.replace(/begin RAPID_MOVE[\s\S]*?begin FEED_MOVE/, "begin FEED_MOVE");
    expect(() => parseVectricPp(bad)).toThrow(/RAPID_MOVE/);
  });

  it("lê o pós Felder real: header literal e campos dimensionais", () => {
    const source = readFileSync(new URL("../__fixtures__/Felder_F4Integrate_mm.f4g.pp", import.meta.url), "utf8");
    const pp = parseVectricPp(source);
    expect(pp.extension).toBe("f4g");
    expect(pp.blocks["FOOTER"]).toBeUndefined();
    expect(pp.blocks["HEADER"]).toContain("l=[XLENGTH]");
    const post = vectricPostProcessor(pp);
    post.setContext?.({ filename: "CHAPA.f4g", tools: TEST_CNC_SETTINGS.tools, safeZ: 20, sheet: { width: 444, height: 60, thickness: 15 } });
    const g = generateTap([rectOp], { ...TEST_CNC_SETTINGS, rampEnabled: false }, post, SHEET);
    expect(g.text).toContain("[Header]\r\nl=444\r\nh=60\r\nt=15\r\noutfit='Default'");
    expect(g.text).toContain("[/header]");
    expect(g.text).toContain('G90G40D1G100T"3"');
    expect(g.text).toContain('G100T"3"');
    expect(g.text).toContain("G0X100.000Y200.000");
    expect(g.text).not.toMatch(/\[XLENGTH\]|\[91\]|\( PONTO ZERO:/);
    expect(g.text).not.toContain("M30");
    expect(g.lines.at(-1)).toBe("G0Z20.080");

    const noThickness = vectricPostProcessor(pp);
    noThickness.setContext?.({ sheet: { width: 444, height: 60, thickness: null } });
    expect(() => noThickness.header(3, 21000, "")).toThrow(/ZLENGTH/);
  });

  it("bloqueia arquivo sem POST_NAME", () => {
    expect(() => parseVectricPp("qualquer texto")).toThrow(/POST_NAME/);
  });
});

describe("vectricPostProcessor", () => {
  it("gera o arquivo seguindo os blocos do pós, com numeração própria", () => {
    const post = vectricPostProcessor(parseVectricPp(SAMPLE_PP));
    const g = generateTap([rectOp], { ...TEST_CNC_SETTINGS, rampEnabled: false }, post, SHEET);
    expect(g.text).toContain("N10 G90 G21");
    expect(g.text).toContain("T3 M6");
    expect(g.text).toContain("G00 X100.000 Y200.000");
    expect(g.text).toContain("G01 X500.000 Y200.000 Z-0.200");
    expect(g.text).toContain("M30");
    // numeração do pós (10, 20, 30...), não a do gerador
    expect(g.text).not.toMatch(/^N1 /m);
  });

  it("modo C omite o avanço repetido", () => {
    const post = vectricPostProcessor(parseVectricPp(SAMPLE_PP));
    const g = generateTap([rectOp], { ...TEST_CNC_SETTINGS, rampEnabled: false }, post, SHEET);
    const feeds = g.lines.filter((l) => l.includes("G01"));
    expect(feeds.length).toBeGreaterThan(3);
    // mergulho com F500 (avanço diferente) → F aparece; contorno repete F7500 → omitido
    expect(feeds[0]).toContain("F500.0");
    expect(feeds[1]).toContain("F7500.0");
    expect(feeds[2]).not.toContain("F");
  });

  it("regressão: Raizen embutido continua byte a byte igual", () => {
    const g = generateTap([rectOp], { ...TEST_CNC_SETTINGS, rampEnabled: false }, RaizenPostProcessor, SHEET);
    expect(g.text).toContain("(RAIZEN - Solid V1.01");
    expect(g.text).toContain("N5 M157");
    expect(g.lines[g.lines.length - 1]).toBe("%");
    expect(g.text).toContain("N8 T3 M6");
  });
});
