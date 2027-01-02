import { entityBounds, type ExecutiveEntity, type ExecutiveRun } from "./entities";
import { assemblyBounds, assemblyPoint, physicalVertices, type AssemblyBounds } from "../cnc/technical-assembly";
import { pointOnTechnicalFace } from "../cnc/promob-original-print";
import { technicalPartFaces } from "../cnc/promob-print-geometry";
import type { Promob3DPart } from "../cnc/promob-3d";
import type { PreviewVector } from "../cnc/promob-preview-features";

export type DimensionWitness = {
  point: PreviewVector;
  source: "part" | "xml" | "floor" | "wall";
  id: string;
  label: string;
  moduleId?: string | undefined;
  issue?: string | undefined;
};

type Edge = keyof AssemblyBounds;
export type BoundSource = {
  bounds: AssemblyBounds;
  points: DimensionWitness[];
};

const indexes: Record<Edge, 0 | 1 | 2> = { left: 0, right: 0, back: 1, front: 1, bottom: 2, top: 2 };
export const localCoordinates = ([x, y, z]: PreviewVector, [fx, fy]: ExecutiveRun["facing"]): PreviewVector =>
  [-fy * x + fx * y, fx * x + fy * y, z];

export function partBounds(part: Promob3DPart, run: ExecutiveRun): BoundSource {
  const issue = part.technicalMeasurementIssue || part.shapeIssue;
  return {
    bounds: assemblyBounds([part], run.facing),
    points: physicalVertices(part).map((point) => ({
      point, source: part.kind === "parede" ? "wall" : "part", id: part.id,
      label: part.description || part.name, moduleId: part.moduleId || undefined, issue,
    })),
  };
}

export function xmlBounds(entity: ExecutiveEntity, run: ExecutiveRun): BoundSource {
  return {
    bounds: entityBounds(entity, run.facing),
    points: entity.vertices.map((point) => ({
      point, source: "xml", id: entity.id,
      label: entity.name || entity.sourceId, moduleId: entity.moduleId ?? undefined,
    })),
  };
}

export function combinedBounds(sources: BoundSource[]): BoundSource {
  return {
    bounds: {
      left: Math.min(...sources.map(({ bounds }) => bounds.left)),
      right: Math.max(...sources.map(({ bounds }) => bounds.right)),
      back: Math.min(...sources.map(({ bounds }) => bounds.back)),
      front: Math.max(...sources.map(({ bounds }) => bounds.front)),
      bottom: Math.min(...sources.map(({ bounds }) => bounds.bottom)),
      top: Math.max(...sources.map(({ bounds }) => bounds.top)),
    },
    points: sources.flatMap(({ points }) => points),
  };
}

export const GEOMETRY_EPSILON = 1e-7;

export function boundWitness(source: BoundSource, edge: Edge, run: ExecutiveRun, near: PreviewVector): DimensionWitness {
  const axis = indexes[edge];
  let selected: DimensionWitness | undefined;
  let distance = Infinity;
  for (const witness of source.points) {
    const local = localCoordinates(witness.point, run.facing);
    if (Math.abs(local[axis] - source.bounds[edge]) > GEOMETRY_EPSILON) continue;
    const cost = Math.hypot(...local.map((value, index) => index === axis ? 0 : value - near[index]!));
    if (!selected || (!!selected.issue && !witness.issue) || (!!selected.issue === !!witness.issue && cost < distance)) {
      selected = witness;
      distance = cost;
    }
  }
  if (!selected) throw new Error("Um limite de cotagem não corresponde a nenhum ponto do Promob.");
  return selected;
}

export function floorWitness(run: ExecutiveRun, near: PreviewVector): DimensionWitness | undefined {
  if (run.floor === undefined) return;
  const z = run.floor;
  const projected = assemblyPoint(run, near[0], near[1], z);
  const outlines = run.floorOutlines ?? [];
  let point = projected;
  if (outlines.length && !outlines.some((ring) => pointOnTechnicalFace(projected, ring.map(([x, y]) => [x, y, z])))) {
    let distance = Infinity;
    for (const ring of outlines) for (const [i, [x, y]] of ring.entries()) {
      const [u, v] = ring[(i + 1) % ring.length]!;
      const dx = u - x, dy = v - y;
      const lengthSquared = dx * dx + dy * dy;
      if (!lengthSquared) continue;
      const t = Math.max(0, Math.min(1, ((projected[0] - x) * dx + (projected[1] - y) * dy) / lengthSquared));
      const candidate: PreviewVector = [x + t * dx, y + t * dy, z];
      const gap = Math.hypot(candidate[0] - projected[0], candidate[1] - projected[1]);
      if (gap < distance) {
        point = candidate;
        distance = gap;
      }
    }
  }
  return { point, source: "floor", id: "piso", label: "Nível do piso importado" };
}

/** Two opposing planar faces with corresponding points. A rotated or tapered projection is not a thickness. */
export function sideThickness(part: Promob3DPart, source: BoundSource, run: ExecutiveRun): [DimensionWitness, DimensionWitness] | undefined {
  const { left, right, back, front, bottom, top } = source.bounds;
  const width = right - left;
  if (part.kind === "parede" || width < 1 || width > 50 || Math.abs(width - Math.min(...part.size)) > GEOMETRY_EPSILON || front - back < 2 * width || top - bottom < 2 * width) return;
  const faces = technicalPartFaces(part);
  const at = (edge: number) => faces.filter(({ outer }) => outer.length >= 3 &&
    outer.every((point) => Math.abs(localCoordinates(point, run.facing)[0] - edge) <= GEOMETRY_EPSILON));
  const opposite = at(right).flatMap(({ outer }) => outer.map((point) => ({ point, local: localCoordinates(point, run.facing) })));
  for (const a of at(left).flatMap(({ outer }) => outer)) {
    const [, depth, height] = localCoordinates(a, run.facing);
    const b = opposite.find(({ local }) => Math.abs(local[1] - depth) <= GEOMETRY_EPSILON && Math.abs(local[2] - height) <= GEOMETRY_EPSILON);
    if (b) return [{ ...source.points[0]!, point: a }, { ...source.points[0]!, point: b.point }];
  }
  return undefined;
}
