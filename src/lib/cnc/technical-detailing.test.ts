import { describe, expect, it } from "vitest";
import type { Promob3DPart } from "./promob-3d";
import type { PromobPreviewFeature } from "./promob-preview-features";
import {
  buildTechnicalBook, formatTechnicalPosition, projectTechnicalPoint, technicalEdges,
} from "./technical-detailing";

function panel(id: string, moduleId: string, z = 0): Promob3DPart {
  const vertices: Promob3DPart["vertices"] = [];
  for (const x of [-100, 400]) for (const y of [50, 250]) for (const h of [z, z + 18]) vertices.push([x, y, h]);
  return {
    id, moduleId, name: "Painel", description: "", material: "MDF", materialName: "MDF",
    edgeMaterial: "MDF", module: `Módulo ${moduleId}`, kind: "painel", size: [500, 200, 18], vertices,
    dimensions: { WIDTH: "501", HEIGHT: "201", DEPTH: "18" }, color: [0, 0, 0], edgeColor: [0, 0, 0],
  };
}

describe("detalhamento técnico", () => {
  it("preserva os códigos originais por ocorrência, pagina peças e associa somente registros com painel de origem", () => {
    const wall = { ...panel("parede", ""), kind: "parede" };
    const parts = [wall, ...Array.from({ length: 11 }, (_, i) => panel("mesmo-código", "A", i * 100)), panel("B", "")];
    const feature: PromobPreviewFeature = {
      id: "1", moduleId: "A", kind: "hole", label: "Furação", span: 5, position: [0, 50, 1009], lines: [],
    };
    const book = buildTechnicalBook({ parts, materialNames: {}, unknownMaterials: [], entityCount: parts.length, name: "" },
      "Projeto.promob", [{ feature, panelIndex: 11 }, { feature: { ...feature, id: "2" } }]);

    expect(book.name).toBe("Projeto");
    expect(book.panels).toHaveLength(12);
    expect(book.modules.map((module) => module.label)).toEqual(["Módulo A", "Peças sem módulo"]);
    expect(book.modules.map((module) => module.code)).toEqual(["M01", "M02"]);
    expect(book.pages.map((page) => page.kind)).toEqual(["overview", "views", "panels", "panels", "features", "views", "panels"]);
    const module = book.modules[0]!;
    expect(module.panels[10]).toMatchObject({ reference: "mesmo-código", dimensions: [500, 200, 18] });
    expect(formatTechnicalPosition(module.panels[10]!.min, module.origin)).toBe("0 / 0 / 1.000");
    expect(module.features[0]).toMatchObject({ reference: "F1", panelReference: "mesmo-código" });
    expect(module.features[1]).not.toHaveProperty("panelReference");
  });

  it("mantém as dimensões nas projeções ortogonais e o contorno real com recortes", () => {
    const part = panel("1", "A");
    expect(projectTechnicalPoint([-100, 50, 18], "front")).toEqual([-100, 18]);
    expect(projectTechnicalPoint([-100, 50, 18], "side")).toEqual([50, 18]);
    expect(projectTechnicalPoint([-100, 50, 18], "plan")).toEqual([-100, 50]);
    expect([...technicalEdges(part)]).toHaveLength(12);
    const outline: [number, number][] = [[-100, 50], [400, 50], [400, 150], [50, 150], [50, 250], [-100, 250]];
    const hole: [number, number][] = [[0, 60], [20, 65], [0, 70]];
    const ring = (points: [number, number][]) => ({
      outline: points,
      bottom: points.map(([x, y]) => [x, y, 0] as [number, number, number]),
      top: points.map(([x, y]) => [x, y, 18] as [number, number, number]),
    });
    part.shape = { ...ring(outline), holes: [ring(hole)] };
    const edges = [...technicalEdges(part)];
    expect(edges).toHaveLength(3 * (outline.length + hole.length));
    expect(edges).toContainEqual([[400, 150, 0], [50, 150, 0]]);
    expect(edges).toContainEqual([[0, 60, 18], [20, 65, 18]]);
  });
});
