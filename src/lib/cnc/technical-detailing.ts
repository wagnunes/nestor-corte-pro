import { physicalVertices } from "./technical-assembly";
import type { Promob3DPart, Promob3DScene } from "./promob-3d";
import type { PreviewVector, PromobPreviewFeature } from "./promob-preview-features";

export type TechnicalPanel = {
  part: Promob3DPart;
  reference: string;
  dimensions: [number, number, number];
  min: PreviewVector;
};

export type TechnicalFeature = {
  feature: PromobPreviewFeature;
  reference: string;
  panelReference?: string;
};

type ImportedFeature = { feature: PromobPreviewFeature; panelIndex?: number | undefined };

export type TechnicalModule = {
  id: string;
  label: string;
  code: string;
  panels: TechnicalPanel[];
  features: TechnicalFeature[];
  origin: PreviewVector;
};

export type TechnicalPage =
  | { kind: "overview"; module?: never }
  | { kind: "views"; module: TechnicalModule }
  | { kind: "panels"; module: TechnicalModule; rows: TechnicalPanel[] }
  | { kind: "features"; module: TechnicalModule; rows: TechnicalFeature[] };

export type TechnicalBook = {
  name: string;
  fileName: string;
  modules: TechnicalModule[];
  panels: TechnicalPanel[];
  pages: TechnicalPage[];
};

const millimeterFormatters = [
  new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 4, useGrouping: false }),
  new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 4 }),
] as const;

/** Round for display only. Geometry and calculations keep their original precision. */
export function formatMillimeters(value: number, grouping = true) {
  if (!Number.isFinite(value)) return "—";
  return millimeterFormatters[grouping ? 1 : 0].format(Math.abs(value) < 0.00005 ? 0 : value);
}

export function formatTechnicalPosition(position: PreviewVector, origin: PreviewVector) {
  return position.map((value, axis) => formatMillimeters(value - origin[axis]!)).join(" / ");
}

export function buildTechnicalBook(
  scene: Promob3DScene,
  fileName: string,
  importedFeatures: readonly ImportedFeature[],
): TechnicalBook {
  const name = scene.name.trim() || fileName.replace(/\.promob$/i, "");
  const modules = new Map<string, TechnicalModule>();
  const panels: TechnicalPanel[] = [];
  const panelsByIndex = new Map<number, TechnicalPanel>();

  scene.parts.forEach((part, index) => {
    if (part.kind !== "painel") return;
    let module = modules.get(part.moduleId);
    if (!module) {
      module = {
        id: part.moduleId,
        code: `M${String(modules.size + 1).padStart(2, "0")}`,
        label: part.moduleId ? part.module : "Peças sem módulo",
        panels: [], features: [], origin: [Infinity, Infinity, Infinity],
      };
      modules.set(part.moduleId, module);
    }
    const [thickness, width, length] = [...part.size].sort((a, b) => a - b);
    const panel: TechnicalPanel = {
      part, dimensions: [length!, width!, thickness!],
      reference: part.id,
      min: [Infinity, Infinity, Infinity],
    };
    for (const vertex of physicalVertices(part)) {
      for (const axis of [0, 1, 2] as const) panel.min[axis] = Math.min(panel.min[axis], vertex[axis]);
    }
    for (const axis of [0, 1, 2] as const) module.origin[axis] = Math.min(module.origin[axis], panel.min[axis]);
    module.panels.push(panel);
    panels.push(panel);
    panelsByIndex.set(index, panel);
  });

  for (const { feature, panelIndex } of importedFeatures) {
    const panel = panelIndex === undefined ? undefined : panelsByIndex.get(panelIndex);
    const module = modules.get(panel?.part.moduleId ?? feature.moduleId);
    if (!module) continue;
    module.features.push({
      feature, reference: `F${module.features.length + 1}`, ...(panel && { panelReference: panel.reference }),
    });
  }

  const pages: TechnicalPage[] = [{ kind: "overview" }];
  for (const module of modules.values()) {
    pages.push({ kind: "views", module });
    for (let i = 0; i < module.panels.length; i += 10) {
      pages.push({ kind: "panels", module, rows: module.panels.slice(i, i + 10) });
    }
    for (let i = 0; i < module.features.length; i += 10) {
      pages.push({ kind: "features", module, rows: module.features.slice(i, i + 10) });
    }
  }
  return { name, fileName, modules: [...modules.values()], panels, pages };
}

export const TECHNICAL_VIEWS = {
  front: { label: "Elevação X/Z", axes: ["X", "Z"] },
  side: { label: "Elevação Y/Z", axes: ["Y", "Z"] },
  plan: { label: "Planta X/Y", axes: ["X", "Y"] },
  iso: { label: "Perspectiva isométrica", axes: null },
} as const;

export type TechnicalView = keyof typeof TECHNICAL_VIEWS;
type Point = [number, number];

export function projectTechnicalPoint([x, y, z]: PreviewVector, view: TechnicalView): Point {
  switch (view) {
    case "front": return [x, z];
    case "side": return [y, z];
    case "plan": return [x, y];
    case "iso": return [(x + y) * Math.sqrt(3) / 2, z - (x - y) / 2];
  }
}

// Vertex order from the Promob reader is xi * 4 + yi * 2 + zi.
const BOX_EDGES = [
  [0, 1], [0, 2], [0, 4], [1, 3], [1, 5], [2, 3],
  [2, 6], [3, 7], [4, 5], [4, 6], [5, 7], [6, 7],
] as const;

export function* technicalEdges(part: Promob3DPart): Generator<[PreviewVector, PreviewVector]> {
  if (part.technicalFaces) {
    for (const { outer } of part.technicalFaces) for (const [index, point] of outer.entries()) {
      yield [point, outer[(index + 1) % outer.length]!];
    }
    return;
  }
  if (!part.shape) {
    for (const [a, b] of BOX_EDGES) yield [part.vertices[a]!, part.vertices[b]!];
    return;
  }
  for (const { bottom, top } of [part.shape, ...part.shape.holes ?? []]) {
    for (let i = 0; i < bottom.length; i++) {
      const next = (i + 1) % bottom.length;
      yield [bottom[i]!, bottom[next]!];
      yield [top[i]!, top[next]!];
      yield [bottom[i]!, top[i]!];
    }
  }
}
