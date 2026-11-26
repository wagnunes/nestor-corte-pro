import { describe, expect, it } from "vitest";
import { defaultProject } from "./demo";
import { isSmallPiece, placementCandidates, runNesting, smallEdgePenalty } from "./nesting";
import { validateNestingClearances } from "./nesting-validation";
import { permittedGrainRotations } from "./material-grain";
import type { Piece } from "./types";

const part = (id: string, width: number, height: number, quantity = 1, grainDirection: Piece["grainDirection"] = "none"): Piece => ({
  id, code: id, name: id, material: "BRANCO15", thickness: 15,
  width, height, quantity, grainDirection, rotationLocked: false,
  edgeBanding: { top: false, bottom: false, left: false, right: false },
  face: "TOP", operations: [],
  origin: { file: "corte.csv", line: 1, jsonPath: null },
});
const settingsFor = () => {
  const settings = defaultProject().settings;
  return { ...settings, nestingQuality: "advanced" as const,
    sheet: { ...settings.sheet, width: 1100, height: 800, margin: 10, gap: 7, material: "BRANCO15", thickness: 15 } };
};

describe("cantos livres e proteção geométrica das peças pequenas", () => {
  it("considera os quatro cantos disponíveis sem ultrapassar o contorno útil", () => {
    const usable = { x: 10, y: 10, width: 380, height: 280 };
    const options = placementCandidates({ ...usable }, usable, 150, 90, 7);
    expect(options).toEqual(expect.arrayContaining([{ x: 10, y: 10 }, { x: 240, y: 200 }]));
    for (const p of options) {
      expect(p.x).toBeGreaterThanOrEqual(10);
      expect(p.y).toBeGreaterThanOrEqual(10);
      expect(p.x + 150).toBeLessThanOrEqual(390);
      expect(p.y + 90).toBeLessThanOrEqual(290);
    }
  });

  it("oferece recuo de segurança para peças pequenas quando existe espaço, sem criar espaço imaginário", () => {
    const usable = { x: 0, y: 0, width: 300, height: 260 };
    const options = placementCandidates({ ...usable }, usable, 90, 70, 7);
    expect(isSmallPiece(90, 70)).toBe(true);
    expect(options.some((p) => smallEdgePenalty(p.x, p.y, 90, 70, usable, 7) === 0)).toBe(true);
    // Vazio interno exatamente do tamanho da peça não reserva GAP e deve ser recusado.
    expect(placementCandidates({ x: 0, y: 0, width: 90, height: 70 }, usable, 90, 70, 7)).toEqual([]);
    // Na própria borda útil não é preciso reservar GAP do lado externo.
    expect(placementCandidates({ x: 210, y: 190, width: 90, height: 70 }, usable, 90, 70, 7))
      .toEqual([{ x: 210, y: 190 }]);
  });

  it("considera peças pequenas dentro de um bloco grande agrupado", () => {
    const usable = { x: 0, y: 0, width: 1000, height: 600 };
    const f = { ...usable };
    expect(isSmallPiece(700, 200)).toBe(false);
    expect(placementCandidates(f, usable, 700, 200, 7, true)
      .some((p) => smallEdgePenalty(p.x, p.y, 700, 200, usable, 7, true) === 0)).toBe(true);
    expect(placementCandidates(f, usable, 700, 200, 7, true).length)
      .toBeGreaterThan(placementCandidates(f, usable, 700, 200, 7).length);
  });

  it("não invade o GAP quando o espaço livre não alcança a borda da chapa", () => {
    const usable = { x: 0, y: 0, width: 500, height: 500 };
    const f = { x: 100, y: 100, width: 110, height: 100 };
    const options = placementCandidates(f, usable, 60, 70, 10);
    expect(options).toContainEqual({ x: 140, y: 120 });
    expect(options.every((p) => p.x + 60 + 10 <= 210 && p.y + 70 + 10 <= 200)).toBe(true);
  });

  it("mantém todas as peças, dimensões, rotação de veio e colisões válidas após a melhoria", () => {
    const settings = settingsFor();
    const pieces = [
      part("PAINEL", 600, 350, 2),
      part("REGUA", 650, 90, 3, "vertical"),
      part("LATERAL", 480, 220, 3),
      part("PEQUENA", 90, 65, 7),
      part("TRAVESSA", 200, 100, 4),
    ];
    const result = runNesting(pieces, settings, undefined, [], { advanced: true, timeLimitMs: 350 });
    expect(result.unplaced).toHaveLength(0);
    expect(result.totalPieces).toBe(pieces.reduce((n, p) => n + p.quantity, 0));
    expect(validateNestingClearances(result, settings.sheet, pieces, settings).issues).toHaveLength(0);
    const ids = result.sheets.flatMap((s) => s.items.map((p) => p.instanceId));
    expect(new Set(ids).size).toBe(ids.length);
    for (const item of result.sheets.flatMap((s) => s.items)) {
      const piece = pieces.find((p) => p.id === item.pieceId)!;
      expect(permittedGrainRotations(piece, settings)).toContain(item.rotation);
    }
  });

  it("não abre chapa extra em relação ao motor básico quando o lote já cabe", () => {
    const settings = settingsFor();
    const pieces = [part("P", 360, 290, 3), part("R", 470, 100, 4), part("S", 120, 80, 5)];
    const basic = runNesting(pieces, settings, undefined, [], { advanced: false });
    const enhanced = runNesting(pieces, settings, undefined, [], { advanced: true, timeLimitMs: 350 });
    expect(basic.unplaced).toHaveLength(0);
    expect(enhanced.unplaced).toHaveLength(0);
    expect(enhanced.sheets.length).toBeLessThanOrEqual(basic.sheets.length);
    expect(validateNestingClearances(enhanced, settings.sheet, pieces, settings).issues).toHaveLength(0);
  });
});
