import { describe, expect, it } from "vitest";
import { edgeChannelPreset } from "./edge-channel";

describe("canais rompendo bordas", () => {
  it("gera um canal vertical passando das duas extremidades", () => {
    expect(edgeChannelPreset(400, 800, "vertical", 20, 6, 100, 10))
      .toEqual({ x: 20, y: -10, width: 6, height: 820 });
  });
  it("permite saída apenas pela borda superior", () => {
    expect(edgeChannelPreset(400, 800, "top", 20, 6, 100, 10))
      .toEqual({ x: 20, y: 700, width: 6, height: 110 });
  });
  it("gera canal horizontal passante de borda a borda", () => {
    expect(edgeChannelPreset(400, 800, "horizontal", 20, 6, 100, 10))
      .toEqual({ x: -10, y: 20, width: 420, height: 6 });
  });
  it("não aceita saída nula nem canal fora da largura útil", () => {
    expect(edgeChannelPreset(400, 800, "left", 800, 6)).toBeNull();
    expect(edgeChannelPreset(400, 800, "right", 20, 6, 100, 0)).toBeNull();
  });
});
