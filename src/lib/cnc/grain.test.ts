import { describe, expect, it } from "vitest";
import { nextAllowedRotation, runNesting } from "./nesting";
import { defaultProject } from "./demo";
import { orientPieceToGrainY } from "./parser";
import type { Piece } from "./types";

const grainPiece = (over: Partial<Piece>): Piece => ({
  id: "g",
  code: "G",
  name: "Com veio",
  material: "MDF",
  thickness: 15,
  width: 700,
  height: 400,
  quantity: 3,
  grainDirection: "vertical",
  rotationLocked: false,
  edgeBanding: { top: false, bottom: false, left: false, right: false },
  face: "TOP",
  origin: { file: "teste", line: 1, jsonPath: null },
  operations: [],
  ...over,
});

describe("veio sempre no eixo Y da chapa", () => {
  it("peça com veio vertical nunca é rotacionada 90°/270° no nesting", () => {
    const settings = defaultProject().settings;
    settings.allowRotation = true;
    const result = runNesting([grainPiece({})], settings);
    for (const sheet of result.sheets) {
      for (const item of sheet.items) {
        expect(item.rotation === 0 || item.rotation === 180).toBe(true);
        // dimensões preservadas: altura (Y) nunca vira largura (X)
        expect(item.width).toBe(700);
        expect(item.height).toBe(400);
      }
    }
  });

  it("peça com veio legado 'horizontal' também fica presa ao eixo Y", () => {
    const settings = defaultProject().settings;
    settings.allowRotation = true;
    const result = runNesting([grainPiece({ grainDirection: "horizontal" })], settings);
    for (const sheet of result.sheets) {
      for (const item of sheet.items) {
        expect(item.rotation === 0 || item.rotation === 180).toBe(true);
      }
    }
  });

  it("peça importada com veio horizontal é girada 90° para o veio ficar no eixo Y", () => {
    const rotated = orientPieceToGrainY(
      grainPiece({
        width: 700,
        height: 400,
        grainDirection: "horizontal",
        edgeBanding: { top: true, bottom: false, left: true, right: false },
        operations: [
          {
            id: "h1",
            pieceId: "g",
            type: "HOLE",
            x: 100,
            y: 50,
            width: null,
            height: null,
            diameter: 5,
            depth: 13,
            angle: null,
            face: "TOP",
            tool: null,
            metadata: {},
          },
        ],
      }),
    );
    expect(rotated.grainDirection).toBe("vertical");
    expect(rotated.width).toBe(400);
    expect(rotated.height).toBe(700);
    // (x,y) → (h−y, x) com h = 400
    expect(rotated.operations[0]).toMatchObject({ x: 350, y: 100 });
    // fitas acompanham o giro anti-horário: topo ← direita, esquerda ← topo, base ← esquerda, direita ← base
    expect(rotated.edgeBanding).toEqual({ top: false, bottom: true, left: true, right: false });
  });

  it("rasgos e recortes retangulares continuam dentro da peça após o giro (porta de vidro)", () => {
    const op = (x: number, y: number, w: number, h: number) => ({
      id: `o${x}${y}`, pieceId: "g", type: "CHANNEL" as const, x, y, width: w, height: h,
      diameter: null, depth: 10, angle: null, face: "TOP" as const, tool: null, metadata: {},
    });
    const r = orientPieceToGrainY(
      grainPiece({
        width: 1115, height: 438, grainDirection: "horizontal",
        operations: [op(50, 378, 1015, 10), op(50, 50, 10, 338), op(60, 60, 995, 318)],
      }),
    );
    expect(r.operations.map((o) => [o.x, o.y, o.width, o.height])).toEqual([
      [50, 50, 10, 1015],
      [50, 50, 338, 10],
      [60, 60, 318, 995],
    ]);
    for (const o of r.operations) {
      expect(o.x! + o.width!).toBeLessThanOrEqual(438);
      expect(o.y! + o.height!).toBeLessThanOrEqual(1115);
    }
  });

  it("peça com veio vertical ou sem veio não é alterada", () => {
    const vertical = grainPiece({ grainDirection: "vertical" });
    expect(orientPieceToGrainY(vertical)).toBe(vertical);
    const none = grainPiece({ grainDirection: "none" });
    expect(orientPieceToGrainY(none)).toBe(none);
  });

  it("na edição manual, peça com veio gira 180° e nunca 90°", () => {
    const settings = defaultProject().settings;
    settings.allowRotation = true;
    const piece = grainPiece({ grainDirection: "vertical" });
    expect(nextAllowedRotation(0, piece, settings)).toBe(180);
    expect(nextAllowedRotation(180, piece, settings)).toBe(0);
  });

  it("na edição manual, peça sem veio continua girando 90°", () => {
    const settings = defaultProject().settings;
    settings.allowRotation = true;
    expect(nextAllowedRotation(0, grainPiece({ grainDirection: "none" }), settings)).toBe(90);
  });
});
