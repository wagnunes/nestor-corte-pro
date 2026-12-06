import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { parseRhex, parseRhexBatch } from "./rhex";
import { permittedGrainRotations } from "./material-grain";
import { defaultProject } from "./demo";

const file = (mats: unknown[]) => ({ Materials: mats, Parts: [] });
const m = (Code: string, Description: string, Texture: boolean) => ({ Code, Description, XLength: 2750, YLength: 1840, Thickness: 15.5, Texture });
const part = (MaterialCode: string) => ({ MaterialCode, XLength: 500, YLength: 250, Quantity: 1 });

describe("veio de materiais .rhex duplicados", () => {
  it("duplicado sem/com veio importa COM veio", () => {
    const r = parseRhex(file([m("3153", "JEQUITIBA_TREND_15MM", false), m("3153", "JEQUITIBA_TREND_15MM", true)]), "a.rhex");
    expect(r.warnings.join(" ")).toContain("importado COM veio");
  });
  it("Branco TX duplicado continua sem veio", () => {
    const r = parseRhex(file([m("1", "BRANCO_TX_15MM", false), m("1", "BRANCO_TX_15MM", true)]), "a.rhex");
    expect(r.warnings.join(" ")).toContain("importado SEM veio");
  });
  it("corrige Off White Suave e Beton Mate antes de orientar a peça, e mantém Jequitibá Trend", () => {
    const a = { Materials: [
      m("4516", "OFF_WHITE_SUAVE_15MM", true),
      m("4517", "Off-White Suave 18,5 mm", true),
      m("3153", "Jequitibá Trend (15 mm)", false),
    ], Parts: [part("4516"), part("4517"), part("3153")] };
    const b = { Materials: [
      m("3285", "BETON_MATT_15MM", true),
      m("3285", "BETON_MATT_15MM", false),
      m("3286", "Betomate 18 mm", true),
    ], Parts: [part("3285"), part("3286")] };
    const result = parseRhexBatch([{data:a,name:"a.rhex"},{data:b,name:"b.rhex"}], {grainMaterials:["Off White","Beton"]});
    expect(result.pieces).toHaveLength(5);
    expect(result.pieces.filter((p) => p.grainDirection !== "none").map((p) => p.material)).toEqual(["Jequitibá Trend (15 mm)"]);
    const settings = { ...defaultProject().settings, allowRotation: true };
    for (const p of result.pieces.filter((p) => p.grainDirection === "none")) {
      expect(p).toMatchObject({width:500,height:250,rotationLocked:false});
      expect(permittedGrainRotations(p,settings)).toEqual([0,90,180,270]);
    }
    expect(result.pieces[2]).toMatchObject({width:250,height:500,rotationLocked:true});
    expect(result.warnings.join(" ")).toContain("regra por material");
  });
  it("usa exceções adicionais por família exata e mantém o SMART como fonte para as demais", () => {
    const d = { Materials: [
      m("1", "Pedra Acetinada_15MM", true),
      m("2", "Pedra Acetinada Linear_15MM", true),
      m("3", "Carvalho", true),
    ], Parts:[part("1"),part("2"),part("3")] };
    const result = parseRhex(d, "a.rhex", {noGrainMaterials:["Pedra acetinada 6 mm"]});
    expect(result.pieces.map((p) => p.grainDirection)).toEqual(["none","vertical","vertical"]);
  });
  const up = "/mnt/user-uploads/1_THAY_1_VARANDA_SMART.rhex";
  it.skipIf(!existsSync(up))("arquivo enviado: Jequitibá com veio, Gianduia sem", () => {
    const r = parseRhex(JSON.parse(readFileSync(up, "utf8")), "x.rhex");
    const jeq = r.pieces.filter((p) => p.material.includes("JEQUITIBA"));
    expect(jeq.length).toBeGreaterThan(0);
    expect(jeq.every((p) => p.grainDirection !== "none" && p.rotationLocked)).toBe(true);
    expect(r.pieces.filter((p) => p.material.includes("GIANDUIA")).every((p) => p.grainDirection === "none")).toBe(true);
  });
});
