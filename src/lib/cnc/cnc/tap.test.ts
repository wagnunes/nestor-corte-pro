import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { defaultProject } from "../demo";
import { TEST_CNC_SETTINGS } from "./test-tools";
import type { NestedSheet, Piece } from "../types";
import { cncSettingsOf, exportSheetTap } from "./cnc-exporter";
import { rectOutsidePath } from "./geometry-parser";

const ref = readFileSync(join(__dirname, "../__fixtures__/CHAPA_001.tap"), "utf8").split(/\r?\n/);

function piece(): Piece {
  return {
    id: "p1", code: "1401", name: "LATERAL", material: "MDF", thickness: 15, width: 600, height: 400, quantity: 1,
    grainDirection: "none", rotationLocked: false, edgeBanding: { top: false, bottom: false, left: false, right: false },
    face: "TOP", origin: { file: "t", line: 1, jsonPath: null },
    operations: [
      { id: "h1", pieceId: "p1", type: "HOLE", x: 50, y: 50, width: null, height: null, diameter: 5, depth: 1, angle: null, face: "TOP", tool: null, metadata: {} },
      { id: "h2", pieceId: "p1", type: "HINGE", x: 100, y: 200, width: null, height: null, diameter: 35, depth: 13, angle: null, face: "TOP", tool: null, metadata: {} },
      { id: "s1", pieceId: "p1", type: "SLOT", x: 20, y: 15, width: 560, height: 7, depth: 8, diameter: null, angle: null, face: "TOP", tool: null, metadata: {} },
    ],
  };
}

const sheet: NestedSheet = {
  index: 1, width: 2740, height: 1840, thickness: 15, material: "MDF",
  items: [{ instanceId: "i1", pieceId: "p1", code: "1401", x: 300, y: 600, rotation: 0, width: 600, height: 400, copyIndex: 0 }],
  usedArea: 0, usableArea: 0, utilization: 0,
};

describe("exportação TAP Raizen", () => {
  const settings = { ...defaultProject().settings, cnc: TEST_CNC_SETTINGS };
  // rasgo de 7 mm precisa de fresa ≤ 7
  const r = exportSheetTap(sheet, [piece()], settings);

  it("gera sem erros e com a estrutura do CHAPA_001.tap", () => {
    expect(r.issues.filter((i) => i.level === "ERROR")).toEqual([]);
    const lines = r.text!.split("\r\n").slice(0, -1);
    expect(r.text!.includes("\r\n")).toBe(true);
    expect(lines[0]).toBe("(RAIZEN - Solid V1.01 - by Wagner Nunes)");
    // linhas 2..10 idênticas estruturalmente à referência (N5 M157 … N10 M150)
    expect(lines.slice(1, 7)).toEqual(ref.slice(1, 7).map((l) => l.replace(/:1\)/, ":1)")));
    expect(lines[7]).toBe("N8 T1 M6");
    expect(lines[9]).toBe("N10 M150");
    expect(lines[10]).toBe("( PONTO ZERO: INFERIOR ESQUERDO )");
    expect(lines[11]).toMatch(/^N12G00X\d+\.\d{3}Y\d+\.\d{3}$/);
    expect(lines.some((l) => /^N\d+G1X[\d.]+Y[\d.]+Z14\.000F600\.0$/.test(l))).toBe(true);
    expect(lines.some((l) => /G00X[\d.]+Y[\d.]+Z20\.080$/.test(l))).toBe(true);
    expect(lines.some((l) => /G3X[\d.-]+Y[\d.-]+I-?[\d.]+J-?[\d.]+/.test(l))).toBe(true);
    expect(lines.some((l) => /Z-0\.200/.test(l))).toBe(true);
    const strip = (a: string[]) => a.map((l) => l.replace(/^N\d+ /, ""));
    expect(strip(lines.slice(-8))).toEqual(strip(ref.filter((l) => l.trim()).slice(-8)));
    expect(lines[lines.length - 1]).toBe("%");
  });

  it("troca de ferramenta com M5 e bloco de comentário", () => {
    const lines = r.text!.split("\r\n").slice(0, -1);
    const tc = lines.findIndex((l, i) => i > 10 && / T\d+ M6$/.test(l));
    expect(lines[tc - 5]).toMatch(/^N\d+ M5$/);
    expect(lines[tc - 3]).toBe("(######## Troca de ferramentas ########)");
    expect(lines[tc + 1]).toMatch(/^N\d+ M3 S\d+$/);
  });

  it("furo Ø35 é sempre interpolado; demais diâmetros usam a broca de mesmo diâmetro", () => {
    const cnc = cncSettingsOf(settings);
    const s = {
      ...settings,
      cnc: { ...cnc, toolByLayer: { "02_FUROS_D5_P1": 1, "03_FUROS_D35_P13": 35 } },
    };
    const res = exportSheetTap(sheet, [piece()], s);
    expect(res.issues.filter((i) => i.level === "ERROR")).toEqual([]);
    const hole = res.ops.find((o) => o.operationId === "h1");
    const hinge = res.ops.find((o) => o.operationId === "h2");
    // Ø5: broca T1 (mesmo diâmetro), furação direta
    expect(hole?.layer).toBe("02_FUROS_D5_P1");
    expect(hole?.tool).toBe(1);
    expect(hole?.kind).toBe("DRILL");
    // Ø35: interpolado com a fresa padrão de BORE (T8, Ø6), mesmo com broca Ø35 no banco
    expect(hinge?.layer).toBe("03_FUROS_D35_P13");
    expect(hinge?.kind).toBe("BORE");
    expect(hinge?.tool).toBe(cnc.toolFor.BORE);
    expect(hinge?.paths[0]?.segs.some((seg) => seg.kind === "arc")).toBe(true);
    expect(res.toolsUsed).toContain(1);
    expect(res.toolsUsed).toContain(cnc.toolFor.BORE);
  });

  it("furo Ø35 com broca caneco quando hole35Mode = DRILL", () => {
    const cnc = cncSettingsOf(settings);
    const s = { ...settings, cnc: { ...cnc, hole35Mode: "DRILL" as const } };
    const res = exportSheetTap(sheet, [piece()], s);
    expect(res.issues.filter((i) => i.level === "ERROR")).toEqual([]);
    const hinge = res.ops.find((o) => o.operationId === "h2");
    expect(hinge?.kind).toBe("DRILL");
    expect(hinge?.tool).toBe(35);
    expect(hinge?.paths).toEqual([]);
  });

  it("camada sem ferramenta específica cai no padrão por tipo", () => {
    const res = exportSheetTap(sheet, [piece()], settings);
    const hole = res.ops.find((o) => o.operationId === "h1");
    expect(hole?.tool).toBe(cncSettingsOf(settings).toolFor.DRILL);
  });

  it("bloqueia operação sem profundidade", () => {
    const p = piece();
    p.operations[2]!.depth = null;
    const bad = exportSheetTap(sheet, [p], settings);
    expect(bad.text).toBeNull();
    expect(bad.issues.some((i) => i.operationId === "s1")).toBe(true);
  });

  it("usa quatro retas e cantos quadrados no contorno retangular com compensação da ferramenta", () => {
    expect(rectOutsidePath(300, 600, 900, 1000, 3)).toEqual({
      start: { x: 903, y: 597 },
      segs: [
        { kind: "line", x: 903, y: 1003 },
        { kind: "line", x: 297, y: 1003 },
        { kind: "line", x: 297, y: 597 },
        { kind: "line", x: 903, y: 597 },
      ],
      closed: true,
    });
    const rectangular = exportSheetTap(sheet, [piece()], settings);
    const contour = rectangular.ops.find((op) => op.kind === "OUTER_CUT" && op.operationId === null);
    expect(contour?.paths[0]?.segs.every((seg) => seg.kind === "line")).toBe(true);
    expect(rectangular.text).not.toBeNull();
    expect(rectangular.moves.some((move) => move.g === "G3")).toBe(true); // furo interpolado continua circular
  });
});

import { autoToolForLayer } from "./tool-manager";
const TEST_TOOLS = TEST_CNC_SETTINGS;
describe("associação automática camada → broca", () => {
  it("05_FUROS_D8_P11 associa a broca Ø8", () => {
    expect(autoToolForLayer("05_FUROS_D8_P11", TEST_TOOLS)?.number).toBe(4);
    expect(autoToolForLayer("03_FUROS_D35_P13", TEST_TOOLS)).toBeNull();
    expect(autoToolForLayer("03_FUROS_D35_P13", { ...TEST_TOOLS, hole35Mode: "DRILL" })?.number).toBe(35);
  });

  it("01_CORTE, 05_RECORTES e 04_CANAIS associam a fresa Ø6 de corte (T3)", () => {
    expect(autoToolForLayer("01_CORTE", TEST_TOOLS)?.number).toBe(3);
    expect(autoToolForLayer("05_RECORTES", TEST_TOOLS)?.number).toBe(3);
    expect(autoToolForLayer("04_CANAIS", TEST_TOOLS)?.number).toBe(3);
    // Sem fresa Ø6 no banco, não associa nada (cai no padrão por tipo).
    const semFresa6 = { ...TEST_TOOLS, tools: TEST_TOOLS.tools.filter((t) => !(Math.abs(t.diameter - 6) <= 0.05 && /FRESA/i.test(t.description))) };
    expect(autoToolForLayer("01_CORTE", semFresa6)).toBeNull();
  });
});

import { orderOperations as __order } from "./tap-generator";
describe("peças pequenas", () => {
  it("associa cada passada aos movimentos gerados sem modificar o texto TAP", () => {
    const small = { ...piece(), width: 200, height: 200, operations: [] };
    const smallSheet = { ...sheet, items: [{ ...sheet.items[0]!, width: 200, height: 200 }] };
    const r = exportSheetTap(smallSheet, [small], { ...defaultProject().settings, cnc: TEST_CNC_SETTINGS });
    const op = r.ops.find((o) => o.kind === "OUTER_CUT");
    expect(r.text).not.toBeNull();
    expect(op?.instanceId).toBe("i1");
    expect(op?.levels).toEqual([1, -0.2]);
    const stages = r.moves.filter((m) => m.operationId === op?.id && m.g !== "G00");
    expect(stages.some((m) => m.pass === 1)).toBe(true);
    expect(stages.some((m) => m.pass === 2)).toBe(true);
    const firstSecond = r.moves.findIndex((m) => m.operationId === op?.id && m.pass === 2);
    const lastFirst = r.moves.reduce((index, m, i) => m.operationId === op?.id && m.pass === 1 ? i : index, -1);
    expect(firstSecond).toBeGreaterThan(lastFirst);
    expect(r.text).not.toContain("pass");
    expect(r.text).not.toContain("op1");
    const big = exportSheetTap(sheet, [piece()], { ...defaultProject().settings, cnc: TEST_CNC_SETTINGS });
    expect(big.moves.some((m) => m.pass !== undefined)).toBe(false);
  });
  it("corta pequenas antes das grandes", () => {
    const mk = (id: string, small: boolean) => ({ id, kind: "OUTER_CUT" as const, layer: "01_CORTE", pieceCode: id, operationId: null, tool: 3, depth: 15, zCut: -0.2, diameter: null, small, paths: [{ start: { x: 0, y: 0 }, segs: [{ kind: "line" as const, x: 10, y: 0 }], closed: false }] });
    const out = __order([mk("g1", false), mk("p1", true)]);
    expect(out.map((o) => o.id)).toEqual(["p1", "g1"]);
  });
});

describe("exportação com TURBO_DUO_DNA_ASPIRE.pp real", () => {
  const source = readFileSync(join(__dirname, "../__fixtures__/TURBO_DUO_DNA_ASPIRE.pp"), "latin1");
  const settings = {
    ...defaultProject().settings,
    cnc: { ...TEST_CNC_SETTINGS, customPosts: [{ id: "turbo", name: "TURBO", extension: "tap", source }], activePostId: "turbo" },
  };
  const r = exportSheetTap(sheet, [piece()], settings);
  it("gera arquivo válido no formato do pós", () => {
    expect(r.issues.filter((i) => i.level === "ERROR")).toEqual([]);
    const lines = r.text!.split("\r\n");
    expect(lines[0]).toBe("(TURBO_DUO_DNA_ASPIRE)");
    expect(lines).toContain("M6 T1");
    expect(lines.some((l) => /^M3 S\d+$/.test(l))).toBe(true);
    expect(lines.some((l) => /^G1 X[\d.]+ Y[\d.]+ Z[\d.-]+ F\d+\.\d$/.test(l) || /^G1 .*F/.test(l))).toBe(true);
    expect(lines.some((l) => /^G3 .*I-?[\d.]+ J-?[\d.]+/.test(l))).toBe(true);
    expect(lines.slice(-7, -2)).toEqual(["M5", "G53 Z0", "M702", "M704", "M30"]);
    // após um G0, a primeira descida precisa ter G1 explícito
    lines.forEach((l, i) => { if (l.startsWith("G0 ") && lines[i + 1] && /^[XYZ]/.test(lines[i + 1]!)) throw new Error(`modal G0 seguido de corte sem G1: ${lines[i + 1]}`); });
  });
});

describe("exportação com Felder F4Integrate.pp real", () => {
  const source = readFileSync(join(__dirname, "../__fixtures__/Felder_F4Integrate_mm.f4g.pp"), "utf8");
  const settings = {
    ...defaultProject().settings,
    cnc: { ...TEST_CNC_SETTINGS, customPosts: [{ id: "felder", name: "Felder F4Integrate", extension: "f4g", source }], activePostId: "felder" },
  };
  it("emite dimensões reais e nenhum rodapé inventado", () => {
    const r = exportSheetTap(sheet, [piece()], settings);
    expect(r.issues.filter((i) => i.level === "ERROR")).toEqual([]);
    expect(r.filename).toMatch(/\.f4g$/);
    expect(r.text).toContain("[Header]\r\nl=2740\r\nh=1840\r\nt=15");
    expect(r.text).toContain("[/header]");
    expect(r.text).not.toMatch(/\[XLENGTH\]|\( PONTO ZERO:|M30/);
    expect(r.text?.trimEnd()).toMatch(/G0(?:X-?\d+\.\d+)?(?:Y-?\d+\.\d+)?Z20\.080$/);
  });
  it("impede exportar sem espessura para o cabeçalho", () => {
    const r = exportSheetTap({ ...sheet, thickness: null }, [piece()], settings);
    expect(r.text).toBeNull();
    expect(r.issues.some((i) => i.level === "ERROR" && i.message.includes("ZLENGTH"))).toBe(true);
  });
});

describe("proteção: broca nunca fresa", () => {
  it("bloqueia broca atribuída manualmente ao corte", () => {
    const cnc = { ...TEST_CNC_SETTINGS, toolByLayer: { "01_CORTE": 4 } };
    const r = exportSheetTap(sheet, [piece()], { ...defaultProject().settings, cnc });
    expect(r.text).toBeNull();
    expect(r.issues.some((i) => /é broca e não pode fazer/.test(i.message))).toBe(true);
  });
  it("guarda final detecta broca com movimento lateral no material", async () => {
    const { drillLateralMoveIssues } = await import("./cnc-exporter");
    const issues = drillLateralMoveIssues([
      { g: "G00", x: 0, y: 0, z: 20, tool: 4 },
      { g: "G1", x: 0, y: 0, z: 5, f: 600, tool: 4 },
      { g: "G1", x: 50, y: 0, z: 5, f: 600, tool: 4 },
    ], TEST_CNC_SETTINGS, 15);
    expect(issues).toHaveLength(1);
  });
  it("broca de furo pontual continua liberada", async () => {
    const { drillLateralMoveIssues } = await import("./cnc-exporter");
    expect(drillLateralMoveIssues([
      { g: "G00", x: 10, y: 10, z: 20, tool: 4 },
      { g: "G1", x: 10, y: 10, z: 5, f: 600, tool: 4 },
      { g: "G00", x: 10, y: 10, z: 20, tool: 4 },
    ], TEST_CNC_SETTINGS, 15)).toHaveLength(0);
  });
});
