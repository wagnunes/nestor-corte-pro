import { describe, expect, it } from "vitest";
import { applyCalibration, NEUTRAL_CALIBRATION, sanitizeCalibration, sanitizeCalibrations, isNeutralCalibration } from "./scene-appearance";

describe("calibração de textura", () => {
  it("neutro não altera a cor", () => {
    expect(applyCalibration([120, 80, 40], NEUTRAL_CALIBRATION)).toEqual([120, 80, 40]);
  });
  it("limita valores e ignora lixo", () => {
    const c = sanitizeCalibration({ brightness: 9, contrast: -1, saturation: "x", tint: "red", scale: 0, rotation: 45, textureMix: 2 });
    expect(c).toEqual({ brightness: 1.5, contrast: 0.5, saturation: 1, tint: "#ffffff", scale: 0.25, rotation: 0, textureMix: 1 });
    expect(sanitizeCalibrations(null)).toEqual({});
    expect(isNeutralCalibration(sanitizeCalibration({}))).toBe(true);
  });
  it("saturação zero vira cinza", () => {
    const [r, g, b] = applyCalibration([200, 50, 50], { ...NEUTRAL_CALIBRATION, saturation: 0 });
    expect(r).toBe(g); expect(g).toBe(b);
  });
});
import { averageColorHex } from "./material-textures";
describe("cor média", () => {
  it("ignora pixels transparentes", () => {
    expect(averageColorHex(new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255, 9, 9, 9, 0]))).toBe("#800080");
  });
});
