import { ringFromVertices } from "./panel-shape";

export type PreviewVector = [number, number, number];
export type PreviewFeatureKind = "hole" | "machining" | "hinge" | "slide";
export type PromobPreviewFeature = {
  id: string;
  kind: PreviewFeatureKind;
  moduleId: string;
  label: string;
  position: PreviewVector;
  span: number;
  lines: [PreviewVector, PreviewVector][];
  code?: string;
  depth?: number;
};

export const PROMOB_PREVIEW_LAYERS = [
  { key: "hole", label: "Furos", color: [0.02, 0.55, 0.85] },
  { key: "machining", label: "Usinagens", color: [0.95, 0.38, 0.08] },
  { key: "hinge", label: "Dobradiças", color: [0.85, 0.57, 0.04] },
  { key: "slide", label: "Corrediças", color: [0.66, 0.3, 0.87] },
] as const;

const child = (node: Element | null | undefined, name: string) =>
  node ? Array.from(node.children).find((element) => element.localName === name) : undefined;
const attribute = (node: Element | null | undefined, name: string) => node?.getAttribute(name) ?? "";
const datum = (node: Element | null | undefined, key: string) => Array.from(child(node, "ATTRIBUTES")?.children ?? [])
  .find((element) => element.localName === "ATTRIBUTE" && element.getAttribute("ID") === key)?.getAttribute("VALUE") ?? "";
const description = (node: Element | null | undefined) => datum(node, "DESCRIPTION").split(/\s+-\s+@|\s+\$/)[0]?.trim() ?? "";
const number = (node: Element | null | undefined, key: string) => Number(attribute(node, key));
const xyz = (node: Element | null | undefined): PreviewVector => [number(node, "X"), number(node, "Y"), number(node, "Z")];

export function promobFrame(position: Element | null | undefined) {
  const normal = child(position, "NORMAL");
  const n0 = normal ? [number(normal, "A"), number(normal, "B"), number(normal, "C")] : [0, 0, 1];
  const size = Math.hypot(...n0);
  if (!Number.isFinite(size) || size < 1e-9) return null;
  const n = n0.map((v) => v / size) as PreviewVector;
  const [nx, ny, nz] = n;
  const rho = Math.hypot(nx, ny);
  const u: PreviewVector = rho > 1e-7 ? [nz * nx / rho, nz * ny / rho, -rho] : [nz, 0, 0];
  const v: PreviewVector = [ny * u[2] - nz * u[1], nz * u[0] - nx * u[2], nx * u[1] - ny * u[0]];
  const angle = Number(child(position, "ROTATION")?.textContent ?? 0) * Math.PI / 180;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const a = u.map((value, i) => value * cos + v[i]! * sin) as PreviewVector;
  const b = u.map((value, i) => -value * sin + v[i]! * cos) as PreviewVector;
  const origin = xyz(child(position, "PONTOBASE"));
  if (![...origin, ...a, ...b].every(Number.isFinite)) return null;
  const world = (x: number, y: number, z: number): PreviewVector =>
    origin.map((o, i) => o + a[i]! * x + b[i]! * y + n[i]! * z) as PreviewVector;
  return { origin, a, b, n, world };
}

function operationPath(node: Element, frame: NonNullable<ReturnType<typeof promobFrame>>): PreviewVector[] {
  const regions = Array.from(child(node, "REGIONS")?.children ?? []);
  // A região inferior demarca o ponto de inserção dos registros OPE_CNC.
  const region = regions.find((element) => /_FACE_INFERIOR_/i.test(attribute(element, "ID"))) ??
    regions.find((element) => /_FACE_SUPERIOR_/i.test(attribute(element, "ID")));
  if (!region) return [];
  const regionFrame = promobFrame(child(region, "POSITION"));
  if (!regionFrame) return [];
  const points = Array.from(child(region, "POINTS")?.children ?? []);
  if (points.length < 3 || points.length > 1024) return [];
  const input = points.map((point) => ({
    x: number(point, "X"), y: number(point, "Y"), bulge: number(point, "BULGE"),
  }));
  if (input.some((point) => ![point.x, point.y, point.bulge].every(Number.isFinite))) return [];
  return ringFromVertices(input).ring.map(([x, y]) => frame.world(...regionFrame.world(x, y, 0)));
}

const boxEdges = [[0, 1], [1, 3], [3, 2], [2, 0], [4, 5], [5, 7], [7, 6], [6, 4],
  [0, 4], [1, 5], [2, 6], [3, 7]] as const;
const drillingCodes = new Set(["1003", "1004", "1005", "1006", "1010", "1012", "1015", "1025", "1028", "1059", "1060"]);

export function readPromobPreviewFeature(node: Element, parent: Element | undefined, moduleId: string, id: string): PromobPreviewFeature | null {
  const name = attribute(node, "ID");
  const label = description(node);
  // Seleciona os dispositivos do catálogo sem repetir suas subestruturas e
  // sem confundir o desenho de uma furação de dobradiça com a ferragem.
  const isHinge = /^aca_ope_dob_/i.test(name) ||
    (/^dobradi[çc]a\b/i.test(label) && !/^dobradi[çc]a\b/i.test(description(parent)));
  const isSlide = /^tri_(?:ext|int)_cor(?:_|$)/i.test(name) ||
    /^trilho (?:externo|interno).*corredi[çc]a/i.test(label);
  const code = name.toUpperCase() === "OPE_CNC" ? datum(node, "CNC").trim() : "";
  if (!isHinge && !isSlide && !code) return null;
  const insertion = child(node, "POSICAOINSERCAO");
  const frame = insertion && promobFrame(insertion);
  if (!frame) return null;

  let kind: PreviewFeatureKind, title: string, points: PreviewVector[], edges: readonly (readonly [number, number])[];
  if (code) {
    const parentLabel = description(parent);
    kind = drillingCodes.has(code) || /fura(?:ção|cao)|cavilha/i.test(parentLabel) ? "hole" : "machining";
    title = parentLabel || (code === "2000" ? "Canal" : kind === "hole" ? "Furação" : "Usinagem");
    points = operationPath(node, frame);
    if (points.length < 3) return null;
    edges = points.map((_, i) => [i, (i + 1) % points.length]);
  } else {
    kind = isHinge ? "hinge" : "slide";
    title = label || (isHinge ? "Dobradiça" : "Trilho de corrediça");
    const limits = child(node, "LIMITS"), min = child(limits, "MIN"), max = child(limits, "MAX");
    if (!min || !max) return null;
    const lo = xyz(min), hi = xyz(max);
    if (hi.some((value, i) => !Number.isFinite(value) || !Number.isFinite(lo[i]) || value < lo[i]!)) return null;
    points = [];
    for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]]) points.push(frame.world(x, y, z));
    edges = boxEdges;
  }

  const mins: PreviewVector = [Infinity, Infinity, Infinity], maxs: PreviewVector = [-Infinity, -Infinity, -Infinity];
  for (const point of points) for (const axis of [0, 1, 2] as const) {
    const value = point[axis];
    if (!Number.isFinite(value) || Math.abs(value) > 1e8) return null;
    mins[axis] = Math.min(mins[axis], value);
    maxs[axis] = Math.max(maxs[axis], value);
  }
  const span = Math.hypot(...maxs.map((max, i) => max - mins[i]!));
  if (span < 0.1) return null;
  const depth = number(child(parent, "HOLE"), "DEPTH");
  return {
    id, kind, moduleId, label: title,
    position: mins.map((min, i) => (min + maxs[i]!) / 2) as PreviewVector,
    span, lines: edges.map(([a, b]) => [points[a]!, points[b]!]),
    ...(code ? { code } : {}),
    ...(code && Number.isFinite(depth) && depth > 0 ? { depth } : {}),
  };
}
