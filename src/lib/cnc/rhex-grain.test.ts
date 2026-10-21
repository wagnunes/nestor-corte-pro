import { describe, expect, it } from "vitest";
import { parseRhex, parseRhexBatch } from "./rhex";

const file = (name: string, textures: boolean[]) => ({
  Materials: textures.map((Texture) => ({ Code: "3246", Description: name, XLength: 2740, YLength: 1840, Thickness: 18, Texture })),
  Parts: [{ MaterialCode: "3246", Description: "!LAT_ESQ", XLength: 2500, YLength: 205, Quantity: 1, Jobs: [] }],
});

describe("veio declarado no RHEX", () => {
  it.each([[false, true], [true, false]])("prioriza Texture=true do Ciliegio em qualquer ordem %j", (a, b) => {
    const result = parseRhex(file("Ciliegio Poro 18mm - Arauco", [a, b]), "livia.rhex", { grainMaterials: [] });
    expect(result.pieces).toHaveLength(1);
    expect(result.pieces[0]).toMatchObject({ grainDirection: "vertical", width: 205, height: 2500 });
  });
  it("mantém Branco TX sem veio mesmo declarado e cadastrado com veio", () => {
    const result = parseRhex(file("Branco TX 18mm - Multimarcas", [true, false]), "branco.rhex", { grainMaterials: ["Branco TX"] });
    expect(result.pieces[0]).toMatchObject({ grainDirection: "none", rotationLocked: false, width: 2500, height: 205 });
  });
  it("mantém Savana com veio mesmo sem indicação positiva e lista vazia", () => {
    expect(parseRhex(file("Savana 18mm", [false]), "savana.rhex", { grainMaterials: [] }).pieces[0]?.grainDirection).toBe("vertical");
  });
  it("mantém material declarado sem veio fora da lista sem veio", () => {
    expect(parseRhex(file("Beige Matt 18mm", [false]), "beige.rhex").pieces[0]?.grainDirection).toBe("none");
  });
  it("preserva a lista de materiais com veio", () => {
    expect(parseRhex(file("Opera Micro 18mm", [false]), "opera.rhex", { grainMaterials: ["Opera Micro"] }).pieces[0]?.grainDirection).toBe("vertical");
  });
  it("aplica a indicação positiva também em lote", () => {
    const result = parseRhexBatch([{ data: file("Ciliegio Poro 18mm", [false, true]), name: "livia.rhex" }], { grainMaterials: [] });
    expect(result.pieces[0]?.grainDirection).toBe("vertical");
  });
});