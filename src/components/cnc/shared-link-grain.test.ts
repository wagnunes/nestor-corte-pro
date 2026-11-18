import { describe, expect, it } from "vitest";
import { sharedLinkFaceGrainUvAxes, sharedLinkGrainUvSwap } from "./shared-link-grain";

describe("veio em TODAS as peças no link 3D compartilhado", () => {
  it("frente ampla: mantém o veio no comprimento local mesmo se a largura superar a altura", () => {
    // Peça real de 427 × 764 × 18,4 mm; local X está vertical no móvel.
    expect(sharedLinkFaceGrainUvAxes(2, 2, "vertical")).toEqual([1, 0]);
  });

  it("lateral e divisória: respeita o eixo longitudinal local independente da rotação", () => {
    expect(sharedLinkFaceGrainUvAxes(2, 2, "vertical")).toEqual([1, 0]);
    // Face de painel que tem a espessura no eixo Y.
    expect(sharedLinkFaceGrainUvAxes(1, 1, "vertical")).toEqual([2, 0]);
  });

  it("tampo e prateleira: não força altura global; o local X acompanha o painel deitado", () => {
    // Peça real 1.643 × 400 × 18,4 mm; local X está horizontal no móvel.
    expect(sharedLinkFaceGrainUvAxes(2, 2, "vertical")).toEqual([1, 0]);
  });

  it("material cujo desenho tem veio horizontal: coloca longitudinal no U", () => {
    expect(sharedLinkFaceGrainUvAxes(2, 2, "horizontal")).toEqual([0, 1]);
    expect(sharedLinkFaceGrainUvAxes(1, 1, "horizontal")).toEqual([0, 2]);
    expect(sharedLinkGrainUvSwap("horizontal")).toBe(false);
  });

  it("contorno real de peça (shape): aplica a regra também ao frame local", () => {
    expect(sharedLinkGrainUvSwap("vertical")).toBe(true);
    expect(sharedLinkGrainUvSwap("horizontal")).toBe(false);
  });

  it("peça cujo eixo X é a espessura: usa a primeira dimensão válida da face", () => {
    expect(sharedLinkFaceGrainUvAxes(0, 0, "vertical")).toEqual([2, 1]);
    expect(sharedLinkFaceGrainUvAxes(0, 0, "horizontal")).toEqual([1, 2]);
  });

  it("não altera fita estreita, material sem veio nem textura sem direção informada", () => {
    expect(sharedLinkFaceGrainUvAxes(0, 2, "vertical")).toBeNull();
    expect(sharedLinkFaceGrainUvAxes(2, 2, "none")).toBeNull();
    expect(sharedLinkFaceGrainUvAxes(2, 2, undefined)).toBeNull();
    expect(sharedLinkGrainUvSwap(undefined)).toBeNull();
  });
});
