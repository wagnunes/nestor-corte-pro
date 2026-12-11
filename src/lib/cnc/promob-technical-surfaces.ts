import { ringFromVertices } from "./panel-shape";
import { promobFrame, type PreviewVector } from "./promob-preview-features";

export type TechnicalSurface = {
  moduleId: string;
  outline: PreviewVector[];
  color: [number, number, number];
  opacity: number;
};

const child = (node: Element, name: string) =>
  Array.from(node.children).find((item) => item.localName === name);
const value = (node: Element, key: string) => Number(node.getAttribute(key) ?? 0);

/** A glazing leaf has its own real faces in the scene, independent of manufacturing panels. */
export function readTechnicalGlazing(node: Element, moduleId: string): TechnicalSurface | undefined {
  if (node.getAttribute("TYPE") !== "GEOMETRY" || !child(node, "GEOMETRY")) return;
  const models = child(node, "MODELS");
  const glazing = Array.from(models?.children ?? []).find((model) => /^ace_vid_\d+(?:mm)?_/i.test(model.getAttribute("IDMODELTYPE") ?? ""));
  if (!glazing) return;
  const insertionNode = child(node, "POSICAOINSERCAO");
  const insertion = insertionNode && promobFrame(insertionNode);
  const regions = Array.from(child(node, "REGIONS")?.children ?? []);
  const face = regions.find((region) => /_FACE_SUPERIOR_/i.test(region.getAttribute("ID") ?? "")) ??
    regions.find((region) => /_FACE_INFERIOR_/i.test(region.getAttribute("ID") ?? ""));
  if (!insertion || !face) return;
  const positionNode = child(face, "POSITION");
  const position = positionNode && promobFrame(positionNode);
  const nodes = Array.from(child(face, "POINTS")?.children ?? []);
  if (!position || nodes.length < 3 || nodes.length > 1024) return;
  const vertices = nodes.map((item) => ({ x: value(item, "X"), y: value(item, "Y"), bulge: value(item, "BULGE") }));
  if (vertices.some(({ x, y, bulge }) => ![x, y, bulge].every(Number.isFinite))) return;
  const ring = ringFromVertices(vertices).ring;
  if (ring.length < 3 || ring.length > 4096) return;
  const outline = ring.map(([x, y]) => insertion.world(...position.world(x, y, 0)));
  if (outline.some((point) => point.some((coordinate) => !Number.isFinite(coordinate) || Math.abs(coordinate) > 1e8))) return;
  const finish = glazing.getAttribute("IDMODELTYPE") ?? "";
  const color: TechnicalSurface["color"] = /_bro(?:_|$)/i.test(finish) ? [128, 103, 77] : [172, 189, 190];
  return { moduleId, outline, color, opacity: /_ref_/i.test(finish) ? 0.59 : 0.29 };
}
