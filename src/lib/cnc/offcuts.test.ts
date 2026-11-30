import { describe, expect, it } from "vitest";
import { detectOffcuts, isOffcutSizeValid, OFFCUT_MIN_SIDE } from "./offcuts";
import { runNesting } from "./nesting";
import type { Piece, ProjectSettings } from "./types";

const settings = {
  sheet: { width: 1840, height: 2740, margin: 10, gap: 12, material: "MDF", thickness: 18 },
  allowRotation: true,
} as unknown as ProjectSettings;

const piece = (id: string, w: number, h: number, q = 1): Piece =>
  ({
    id, code: id, name: id, material: "MDF", thickness: 18, width: w, height: h, quantity: q,
    grainDirection: "none", rotationLocked: false,
    edgeBanding: { top: false, bottom: false, left: false, right: false },
    face: "TOP", operations: [], origin: { file: "t", line: 1, jsonPath: null },
  }) as Piece;

describe("sobras", () => {
  it("usa sobra compatível antes da chapa inteira", () => {
    const r = runNesting([piece("A", 500, 500)], settings, undefined, [
      { id: "oc1", material: "mdf", thickness: 18, width: 1000, height: 1000 },
    ]);
    expect(r.sheets).toHaveLength(1);
    expect(r.sheets[0]!.offcutId).toBe("oc1");
    expect(r.sheets[0]!.width).toBe(1000);
  });

  it("ignora sobra de outra espessura", () => {
    const r = runNesting([piece("A", 500, 500)], settings, undefined, [
      { id: "oc1", material: "MDF", thickness: 15, width: 1000, height: 1000 },
    ]);
    expect(r.sheets[0]!.offcutId).toBeUndefined();
  });

  it("mantém a sobra principal maior mesmo quando alternativas fragmentadas somam mais área", () => {
    // Layout geométrico fixo: regressão para priorização lexicográfica.
    // A maior sobra individual nunca deve ser sacrificada só para aumentar
    // a soma de áreas recuperadas em retângulos menores.
    const items = [
      { x: 500, y: 200, width: 600, height: 100 },
      { x: 1300, y: 550, width: 350, height: 250 },
      { x: 250, y: 950, width: 250, height: 200 },
      { x: 800, y: 550, width: 400, height: 250 },
      { x: 1250, y: 800, width: 250, height: 250 },
    ];
    const sheet = {
      index: 1, material: "MDF", thickness: 18, width: 1800, height: 1200,
      items, usedArea: 0, usableArea: 1800 * 1200, utilization: 0,
    } as unknown as ReturnType<typeof runNesting>["sheets"][number];
    const spec = { ...settings.sheet, gap: 12 };
    const results = detectOffcuts([sheet], spec);
    expect(results.length).toBeGreaterThan(0);
    const mainArea = results[0]!.width * results[0]!.height;
    expect(results.every(r => r.width * r.height <= mainArea)).toBe(true);
    expect(detectOffcuts([sheet], spec)).toEqual(results);

    // As sobras não invadem peças (incluindo 2 × GAP) nem se sobrepõem.
    const intersects = (a: { x: number; y: number; width: number; height: number },
                        b: { x: number; y: number; width: number; height: number }) =>
      a.x < b.x + b.width && a.x + a.width > b.x &&
      a.y < b.y + b.height && a.y + a.height > b.y;
    for (let i = 0; i < results.length; i++) {
      const r = results[i]!;
      expect(r).toMatchObject({ material: "MDF", thickness: 18, sheetIndex: 1 });
      expect(r.width * r.height).toBeGreaterThanOrEqual(250_000);
      expect(Math.min(r.width, r.height)).toBeGreaterThanOrEqual(100);
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.width).toBeLessThanOrEqual(sheet.width);
      expect(r.y + r.height).toBeLessThanOrEqual(sheet.height);
      for (const p of items) {
        const gap = 2 * spec.gap;
        expect(intersects(r, { x: p.x - gap, y: p.y - gap,
          width: p.width + gap * 2, height: p.height + gap * 2 })).toBe(false);
      }
      for (let j = i + 1; j < results.length; j++) {
        expect(intersects(r, results[j]!)).toBe(false);
      }
    }
  });

  it("prioriza a maior sobra única em região inferior contínua, sem corte horizontal de divisão", () => {
    // Layout equivalente à captura: fileira de peças na borda superior e
    // coluna de peças à direita. O retângulo livre à esquerda mede 780×780.
    // A estratégia antiga preferia uma faixa inteira 1000×330 mais uma
    // sobra menor 780×450, pois somavam mais área (681.000 > 608.400 mm²).
    // A nova estratégia preserva 780×780 como uma ÚNICA sobra.
    const sheet = {
      index: 1, material: "BRANCO TX", thickness: 15, width: 1000, height: 1000,
      items: [
        { x: 0, y: 800, width: 1000, height: 200 },
        { x: 800, y: 350, width: 200, height: 450 },
      ],
      usedArea: 290_000, usableArea: 1_000_000, utilization: 29,
    } as unknown as ReturnType<typeof runNesting>["sheets"][number];
    const spec = { ...settings.sheet, gap: 10, offcutMinArea: 250_000 };
    const result = detectOffcuts([sheet], spec);
    expect(result).toMatchObject([{
      key: "1:0:0", sheetIndex: 1, material: "BRANCO TX", thickness: 15,
      x: 0, y: 0, width: 780, height: 780,
    }]);
    expect(result).toHaveLength(1);
    // Não gerar uma segunda sobra com corte atravessando a área principal.
    expect(result.filter(r => r.y === 330 || r.height === 330)).toHaveLength(0);
    expect(detectOffcuts([sheet], spec)).toEqual(result);
  });

  it("sobra maior não invade peças, respeita a folga dupla e conserva outras sobras disjuntas", () => {
    const sheet = {
      index: 3, material: "MDF", thickness: 18, width: 1800, height: 1200,
      items: [{ x: 700, y: 450, width: 300, height: 300 }],
      usedArea: 90_000, usableArea: 2_160_000, utilization: 4,
    } as unknown as ReturnType<typeof runNesting>["sheets"][number];
    const spec = { ...settings.sheet, gap: 12 };
    const result = detectOffcuts([sheet], spec);
    expect(result.length).toBeGreaterThanOrEqual(2);
    const maxArea = Math.max(...result.map(r=>r.width*r.height));
    expect(result[0]!.width*result[0]!.height).toBe(maxArea);
    const excluded = { x: 700-24, y: 450-24, width: 300+48, height: 300+48 };
    const overlaps = (a: {x:number;y:number;width:number;height:number},
      b:{x:number;y:number;width:number;height:number}) =>
      a.x < b.x+b.width && a.x+a.width > b.x &&
      a.y < b.y+b.height && a.y+a.height > b.y;
    for (let i=0;i<result.length;i++) {
      const r=result[i]!;
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x+r.width).toBeLessThanOrEqual(sheet.width);
      expect(r.y+r.height).toBeLessThanOrEqual(sheet.height);
      expect(overlaps(r,excluded)).toBe(false);
      for (let j=i+1;j<result.length;j++)expect(overlaps(r,result[j]!)).toBe(false);
    }
  });

  it("não fragmenta chapa vazia nem inventa sobras abaixo do limiar", () => {
    const sheet = {
      index: 2, material: "MDF", thickness: 18, width: 1600, height: 1000,
      items: [], usedArea: 0, usableArea: 1_600_000, utilization: 0,
    } as ReturnType<typeof runNesting>["sheets"][number];
    expect(detectOffcuts([sheet], settings.sheet)).toMatchObject([
      { x: 0, y: 0, width: 1600, height: 1000, material: "MDF", thickness: 18 },
    ]);
    expect(detectOffcuts([sheet], { ...settings.sheet, offcutMinArea: 1_700_000 })).toHaveLength(0);
  });

  it("detecta sobras de acordo com os limites de lado e de área", () => {
    const r = runNesting([piece("A", 800, 800)], settings);
    const d = detectOffcuts(r.sheets, settings.sheet);
    expect(d.length).toBeGreaterThan(0);
    for (const o of d) expect(isOffcutSizeValid(o.width, o.height, settings.sheet)).toBe(true);
  });

  it("aceita o retalho estreito do Closet e respeita o limite de fixação e área do projeto", () => {
    const sheet = {
      index: 1, material: "Linho Couro", thickness: 18, width: 409, height: 1151,
      items: [], usedArea: 0, usableArea: 409 * 1151, utilization: 0,
    };
    const stricter = { ...settings.sheet, offcutMinSide: 500 };
    expect(detectOffcuts([sheet], settings.sheet)).toMatchObject([{ width: 409, height: 1151 }]);
    expect(detectOffcuts([sheet], stricter)).toHaveLength(0);
    expect(isOffcutSizeValid(409, 1151, stricter)).toBe(false);
    expect(isOffcutSizeValid(409, 1151)).toBe(true);
    expect(isOffcutSizeValid(OFFCUT_MIN_SIDE, 2499)).toBe(false);
    expect(isOffcutSizeValid(OFFCUT_MIN_SIDE, 2500)).toBe(true);
    expect(isOffcutSizeValid(99, 3000, { offcutMinSide: 1 })).toBe(false);
    expect(isOffcutSizeValid(409, 10001)).toBe(false);
  });
});
