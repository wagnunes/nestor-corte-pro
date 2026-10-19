import { describe, expect, it } from "vitest";
import { effectiveGrainAxis, grainMaterialKey, permittedGrainRotations } from "./material-grain";
import type { Piece, ProjectSettings } from "./types";

const piece = {
  material: "Nogueira Ambar 18mm",
  thickness: 18,
  grainDirection: "unknown",
  rotationLocked: false,
} as Piece;
const settings = {
  allowRotation: true,
  materialGrainRules: {
    [grainMaterialKey("Nogueira Âmbar 18mm", 18)]: { enabled: true, axis: "COMP" },
  },
} as ProjectSettings;

describe("controle de veio por material", () => {
  it("reconhece acentos, espaços e caixa", () => {
    expect(grainMaterialKey(" NOGUEIRA   ÂMBAR 18mm ", 18)).toBe(grainMaterialKey("Nogueira Ambar 18mm", 18));
  });
  it("COMP exige rotação transversal inicial de 90 graus para alinhar o veio ao eixo Y", () => {
    expect(effectiveGrainAxis(piece, settings)).toBe("COMP");
    expect(permittedGrainRotations(piece, settings)).toEqual([90, 270]);
  });
  it("PROF preserva o eixo vertical", () => {
    expect(permittedGrainRotations(piece, { ...settings, materialGrainRules: {
      [grainMaterialKey(piece.material, 18)]: { enabled: true, axis: "PROF" },
    } })).toEqual([0, 180]);
  });
  it("desligado permite rotações livres", () => {
    expect(permittedGrainRotations(piece, { ...settings, materialGrainRules: {
      [grainMaterialKey(piece.material, 18)]: { enabled: false, axis: "COMP" },
    } })).toEqual([0, 90, 180, 270]);
  });
  it("impede encaixe de COMP quando rotação está bloqueada", () => {
    expect(permittedGrainRotations({ ...piece, rotationLocked: true }, settings)).toEqual([]);
  });
  it("não aplica configuração a outra espessura", () => {
    expect(permittedGrainRotations({ ...piece, thickness: 15 }, settings)).toEqual([0, 90, 180, 270]);
  });
});
