import { formatMillimeters } from "./technical-detailing";
import { originalDimensionsForElevation } from "./promob-original-print";
import { printFloorContext } from "./technical-room-context";
import { projectedArea, visiblePrintRegions, type PrintPolygon } from "./promob-print-visibility";
import type { PromobTechnicalFace } from "./promob-technical-faces";
import type { TechnicalSurface } from "./promob-technical-surfaces";
import type { Promob3DPart, SceneTexture } from "./promob-3d";
import type { PreviewVector as Vector } from "./promob-preview-features";
import type { PrintDimension, PrintPoint, PrintView } from "./promob-print";
import { assemblyBounds, assemblyPoint, groupCabinetTiers, hasUnverifiedTechnicalGeometry, physicalVertices, type AssemblyBounds, type AssemblyRun } from "./technical-assembly";

const BOX_FACES = [
  [0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3],
] as const;
const subtract = (a: Vector, b: Vector): Vector => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vector, b: Vector) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = ([x, y, z]: Vector, [a, b, c]: Vector): Vector => [y * c - z * b, z * a - x * c, x * b - y * a];
const unit = (v: Vector): Vector => {
  const n = Math.hypot(...v);
  return n > 0 ? [v[0] / n, v[1] / n, v[2] / n] : [0, 0, 0];
};

export function printProjector({ camera, box }: PrintView) {
  const forward = unit(subtract(camera.target, camera.eye));
  const right = unit(cross(forward, camera.up));
  const up = cross(right, forward);
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  return (point: Vector): [number, number, number] => {
    const depth = dot(subtract(point, camera.eye), forward);
    const relative = subtract(point, camera.target);
    return [
      cx + (dot(relative, right) - camera.centerX) * camera.scale,
      cy - (dot(relative, up) - camera.centerY) * camera.scale,
      depth,
    ];
  };
}

type Ring = Vector[];
type Face = PromobTechnicalFace & { holes?: Ring[] };

function prismFaces(bottom: Ring, top: Ring, holes: { bottom: Ring; top: Ring }[] = []): Face[] {
  const sides: Face[] = [];
  for (const ring of [{ bottom, top }, ...holes]) {
    for (let i = 0; i < ring.bottom.length; i++) {
      const next = (i + 1) % ring.bottom.length;
      sides.push({ outer: [ring.bottom[i]!, ring.bottom[next]!, ring.top[next]!, ring.top[i]!] });
    }
  }
  return [
    ...sides, { outer: bottom, holes: holes.map((ring) => ring.bottom) },
    { outer: top, holes: holes.map((ring) => ring.top) },
  ];
}

export function technicalPartFaces(part: Promob3DPart): Face[] {
  if (part.technicalFaces) return part.technicalFaces;
  if (part.prism) {
    const { outline, z0, z1 } = part.prism;
    return prismFaces(outline.map(([x, y]) => [x, y, z0]), outline.map(([x, y]) => [x, y, z1]));
  }
  if (part.shape) return prismFaces(part.shape.bottom, part.shape.top, part.shape.holes);
  return BOX_FACES.map((indices) => ({ outer: indices.map((index) => part.vertices[index]!) }));
}

const path = (ring: readonly (PrintPoint | Vector)[]) => ring.map(([x, y], index) =>
  `${index === 0 ? "M" : "L"}${x.toFixed(3)} ${y.toFixed(3)}`).join("") + "Z";
const light = unit([0.3, -0.5, 1]);

type PrintFaceTexture = { key: string; transform: string };

function faceTexture(
  part: Promob3DPart, vertices: Vector[], normal: Vector, project: ReturnType<typeof printProjector>,
  textures?: Record<string, SceneTexture>, textureKey?: string,
): PrintFaceTexture | undefined {
  const origin = part.vertices[0]!;
  const axes = [4, 2, 1].map((i) => unit(subtract(part.vertices[i]!, origin)));
  const across = axes.flatMap((axis, index) => Math.abs(dot(axis, normal)) < 0.05 ? [index] : []);
  if (across.length !== 2) return undefined;
  const thinAxis = part.size.indexOf(Math.min(...part.size));
  const broad = !across.includes(thinAxis);
  const key = textureKey ?? (broad ? part.textureKey : part.edgeTextureKey);
  const texture = key ? textures?.[key] : undefined;
  if (!key || !texture) return undefined;
  if (broad && texture.grainDirection === "vertical") across.reverse();
  const u = axes[across[0]!]!, v = axes[across[1]!]!;
  const vertex = vertices[0]!;
  const along = vertices.map((point) => dot(subtract(point, vertex), u));
  const acrossFace = vertices.map((point) => dot(subtract(point, vertex), v));
  const lowU = Math.min(...along), lowV = Math.min(...acrossFace);
  const aspect = Math.max(0.05, Math.min(20, texture.aspect));
  const vLength = Math.max(Math.max(...acrossFace) - lowV, (Math.max(...along) - lowU) / aspect);
  const uLength = vLength * aspect;
  const anchor = vertex.map((value, i) => value + u[i]! * lowU + v[i]! * lowV) as Vector;
  const p = project(anchor);
  const pu = project(anchor.map((value, i) => value + u[i]! * uLength) as Vector);
  const pv = project(anchor.map((value, i) => value + v[i]! * vLength) as Vector);
  const values = [pu[0] - p[0], pu[1] - p[1], pv[0] - p[0], pv[1] - p[1], p[0], p[1]];
  return { key, transform: `matrix(${values.map((value) => value.toFixed(4)).join(" ")})` };
}

export function projectPrintFaces(
  parts: readonly Promob3DPart[], project: ReturnType<typeof printProjector>, textures?: Record<string, SceneTexture>,
  surfaces: readonly TechnicalSurface[] = [],
) {
  const faces: (PrintPolygon & { fill: string; texture?: PrintFaceTexture | undefined })[] = parts.flatMap((part) => technicalPartFaces(part).flatMap(({ outer, holes, appearance }) => {
    const polygon = outer.map(project);
    if (polygon.some((point) => !point.every(Number.isFinite))) return [];
    const winding = projectedArea(polygon);
    if (Math.abs(winding) < 1e-6 || (!part.technicalFaces && !part.shape && !part.prism && winding > 0)) return [];
    const normal = unit(cross(subtract(outer[1]!, outer[0]!), subtract(outer[2]!, outer[0]!)));
    const shade = 0.86 + 0.14 * Math.abs(dot(normal, light));
    const thin = [4, 2, 1][part.size.indexOf(Math.min(...part.size))]!;
    const thinAxis = unit(subtract(part.vertices[thin]!, part.vertices[0]!));
    const rgb = appearance?.color ?? (part.kind === "parede" ? [247, 247, 245] : Math.abs(dot(thinAxis, normal)) > 0.95 ? part.color : part.edgeColor);
    const interior = (holes ?? []).map((hole) => hole.map(project)).filter((hole) => hole.every((p) => p.every(Number.isFinite)));
    return [{
      outer: polygon,
      holes: interior,
      fill: `rgb(${rgb.map((value) => Math.round(value * shade)).join(",")})`,
      texture: appearance && !appearance.textureKey ? undefined : faceTexture(part, outer, normal, project, textures, appearance?.textureKey),
    }];
  }));
  for (const surface of surfaces) {
    const outer = surface.outline.map(project);
    if (Math.abs(projectedArea(outer)) > 1e-6) {
      faces.push({ outer, holes: [], fill: `rgb(${surface.color.join(",")})`, opacity: surface.opacity });
    }
  }
  const regions = visiblePrintRegions(faces);
  return faces.flatMap((face, index) => {
    const visible = regions[index];
    if (visible && !visible.length) return [];
    const original = path(face.outer) + face.holes.map(path).join("");
    return [{
      path: original,
      visiblePath: visible?.map(path).join("") ?? original,
      clipped: visible !== undefined,
      fill: face.fill,
      opacity: face.opacity,
      texture: face.texture,
    }];
  });
}

export function printDimensionPlacement(dimension: PrintDimension) {
  const angle = dimension.angle * Math.PI / 180;
  const dx = dimension.offset * Math.cos(angle);
  const dy = dimension.offset * Math.sin(angle);
  const start: PrintPoint = [dimension.start[0] + dx, dimension.start[1] + dy];
  const end: PrintPoint = [dimension.end[0] + dx, dimension.end[1] + dy];
  const middle: PrintPoint = [(start[0] + end[0]) / 2, (start[1] + end[1]) / 2];
  const labelAngle = dimension.textAngle ?? Math.atan2(end[1] - start[1], end[0] - start[0]) * 180 / Math.PI;
  const readableAngle = ((labelAngle + 90) % 180 + 180) % 180 - 90;
  return { start, end, middle, readableAngle };
}

/** Leave a gap underneath a continuous perpendicular dimension. End ticks and labels are unchanged. */
export function printDimensionSegments(dimension: PrintDimension, start: PrintPoint, end: PrintPoint): [PrintPoint, PrintPoint][] {
  const length = Math.hypot(end[0] - start[0], end[1] - start[1]);
  if (dimension.crossing === undefined || length < 6) return [[start, end]];
  const gap = 1.35 / length;
  const at = (t: number): PrintPoint => [start[0] + (end[0] - start[0]) * t, start[1] + (end[1] - start[1]) * t];
  return [[start, at(Math.max(0, dimension.crossing - gap))], [at(Math.min(1, dimension.crossing + gap)), end]];
}

export const PRINT_VIEW_NAMES = {
  cover: "Vista geral",
  front: "Elevação cotada",
  detail: "Perspectiva cotada",
} as const;

export type GeneratedPrintView = keyof typeof PRINT_VIEW_NAMES;
type PrintGuide = { start: PrintPoint; end: PrintPoint };

function dimension(start: PrintPoint, end: PrintPoint, measure: number, angle: number, offset: number): PrintDimension {
  return { start, end, label: formatMillimeters(measure, false), angle, offset, textAngle: null, tick: 1.15, extensions: true };
}

/** Projects facing, depth and installation height from the imported assembly in millimetres. */
function wallObscuresFurniture(wall: Promob3DPart, samples: Vector[], direction: Vector) {
  const prism = wall.prism;
  if (!prism) return false;
  const [dx, dy, dz] = direction;
  return samples.some(([x, y, z]) => prism.outline.some(([ax, ay], index) => {
    const [bx, by] = prism.outline[(index + 1) % prism.outline.length]!;
    const ex = bx - ax, ey = by - ay;
    const determinant = dx * ey - dy * ex;
    if (Math.abs(determinant) < 1e-8) return false;
    const t = ((ax - x) * ey - (ay - y) * ex) / determinant;
    const edgePosition = ((ax - x) * dy - (ay - y) * dx) / determinant;
    const elevation = z + t * dz;
    return t > 0 && t <= 1 && edgePosition >= 0 && edgePosition <= 1 &&
      elevation > prism.z0 + 0.1 && elevation < prism.z1 - 0.1;
  }));
}

/** The SVG drawing units below correspond to millimetres on the A4 elevation sheet. */
export const ELEVATION_PAPER = { x: 0, y: 0, width: 266, height: 130 };
const REDUCTION_SCALES = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500];

export function nonOverlappingPrintDimensions(dimensions: PrintDimension[]) {
  const occupied: { left: number; right: number; top: number; bottom: number }[] = [];
  return dimensions.filter((dimension) => {
    const { middle: [x, y], readableAngle } = printDimensionPlacement(dimension);
    const angle = readableAngle * Math.PI / 180;
    const w = dimension.label.length * 2.35 + 1.4, h = 5.1;
    const cx = x + 3.55 * Math.sin(angle), cy = y - 3.55 * Math.cos(angle);
    const dx = (Math.abs(w * Math.cos(angle)) + Math.abs(h * Math.sin(angle))) / 2 + 0.5;
    const dy = (Math.abs(w * Math.sin(angle)) + Math.abs(h * Math.cos(angle))) / 2 + 0.5;
    const label = { left: cx - dx, right: cx + dx, top: cy - dy, bottom: cy + dy };
    if (occupied.some((other) => label.left < other.right && label.right > other.left &&
      label.top < other.bottom && label.bottom > other.top)) return false;
    occupied.push(label);
    return true;
  });
}

export function generatedPrintLayout(run: AssemblyRun, kind: GeneratedPrintView, showRoom = true,
  paperElevation?: "facade" | "interior") {
  const bounds = run.bounds;
  const floor = run.floor ?? bounds.bottom;
  const width = bounds.right - bounds.left;
  const height = bounds.top - bounds.bottom;
  const depth = bounds.front - bounds.back;
  const target = assemblyPoint(run, (bounds.left + bounds.right) / 2, (bounds.back + bounds.front) / 2, (floor + bounds.top) / 2);
  const distance = Math.max(1, Math.hypot(width, height, depth));
  const [fx, fy] = run.facing;
  const showContext = showRoom && kind !== "front";
  const roomWalls = showContext ? run.walls ?? [] : [];
  const oblique = kind === "front" ? 0 : kind === "cover" || roomWalls.length > 0 ? -0.44 : 0.64;
  const eye: Vector = [
    target[0] + (fx - fy * oblique) * distance,
    target[1] + (fy + fx * oblique) * distance,
    target[2] + (kind === "front" ? 0 : 0.55 * distance),
  ];
  const direction: Vector = [eye[0] - target[0], eye[1] - target[1], eye[2] - target[2]];
  const furnitureVertices = run.parts.flatMap(physicalVertices);
  const wallSamples = roomWalls.length ? [...furnitureVertices, ...run.parts.map((part): Vector => {
    const { left, right, back, front, bottom, top } = assemblyBounds([part], run.facing);
    return assemblyPoint(run, (left + right) / 2, (back + front) / 2, (bottom + top) / 2);
  })] : [];
  const walls = roomWalls.filter((wall) => !wallObscuresFurniture(wall, wallSamples, direction));
  const viewport = paperElevation ? ELEVATION_PAPER : { x: 10, y: 10, width: 277, height: 156 };
  const view: PrintView = {
    box: viewport,
    camera: { target, eye, up: [0, 0, 1], centerX: 0, centerY: 0, scale: 1 },
  };
  const point = (x: number, y: number, z: number) => assemblyPoint(run, x, y, z);
  const floorContext = showContext ? printFloorContext(run) : [];
  // Frame the object being documented. A long wall must not make a narrow panel unreadable.
  const fittingPoints = [...furnitureVertices, ...(run.surfaces ?? []).flatMap((surface) => surface.outline),
    ...floorContext.flat()];
  if (run.floor !== undefined) {
    for (const x of [bounds.left, bounds.right]) for (const y of [bounds.back, bounds.front]) {
      fittingPoints.push(point(x, y, floor));
    }
  }
  const projectBeforeFit = printProjector(view);
  let xMin = Infinity, xMax = -Infinity, yMin = Infinity, yMax = -Infinity;
  for (const vertex of fittingPoints) {
    const [x, y] = projectBeforeFit(vertex);
    xMin = Math.min(xMin, x); xMax = Math.max(xMax, x);
    yMin = Math.min(yMin, y); yMax = Math.max(yMax, y);
  }
  view.camera.centerX = (xMin + xMax) / 2 - (viewport.x + viewport.width / 2);
  view.camera.centerY = viewport.y + viewport.height / 2 - (yMin + yMax) / 2;
  const fit = paperElevation ? [234, 99] : kind === "cover" ? [258, 143] : kind === "front" ? [224, 104] : [231, 114];
  const maximumScale = Math.min(fit[0]! / Math.max(xMax - xMin, 1), fit[1]! / Math.max(yMax - yMin, 1));
  const minimumDenominator = 1 / maximumScale;
  const denominator = paperElevation
    ? REDUCTION_SCALES.find((scale) => scale >= minimumDenominator) ?? Math.ceil(minimumDenominator / 500) * 500
    : undefined;
  view.camera.scale = denominator ? 1 / denominator : maximumScale;
  if (paperElevation) {
    // Leave 6 mm left, 26 mm right, 19 mm above and 12 mm below the model.
    view.camera.centerX += 10 / view.camera.scale;
    view.camera.centerY += 3.5 / view.camera.scale;
  } else if (kind !== "cover") {
    view.camera.centerY -= 3 / view.camera.scale;
  }
  const projector = printProjector(view);
  const project = (x: number, y: number, z: number): PrintPoint => {
    const [u, v] = projector(point(x, y, z));
    return [u, v];
  };
  const start = project(bounds.left, bounds.front, bounds.top);
  const right = project(bounds.right, bounds.front, bounds.top);
  const rightBack = project(bounds.right, bounds.back, bounds.top);
  const rightBottom = project(bounds.right, bounds.front, floor);
  const dimensions: PrintDimension[] = [];
  const guideLines: PrintGuide[] = [];
  const verified = !hasUnverifiedTechnicalGeometry(run.parts);

  // Keep lateral measurements on individual panels. An overall depth remains available when no lateral is authored.
  const findFlanks = (parts: Promob3DPart[]) => parts.map((part) => assemblyBounds([part], run.facing))
    .filter((part) => part.right - part.left <= 50 && part.front - part.back >= Math.max(80, depth * 0.45) &&
      part.top - part.bottom >= height * 0.8 && bounds.top - part.top <= 100)
    .sort((a, b) => a.left - b.left);
  const structural = findFlanks(run.structuralParts ?? []);
  const flanks = structural.length >= 2 ? structural : findFlanks(run.parts);

  if (kind === "detail" && verified) {
    const vertices = furnitureVertices;
    // The dimension stays parallel to its measured axis. Its extension lines start on the actual model.
    function witness(axis: number, value: number, goal: Vector): PrintPoint {
      let nearest: Vector | undefined;
      let score = Infinity;
      for (const vertex of vertices) {
        const local = [-fy * vertex[0] + fx * vertex[1], fx * vertex[0] + fy * vertex[1], vertex[2]];
        if (Math.abs(local[axis]! - value) > 1e-7) continue;
        const distance = Math.hypot(local[0]! - goal[0], local[1]! - goal[1], local[2]! - goal[2]);
        if (distance < score) { score = distance; nearest = vertex; }
      }
      if (!nearest) return project(...goal);
      const [x, y] = projector(nearest);
      return [x, y];
    }
    if (width > 0.1) {
      const leftBottom = project(bounds.left, bounds.front, floor);
      const lineAngle = Math.atan2(rightBottom[1] - leftBottom[1], rightBottom[0] - leftBottom[0]) * 180 / Math.PI;
      dimensions.push({
        ...dimension(leftBottom, rightBottom, width, lineAngle + 90, 8),
        description: "Largura total",
        witnesses: [
          witness(0, bounds.left, [bounds.left, bounds.front, bounds.bottom]),
          witness(0, bounds.right, [bounds.right, bounds.front, bounds.bottom]),
        ],
      });
    }
    const groups: AssemblyBounds[][] = [];
    for (const flank of flanks) {
      const previous = groups.at(-1);
      if (previous && (flank.left - previous[0]!.left) * view.camera.scale < 13) previous.push(flank);
      else groups.push([flank]);
    }
    if (groups.length) {
      for (const group of groups) {
        const flank = group.reduce((best, part) => part.front - part.back > best.front - best.back ? part : best);
        const x = (flank.left + flank.right) / 2;
        dimensions.push({
          ...dimension(project(x, flank.front, flank.top), project(x, flank.back, flank.top),
            flank.front - flank.back, -30, 6),
          description: "Profundidade da lateral",
          witnesses: [project(flank.right, flank.front, flank.top), project(flank.right, flank.back, flank.top)],
        });
      }
    } else if (depth > 0.1) {
      dimensions.push({
        ...dimension(right, rightBack, depth, -12, 8),
        witnesses: [
          witness(1, bounds.front, [bounds.right, bounds.front, bounds.top]),
          witness(1, bounds.back, [bounds.right, bounds.back, bounds.top]),
        ],
      });
    }
    if (bounds.top - floor > 0.1) dimensions.push({
      ...dimension(rightBottom, right, bounds.top - floor, 0, 16),
      witnesses: [
        run.floor === undefined ? witness(2, floor, [bounds.right, bounds.front, floor]) : rightBottom,
        witness(2, bounds.top, [bounds.right, bounds.front, bounds.top]),
      ],
    });
  }

  if (kind === "front" && verified) {
    if (width > 0.1) dimensions.push(dimension(start, right, width, -90, paperElevation ? 12 : 17));
    const measuredHeight = bounds.top - floor;
    if (measuredHeight > 0.1) {
      dimensions.push(dimension(project(bounds.right, bounds.front, floor), right, measuredHeight, 0, paperElevation ? 14 : 20));
    }
    const tiers = groupCabinetTiers(run.cabinetBounds);
    const shown = tiers.length > 1 ? [tiers[0]!, tiers.at(-1)!] : tiers;
    for (const [index, tier] of (paperElevation === "interior" ? [] : shown).entries()) {
      const below = shown.length === 2 && index === 0;
      const cabin = tier.slice().sort((a, b) => a.left - b.left);
      const measures = cabin.flatMap(({ left, right }) => [left, right]).sort((a, b) => a - b);
      const boundaries = measures.filter((value, i) => i === 0 || value - measures[i - 1]! > 1e-7);
      const anchorZ = below ? floor : bounds.top;
      for (let i = 1; i < boundaries.length; i++) {
        const left = boundaries[i - 1]!, right = boundaries[i]!;
        if ((right - left) * view.camera.scale < 4 ||
          (Math.abs(left - bounds.left) <= 1e-7 && Math.abs(right - bounds.right) <= 1e-7)) continue;
        dimensions.push(dimension(project(left, bounds.front, anchorZ), project(right, bounds.front, anchorZ),
          right - left, below ? 90 : -90, paperElevation ? 5 : 8));
      }
    }
    for (let i = 1; paperElevation !== "facade" && i < flanks.length; i++) {
      const left = flanks[i - 1]!.right;
      const right = flanks[i]!.left;
      if ((right - left) * view.camera.scale < 13) continue;
      const obstacles = run.parts.map((part) => assemblyBounds([part], run.facing))
        .filter((part) => part.left < right - 1e-7 && part.right > left + 1e-7)
        .sort((a, b) => a.bottom - b.bottom);
      const openings: [number, number][] = [];
      let lastTop = obstacles[0]?.top;
      for (const part of obstacles.slice(1)) {
        if (lastTop !== undefined && part.bottom > lastTop) openings.push([lastTop, part.bottom]);
        lastTop = Math.max(lastTop ?? part.top, part.top);
      }
      const opening = openings.reduce<[number, number] | undefined>((best, current) =>
        !best || current[1] - current[0] > best[1] - best[0] ? current : best, undefined);
      if (!opening || (opening[1] - opening[0]) * view.camera.scale < 5) continue;
      const [bottom, top] = opening;
      const z = bottom + (top - bottom) * 0.78;
      const heightPosition = 0.28;
      const x = left + (right - left) * heightPosition;
      dimensions.push({
        ...dimension(project(left, bounds.front, z), project(right, bounds.front, z), right - left, 90, 0),
        description: "Largura do vão entre laterais",
        crossing: heightPosition,
        extensions: false,
      });
      // Internal elevations document every clear shelf interval, not only the largest one.
      for (const [low, high] of paperElevation === "interior" ? openings : [opening]) {
        if ((high - low) * view.camera.scale < 5) continue;
        dimensions.push({
          ...dimension(project(x, bounds.front, low), project(x, bounds.front, high), high - low, 0, 0),
          description: "Altura do vão", extensions: false,
        });
      }
    }
    if (paperElevation === "interior") {
      // Levels refer to the measured top of a horizontal shelf relative to the bottom of the set.
      for (const part of run.parts) {
        if (part.technicalRole !== "shelf") continue;
        const shelf = assemblyBounds([part], run.facing);
        const thickness = Math.min(...part.size);
        if (Math.abs(shelf.top - shelf.bottom - thickness) > 0.01 || shelf.top <= bounds.bottom) continue;
        const x = (shelf.left + shelf.right) / 2;
        const base = project(x, shelf.front, bounds.bottom);
        const top = project(x, shelf.front, shelf.top);
        if (base[1] - top[1] < 12) continue;
        const label = `+${formatMillimeters(shelf.top - bounds.bottom, false)}`;
        dimensions.push({
          ...dimension(top, top, shelf.top - bounds.bottom, 0, 0),
          label, level: true, textAngle: 0, description: `Nível superior da prateleira ${part.id} desde a base do conjunto`,
          extensions: false,
        });
      }
    }
    if (!paperElevation && shown.length === 2) {
      const [lower, upper] = shown as [AssemblyBounds[], AssemblyBounds[]];
      const bottom = Math.max(...lower.map((item) => item.top));
      const top = Math.min(...upper.map((item) => item.bottom));
      if ((top - bottom) * view.camera.scale >= 16) {
        // The span describes the row of base units. Taller columns intersecting the clear band are separate.
        const units = lower.filter((item) => item.top < top - 1);
        if (units.length > 1) {
          const left = Math.min(...units.map((item) => item.left));
          const right = Math.max(...units.map((item) => item.right));
          dimensions.push({
            ...dimension(project(left, bounds.front, floor), project(right, bounds.front, floor),
              right - left, 90, 23),
            description: "Largura acumulada dos módulos inferiores",
          });
          const midpoint = (left + right) / 2;
          const edge = run.parts.map((part) => assemblyBounds([part], run.facing))
            .filter((part) => part.right - part.left < 45 && part.front - part.back > depth * 0.35 &&
              part.top <= bottom + 20 && part.top - part.bottom >= (bottom - floor) * 0.55 &&
              (part.left - left) * view.camera.scale >= 19 && (right - part.right) * view.camera.scale >= 19)
            .sort((a, b) => Math.abs(a.left - midpoint) - Math.abs(b.left - midpoint))[0]?.left;
          if (edge !== undefined && (top - bottom) * view.camera.scale >= 23) {
            for (const [a, b] of [[left, edge], [edge, right]] as const) dimensions.push({
              ...dimension(project(a, bounds.front, floor), project(b, bounds.front, floor), b - a, 90, 15),
              description: "Distância até a divisão inferior",
            });
          }
        }
      }
    }
    const levels = [floor, bounds.bottom, ...shown.flatMap((row) => [
      Math.min(...row.map((cabinet) => cabinet.bottom)),
      Math.max(...row.map((cabinet) => cabinet.top)),
    ]), bounds.top].sort((a, b) => a - b);
    for (let i = 1; paperElevation !== "facade" && i < levels.length; i++) {
      const low = levels[i - 1]!, high = levels[i]!;
      if ((high - low) * view.camera.scale < 4 ||
        (Math.abs(low - floor) <= 1e-7 && Math.abs(high - bounds.top) <= 1e-7)) continue;
      dimensions.push(dimension(project(bounds.right, bounds.front, low), project(bounds.right, bounds.front, high),
        high - low, 0, paperElevation ? 6 : 9));
    }
  }
  if (run.floor !== undefined) {
    guideLines.push({
      start: project(bounds.left - 80, bounds.front, run.floor),
      end: project(bounds.right + 80, bounds.front, run.floor),
    });
  }
  const originals = kind === "front" && verified
    ? originalDimensionsForElevation(run, run.originalDimensions ?? [], projector) : [];
  // Original text takes precedence only for the same geometric span; retain other computed dimensions.
  const paperDistance = (a: PrintPoint, b: PrintPoint) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const generated = dimensions.filter((candidate) => !originals.some((original) =>
    (paperDistance(candidate.start, original.start) < 0.05 && paperDistance(candidate.end, original.end) < 0.05) ||
    (paperDistance(candidate.start, original.end) < 0.05 && paperDistance(candidate.end, original.start) < 0.05)));
  const combined = [...originals, ...generated];
  return { view, dimensions: paperElevation ? nonOverlappingPrintDimensions(combined) : combined, guideLines, walls, verified, denominator, floorPaths: floorContext.map((ring) => path(ring.map(projector))) };
}
