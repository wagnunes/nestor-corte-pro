import { describe, expect, it } from "vitest";
import { isFloorOrCeiling } from "./promob-3d";

describe("isFloorOrCeiling", () => {
  it("identifica piso, teto e pisoteto", () => {
    expect(isFloorOrCeiling("PISO")).toBe(true);
    expect(isFloorOrCeiling("TETO")).toBe(true);
    expect(isFloorOrCeiling("PISOTETO")).toBe(true);
    expect(isFloorOrCeiling("pisoteto_1")).toBe(true);
  });
  it("não classifica paredes nem painéis como piso/teto", () => {
    expect(isFloorOrCeiling("PAREDE")).toBe(false);
    expect(isFloorOrCeiling("PAREDE_2")).toBe(false);
    expect(isFloorOrCeiling("AMBIENTE")).toBe(false);
    expect(isFloorOrCeiling("MODULO_1")).toBe(false);
    expect(isFloorOrCeiling("")).toBe(false);
  });
});
