import { describe, expect, it } from "vitest";
import { assertAliasAvailable, materialAliasKey, materialMatchKey, resolveMaterialTexture } from "./material-texture-matcher";
import type { MaterialTexture } from "./material-textures";
const texture = (id: string, name: string, aliases: string[] = []): MaterialTexture => ({
  id, name, aliases, color_hex: "#ffffff", grain_direction: "vertical", texture_path: `${id}.jpg`, url: "https://example.test/image.jpg",
});
describe("associação de textura por material importado", () => {
  it("preserva correspondência já usada para material com espessura em código", () => {
    expect(resolveMaterialTexture("BRANCO_TX_15MM", [texture("a","BRANCO_TX_")]).texture?.id).toBe("a");
  });
  it("reconhece espaços, hífens e sublinhados sem adivinhar nomes comerciais", () => {
    expect(materialAliasKey("Louro_Freijo-Poro_15MM")).toBe("louro freijo poro 15mm");
    expect(materialMatchKey("Louro_Freijo_Poro_15MM")).toBe("louro freijo poro");
    expect(resolveMaterialTexture("NUVEM_15MM", [texture("a","Guararapes Nuvem")]).status).toBe("missing");
  });
  it("não associa automaticamente catálogo ambíguo", () => {
    const match = resolveMaterialTexture("BRANCO_TX_15MM", [texture("a","BRANCO_TX_"), texture("b","branco_tx_")]);
    expect(match.texture).toBeNull();
    expect(match.status).toBe("ambiguous");
  });
  it("prioriza associação explícita por espessura, sem alterar o nome da peça", () => {
    const rows = [texture("a","BRANCO_TX_"), texture("b","Branco TX",["BRANCO_TX_15MM"])];
    expect(resolveMaterialTexture("BRANCO_TX_15MM", rows).texture?.id).toBe("b");
    expect(resolveMaterialTexture("BRANCO_TX_18MM", rows).texture?.id).toBe("a");
  });
  it("rejeita alias duplicado em texturas diferentes", () => {
    const rows = [texture("a","A",["GIANDUIA_TRA_15MM"]), texture("b","B")];
    expect(() => assertAliasAvailable("GIANDUIA TRA 15mm","b",rows)).toThrow(/já está associado/);
    expect(() => assertAliasAvailable("GIANDUIA_TRA_18MM","b",rows)).not.toThrow();
  });
  it("não associa imagem inexistente ou material sem identificação por aproximação", () => {
    expect(resolveMaterialTexture("MINT 15mm", [texture("a","Savana")]).texture).toBeNull();
  });
});
