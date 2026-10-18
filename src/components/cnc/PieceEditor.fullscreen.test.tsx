import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PieceViewer, OperationsPanel } from "./PieceEditor";
import type { Piece, CNCOperation } from "@/lib/cnc/types";

const operation: CNCOperation = {
  id: "ch-1", pieceId: "p1", type: "CHANNEL", x: -4, y: 1540,
  width: 1538, height: 16, diameter: null, depth: 10, angle: 0,
  face: "TOP", tool: null, metadata: {},
};
const piece: Piece = {
  id: "p1", code: "14742", name: "PNL_MODELADO",
  width: 1530, height: 1570, thickness: 25,
  material: "Off White Suave 25mm", quantity: 1,
  grainDirection: "none", rotationLocked: false,
  face: "TOP", edgeBanding: { top: false, bottom: false, left: false, right: false },
  operations: [operation],
  contour: [{ x: 0, y: 0 }, { x: 0, y: 570 }, { x: 960, y: 570 },
    { x: 960, y: 1570 }, { x: 1530, y: 1570 }, { x: 1530, y: 0 }],
  origin: { file: "screen-test", line: null, jsonPath: null },
};
describe("visualização fullscreen do editor de peça", () => {
  it("ocupa o espaço disponível com SVG responsivo e mantém visualização do contorno real", () => {
    const html = renderToStaticMarkup(createElement(PieceViewer, { piece, emphasis: true, fillHeight: true }));
    expect(html).toContain("technical-viewer--fullscreen");
    expect(html).toContain('class="h-full w-full"');
    expect(html).toContain("xMidYMid meet");
    expect(html).toContain("Croqui da peça 14742");
    expect(html).toContain("Ajustar a peça inteira na visualização");
    expect(html).toContain("CHANNEL");
    expect(html).toContain("path d=");
    expect(html).toContain("1530,00");
    expect(html).toContain("1570,00");
  });

  it("não força tela cheia em visualizações de outros módulos", () => {
    const html = renderToStaticMarkup(createElement(PieceViewer, { piece }));
    expect(html).not.toContain("technical-viewer--fullscreen");
    expect(html).toContain("Croqui da peça 14742");
  });

  it("operações e botões de inclusão continuam disponíveis na lateral", () => {
    const html = renderToStaticMarkup(createElement(OperationsPanel, {
      piece, pieces: [piece], onUpdate: () => {}, onAdd: () => {}, onRemove: () => {},
    }));
    expect(html).toContain("Operações (1)");
    expect(html).toContain("+ Furo");
    expect(html).toContain("+ Rasgo");
    expect(html).toContain("1540");
    expect(html).not.toContain("max-h-96");
  });
});
