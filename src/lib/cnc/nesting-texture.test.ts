import { describe, expect, it } from "vitest";
import { nestingTextureRotation } from "./nesting-texture";

describe("sheet-space nesting texture orientation", () => {
  it("aligns a horizontal source bitmap with Y", () => {
    expect(nestingTextureRotation("horizontal", 0)).toBeCloseTo(Math.PI / 2);
  });
  it("preserves a vertical source bitmap", () => {
    expect(nestingTextureRotation("vertical", 0)).toBe(0);
  });
  it("preserves the actual calibration angle instead of snapping to 90 degrees", () => {
    expect(nestingTextureRotation("vertical", 30)).toBeCloseTo(Math.PI / 6);
    expect(nestingTextureRotation("horizontal", 30)).toBeCloseTo(2 * Math.PI / 3);
  });
});