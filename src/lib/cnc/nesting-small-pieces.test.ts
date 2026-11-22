import { describe, expect, it } from "vitest";
import { isSmallPiece, runNesting, smallEdgePenalty } from "./nesting";
import { TEST_CNC_SETTINGS } from "./cnc/test-tools";
import { defaultProject } from "./demo";
import type { Piece } from "./types";

const mk = (id: string, width: number, height: number, quantity = 1): Piece => ({
  id, code: id, name: id, material: "MDF", thickness: 15, width, height, quantity,
  grainDirection: "none", rotationLocked: false,
  edgeBanding: { top: false, bottom: false, left: false, right: false },
  face: "TOP", origin: { file: "t", line: 1, jsonPath: null }, operations: [],
} as unknown as Piece);

describe("superproteção de peças pequenas", () => {
  it("classifica por área < 0,1 m² ou lado < 120 mm", () => {
    expect(isSmallPiece(300, 300)).toBe(true);
    expect(isSmallPiece(1000, 100)).toBe(true);
    expect(isSmallPiece(400, 300)).toBe(false);
  });

  it("peça grande não recebe penalidade de borda", () => {
    const u = { x: 10, y: 10, width: 1000, height: 1000 };
    expect(smallEdgePenalty(10, 10, 500, 500, u, 12)).toBe(0);
    expect(smallEdgePenalty(10, 10, 200, 200, u, 12)).toBe(2);
    expect(smallEdgePenalty(400, 400, 200, 200, u, 12)).toBe(0);
  });

  it("posiciona peças pequenas longe das bordas quando há espaço interno", () => {
    const settings = defaultProject().settings;
    settings.sheet = { ...settings.sheet, width: 2740, height: 1840, margin: 10, gap: 12, material: "MDF", thickness: 15 };
    settings.cnc = { ...TEST_CNC_SETTINGS };
    settings.allowRotation = true;
    const pieces = [mk("G", 900, 600, 6), mk("S", 200, 150, 4)];
    const r = runNesting(pieces, settings);
    const u = { x: 10, y: 10, width: 2720, height: 1820 };
    const small = r.sheets.flatMap((s) => s.items).filter((i) => i.pieceId === "S");
    expect(small).toHaveLength(4);
    const touching = small.filter((i) => smallEdgePenalty(i.x, i.y, i.width, i.height, u, 12) > 0);
    expect(touching.length).toBeLessThan(small.length);
  });
});

describe("gradação menor → centro, maior → bordas", () => {
  const u = { x: 0, y: 0, width: 2000, height: 1000 };
  it("peça pequena prefere o centro ao canto", async () => {
    const { sizeGradedGravity } = await import("./nesting");
    expect(sizeGradedGravity(950, 450, 100, 100, u)).toBeLessThan(sizeGradedGravity(0, 0, 100, 100, u));
  });
  it("peça grande prefere o canto ao centro", async () => {
    const { sizeGradedGravity } = await import("./nesting");
    expect(sizeGradedGravity(0, 0, 800, 400, u)).toBeLessThan(sizeGradedGravity(600, 300, 800, 400, u));
  });
});
