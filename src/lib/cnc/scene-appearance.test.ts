import { describe, expect, it } from "vitest";
import { hexRgb, resolveSceneAppearance, safeSceneTexture, UNREFERENCED_COLOR } from "./scene-appearance";
import type { Promob3DScene } from "./promob-3d";
import type { MaterialTexture } from "./material-textures";

const scene = (material = "Guararapes Savana 18mm"): Promob3DScene => ({
  name: "Projeto", materialNames: { mat: material }, unknownMaterials: ["mat"], entityCount: 1,
  parts: [{ id: "A", name: "Lateral", description: "", dimensions: { WIDTH: "600", HEIGHT: "400", DEPTH: "18" },
    size: [600, 400, 18], vertices: [], color: [10, 20, 30], edgeColor: [10, 20, 30], material: "mat", edgeMaterial: "mat",
    materialName: material, kind: "painel", module: "M", moduleId: "M", appearanceSource: "missing" }],
});
const row: MaterialTexture = { id: "t", name: "Guararapes Savana", color_hex: "#aa8855", texture_path: "private.jpg", url: "https://private.example/signed", grain_direction: "vertical" };
const image = { image: "data:image/jpeg;base64,YQ==", aspect: 2, grainDirection: "vertical" };

describe("referências visuais da cena 3D", () => {
  it("combina somente nomes exatos normalizados e leva uma cópia sem URL privada", async () => {
    const result = await resolveSceneAppearance(scene(), [row], async () => image);
    expect(result.parts[0]?.color).toEqual([170, 136, 85]);
    expect(result.parts[0]?.appearanceSource).toBe("catalog");
    expect(result.textures?.["catalog:t"]).toEqual(image);
    expect(JSON.stringify(result)).not.toContain("https://private");
    expect(result.unknownMaterials).toEqual([]);
  });
  it("não aproxima padrões parecidos e rejeita nomes duplicados", async () => {
    for (const rows of [[{ ...row, name: "Savana" }], [row, { ...row, id: "other" }]]) {
      const result = await resolveSceneAppearance(scene(), rows);
      expect(result.parts[0]?.color).toEqual(UNREFERENCED_COLOR);
      expect(result.parts[0]?.appearanceSource).toBe("missing");
    }
  });
  it("mantém cor cadastrada quando a foto falha, sem alterar geometria", async () => {
    const source = scene();
    const result = await resolveSceneAppearance(source, [row], async () => null);
    expect(result.parts[0]?.color).toEqual([170, 136, 85]);
    expect(result.parts[0]?.vertices).toBe(source.parts[0]?.vertices);
    expect(result.parts[0]?.size).toBe(source.parts[0]?.size);
    expect(result.parts[0]?.textureKey).toBeUndefined();
  });
  it("resolve o acabamento por face sem trocar o material do painel", async () => {
    const source = scene();
    const panel = source.parts[0]!;
    panel.technicalFaces = [{ material: "Fita Branca", outer: [[0, 0, 0], [1, 0, 0], [0, 1, 0]] }];
    const result = await resolveSceneAppearance(source, [row, {
      ...row, id: "fita", name: "Fita Branca", color_hex: "#ffffff", url: "",
    }], async () => image);
    const rendered = result.parts[0]!;
    expect(rendered.color).toEqual([170, 136, 85]);
    expect(rendered.technicalFaces?.[0]?.appearance?.color).toEqual([255, 255, 255]);
    expect(rendered.technicalFaces?.[0]?.outer).toBe(panel.technicalFaces[0]?.outer);
  });
  it("prioriza referências originais e aceita cenas antigas", async () => {
    const source = scene(); const first = source.parts[0];
    if (!first) throw new Error("Fixture sem peça");
    first.appearanceSource = "original";
    expect((await resolveSceneAppearance(source, [row])).parts[0]?.color).toEqual([10, 20, 30]);
    delete first.appearanceSource;
    expect((await resolveSceneAppearance(source, [], async () => null)).parts[0]?.appearanceSource).toBe("missing");
  });
  it("aceita somente raster limitado com proporção válida", () => {
    expect(safeSceneTexture(image)).toBe(true);
    expect(safeSceneTexture({ ...image, image: "https://private.example/image.jpg" })).toBe(false);
    expect(safeSceneTexture({ ...image, image: "data:image/svg+xml;base64,YQ==" })).toBe(false);
    expect(safeSceneTexture({ ...image, aspect: NaN })).toBe(false);
    expect(hexRgb("#fafafa")).toEqual([250, 250, 250]);
    expect(hexRgb("inventado")).toBeNull();
  });
});