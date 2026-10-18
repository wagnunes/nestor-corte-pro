import { describe, it, expect } from "vitest";
import { offsetClearPaths } from "./geometry-parser";

const rect = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 60 }, { x: 0, y: 60 }];
const pts = (ps: ReturnType<typeof offsetClearPaths>) => ps!.flatMap((p) => [p.start, ...p.segs]);

describe("pocket offset", () => {
  it("anéis ficam dentro do pocket e o último anel encosta a r da borda", () => {
    const all = pts(offsetClearPaths(rect, 6));
    const xs = all.map((p) => p.x), ys = all.map((p) => p.y);
    expect(Math.min(...xs)).toBeCloseTo(3, 2);
    expect(Math.max(...xs)).toBeCloseTo(97, 2);
    expect(Math.min(...ys)).toBeCloseTo(3, 2);
    expect(Math.max(...ys)).toBeCloseTo(57, 2);
  });
  it("termina na borda (de dentro para fora)", () => {
    const ps = offsetClearPaths(rect, 6)!;
    const last = ps[ps.length - 1]!.segs.at(-1)!;
    expect(last.x === 3 || last.x === 97 || last.y === 3 || last.y === 57).toBe(true);
  });
  it("fresa maior que o pocket retorna null", () => {
    expect(offsetClearPaths([{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 5 }, { x: 0, y: 5 }], 6)).toBeNull();
  });
  it("climb e convencional invertem o sentido", () => {
    const area = (ps: ReturnType<typeof offsetClearPaths>) => {
      const p = pts(ps).slice(-5); let a = 0;
      for (let i = 0; i < p.length - 1; i++) a += p[i]!.x * p[i + 1]!.y - p[i + 1]!.x * p[i]!.y;
      return Math.sign(a);
    };
    expect(area(offsetClearPaths(rect, 6, true))).toBe(-area(offsetClearPaths(rect, 6, false)));
  });
});
