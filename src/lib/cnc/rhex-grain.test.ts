import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { parseRhex } from "./rhex";

const file = (mats: unknown[]) => ({ Materials: mats, Parts: [] });
const m = (Code: string, Description: string, Texture: boolean) => ({ Code, Description, XLength: 2750, YLength: 1840, Thickness: 15.5, Texture });

describe("veio de materiais .rhex duplicados", () => {
  it("duplicado sem/com veio importa COM veio", () => {
    const r = parseRhex(file([m("3153", "JEQUITIBA_TREND_15MM", false), m("3153", "JEQUITIBA_TREND_15MM", true)]), "a.rhex");
    expect(r.warnings.join(" ")).toContain("importado COM veio");
  });
  it("Branco TX duplicado continua sem veio", () => {
    const r = parseRhex(file([m("1", "BRANCO_TX_15MM", false), m("1", "BRANCO_TX_15MM", true)]), "a.rhex");
    expect(r.warnings.join(" ")).toContain("importado SEM veio");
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
