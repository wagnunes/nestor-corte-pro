import { ringFromVertices } from "./panel-shape";
import { promobFrame, type PreviewVector } from "./promob-preview-features";

export type PromobTechnicalFace = {
  outer: PreviewVector[];
  material?: string;
  appearance?: { color: [number, number, number]; textureKey?: string | undefined };
};

const child = (node: Element, name: string) =>
  Array.from(node.children).find((element) => element.localName === name);
const limit = 1e8;

/** Reads closed shells from the saved region planes, in panel-local millimeters. */
export function readPromobTechnicalFaces(node: Element): PromobTechnicalFace[] | undefined {
  const regions = Array.from(child(node, "REGIONS")?.children ?? []).filter((region) =>
    /_(?:FACE_SUPERIOR|FACE_INFERIOR|FACE_PERFIL|LAM|BORDA)_/i.test(region.getAttribute("ID") ?? ""));
  if (regions.length < 4 || regions.length > 256) return;
  const faces: PromobTechnicalFace[] = [];
  for (const region of regions) {
    const position = child(region, "POSITION");
    const frame = position && promobFrame(position);
    const points = Array.from(child(region, "POINTS")?.children ?? []);
    if (!frame || points.length < 3 || points.length > 512) return;
    const vertices = points.map((point) => ({
      x: Number(point.getAttribute("X") ?? 0), y: Number(point.getAttribute("Y") ?? 0),
      bulge: Number(point.getAttribute("BULGE") ?? 0),
    }));
    if (vertices.some(({ x, y, bulge }) => ![x, y, bulge].every((value) => Math.abs(value) <= limit))) return;
    const { ring } = ringFromVertices(vertices);
    if (ring.length < 3 || ring.length > 4096) return;
    const outer = ring.map(([x, y]) => frame.world(x, y, 0));
    if (outer.some((point) => point.some((value) => !Number.isFinite(value) || Math.abs(value) > limit))) return;
    const material = child(region, "MATERIAL")?.getAttribute("ID")?.trim();
    faces.push({ outer, ...(material && { material }) });
  }
  return isClosedShell(faces) ? faces : undefined;
}

/** Regions may repeat the same cap or omit curved side segments. Use them only when every edge is paired. */
function isClosedShell(faces: PromobTechnicalFace[]) {
  const edges = new Map<string, number>();
  for (const { outer } of faces) {
    // Promob rounds the same shared corner independently in adjoining regions.
    const keys = outer.map((point) => point.map((value) => Math.round(value * 100)).join(","));
    if (new Set(keys).size !== keys.length) return false;
    for (const [i, a] of keys.entries()) {
      const b = keys[(i + 1) % keys.length]!;
      const edge = a < b ? a + "/" + b : b + "/" + a;
      edges.set(edge, (edges.get(edge) ?? 0) + 1);
    }
  }
  return [...edges.values()].every((count) => count === 2);
}
