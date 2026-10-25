import { describe, expect, it } from "vitest";
import { functionalPartName } from "./functional-part-name";

describe("nome funcional das peças no 3D compartilhado", () => {
  it("identifica nomes explícitos mesmo com códigos", () => {
    expect(functionalPartName("31074-Prateleira 15mm", "224035")).toBe("Prateleira");
    expect(functionalPartName("247-Porta Dir 1", "210345")).toBe("Porta");
    expect(functionalPartName("Lateral esquerda", "Peça")).toBe("Lateral");
    expect(functionalPartName("Fundo (Corpo de Gaveta)", "210911")).toBe("Fundo");
  });
  it("não inventa função quando a descrição não informa", () => {
    expect(functionalPartName("Peça 210291", "Painel")).toBeNull();
  });
});
