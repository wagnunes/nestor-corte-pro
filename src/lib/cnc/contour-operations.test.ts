import { describe, expect, it } from "vitest";
import fixture from "./__fixtures__/smart-gourmet.rhex.json";
import { parseRhex } from "./rhex";
import { isSourceContourOperation, visiblePieceOperations } from "./contour-operations";
import type { CNCOperation } from "./types";

const operation = (type: CNCOperation["type"], metadata: CNCOperation["metadata"] = {}): CNCOperation => ({
  id: "op", pieceId: "p", type,
  x: 0, y: 0, width: 100, height: 100, diameter: null,
  depth: 18, angle: 0, face: "TOP", tool: null, metadata,
});

describe("linhas auxiliares de contorno no nesting 2D", () => {
  it("oculta apenas o OUTER_CUT marcado como fonte do perfil", () => {
    const source = operation("OUTER_CUT", { contour: true, points: "0,0 100,0 100,100 0,100" });
    const independent = operation("OUTER_CUT");
    const realCutout = operation("INNER_CUT", { contour: true });
    const pocket = operation("POCKET");
    const drilling = operation("HOLE");

    expect(isSourceContourOperation(source)).toBe(true);
    expect(visiblePieceOperations([source, independent, realCutout, pocket, drilling]))
      .toEqual([independent, realCutout, pocket, drilling]);
  });

  it("não mascara operação por valor truthy ou rótulo parecido", () => {
    expect(isSourceContourOperation(operation("OUTER_CUT", { contour: "true" }))).toBe(false);
    expect(isSourceContourOperation(operation("CUT", { contour: true }))).toBe(false);
  });

  it("remove duplicação do contorno real importado de um arquivo SMART", () => {
    const imported = parseRhex(fixture, "smart.rhex");
    const modeled = imported.pieces.find((p) => p.name.includes("PNL_MODELADO"));
    expect(modeled).toBeDefined();
    expect(modeled?.contour?.length).toBeGreaterThan(4);
    const sources = modeled!.operations.filter(isSourceContourOperation);
    expect(sources.length).toBeGreaterThan(0);
    const visible = visiblePieceOperations(modeled!.operations);
    expect(visible.every((op) => !isSourceContourOperation(op))).toBe(true);
    expect(visible.length).toBe(modeled!.operations.length - sources.length);
  });
});
