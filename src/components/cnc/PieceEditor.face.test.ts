import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { OperationsPanel } from "./PieceEditor";
import type { Piece } from "@/lib/cnc/types";

const piece: Piece = {
  id: "6622", code: "6622", name: "PEÇA COM FACE INFERIOR",
  width: 200, height: 150, thickness: 18, material: "MDF", quantity: 1,
  grainDirection: "none", rotationLocked: false, face: "TOP",
  edgeBanding: { top: false, bottom: false, left: false, right: false },
  origin: { file: "smart.rhex", line: null, jsonPath: null },
  operations: [{
    id: "furo6622", pieceId: "6622", type: "BLIND_HOLE", x: 50, y: 60,
    width: null, height: null, diameter: 8, depth: 10, angle: null,
    face: "BOTTOM", tool: null, metadata: { source: "rhex" },
  }],
};

describe("revisão explícita da face de usinagem", () => {
  it("exibe orientação real e permite selecionar face Superior/Inferior sem apagar a operação", () => {
    const html = renderToStaticMarkup(createElement(OperationsPanel, {
      piece, onUpdate: () => {}, onAdd: () => {}, onRemove: () => {},
    }));
    expect(html).toContain("Face da operação BLIND_HOLE furo6622");
    expect(html).toContain("Superior (TOP)");
    expect(html).toContain("Inferior (BOTTOM)");
    expect(html).toContain("value=\"BOTTOM\" selected");
    expect(html).toContain("Face inferior: exige programa de usinagem separado");
    expect(piece.operations[0]).toMatchObject({ face: "BOTTOM", x: 50, y: 60, depth: 10 });
  });
});
