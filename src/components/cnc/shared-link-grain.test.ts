import { describe, expect, it } from "vitest";
import { sharedLinkVerticalUvAxis } from "./shared-link-grain";

describe("veio no 3D do link compartilhado", () => {
  it("usa Z do mundo em uma frente mais larga que alta (caso real do link)", () => {
    expect(sharedLinkVerticalUvAxis([0, 0, 427], [-764, 0, 0], "vertical")).toBe(0);
  });

  it("usa Z do mundo mesmo quando a frente é mais alta que larga", () => {
    expect(sharedLinkVerticalUvAxis([0, 0, 750], [0, 610, 0], "vertical")).toBe(0);
  });

  it("reconhece Z no segundo eixo independentemente da rotação local", () => {
    expect(sharedLinkVerticalUvAxis([764, 0, 0], [0, 0, -427], "vertical")).toBe(1);
  });

  it("preserva mapeamento atual de tampos, bases e faces horizontais", () => {
    expect(sharedLinkVerticalUvAxis([740, 0, 0], [0, 610, 0], "vertical")).toBeNull();
  });

  it("não modifica materiais sem veio vertical declarado", () => {
    expect(sharedLinkVerticalUvAxis([0, 0, 427], [-764, 0, 0], "horizontal")).toBeNull();
    expect(sharedLinkVerticalUvAxis([0, 0, 427], [-764, 0, 0], undefined)).toBeNull();
  });

  it("não cria direção visual artificial com vértices inválidos", () => {
    expect(sharedLinkVerticalUvAxis([0, 0, 0], [0, 0, 427], "vertical")).toBe(1);
    expect(sharedLinkVerticalUvAxis([NaN, 0, 1], [740, 0, 0], "vertical")).toBeNull();
  });
});
