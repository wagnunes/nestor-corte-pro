import { describe, expect, it } from "vitest";
import { functionalPartName } from "./functional-part-name";

describe("nome funcional das peças no 3D compartilhado", () => {
  it("identifica nomes explícitos mesmo com códigos", () => {
    expect(functionalPartName("31074-Prateleira 15mm", "224035")).toBe("Prateleira");
    expect(functionalPartName("247-Porta Dir 1", "210345")).toBe("Porta");
    expect(functionalPartName("Lateral esquerda", "Peça")).toBe("Lateral");
    expect(functionalPartName("Fundo (Corpo de Gaveta)", "210911")).toBe("Fundo");
  });
  it("classifica os códigos reais FRT e o alias FTR como Frente", () => {
    expect(functionalPartName("", "lNT-frt_18mm_4l")).toBe("Frente");
    expect(functionalPartName("#DESC_AMB#!#DESC_AGR#", "lNT-031_frt_18mm_4l")).toBe("Frente");
    expect(functionalPartName("", "aca_ilu_15mm_frt_4la")).toBe("Frente");
    expect(functionalPartName("", "INT_ftr_18mm")).toBe("Frente");
    expect(functionalPartName("Frente de gaveta", "215")).toBe("Frente");
    expect(functionalPartName("", "lNT-031_int_15mm_4l")).toBeNull();
    expect(functionalPartName("", "lNT-pnl_18mm_4l")).toBeNull();
  });
  it("não inventa função quando a descrição não informa", () => {
    expect(functionalPartName("Peça 210291", "Painel")).toBeNull();
  });
});
