import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseF4g } from "./f4g-import";

const text = readFileSync(new URL("./__fixtures__/219567.f4g", import.meta.url), "utf8");

describe("importação .f4g", () => {
  it("lê medidas, furos e avisa comandos não interpretados", () => {
    const { piece, warnings } = parseF4g(text, "219567.f4g");
    expect(piece).toMatchObject({ code: "219567", width: 451, height: 314, thickness: 15, quantity: 1, material: "NÃO INFORMADO" });
    expect(piece.operations).toHaveLength(7);
    expect(piece.operations[0]).toMatchObject({ type: "CHANNEL", x: 0, y: 292.5, width: 451, height: 7, depth: 8 });
    expect(piece.operations[1]).toMatchObject({ x: 103.5, y: 37, diameter: 4, face: "TOP" });
    expect(warnings).toEqual([]);
  });
  it("recusa polegadas", () => {
    expect(() => parseF4g(text.replace("isinch=0", "isinch=1"), "a.f4g")).toThrow(/polegadas/);
  });
  it("não avisa sobre comandos de modo (G17, G40, G42)", () => {
    const { warnings } = parseF4g(
      text.replace("G90G81D4;1X103.5Y37Z+5F2000U0S6000", "G90G42G17G81D4;1X103.5Y37Z+5F2000U0S6000\nG40\nG17"),
      "x.f4g",
    );
    expect(warnings).toEqual([]);
  });
});

describe("parseF4g 210834 (G100 percursos)", () => {
  it("lê furos com vírgula decimal, corte interno e rebaixos", async () => {
    const { readFileSync } = await import("node:fs");
    const { parseF4g } = await import("./f4g-import");
    const txt = readFileSync(new URL("./__fixtures__/210834.f4g", import.meta.url), "utf8");
    const { piece, warnings } = parseF4g(txt, "210834.f4g");
    const ops = piece.operations;
    const holes = ops.filter((o) => o.type === "BLIND_HOLE");
    expect(holes.length).toBe(15);
    expect(holes.some((h) => h.x === 1970.5)).toBe(true);
    const inner = ops.filter((o) => o.type === "INNER_CUT");
    expect(inner.length).toBe(1);
    expect(inner[0]!.width).toBeCloseTo(2194, 0);
    const rec = ops.filter((o) => o.type === "RECESS");
    expect(new Set(rec.map((r) => r.depth))).toEqual(new Set([13, 11, 6]));
    expect(warnings).toEqual([]);
  });
});

describe("parseF4g 210758 (linhas comentadas)", () => {
  it("Rebaixo Vidro (G100 L + G210) vira POCKET de 5 mm mesmo comentado", () => {
    const txt = readFileSync(new URL("./__fixtures__/210758.f4g", import.meta.url), "utf8");
    const { piece, warnings } = parseF4g(txt, "210758.f4g");
    expect(piece.operations).toHaveLength(16);
    expect(piece.operations.filter((o) => o.type === "BLIND_HOLE")).toHaveLength(15);
    const pocket = piece.operations.find((o) => o.type === "POCKET")!;
    expect(pocket).toMatchObject({ depth: 5, x: 250, y: 98 });
    expect(pocket.metadata?.["name"]).toBe("Rebaixo Vidro");
    expect(warnings).toEqual([]);
  });
});
