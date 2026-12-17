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
      piece, pieces: [piece], selectedOperationId: null, onSelectOperation: () => {},
      onUpdate: () => {}, onAdd: () => {}, onAddMany: () => {}, onRemove: () => {}, onSwitchContourRole: () => {}, onResolveUninterpreted: () => {},
    }));
    expect(html).toContain("Operações (1)");
    expect(html).toContain("+ Furo");
    expect(html).toContain("+ Rasgo");
    expect(html).toContain("1540");
    expect(html).not.toContain("max-h-96");
  });
  it("seleciona a descrição do canal e destaca o mesmo ID no SVG sem alterar coordenadas", () => {
    const selected = renderToStaticMarkup(createElement(OperationsPanel, {
      piece, pieces: [piece], selectedOperationId: "ch-1", onSelectOperation: () => {},
      onUpdate: () => {}, onAdd: () => {}, onAddMany: () => {}, onRemove: () => {}, onSwitchContourRole: () => {}, onResolveUninterpreted: () => {},
    }));
    expect(selected).toContain('aria-pressed="true"');
    expect(selected).toContain('data-active-operation="ch-1"');
    expect(selected).toContain("Destacar operação CHANNEL no visualizador");
    const html = renderToStaticMarkup(createElement(PieceViewer, {
      piece, emphasis: true, fillHeight: true, highlightId: "ch-1",
    }));
    expect(html).toContain('data-selected-operation="ch-1"');
    expect(html).toContain("Em destaque: CHANNEL");
    expect(html).toContain("CHANNEL");
    expect(operation).toMatchObject({ x: -4, y: 1540, width: 1538, height: 16 });
  });

  it("destaca o contorno OUTER_CUT, independentemente das coordenadas x/y", () => {
    const contourOperation: CNCOperation = {
      ...operation, id: "perimetro-1", type: "OUTER_CUT",
      x: null, y: null, width: null, height: null, depth: 25,
    };
    const testPiece = { ...piece, operations: [contourOperation] };
    const html = renderToStaticMarkup(createElement(PieceViewer, {
      piece: testPiece, emphasis: true, highlightId: "perimetro-1",
    }));
    expect(html).toContain('data-selected-operation="perimetro-1"');
    expect(html).toContain("Em destaque: OUTER_CUT");
    expect(html).toContain("stroke-dasharray");
  });

  it("desenha o RECESS retangular com suas dimensões, sem prolongar as pontas", () => {
    const recess: CNCOperation = {
      ...operation, id: "recess-1", type: "RECESS", x: 0, y: 50,
      width: 2339, height: 300, depth: 3,
    };
    const panel: Piece = { ...piece, width: 2339, height: 432, thickness: 6, contour: null, operations: [recess] };
    const html = renderToStaticMarkup(createElement(PieceViewer, { piece: panel, highlightId: recess.id }));
    expect(html).toMatch(/data-selected-operation="recess-1"><title>RECESS [^<]*<\/title><rect x="0" y="[\d.]+" width="[\d.]+" height="[\d.]+"/);
    expect(html).not.toContain('stroke-linecap="round"');
  });

  it("um furo selecionado recebe halo e operações não selecionadas são atenuadas", () => {
    const hole: CNCOperation = {
      ...operation, id: "hole-1", type: "HOLE", x: 100, y: 100,
      width: null, height: null, diameter: 8,
    };
    const testPiece = { ...piece, operations: [hole, operation] };
    const html = renderToStaticMarkup(createElement(PieceViewer, {
      piece: testPiece, highlightId: "hole-1",
    }));
    expect(html).toContain('data-selected-operation="hole-1"');
    expect(html).toContain("Em destaque: HOLE");
    expect(html).toContain("stroke-dasharray");
    expect(html).toContain('opacity="0.3"');
  });

  it("descrição na lateral não altera automaticamente operações ou o DXF", () => {
    const panel = renderToStaticMarkup(createElement(OperationsPanel, {
      piece, pieces: [piece], selectedOperationId: null,
      onSelectOperation: () => {}, onUpdate: () => {}, onAdd: () => {}, onAddMany: () => {},
      onRemove: () => {}, onSwitchContourRole: () => {}, onResolveUninterpreted: () => {},
    }));
    expect(panel).toContain('aria-pressed="false"');
    expect(panel).not.toContain('data-active-operation="ch-1"');
    const before = JSON.stringify(piece.operations);
    renderToStaticMarkup(createElement(PieceViewer, {
      piece, highlightId: "ch-1",
    }));
    expect(JSON.stringify(piece.operations)).toBe(before);
  });

});
