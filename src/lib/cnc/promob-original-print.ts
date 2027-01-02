import type { PrintDimension, PrintPoint, PrintView } from "./promob-print";
import type { PreviewVector } from "./promob-preview-features";
import type { AssemblyRun } from "./technical-assembly";
import { technicalPartFaces } from "./promob-print-geometry";

export type OriginalDimension = {
  id: string; viewportId: string; axis: "X" | "Y" | "Z";
  start3d: PreviewVector; end3d: PreviewVector; drawing: PrintDimension;
  measured: number; declared: number | null;
};
export type OriginalPrint = {
  path: string; name: string; dimensions: OriginalDimension[];
  views: { id: string; view: PrintView; denominator: number }[];
  warnings: string[]; image?: string;
};

/** Decimal commas and scientific notation are used inside the original .print. */
export function originalPrintNumber(text: string | null): number | null {
  if (text === null || !text.trim()) return null;
  const normalized = text.trim().replace(",", ".");
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(normalized)) return null;
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

/** Remove only characters XML 1.0 prohibits, never all numeric references. */
export function sanitizeOriginalPrintXml(xml: string): string {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error("Declarações externas não são suportadas na prancha Promob.");
  const allowed = (n: number) => n === 9 || n === 10 || n === 13 ||
    (n >= 32 && n <= 0xd7ff) || (n >= 0xe000 && n <= 0xfffd) || (n >= 0x10000 && n <= 0x10ffff);
  return xml.replace(/&#(x[\da-f]+|\d+);/gi, (entity: string, code: string) =>
    allowed(code[0]?.toLowerCase() === "x" ? parseInt(code.slice(1), 16) : Number(code)) ? entity : "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
}

export function originalAxisMeasure(axis: OriginalDimension["axis"], start: PreviewVector, end: PreviewVector): number {
  return Math.abs(end[axis === "X" ? 0 : axis === "Y" ? 1 : 2] - start[axis === "X" ? 0 : axis === "Y" ? 1 : 2]);
}

const child = (node: Element, name: string) => Array.from(node.children).find((item) => item.tagName === name);
const text = (node: Element, name: string) => child(node, name)?.textContent?.trim() ?? "";
const number = (node: Element, name: string) => originalPrintNumber(text(node, name));
function point(node: Element | undefined, keys: readonly string[], missingZero = false): number[] | null {
  if (!node) return null;
  const values = keys.map((key) => node.hasAttribute(key) ? originalPrintNumber(node.getAttribute(key)) : missingZero ? 0 : null);
  return values.some((v) => v === null) ? null : values as number[];
}

export function parseOriginalPrint(xml: string, path: string): OriginalPrint {
  const clean = sanitizeOriginalPrintXml(xml);
  const document = new DOMParser().parseFromString(clean, "application/xml");
  if (document.querySelector("parsererror") || document.documentElement.tagName !== "PRINT") {
    throw new Error("A prancha .print não contém XML válido.");
  }
  const result: OriginalPrint = { path, name: document.documentElement.getAttribute("NAME") || path,
    dimensions: [], views: [], warnings: [] };
  if (clean !== xml) result.warnings.push("Caracteres de controle inválidos foram removidos do XML, sem modificar as cotas.");
  for (const viewport of Array.from(document.getElementsByTagName("VIEWPORT"))) {
    const camera = child(viewport, "VIEWPOINT"), box = child(viewport, "CAIXADELIMITES"), scale = child(viewport, "ESCALA");
    if (!camera || !scale) continue;
    const target = point(child(camera, "PTTARGET"), ["X", "Y", "Z"], true) as PreviewVector | null;
    const eye = point(child(camera, "PTOBSERVER"), ["X", "Y", "Z"], true) as PreviewVector | null;
    const up = point(child(camera, "PTUP"), ["X", "Y", "Z"], true) as PreviewVector | null;
    const bounds = point(box, ["X", "Y", "LARGURA", "ALTURA"]);
    const dividend = originalPrintNumber(scale.getAttribute("DIVIDENDO"));
    const divisor = originalPrintNumber(scale.getAttribute("DIVISOR"));
    if (camera.getAttribute("PERSPECTIVA") !== "N" || !target || !eye || !up || !bounds ||
      !dividend || !divisor || dividend <= 0 || divisor <= 0 || bounds[2]! <= 0 || bounds[3]! <= 0 ||
      Math.hypot(...up) === 0 || Math.hypot(...eye.map((v, i) => v - target[i]!)) === 0) {
      result.warnings.push("Vista sem câmera ortogonal/escala válida: mantida somente como referência original.");
      continue;
    }
    result.views.push({ id: viewport.getAttribute("ID") ?? "", denominator: divisor / dividend, view: {
      box: { x: bounds[0]!, y: bounds[1]!, width: bounds[2]!, height: bounds[3]! },
      camera: { target, eye, up, centerX: 0, centerY: 0, scale: dividend / divisor },
    } });
  }
  for (const cota of Array.from(document.getElementsByTagName("COTA"))) {
    const id = cota.getAttribute("ID") ?? "";
    const kind = text(cota, "TIPOCOTA");
    const axis = /^Linear([XYZ])$/.exec(kind)?.[1] as OriginalDimension["axis"] | undefined;
    const p1 = child(cota, "PONTO1"), p2 = child(cota, "PONTO2");
    const start = point(p1 && child(p1, "PONTO2D"), ["X", "Y"]) as PrintPoint | null;
    const end = point(p2 && child(p2, "PONTO2D"), ["X", "Y"]) as PrintPoint | null;
    const start3d = point(p1 && child(p1, "PONTO3D"), ["X", "Y", "Z"]) as PreviewVector | null;
    const end3d = point(p2 && child(p2, "PONTO3D"), ["X", "Y", "Z"]) as PreviewVector | null;
    const angle = number(cota, "ANGULO"), offset = number(cota, "DESLOCAMENTO"), tick = number(cota, "TAMANHODASETA");
    const label = text(cota, "TEXTO");
    if (!axis || !start || !end || !start3d || !end3d || angle === null || offset === null || tick === null || !label) {
      result.warnings.push(`Cota ${id || "sem identificação"} omitida: dados incompletos ou tipo não suportado.`);
      continue;
    }
    const declared = originalPrintNumber(label);
    const measured = originalAxisMeasure(axis, start3d, end3d);
    if (declared !== null && Math.abs(declared - measured) > 0.5) {
      result.warnings.push(`Cota ${label} mm difere da distância no eixo ${axis} (${measured} mm). Texto original preservado.`);
    }
    result.dimensions.push({ id, viewportId: text(cota, "IDVIEWPORT"), axis, start3d, end3d, measured, declared,
      drawing: { start, end, label, angle, textAngle: number(cota, "ANGULOLINHATEXTO"), offset,
        tick, extensions: text(cota, "EXIBIRLINHAS") === "S", description: "Cota original do Promob" } });
  }
  return result;
}

/** Reuse only axis-aligned, fully contained dimensions. Never flatten a depth dimension into a front view. */
export function originalDimensionsForElevation(run: AssemblyRun, originals: readonly OriginalDimension[],
  project: (point: PreviewVector) => readonly number[], strict = false):
  (PrintDimension & { source: OriginalDimension; partIds: [string, string] })[] {
  const [fx, fy] = run.facing, b = run.bounds;
  const inside = ([x, y, z]: PreviewVector) => {
    const u = -fy * x + fx * y, v = fx * x + fy * y;
    return u >= b.left - 0.5 && u <= b.right + 0.5 && v >= b.back - 0.5 && v <= b.front + 0.5 &&
      z >= (run.floor ?? b.bottom) - 0.5 && z <= b.top + 0.5;
  };
  // A bounding box can contain unrelated furniture. Each witness must touch a real imported face.
  const onFurniture = (point: PreviewVector) => run.parts.find((part) =>
    !part.shapeIssue && !part.technicalMeasurementIssue && technicalPartFaces(part).some((face) =>
      pointOnTechnicalFace(point, face.outer, face.holes ?? [])));
  return originals.flatMap((original) => {
    if (!inside(original.start3d) || !inside(original.end3d) || original.declared === null ||
      Math.abs(original.declared - original.measured) > (strict ? 1e-7 : 0.5)) return [];
    const aPart = onFurniture(original.start3d), bPart = onFurniture(original.end3d);
    if (!aPart || !bPart) return [];
    if (original.axis === "X" && Math.abs(fx) > 1e-6 || original.axis === "Y" && Math.abs(fy) > 1e-6) return [];
    const aligned: PreviewVector = [...original.start3d];
    const index = original.axis === "X" ? 0 : original.axis === "Y" ? 1 : 2;
    aligned[index] = original.end3d[index];
    const a = project(original.start3d), c = project(aligned);
    const start: PrintPoint = [a[0]!, a[1]!], end: PrintPoint = [c[0]!, c[1]!];
    if (!strict && Math.hypot(end[0] - start[0], end[1] - start[1]) < 4) return [];
    return [{ start, end, source: original, partIds: [aPart.id, bPart.id], label: original.drawing.label, description: `Cota original do Promob · eixo ${original.axis}`,
      angle: original.axis === "Z" ? 0 : -90, textAngle: original.axis === "Z" ? -90 : 0,
      offset: original.axis === "Z" ? 23 : 19, tick: 1.15, extensions: true }];
  });
}

/** Planar face containment in physical millimetres, including concavity and hole boundaries. */
export function pointOnTechnicalFace(point: PreviewVector, outer: readonly PreviewVector[], holes: readonly PreviewVector[][] = []): boolean {
  const origin = outer[0];
  if (!origin || outer.length < 3) return false;
  if ([0, 1, 2].some((axis) => point[axis]! < Math.min(...outer.map((p) => p[axis]!)) - 0.5 ||
    point[axis]! > Math.max(...outer.map((p) => p[axis]!)) + 0.5)) return false;
  let normal: PreviewVector | undefined;
  for (let i = 1; i + 1 < outer.length; i++) {
    const a = outer[i]!.map((v, axis) => v - origin[axis]!);
    const b = outer[i + 1]!.map((v, axis) => v - origin[axis]!);
    const n: PreviewVector = [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
    const length = Math.hypot(...n);
    if (length > 1e-9) { normal = n.map((v) => v / length) as PreviewVector; break; }
  }
  if (!normal || Math.abs(normal.reduce((sum, v, axis) => sum + v * (point[axis]! - origin[axis]!), 0)) > 0.5) return false;
  const drop = normal.map(Math.abs).indexOf(Math.max(...normal.map(Math.abs)));
  const axes = [0, 1, 2].filter((axis) => axis !== drop);
  const [x, y] = [point[axes[0]!]!, point[axes[1]!]!];
  function containment(ring: readonly PreviewVector[]) {
    let inside = false;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
      const ax = a[axes[0]!]!, ay = a[axes[1]!]!, bx = b[axes[0]!]!, by = b[axes[1]!]!;
      const dx = bx - ax, dy = by - ay, length2 = dx * dx + dy * dy;
      const t = length2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length2)) : 0;
      if (Math.hypot(x - ax - dx * t, y - ay - dy * t) <= 0.5) return "edge";
      if ((ay > y) !== (by > y) && x < ax + (bx - ax) * (y - ay) / (by - ay)) inside = !inside;
    }
    return inside ? "inside" : "outside";
  }
  return containment(outer) !== "outside" && !holes.some((hole) => containment(hole) === "inside");
}