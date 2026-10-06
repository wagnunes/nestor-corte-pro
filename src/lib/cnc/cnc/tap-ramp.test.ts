import { describe, expect, it } from "vitest";
import { generateTap } from "./tap-generator";
import { RaizenPostProcessor } from "./raizen-post";
import { TEST_CNC_SETTINGS } from "./test-tools";
import type { CncMove, CncOperation } from "./types";

const SHEET = { width: 1840, height: 2740 };

function rectOp(id: string, tool: number, x0: number): CncOperation {
  return {
    id,
    kind: "OUTER_CUT",
    layer: "CORTE",
    pieceCode: id.toUpperCase(),
    operationId: null,
    tool,
    depth: null,
    zCut: -0.2,
    diameter: null,
    paths: [
      {
        start: { x: x0, y: 200 },
        closed: true,
        segs: [
          { kind: "line", x: x0 + 400, y: 200 },
          { kind: "line", x: x0 + 400, y: 600 },
          { kind: "line", x: x0, y: 600 },
          { kind: "line", x: x0, y: 200 },
        ],
      },
    ],
  };
}

const ops = [rectOp("op1", 3, 100), rectOp("op2", 2, 1000)];

/** Número de movimentos de corte (G1/G2/G3) de uma operação. */
const cutMoves = (moves: CncMove[], id: string) =>
  moves.filter((m) => m.operationId === id && m.g !== "G00").length;

describe("rampa suave com várias ferramentas", () => {
  it("aplica rampa em todas as ferramentas marcadas", () => {
    const g = generateTap(ops, { ...TEST_CNC_SETTINGS, rampTools: [3, 2] }, RaizenPostProcessor, SHEET);
    const semRampa = generateTap(ops, { ...TEST_CNC_SETTINGS, rampEnabled: false }, RaizenPostProcessor, SHEET);
    expect(cutMoves(g.moves, "op1")).toBeGreaterThan(cutMoves(semRampa.moves, "op1"));
    expect(cutMoves(g.moves, "op2")).toBeGreaterThan(cutMoves(semRampa.moves, "op2"));
  });

  it("não aplica rampa em ferramenta fora da lista", () => {
    const g = generateTap(ops, { ...TEST_CNC_SETTINGS, rampTools: [3] }, RaizenPostProcessor, SHEET);
    const semRampa = generateTap(ops, { ...TEST_CNC_SETTINGS, rampEnabled: false }, RaizenPostProcessor, SHEET);
    expect(cutMoves(g.moves, "op1")).toBeGreaterThan(cutMoves(semRampa.moves, "op1"));
    expect(cutMoves(g.moves, "op2")).toBe(cutMoves(semRampa.moves, "op2"));
  });

  it("mantém compatibilidade com o campo antigo rampTool", () => {
    const g = generateTap(ops, { ...TEST_CNC_SETTINGS, rampTool: 2 }, RaizenPostProcessor, SHEET);
    const semRampa = generateTap(ops, { ...TEST_CNC_SETTINGS, rampEnabled: false }, RaizenPostProcessor, SHEET);
    expect(cutMoves(g.moves, "op2")).toBeGreaterThan(cutMoves(semRampa.moves, "op2"));
    expect(cutMoves(g.moves, "op1")).toBe(cutMoves(semRampa.moves, "op1"));
  });

  it("nunca aplica rampa em brocas, mesmo marcadas", () => {
    const brocaOp = rectOp("opB", 1, 100);
    const settings = { ...TEST_CNC_SETTINGS, rampTools: [1, 3] };
    const g = generateTap([brocaOp], settings, RaizenPostProcessor, SHEET);
    const semRampa = generateTap([brocaOp], { ...settings, rampEnabled: false }, RaizenPostProcessor, SHEET);
    expect(cutMoves(g.moves, "opB")).toBe(cutMoves(semRampa.moves, "opB"));
  });
});
