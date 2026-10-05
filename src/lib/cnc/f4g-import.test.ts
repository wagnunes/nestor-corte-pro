import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseF4g } from "./f4g-import";

const text = readFileSync(new URL("./__fixtures__/219567.f4g", import.meta.url), "utf8");

describe("importação .f4g", () => {
  it("lê medidas, furos e avisa comandos não interpretados", () => {
    const { piece, warnings } = parseF4g(text, "219567.f4g");
    expect(piece).toMatchObject({ code: "219567", width: 451, height: 314, thickness: 15, quantity: 1, material: "NÃO INFORMADO" });
    expect(piece.operations).toHaveLength(6);
    expect(piece.operations[0]).toMatchObject({ x: 103.5, y: 37, diameter: 4, face: "TOP" });
    expect(warnings.some((w) => w.includes("G231"))).toBe(true);
  });
  it("recusa polegadas", () => {
    expect(() => parseF4g(text.replace("isinch=0", "isinch=1"), "a.f4g")).toThrow(/polegadas/);
  });
});
