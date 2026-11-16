import { describe, expect, it } from "vitest";
import { doorAndFrontIndices } from "./shared-scene";

describe("portas e frentes do ambiente compartilhado", () => {
  it("identifica portas e frentes explícitas na descrição ou nome", () => {
    expect(doorAndFrontIndices([
      { kind: "painel", description: "247-Porta Dir 1", name: "210345" },
      { kind: "painel", description: "Frente de gaveta", name: "210346" },
      { kind: "painel", description: "", name: "PORTAS_SUPERIORES" },
      { kind: "painel", description: "Frentes inferiores", name: "210347" },
    ])).toEqual([0, 1, 2, 3]);
  });
  it("preserva paredes, outras peças e funções não informadas", () => {
    expect(doorAndFrontIndices([
      { kind: "parede", description: "Parede da frente", name: "PAREDE" },
      { kind: "painel", description: "Lateral", name: "Painel" },
      { kind: "painel", description: "Fundo de gaveta", name: "Suporte" },
      { kind: "painel", description: "", name: "210291" },
    ])).toEqual([]);
  });
  it("mantém a cena original e os índices estáveis", () => {
    const parts = Object.freeze([
      Object.freeze({ kind: "painel", description: "Fundo", name: "1" }),
      Object.freeze({ kind: "painel", description: "Porta", name: "2" }),
      Object.freeze({ kind: "painel", description: "Frente", name: "3" }),
    ]);
    const before = JSON.stringify(parts);
    expect(doorAndFrontIndices(parts)).toEqual([1, 2]);
    expect(JSON.stringify(parts)).toBe(before);
  });
});