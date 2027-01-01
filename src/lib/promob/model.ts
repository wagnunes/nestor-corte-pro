import { entityBounds, type ExecutiveEntity, type ExecutiveRun } from "./entities";
import { assemblyBounds, type AssemblyRun } from "../cnc/technical-assembly";
import type { PrintDimension, PrintPoint, PrintView } from "../cnc/promob-print";
export type ExecutiveView = "upper" | "lower" | "facade" | "interior";
export const EXECUTIVE_TITLES: Record<ExecutiveView, string> = {
  upper: "Planta dos aéreos", lower: "Planta do balcão", facade: "Elevação frontal", interior: "Elevação interna",
};
export type ExecutiveDimension = PrintDimension & {
  rule: string;
  valueMm: number;
  origin: "original" | "geometry" | "declared";
  /** Deslocamento do texto em mm de papel, relativo ao meio da cota. */
  labelOffset?: PrintPoint;
};
export type ExecutiveLayout = { view: PrintView; dimensions: ExecutiveDimension[]; denominator: number; run: ExecutiveRun; fitsPaper: boolean; hiddenInternalDimensions: number };
export type ExecutivePage = { kind: ExecutiveView; run: ExecutiveRun };
export function executiveEnvironment(fileName: string): string {
  return fileName.replace(/\.promob$/i, "").split(/[\s_]+/)[0]?.toLocaleUpperCase("pt-BR") ?? "";
}
export function parseGroovedDoors(text: string): number[] {
  if (!text.trim()) return [];
  const values = text.split(",").map((part) => part.trim());
  if (values.some((part) => !/^\d+$/.test(part) || Number(part) < 1 || Number(part) > 10000)) {
    throw new Error("Informe números positivos de portas separados por vírgula, por exemplo: 1,2.");
  }
  return [...new Set(values.map(Number))];
}
/** Merge only proven common wall/alignment, never average cameras of perpendicular furniture. */
export function executiveRuns(runs: readonly AssemblyRun[], entities: readonly ExecutiveEntity[] = []): ExecutiveRun[] {
  const groups: AssemblyRun[][] = [];
  for (const run of runs) {
    const walls = (run.walls ?? []).map(({ id }) => id).sort().join("|");
    const group = groups.find(([first]) => first && walls &&
      (first.walls ?? []).map(({ id }) => id).sort().join("|") === walls &&
      Math.hypot(first.facing[0] - run.facing[0], first.facing[1] - run.facing[1]) < 1e-6);
    if (group) group.push(run); else groups.push([run]);
  }
  return groups.map((group) => {
    const first = group[0]!;
    const parts = group.flatMap((run) => run.parts);
    const walls = new Set((first.walls ?? []).map(({ id }) => id));
    const modules = new Set(group.flatMap(({ modules }) => modules.map(({ id }) => id)));
    const executiveEntities = entities.filter((e) => e.wallId && walls.has(e.wallId) &&
      (e.kind === "context" || modules.has(e.id) || (e.groupId && modules.has(e.groupId))));
    const declaredCabinets = executiveEntities.filter((e) => e.kind === "module").map((e) => entityBounds(e, first.facing));
    return { ...first, executiveEntities, name: group.map(({ name }) => name).join(" + "), parts,
      bounds: assemblyBounds(parts, first.facing), modules: group.flatMap(({ modules }) => modules),
      cabinetBounds: declaredCabinets.length ? declaredCabinets : group.flatMap(({ cabinetBounds }) => cabinetBounds), labels: group.flatMap(({ labels }) => labels),
      structuralParts: group.flatMap(({ structuralParts }) => structuralParts ?? []),
      surfaces: group.flatMap(({ surfaces }) => surfaces ?? []),
      originalDimensions: group.flatMap(({ originalDimensions }) => originalDimensions ?? []).filter((dimension, i, all) =>
        all.findIndex((other) => other.id === dimension.id && other.viewportId === dimension.viewportId) === i),
    };
  });
}
/** Plan sheets filter real cabinet modules by base height; trim panels remain only when intersecting that tier. */
export function executivePlanRun(run: ExecutiveRun, kind: "upper" | "lower"): ExecutiveRun | null {
  if (run.floor === undefined) return null; // No invented floor reference.
  const cabinets = run.cabinetBounds.filter((b) => kind === "upper" ? b.bottom - run.floor! > 1000 : b.bottom - run.floor! <= 1000);
  if (!cabinets.length) return null;
  const low = Math.min(...cabinets.map(({ bottom }) => bottom)), high = Math.max(...cabinets.map(({ top }) => top));
  const parts = run.parts.filter((part) => {
    const b = assemblyBounds([part], run.facing);
    return b.top > low + 1 && b.bottom < high - 1;
  });
  if (!parts.length) return null;
  const ids = new Set(parts.map(({ moduleId }) => moduleId));
  return { ...run, executiveEntities: (run.executiveEntities ?? []).filter((e) => {
      if (e.kind === "context") return true;
      const b = entityBounds(e, run.facing); return b.top > low + 1 && b.bottom < high - 1;
    }), bounds: assemblyBounds(parts, run.facing), parts, cabinetBounds: cabinets,
    modules: run.modules.filter(({ id }) => ids.has(id)),
    labels: run.labels.filter(({ position }) => position[2] >= low && position[2] <= high),
    surfaces: (run.surfaces ?? []).filter(({ moduleId }) => ids.has(moduleId)),
  };
}
export function executivePages(runs: readonly AssemblyRun[], entities: readonly ExecutiveEntity[] = []): ExecutivePage[] {
  return executiveRuns(runs, entities).flatMap((run) => {
    const upper = executivePlanRun(run, "upper"), lower = executivePlanRun(run, "lower");
    return [...(upper ? [{ kind: "upper" as const, run: upper }] : []),
      ...(lower ? [{ kind: "lower" as const, run: lower }] : []),
      { kind: "facade" as const, run }, { kind: "interior" as const, run }];
  });
}
