import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PieceViewer } from "@/components/cnc/PieceEditor";
import { generatePieceDxf, generateSheetDxf } from "./dxf";
import { defaultProject } from "./demo";
import { createPieceViewerTransform, grooveCenterline } from "./piece-viewer-geometry";
import type { CNCOperation, NestedSheet, Piece } from "./types";

/**
 * Peça 14633 a partir do DXF fornecido pelo usuário:
 * 1530×1570 / 25mm; contorno L em 01_CORTE; dois canais em 04_CANAIS.
 * Importante: o canal horizontal ultrapassa a região sólida real — NÃO
 * reposicioná-lo nem ocultá-lo nesta correção de visualização.
 */
const piece14633: Piece = {
  id: "14633", code: "14633", name: "|PNL_MODELADO",
  width: 1530, height: 1570, thickness: 25,
  material: "Off White Suave 25mm",
  quantity: 1, grainDirection: "none", rotationLocked: false,
  edgeBanding: { top: true, bottom: false, left: false, right: true },
  face: "TOP",
  contour: [
    { x: 0, y: 0 }, { x: 0, y: 570 }, { x: 960, y: 570 },
    { x: 960, y: 1570 }, { x: 1530, y: 1570 }, { x: 1530, y: 0 },
  ],
  operations: [],
  origin: { file: "PECA_14633 (1).dxf", line: null, jsonPath: null },
};

function groove(id: string, x: number, y: number, width: number, height: number): CNCOperation {
  return {
    id, pieceId: "14633", type: "CHANNEL", x, y, width, height,
    depth: 10, diameter: null, angle: null, face: "TOP",
    tool: null, metadata: { source: "dxf" },
  };
}
const upper = groove("canal-horizontal", 4, 1544, 1522, 16);
const right = groove("canal-vertical", 1500, 4, 16, 1562);

describe("Peça 14633 — contorno real e operações em uma mesma projeção", () => {
  it("mantém dimensões e contorno L sem substituir pelo retângulo externo", () => {
    const view = createPieceViewerTransform(piece14633)!;
    expect(view.realContour).toBe(true);
    expect(view.width).toBeCloseTo(1000);
    expect(view.height).toBeCloseTo(1570 * 1000 / 1530);
    const vertices = view.contour.map(view.point);
    expect(vertices[0]).toMatchObject({ x: 0, y: expect.closeTo(view.height, 5) });
    expect(vertices[2]!.x).toBeCloseTo(960 * view.scale);
    expect(vertices[2]!.y).toBeCloseTo(1000 * view.scale);
    expect(view.path(view.contour)).toContain(" Z");
    expect(view.contour).toHaveLength(6);
  });

  it("fita superior acompanha apenas o braço superior real do L, não o retângulo fictício", () => {
    const view = createPieceViewerTransform(piece14633)!;
    const top = view.edgeSegments("top");
    expect(top).toHaveLength(1);
    const [a, b] = top[0]!;
    expect(Math.min(a.x, b.x)).toBeCloseTo(960 * view.scale);
    expect(Math.max(a.x, b.x)).toBeCloseTo(1530 * view.scale);
    expect(a.y).toBeCloseTo(0);
    expect(b.y).toBeCloseTo(0);
    expect(view.edgeSegments("right")).toHaveLength(1);
    expect(view.edgeSegments("left")).toHaveLength(1);
  });

  it("canais usam as mesmas coordenadas mm→SVG que o contorno, sem inventar deslocamentos", () => {
    const view = createPieceViewerTransform(piece14633)!;
    const channel = grooveCenterline(upper, view)!;
    expect(channel.from).toEqual(view.point({ x: 4, y: 1552 }));
    expect(channel.to).toEqual(view.point({ x: 1526, y: 1552 }));
    expect(channel.strokeWidth).toBeCloseTo(16 * view.scale);
    const vertical = grooveCenterline(right, view)!;
    expect(vertical.from).toEqual(view.point({ x: 1508, y: 4 }));
    expect(vertical.to).toEqual(view.point({ x: 1508, y: 1566 }));
  });

  it("não aplica bloqueio, recorte ou ocultação do item 4: mantém o canal do DXF visível fora do L", () => {
    const view = createPieceViewerTransform(piece14633)!;
    const channel = grooveCenterline(upper, view)!;
    // A essa altura do L, a área sólida começa em x=960mm. O canal real
    // começa em x=4mm, portanto sua divergência de origem deve permanecer
    // visível para correção posterior do modelo, não ser mascarada.
    expect(channel.from.x).toBeLessThan(view.point({ x: 960, y: 1552 }).x);
    const markup = renderToStaticMarkup(createElement(PieceViewer, {
      piece: { ...piece14633, operations: [upper, right] }, emphasis: true,
    }));
    expect(markup).toContain("Croqui da peça 14633");
    expect(markup).toContain("CHANNEL");
    expect(markup).toContain("clipPath"); // grade recortada ao contorno real
    expect(markup).not.toContain("canal-horizontal"); // IDs internos não dependem da UI
    expect(markup).toContain(`x1="${channel.from.x}"`);
    expect(markup).toContain(`y1="${channel.from.y}"`);
  });

  it("uma peça retangular simples conserva o fallback original", () => {
    const view = createPieceViewerTransform({ ...piece14633, contour: null })!;
    expect(view.realContour).toBe(false);
    expect(view.edgeSegments("top")).toHaveLength(1);
    const [a, b] = view.edgeSegments("top")[0]!;
    expect(Math.min(a.x, b.x)).toBeCloseTo(0);
    expect(Math.max(a.x, b.x)).toBeCloseTo(1000);
  });
  it("DXF da chapa descarta Face B exatamente como a visualização, sem excluir dados de origem", () => {
    const pieces = { ...piece14633, operations: [
      { ...upper, face: "BOTTOM" as const }, { ...right, face: "BOTTOM" as const },
    ] };
    const sheet: NestedSheet = {
      index: 1, width: 1840, height: 2740, thickness: 25, material: pieces.material,
      items: [{ instanceId: "i-14633", pieceId: pieces.id, code: pieces.code,
        x: 15, y: 15, width: 1530, height: 1570, rotation: 0, copyIndex: 0 }],
      usedArea: 0, usableArea: 0, utilization: 0,
    };
    const settings = { ...defaultProject().settings, sheet: {
      ...defaultProject().settings.sheet, width: 1840, height: 2740,
      thickness: 25, material: pieces.material,
    } };
    const full = generateSheetDxf(sheet, [pieces], settings);
    const alone = generatePieceDxf(pieces);
    // As camadas existem na tabela de definição, mas não têm ENTIDADES CNC.
    expect(full).not.toMatch(/\r?\n0\r?\n(?:POLYLINE|ARC)\r?\n8\r?\n04_CANAIS\r?\n/);
    expect(alone).not.toMatch(/\r?\n0\r?\n(?:POLYLINE|ARC)\r?\n8\r?\n04_CANAIS\r?\n/);
    const markup = renderToStaticMarkup(createElement(PieceViewer, { piece: pieces, emphasis: true }));
    expect(markup).toContain("0 rasgos · Face A");
    expect(markup).toContain("2 operações Face B ignoradas");
    expect(markup).not.toContain("CHANNEL 1522");
    expect(pieces.operations).toHaveLength(2);
  });

  it("canais de Face A são emitidos tanto no DXF individual como no DXF da chapa", () => {
    const pieces = { ...piece14633, operations: [upper, right] };
    const sheet: NestedSheet = {
      index: 1, width: 1840, height: 2740, thickness: 25, material: pieces.material,
      items: [{ instanceId: "i-14633", pieceId: pieces.id, code: pieces.code,
        x: 15, y: 15, width: 1530, height: 1570, rotation: 0, copyIndex: 0 }],
      usedArea: 0, usableArea: 0, utilization: 0,
    };
    const settings = { ...defaultProject().settings, sheet: {
      ...defaultProject().settings.sheet, width: 1840, height: 2740,
      thickness: 25, material: pieces.material,
    } };
    for (const dxf of [generatePieceDxf(pieces), generateSheetDxf(sheet, [pieces], settings)]) {
      expect((dxf.match(/\r?\n0\r?\nPOLYLINE\r?\n8\r?\n04_CANAIS\r?\n/g) ?? []).length).toBe(4);
      expect((dxf.match(/\r?\n0\r?\nARC\r?\n8\r?\n04_CANAIS\r?\n/g) ?? []).length).toBe(4);
    }
    const markup = renderToStaticMarkup(createElement(PieceViewer, { piece: pieces, emphasis: true }));
    expect(markup).toContain("2 rasgos · Face A");
    expect(markup).toContain("CHANNEL 1522");
  });

});
