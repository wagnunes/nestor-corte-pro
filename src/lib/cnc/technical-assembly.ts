import type { InstallationPoint } from "./technical-installation";
import type { TechnicalSurface } from "./promob-technical-surfaces";
import type { Promob3DPart } from "./promob-3d";
import type { PreviewVector as Vector } from "./promob-preview-features";
import type { PrintLabel, PrintPoint } from "./promob-print";
import type { TechnicalModule } from "./technical-detailing";
import type { OriginalDimension } from "./promob-original-print";

export type ModuleOrientation = { front: PrintPoint; cabinet: boolean; wallId?: string };

export type AssemblyBounds = { left: number; right: number; back: number; front: number; bottom: number; top: number };
export type AssemblyRun = {
  name: string;
  facing: PrintPoint;
  bounds: AssemblyBounds;
  modules: TechnicalModule[];
  parts: Promob3DPart[];
  cabinetBounds: AssemblyBounds[];
  labels: PrintLabel[];
  surfaces?: TechnicalSurface[];
  floor?: number;
  floorOutlines?: PrintPoint[][];
  structuralParts?: Promob3DPart[];
  walls?: Promob3DPart[];
  installations?: InstallationPoint[];
  originalDimensions?: OriginalDimension[];
};

export const hasUnverifiedTechnicalGeometry = (parts: readonly Promob3DPart[]) =>
  parts.some((part) => part.shapeIssue || part.technicalMeasurementIssue);

export const physicalVertices = (part: Promob3DPart): Vector[] =>
  part.technicalFaces?.flatMap(({ outer }) => outer) ?? (part.shape ? [...part.shape.top, ...part.shape.bottom] : part.vertices);

const unit = ([x, y]: PrintPoint): PrintPoint => {
  const length = Math.hypot(x, y);
  return length ? [x / length, y / length] : [0, -1];
};

const along = ([x, y]: PrintPoint, front: PrintPoint) => -x * front[1] + y * front[0];
const toward = ([x, y]: PrintPoint, front: PrintPoint) => x * front[0] + y * front[1];

export function assemblyPoint(run: AssemblyRun, x: number, depth: number, z: number): Vector {
  const [fx, fy] = run.facing;
  return [-fy * x + fx * depth, fx * x + fy * depth, z];
}

export function assemblyBounds(parts: Promob3DPart[], facing: PrintPoint): AssemblyBounds {
  const bounds = { left: Infinity, right: -Infinity, back: Infinity, front: -Infinity, bottom: Infinity, top: -Infinity };
  for (const part of parts) for (const [x, y, z] of physicalVertices(part)) {
    const u = along([x, y], facing), v = toward([x, y], facing);
    bounds.left = Math.min(bounds.left, u);
    bounds.right = Math.max(bounds.right, u);
    bounds.back = Math.min(bounds.back, v);
    bounds.front = Math.max(bounds.front, v);
    bounds.bottom = Math.min(bounds.bottom, z);
    bounds.top = Math.max(bounds.top, z);
  }
  return bounds;
}

const gap = (a: number, b: number, c: number, d: number) => Math.max(0, a - d, c - b);
const xGap = (a: AssemblyBounds, b: AssemblyBounds) => gap(a.left, a.right, b.left, b.right);
const depthGap = (a: AssemblyBounds, b: AssemblyBounds) => gap(a.back, a.front, b.back, b.front);
// Keep independent elevations for nonparallel fronts (0.001° numerical tolerance only).
const facingSameWay = (a: PrintPoint, b: PrintPoint) => toward(a, b) >= Math.cos(0.001 * Math.PI / 180);
const partsOf = (module: TechnicalModule) => module.panels.map(({ part }) => part);

function mergeBounds(a: AssemblyBounds, b: AssemblyBounds): AssemblyBounds {
  return {
    left: Math.min(a.left, b.left), right: Math.max(a.right, b.right),
    back: Math.min(a.back, b.back), front: Math.max(a.front, b.front),
    bottom: Math.min(a.bottom, b.bottom), top: Math.max(a.top, b.top),
  };
}

function addModule(run: AssemblyRun, module: TechnicalModule, parts: Promob3DPart[], bounds: AssemblyBounds, cabinet: boolean) {
  run.modules.push(module);
  run.parts.push(...parts);
  run.bounds = mergeBounds(run.bounds, bounds);
  if (cabinet) run.cabinetBounds.push(bounds);
}

function reference(index: number) {
  let name = "";
  for (let i = index + 1; i > 0; i = Math.floor((i - 1) / 26)) name = String.fromCharCode(65 + (i - 1) % 26) + name;
  return name;
}

export function groupCabinetTiers(cabinets: AssemblyBounds[]) {
  const groups: AssemblyBounds[][] = [];
  for (const cabinet of [...cabinets].sort((a, b) => a.bottom - b.bottom)) {
    const tier = groups.find((group) => Math.abs(group[0]!.bottom - cabinet.bottom) <= 120);
    if (tier) tier.push(cabinet);
    else groups.push([cabinet]);
  }
  return groups;
}

function assemblyLabels(run: AssemblyRun, imported: PrintLabel[]): PrintLabel[] {
  const labels: PrintLabel[] = [];
  const cabinets = groupCabinetTiers(run.cabinetBounds).reverse()
    .flatMap((tier) => tier.sort((a, b) => a.left - b.left));
  const used = new Set<string>();
  const assigned = new Set<PrintLabel>();
  const pending: AssemblyBounds[] = [];
  for (const cabinet of cabinets) {
    const existing = imported.find((label) => {
      const [x, y, z] = label.position;
      const u = along([x, y], run.facing);
      const depth = toward([x, y], run.facing);
      return !assigned.has(label) && u >= cabinet.left && u <= cabinet.right &&
        z >= cabinet.bottom && z <= cabinet.top && depth >= cabinet.back - 40 && depth <= cabinet.front + 180;
    });
    if (!existing) {
      pending.push(cabinet);
      continue;
    }
    labels.push(existing);
    used.add(existing.text);
    assigned.add(existing);
  }
  let next = 0;
  for (const cabinet of pending) {
    while (used.has(reference(next))) next++;
    labels.push({
      text: reference(next++),
      position: assemblyPoint(run, (cabinet.left + cabinet.right) / 2, cabinet.front + 1, (cabinet.bottom + cabinet.top) / 2),
      height: Math.max(45, Math.min(130, (cabinet.right - cabinet.left) / 4)),
    });
  }
  return labels;
}

/** Group cabinet banks by facing, rear plane and horizontal adjacency. Accessories extend nearby banks. */
export function buildAssemblyRuns(
  modules: TechnicalModule[], orientations: Map<string, ModuleOrientation>, labels: PrintLabel[], floors: number[],
): AssemblyRun[] {
  const runs: AssemblyRun[] = [];
  const fallbackBounds = assemblyBounds(modules.flatMap(partsOf), [0, -1]);
  const fallback: PrintPoint = fallbackBounds.right - fallbackBounds.left >= fallbackBounds.front - fallbackBounds.back ? [0, -1] : [1, 0];
  const cabinetModules = modules.filter((module) => orientations.get(module.id)?.cabinet);
  const seeds = cabinetModules.length ? cabinetModules : modules;
  for (const module of seeds) {
    const parts = partsOf(module);
    if (!parts.length) continue;
    const front = unit(orientations.get(module.id)?.front ?? fallback);
    const bounds = assemblyBounds(parts, front);
    const compatible = (run: AssemblyRun) => {
      if (!facingSameWay(run.facing, front)) return false;
      const wallId = orientations.get(module.id)?.wallId;
      if (wallId && run.modules.some((member) => {
        const existing = orientations.get(member.id)?.wallId;
        return existing && existing !== wallId;
      })) return false;
      const candidate = assemblyBounds(parts, run.facing);
      return xGap(candidate, run.bounds) <= 135 && Math.abs(candidate.back - run.bounds.back) <= 135;
    };
    const hits = runs.filter(compatible);
    const run = hits[0];
    if (!run) {
      runs.push({ name: "", facing: front, bounds, parts, modules: [module], cabinetBounds: [bounds], labels: [] });
      continue;
    }
    addModule(run, module, parts, assemblyBounds(parts, run.facing), true);
    for (const joined of hits.slice(1)) {
      for (const member of joined.modules) {
        const panels = partsOf(member);
        addModule(run, member, panels, assemblyBounds(panels, run.facing), true);
      }
      runs.splice(runs.indexOf(joined), 1);
    }
  }

  if (cabinetModules.length) for (const module of modules) {
    if (orientations.get(module.id)?.cabinet) continue;
    const parts = partsOf(module);
    if (!parts.length) continue;
    let nearest: { run: AssemblyRun; bounds: AssemblyBounds; distance: number } | undefined;
    for (const run of runs) {
      const bounds = assemblyBounds(parts, run.facing);
      const horizontal = xGap(bounds, run.bounds);
      const depth = depthGap(bounds, run.bounds);
      const height = gap(bounds.bottom, bounds.top, run.bounds.bottom, run.bounds.top);
      const distance = horizontal + depth * 2 + height;
      if (horizontal <= 220 && depth <= 250 && height <= 400 && (!nearest || distance < nearest.distance)) {
        nearest = { run, bounds, distance };
      }
    }
    if (nearest) {
      addModule(nearest.run, module, parts, nearest.bounds, false);
    } else {
      const facing = unit(orientations.get(module.id)?.front ?? fallback);
      const bounds = assemblyBounds(parts, facing);
      runs.push({ name: "", facing, bounds, parts, modules: [module], cabinetBounds: [], labels: [] });
    }
  }

  for (const run of runs) {
    if (run.modules.length !== 1 || cabinetModules.includes(run.modules[0]!)) continue;
    const { left, right, back, front } = run.bounds;
    const width = right - left, depth = front - back;
    if (width > 50 || depth < 3 * width || depth < 100) continue;
    // An isolated flat panel needs an elevation facing its broad side.
    const [x, y] = run.facing;
    run.facing = [-y, x];
    run.bounds = assemblyBounds(run.parts, run.facing);
    if (run.cabinetBounds.length) run.cabinetBounds = [run.bounds];
  }

  const footprint = (run: AssemblyRun) => (run.bounds.right - run.bounds.left) * (run.bounds.top - run.bounds.bottom);
  runs.sort((a, b) => b.cabinetBounds.length - a.cabinetBounds.length || footprint(b) - footprint(a));
  runs.forEach((run, index) => {
    run.name = `Conjunto ${index + 1}`;
    run.labels = assemblyLabels(run, labels);
    const floor = floors.filter((z) => z <= run.bounds.bottom + 0.1).sort((a, b) => b - a)[0];
    if (floor !== undefined && run.bounds.bottom - floor <= 2600) run.floor = floor;
  });
  return runs;
}
