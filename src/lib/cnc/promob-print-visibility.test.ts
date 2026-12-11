import { describe, expect, it } from "vitest";
import { visiblePrintRegions, type PrintPolygon } from "./promob-print-visibility";

function rectangle(left: number, right: number, top: number, bottom: number, depth: (x: number) => number): PrintPolygon {
  return { outer: [[left, top, depth(left)], [right, top, depth(right)],
    [right, bottom, depth(right)], [left, bottom, depth(left)]], holes: [] };
}

describe("visibilidade vetorial das pranchas", () => {
  it("resolve faces que trocam de profundidade dentro da mesma projeção", () => {
    const board = rectangle(0, 10, 0, 10, () => 10);
    const side = rectangle(0, 10, 0, 10, (x) => 5 + x);
    const visible = visiblePrintRegions([board, side]);
    // The sloped side is ahead only on the left. The panel stays visible on the right.
    expect(Math.min(...visible[0]!.flat().map(([x]) => x))).toBeCloseTo(5, 2);
    expect(Math.max(...visible[1]!.flat().map(([x]) => x))).toBeCloseTo(5, 2);
  });

  it("preserva a visibilidade pelos recortes do painel dianteiro", () => {
    const behind = rectangle(0, 10, 0, 10, () => 12);
    const ahead = rectangle(0, 10, 0, 10, () => 9);
    ahead.holes.push(rectangle(2, 8, 2, 8, () => 9).outer);
    const [opening] = visiblePrintRegions([behind, ahead]);
    expect(opening).toHaveLength(1);
    expect(opening![0]).toEqual(expect.arrayContaining([[2, 2], [2, 8], [8, 2], [8, 8]]));
  });

  it("recorta o vidro atrás de uma face opaca e mantém os painéis visíveis através dele", () => {
    const behind = rectangle(0, 10, 0, 10, () => 12);
    const glass = { ...rectangle(0, 10, 0, 10, () => 9), opacity: 0.5 };
    const side = rectangle(0, 3, 0, 10, () => 5);
    const [panel, glazing] = visiblePrintRegions([behind, glass, side]);
    expect(Math.min(...panel!.flat().map(([x]) => x))).toBe(3);
    expect(glazing).toEqual(panel);
    expect(visiblePrintRegions([behind, glass])[0]).toBeUndefined();
  });
});
