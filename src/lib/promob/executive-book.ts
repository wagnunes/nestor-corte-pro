import { installationSection } from "../cnc/technical-installation";
import { assemblyBounds, assemblyPoint, physicalVertices, type AssemblyRun } from "../cnc/technical-assembly";
import { printProjector } from "../cnc/promob-print-geometry";
import { doorAndFrontIndices } from "../cnc/shared-scene";
import type { PrintBox, PrintView } from "../cnc/promob-print";
import type { PreviewVector } from "../cnc/promob-preview-features";
import { buildExecutiveLayout } from "./cotagem";
import { GEOMETRY_EPSILON } from "./dimension-evidence";
import { EXECUTIVE_TITLES, executiveRuns, executiveViews, type ExecutiveDimension, type ExecutiveLayout, type ExecutiveView } from "./model";
import type { ExecutiveEntity, ExecutiveRun } from "./entities";

type CutSection = ReturnType<typeof installationSection>;
type ThicknessRow = { module: string; dimension: ExecutiveDimension };
type PageBase = { id: string; run: ExecutiveRun; title: string; links: { label: string; target: string }[] };
export type DoorNote = { partId: string; title: string; point: PreviewVector };
export type ExecutiveDocumentPage = PageBase & (
  | { type: "summary"; views: [ExecutiveLayout, ExecutiveLayout, ExecutiveLayout]; planTitle: string; notes: DoorNote[] }
  | { type: "overview"; kind: ExecutiveView; layout: ExecutiveLayout; section?: { station: number; label: string }; widthDisabled: boolean }
  | { type: "detail"; kind: ExecutiveView; dimensions: ExecutiveDimension[]; from: string }
  | { type: "thickness"; rows: ThicknessRow[]; from: string }
  | { type: "section"; section: CutSection; stations: { value: number; label: string }[] }
  | { type: "iso"; notes: DoorNote[] }
);

export function numberedExecutivePages<T extends { id: string }>(pages: readonly T[]) {
  return pages.map((page, i) => ({ page, number: i + 1, total: pages.length }));
}

export function doorNotes(run: ExecutiveRun): DoorNote[] {
  return doorAndFrontIndices(run.parts).flatMap((index) => {
    const part = run.parts[index]!;
    if (part.shapeIssue || part.technicalMeasurementIssue) return [];
    const label = [part.name, part.description].join(" ").replace(/[_-]/g, " ");
    const actions = run.modules.find(({ id }) => id === part.moduleId)?.features.filter(({ panelReference, feature }) =>
      panelReference === part.id && feature.kind === "machining" && /ranhur/i.test(feature.label)) ?? [];
    const b = assemblyBounds([part], run.facing);
    const point = assemblyPoint(run, (b.left + b.right) / 2, b.front, (b.bottom + b.top) / 2);
    const notes: DoorNote[] = [];
    if (/\bportas?\b.*\bpassantes?\b/i.test(label)) notes.push({ partId: part.id, title: "Porta passante", point });
    if (/\bportas?\b.*\branhur/i.test(label) || actions.length) {
      notes.push({ partId: part.id, title: "Porta com ranhuras", point: actions[0]?.feature.position ?? point });
    }
    return notes;
  });
}

function sameSection(a: CutSection, b: CutSection) {
  if (Math.abs(a.station - b.station) <= GEOMETRY_EPSILON) return true;
  return a.sections.length === b.sections.length && a.sections.every((part, i) => {
    const other = b.sections[i]!;
    return part.id === other.id && part.lines.length === other.lines.length && part.lines.every((line, j) =>
      line.every(([x, z], k) => {
        const [u, v] = other.lines[j]![k]!;
        return Math.hypot(x - u, z - v) <= GEOMETRY_EPSILON;
      }));
  });
}

export function buildExecutiveBook(runs: readonly AssemblyRun[], entities: readonly ExecutiveEntity[], disabled: readonly string[]): ExecutiveDocumentPage[] {
  return executiveRuns(runs, entities).flatMap((run, index) => {
    const group = executiveViews(run);
    const prefix = `C${index + 1}`;
    const views = group.some(({ kind }) => kind === "upper" || kind === "lower")
      ? group : [{ kind: "top" as const, run }, ...group];
    const overview: Extract<ExecutiveDocumentPage, { type: "overview" }>[] = views.map((view) => ({
      ...view, type: "overview", id: `${prefix}-${view.kind}`, title: EXECUTIVE_TITLES[view.kind],
      layout: buildExecutiveLayout(view.run, view.kind, disabled), links: [], widthDisabled: disabled.includes("largura_total_topo"),
    }));
    const pages: ExecutiveDocumentPage[] = [...overview];
    const cuts = overview.filter(({ kind }) => kind === "upper" || kind === "lower" || kind === "top");
    const sections: Extract<ExecutiveDocumentPage, { type: "section" }>[] = [];
    let nextLetter = 0;
    cuts.forEach((page) => {
      const verified = page.run.parts.filter((part) => !part.shapeIssue && !part.technicalMeasurementIssue)
        .map((part) => assemblyBounds([part], run.facing));
      const center = (page.run.bounds.left + page.run.bounds.right) / 2;
      const cabinets = [...page.run.cabinetBounds].sort((a, b) =>
        Math.abs((a.left + a.right) / 2 - center) - Math.abs((b.left + b.right) / 2 - center));
      const cabinet = cabinets.find(({ left, right }) => {
        const x = (left + right) / 2;
        return verified.some((bounds) => bounds.left < x && bounds.right > x);
      });
      const station = cabinet ? (cabinet.left + cabinet.right) / 2 : undefined;
      const section = installationSection(run, station);
      if (!section.lines.length) return;
      const previous = sections.find((cut) => sameSection(cut.section, section));
      const stationMatch = previous?.stations.find(({ value }) => Math.abs(value - section.station) <= GEOMETRY_EPSILON);
      const letter = stationMatch?.label ?? String.fromCharCode(65 + nextLetter++);
      const label = `${letter}–${letter}`;
      const link = { label: page.title, target: page.id };
      let cut = previous;
      if (cut) {
        if (!stationMatch) {
          cut.stations.push({ value: section.station, label: letter });
          cut.title += ` / ${label}`;
        }
        cut.links.push(link);
      } else {
        cut = { id: `${prefix}-cut-${letter}`, type: "section", title: `Corte ${label}`, run, section,
          stations: [{ value: section.station, label: letter }], links: [link] };
        sections.push(cut);
        pages.push(cut);
      }
      page.section = { station: section.station, label: letter };
      page.links.push({ label: `Corte ${label}`, target: cut.id });
    });
    const notes = doorNotes(run);
    const isoId = `${prefix}-iso`;
    const iso: ExecutiveDocumentPage = { id: isoId, type: "iso", title: "Vista isométrica", run, notes: notes.slice(0, 8), links: [] };
    pages.push(iso);
    overview.find(({ kind }) => kind === "facade")!.links.push({ label: "Vista isométrica", target: isoId });
    for (let i = 8; i < notes.length; i += 8) {
      const id = `${isoId}-${i / 8 + 1}`;
      iso.links.push({ target: id, label: "Detalhe 3D das portas" });
      pages.push({ id, type: "iso", title: "Detalhe 3D das portas", run, notes: notes.slice(i, i + 8),
        links: [{ label: "Vista isométrica", target: isoId }] });
    }

    for (const page of overview) {
      const modules = new Map<string, ExecutiveDimension[]>();
      for (const dimension of page.layout.overflow) {
        const [a, b] = dimension.evidence!.witnesses;
        const id = a.moduleId !== undefined && a.moduleId === b.moduleId ? a.moduleId : "";
        const list = modules.get(id) ?? [];
        list.push(dimension);
        modules.set(id, list);
      }
      const thicknessRows: ThicknessRow[] = [];
      for (const [moduleId, dimensions] of modules) {
        const module = page.run.modules.find(({ id }) => id === moduleId);
        if (dimensions.every(({ rule }) => rule === "espessura_tamponamento")) {
          thicknessRows.push(...dimensions.map((dimension) => ({ module: module?.code ?? "—", dimension })));
          continue;
        }
        const parts = module ? page.run.parts.filter((part) => part.moduleId === module.id) : page.run.parts;
        const subject = module ? { ...page.run, name: module.label, parts,
          bounds: assemblyBounds(parts, page.run.facing) } : page.run;
        const count = Math.ceil(dimensions.length / 8);
        for (let i = 0; i < count; i++) {
          const id = `${page.id}-detail-${pages.length}`;
          const label = module ? `Detalhe ${module.code}` : "Detalhe de cotas";
          const title = count > 1 ? `${label} · ${i + 1}/${count}` : label;
          page.links.push({ label: title, target: id });
          pages.push({ id, type: "detail", title, kind: page.kind, dimensions: dimensions.slice(i * 8, (i + 1) * 8), from: page.id,
            run: subject, links: [{ label: page.title, target: page.id }] });
        }
      }
      const count = Math.ceil(thicknessRows.length / 13);
      for (let i = 0; i < count; i++) {
        const id = `${page.id}-thickness-${i + 1}`;
        const title = count > 1 ? `Quadro de espessuras · ${i + 1}/${count}` : "Quadro de espessuras";
        page.links.push({ label: title, target: id });
        pages.push({ id, type: "thickness", title, run: page.run, rows: thicknessRows.slice(i * 13, (i + 1) * 13), from: page.id,
          links: [{ label: page.title, target: page.id }] });
      }
    }
    const front = overview.find(({ kind }) => kind === "facade")!;
    const interior = overview.find(({ kind }) => kind === "interior")!;
    const plan = overview.find(({ kind }) => kind === "lower") ?? overview.find(({ kind }) => kind === "upper" || kind === "top")!;
    const summary: ExecutiveDocumentPage = {
      id: `${prefix}-summary`, type: "summary", title: "Prancha de montagem", run, notes, planTitle: plan.title,
      views: [front.layout, interior.layout, plan.layout],
      links: [front, interior, plan, ...sections, ...pages.filter(({ type }) => type === "detail" || type === "thickness")]
        .map(({ title, id }) => ({ label: title, target: id })),
    };
    return [summary, ...pages];
  });
}

export function fitExecutiveDrawing(run: ExecutiveRun, box: PrintBox, kind: ExecutiveView | "iso",
  points: readonly PreviewVector[] = [], showRoom = false): { view: PrintView; scale: number } {
  const b = run.bounds, isPlan = kind === "upper" || kind === "lower" || kind === "top";
  const target = assemblyPoint(run, (b.left + b.right) / 2, (b.front + b.back) / 2, (b.top + b.bottom) / 2);
  const [fx, fy] = run.facing;
  const eye: PreviewVector = isPlan ? [target[0], target[1], target[2] + 1000] : kind === "iso"
    ? [target[0] + (fx - fy) * 1000, target[1] + (fy + fx) * 1000, target[2] + 1000]
    : [target[0] + fx * 1000, target[1] + fy * 1000, target[2]];
  const view: PrintView = { box, camera: { target, eye, up: isPlan ? [-fx, -fy, 0] : [0, 0, 1], scale: 1, centerX: 0, centerY: 0 } };
  const project = printProjector({ ...view, box: { x: 0, y: 0, width: 0, height: 0 } });
  const vertices = [...run.parts.flatMap(physicalVertices), ...points,
    ...(showRoom ? (run.walls ?? []).flatMap(physicalVertices) : []),
    ...(run.surfaces ?? []).filter(({ moduleId }) => run.parts.some((part) => part.moduleId === moduleId)).flatMap(({ outline }) => outline)];
  let loX = Infinity, hiX = -Infinity, loY = Infinity, hiY = -Infinity;
  for (const vertex of vertices) {
    const [x, y] = project(vertex);
    loX = Math.min(loX, x); hiX = Math.max(hiX, x);
    loY = Math.min(loY, y); hiY = Math.max(hiY, y);
  }
  const scale = [1, 2, 5, 10, 20, 25, 30, 40, 50, 100, 200, 500, 1000, 2000, 5000, 10000]
    .find((n) => (hiX - loX) / n <= box.width - 12 && (hiY - loY) / n <= box.height - 12) ??
    Math.ceil(Math.max((hiX - loX) / (box.width - 12), (hiY - loY) / (box.height - 12)));
  view.camera.scale = 1 / scale;
  view.camera.centerX = (loX + hiX) / 2;
  view.camera.centerY = -(loY + hiY) / 2;
  return { view, scale };
}
