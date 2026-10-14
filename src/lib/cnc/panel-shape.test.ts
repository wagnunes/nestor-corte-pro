import { describe, expect, it } from "vitest";
import { classifyShape, needsShape, ringFromVertices, triangulateWithHoles, validatePanelShape, type P2 } from "./panel-shape";

const lo = [0, 0, 0], hi = [1000, 600, 18];
const area = (p: P2[]) => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]!; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;

describe("contorno de painel", () => {
  it("chanfro de 5 pontos é aceito e classificado", () => {
    const o: P2[] = [[0, 0], [1000, 0], [1000, 500], [900, 600], [0, 600]];
    expect(needsShape(o, [])).toBe(true);
    expect(validatePanelShape(o, [], lo, hi)).toBeNull();
    expect(classifyShape(o, [], false)).toBe("chanfro");
  });
  it("L real do CLOSET é aceito", () => {
    const o: P2[] = [[0, -30], [0, -570], [960, -570], [960, -1173], [1500, -1173], [1500, -30]];
    expect(validatePanelShape(o, [], [0, -1173, 0], [1500, -30, 25])).toBeNull();
    expect(classifyShape(o, [], false)).toBe("L");
  });
  it("retângulo simples não precisa de contorno", () => {
    expect(needsShape([[0, 0], [1000, 0], [1000, 600], [0, 600]], [])).toBe(false);
  });
  it("rejeita contorno que se cruza e fora dos limites", () => {
    expect(validatePanelShape([[0, 0], [1000, 600], [1000, 0], [0, 600]], [], lo, hi)).toMatch(/cruza/);
    expect(validatePanelShape([[0, 0], [1200, 0], [1000, 600], [0, 600], [0, 300]], [], lo, hi)).toMatch(/fora/);
  });
  it("furo interno válido e furo na borda rejeitado", () => {
    const o: P2[] = [[0, 0], [1000, 0], [1000, 600], [0, 600]];
    expect(validatePanelShape(o, [[[100, 100], [200, 100], [200, 200], [100, 200]]], lo, hi)).toBeNull();
    expect(validatePanelShape(o, [[[0, 100], [200, 100], [200, 200], [0, 200]]], lo, hi)).toMatch(/borda/);
  });
  it("arco por bulge vira curva densa", () => {
    const { ring, curved } = ringFromVertices([{ x: 0, y: 0 }, { x: 1000, y: 0, bulge: 0.4 }, { x: 1000, y: 600 }, { x: 0, y: 600 }]);
    expect(curved).toBe(true);
    expect(ring.length).toBeGreaterThan(8);
  });
  it("triangulação com furo cobre a área exata", () => {
    const o: P2[] = [[0, 0], [1000, 0], [1000, 600], [0, 600]];
    const h: P2[] = [[100, 100], [300, 100], [300, 300], [100, 300]];
    const rings = [o, h];
    const tris = triangulateWithHoles(o, [h]);
    const sum = tris.reduce((s, t) => s + area(t.map(([r, k]) => rings[r]![k]!)), 0);
    expect(sum).toBeCloseTo(600000 - 40000, 1);
  });
});
