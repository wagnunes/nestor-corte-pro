import { describe, expect, it } from "vitest";
import { defaultProject } from "./demo";
import { isSmallPiece, runNesting, sheetFootprintArea } from "./nesting";
import { validateNestingClearances } from "./nesting-validation";
import { permittedGrainRotations } from "./material-grain";
import type { Piece, PlacedPiece } from "./types";

/** Reconstituição DIMENSIONAL APROXIMADA da imagem CUMARU 15mm 01/02:
 * não corresponde ao arquivo original de corte; a imagem não contém todas as
 * coordenadas e quantidades legíveis. Testa a classe da anomalia (segunda
 * chapa pouco ocupada com peças espalhadas), não promete percentual exato. */
const part = (id: string, width: number, height: number, quantity: number): Piece => ({
  id, code: id, name: id, material: "CUMARU", thickness: 15,
  width, height, quantity, grainDirection: "vertical", rotationLocked: true,
  edgeBanding: { top: false, bottom: false, left: false, right: false },
  face: "TOP", operations: [],
  origin: { file: "fixture-visual-aproximada", line: 1, jsonPath: null },
});
const lot = (): Piece[] => [
  part("PDF_009", 485, 1660, 1),
  part("PDF_001", 1305, 1545, 1),
  part("PDF_004", 245, 950, 6),
  part("PDF_005", 258, 1050, 2),
  part("PDF_008", 245, 345, 2),
  part("PDF_006", 258, 405, 2),
  part("PDF_002", 258, 1368, 1),
  part("REGUAS_PEQUENAS", 80, 500, 4),
  part("REGUA_LONGA", 80, 950, 1),
];
const settingsFor = () => {
  const settings = defaultProject().settings;
  return {
    ...settings,
    allowRotation: true,
    nestingQuality: "advanced" as const,
    sheet: { ...settings.sheet, width: 1840, height: 2740,
      margin: 10, gap: 7, material: "CUMARU", thickness: 15 },
  };
};

describe("regressão de nesting: Cumaru 15 mm (chapa residual compacta)", () => {
  it("reconhece que o lote aproximado exige duas chapas e não promete caber em uma", () => {
    const pieces = lot(), settings = settingsFor();
    const usable = (settings.sheet.width - 2 * settings.sheet.margin) *
      (settings.sheet.height - 2 * settings.sheet.margin);
    const area = pieces.reduce((sum, p) => sum + p.width! * p.height! * p.quantity, 0);
    expect(area).toBeGreaterThan(usable);
    expect(area).toBeLessThan(2 * usable);
    expect(pieces.reduce((n, p) => n + p.quantity, 0)).toBe(20);
  });

  it("preserva todas as peças e seus veios sem sobreposição nem margens violadas", () => {
    const settings = settingsFor(), pieces = lot();
    const result = runNesting(pieces, settings, undefined, [], { advanced: true, timeLimitMs: 450 });
    expect(result.unplaced).toHaveLength(0);
    expect(result.sheets.length).toBe(2);
    expect(result.totalPieces).toBe(20);
    expect(validateNestingClearances(result, settings.sheet, pieces, settings).issues).toHaveLength(0);
    const ids = result.sheets.flatMap(sh => sh.items.map(p => p.instanceId));
    expect(new Set(ids).size).toBe(20);
    for (const item of result.sheets.flatMap(sh => sh.items)) {
      const original = pieces.find(p => p.id === item.pieceId)!;
      expect(permittedGrainRotations(original, settings)).toContain(item.rotation);
      expect(item.rotation).toBe(0);
      expect(item.width).toBe(original.width);
      expect(item.height).toBe(original.height);
    }
  });

  it("compacta as peças restantes em uma faixa e preserva peças pequenas", () => {
    const settings = settingsFor(), pieces = lot();
    const result = runNesting(pieces, settings, undefined, [], { advanced: true, timeLimitMs: 450 });
    expect(result.sheets).toHaveLength(2);
    const tail = result.sheets[1]!;
    const usable = (settings.sheet.width - 2 * settings.sheet.margin) *
      (settings.sheet.height - 2 * settings.sheet.margin);
    // A segunda chapa pode continuar pouco utilizada por necessidade de área.
    // O envelope ocupado não deve tomar quase a chapa inteira.
    expect(sheetFootprintArea(tail.items)).toBeLessThan(usable * 0.80);
    expect(result.sheets.flatMap(sh => sh.items).some(p =>
      isSmallPiece(p.width, p.height))).toBe(true);
    expect(validateNestingClearances(result, settings.sheet, pieces, settings).issues).toHaveLength(0);
  });

  it("mantém blocos de peças iguais indivisíveis durante a compactação residual", () => {
    const settings = { ...settingsFor(), groupSameSizeMaterials: ["CUMARU"] };
    const pieces = lot();
    const result = runNesting(pieces, settings, undefined, [], { advanced: true, timeLimitMs: 350 });
    expect(result.unplaced).toHaveLength(0);
    expect(result.totalPieces).toBe(20);
    expect(result.sheets.length).toBeGreaterThanOrEqual(2);
    expect(validateNestingClearances(result, settings.sheet, pieces, settings).issues).toHaveLength(0);
    // Um bloco de 6 peças PDF_004 deve permanecer na mesma fileira:
    // a compactação não pode dividir os membros do grupo.
    const grouped = result.sheets.flatMap(sh =>
      sh.items.filter(p => p.pieceId === "PDF_004")
        .map(p => ({ ...p, sheetIndex: sh.index })));
    expect(grouped).toHaveLength(6);
    expect(new Set(grouped.map(p => p.sheetIndex)).size).toBe(1);
    expect(new Set(grouped.map(p => p.y)).size).toBe(1);
    const xs = grouped.map(p => p.x).sort((a,b) => a - b);
    expect(xs.slice(1).every((x,i) => Math.abs(x - xs[i]! - 252) < 0.01)).toBe(true);
  });

  it("mede dispersão de posições por envelope, independente de porcentagem de ocupação", () => {
    const asPlaced = (x: number, y: number): PlacedPiece => ({
      instanceId: `a#${x}-${y}`, pieceId: "a", code: "a", x, y,
      width: 100, height: 400, copyIndex: 1, rotation: 0,
    });
    const spread = [asPlaced(0, 0), asPlaced(1700, 2000)];
    const compact = [asPlaced(0, 0), asPlaced(107, 0)];
    expect(sheetFootprintArea(compact)).toBeLessThan(sheetFootprintArea(spread));
  });
});
