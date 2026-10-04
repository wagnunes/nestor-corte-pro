import { describe, expect, it } from "vitest";
import { mergeTools, toolsFromRows, type VtdbToolRow } from "./vtdb-import";

const row = (name: string, diameter: number, toolType = 1): VtdbToolRow => ({ name, diameter, numFlutes: 2, toolType });

describe("toolsFromRows", () => {
  it("extrai o número do final do nome e ordena por número", () => {
    const tools = toolsFromRows([row("BROCA 8MM 203", 8), row("FRESA 6MM 101", 6, 0), row("BROCA 5MM T23", 5)]);
    expect(tools.map((t) => t.number)).toEqual([23, 101, 203]);
    expect(tools[0].description).toBe("BROCA 5MM T23");
    expect(tools[0].diameter).toBe(5);
  });

  it("atribui o próximo número livre para nomes sem número e evita colisões", () => {
    const tools = toolsFromRows([row("BROCA 8MM 203", 8), row("BROCA 8MM 203", 8), row("sem numero", 10, 0)]);
    const numbers = tools.map((t) => t.number);
    expect(new Set(numbers).size).toBe(3);
    expect(numbers).toContain(203);
  });

  it("ignora diâmetros inválidos e falha quando nada válido resta", () => {
    expect(() => toolsFromRows([row("invalida", 0), row("outra", Number.NaN)])).toThrow(/Nenhuma ferramenta válida/);
  });

  it("aplica avanços de broca conforme o diâmetro", () => {
    const [caneco, media, pequena] = [
      toolsFromRows([row("BROCA 35MM 210", 35)])[0],
      toolsFromRows([row("BROCA 15MM 211", 15)])[0],
      toolsFromRows([row("BROCA 5MM 212", 5)])[0],
    ];
    expect(caneco.spindle).toBe(6000);
    expect(media.spindle).toBe(12000);
    expect(pequena.spindle).toBe(16000);
  });

  it("aplica avanços de fresa conforme o diâmetro", () => {
    const [grande, media, pequena] = [
      toolsFromRows([row("FRESA 35MM 101", 35, 0)])[0],
      toolsFromRows([row("FRESA 8MM 102", 8, 0)])[0],
      toolsFromRows([row("FRESA 6MM 103", 6, 0)])[0],
    ];
    expect(grande.spindle).toBe(12000);
    expect(media.spindle).toBe(16000);
    expect(pequena.spindle).toBe(18000);
  });
});

describe("mergeTools", () => {
  it("mantém as existentes e resolve números repetidos", () => {
    const existing = toolsFromRows([row("BROCA 5MM T23", 5)]);
    const imported = toolsFromRows([row("BROCA 8MM T23", 8), row("FRESA 6MM 101", 6, 0)]);
    const merged = mergeTools(existing, imported);
    expect(merged).toHaveLength(3);
    expect(merged[0].number).toBe(23);
    expect(merged[0].description).toBe("BROCA 5MM T23");
    const numbers = merged.map((t) => t.number);
    expect(new Set(numbers).size).toBe(3);
    expect(merged.find((t) => t.description === "BROCA 8MM T23")?.number).not.toBe(23);
  });
});
