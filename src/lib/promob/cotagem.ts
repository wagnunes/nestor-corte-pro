import type { ExecutiveRun } from "./entities";
import { assemblyPoint, physicalVertices } from "../cnc/technical-assembly";
import { originalDimensionsForElevation, pointOnTechnicalFace } from "../cnc/promob-original-print";
import { printDimensionPlacement, printProjector, technicalPartFaces } from "../cnc/promob-print-geometry";
import { doorAndFrontIndices } from "../cnc/shared-scene";
import { formatMillimeters } from "../cnc/technical-detailing";
import type { PrintPoint, PrintView } from "../cnc/promob-print";
import type { PreviewVector } from "../cnc/promob-preview-features";
import type { ExecutiveDimension, ExecutiveLayout, ExecutiveView } from "./model";
import {
  boundWitness, combinedBounds, floorWitness, GEOMETRY_EPSILON, localCoordinates,
  partBounds, sideThickness, xmlBounds, type BoundSource, type DimensionWitness,
} from "./dimension-evidence";

type Axis = 0 | 1 | 2;
type Span = {
  axis: Axis;
  witnesses: [DimensionWitness, DimensionWitness];
  feature: number;
  side: 1 | -1;
  offset?: number | undefined;
  description?: string;
  nominalMm?: number;
};
type Rule = {
  id: string;
  name: string;
  description: string;
  views: ExecutiveView[];
  optional?: boolean;
  spans(context: DimensionContext, kind: ExecutiveView): Span[];
};
const both: ExecutiveView[] = ["facade", "interior"];
const all: ExecutiveView[] = ["upper", "lower", "top", ...both];
const plan = (kind: ExecutiveView) => kind === "upper" || kind === "lower" || kind === "top";
const span = (axis: Axis, a: DimensionWitness, b: DimensionWitness, feature: number, side: 1 | -1, offset?: number): Span =>
  ({ axis, witnesses: [a, b], feature, side, offset });

function dimensionContext(run: ExecutiveRun) {
  const parts = run.parts.map((part) => ({ part, source: partBounds(part, run) }));
  const overall = combinedBounds(parts.map(({ source }) => source));
  const entities = run.executiveEntities ?? [];
  const cabinetIds = new Set(entities.filter(({ kind }) => kind === "module").map(({ id }) => id));
  const includes = (outer: BoundSource["bounds"], inner: BoundSource["bounds"]) =>
    inner.left >= outer.left - 1 && inner.right <= outer.right + 1 &&
    inner.bottom >= outer.bottom - 1 && inner.top <= outer.top + 1 &&
    inner.back >= outer.back - 1 && inner.front <= outer.front + 1;
  const declared = entities.filter(({ kind }) => kind === "module").map((entity) => ({
    source: xmlBounds(entity, run), parts: parts.filter(({ part }) => part.moduleId === entity.id),
  }));
  const physical = run.cabinetBounds.flatMap((bounds) => {
    const candidates = parts.filter(({ source, part }) => !cabinetIds.has(part.moduleId) && includes(bounds, source.bounds));
    if (!candidates.length) return [];
    const source = combinedBounds(candidates.map(({ source }) => source));
    // The cabinet may already be represented by a declaration, even when some trim overlaps it.
    return Object.keys(bounds).every((key) => Math.abs(bounds[key as keyof typeof bounds] - source.bounds[key as keyof typeof bounds]) <= GEOMETRY_EPSILON)
      ? [{ source, parts: candidates }] : [];
  });
  const cabinets = [...declared, ...physical];
  const nominal = entities.filter(({ kind }) => kind === "module" || kind === "group" || kind === "trim").map((entity) => xmlBounds(entity, run));
  const groups = entities.filter(({ kind }) => kind === "group").map((entity) => xmlBounds(entity, run));
  const sidePanels = parts.flatMap(({ part, source }) => {
    const thickness = sideThickness(part, source, run);
    return thickness ? [{ part, source, thickness }] : [];
  });
  const pick = (source: BoundSource, edge: keyof BoundSource["bounds"], near: PreviewVector) => boundWitness(source, edge, run, near);
  return { run, overall, parts, cabinets, declaredBounds: nominal.length ? combinedBounds(nominal) : overall, groups, sidePanels, pick };
}
type DimensionContext = ReturnType<typeof dimensionContext>;

function chain(context: DimensionContext, values: DimensionWitness[], axis: Axis, feature: number, side: 1 | -1) {
  const at = ({ point }: DimensionWitness) => localCoordinates(point, context.run.facing)[axis];
  const sorted = [...values].sort((a, b) => at(a) - at(b) || Number(!!a.issue) - Number(!!b.issue));
  const unique = sorted.filter((witness, i) => !i || at(witness) - at(sorted[i - 1]!) > GEOMETRY_EPSILON);
  return unique.slice(1).map((witness, i) => span(axis, unique[i]!, witness, feature, side));
}

const near = ({ bounds: b }: BoundSource): PreviewVector => [(b.left + b.right) / 2, b.front, b.top];

function widths(context: DimensionContext, sources: BoundSource[], feature: number, side: 1 | -1) {
  return sources.map((source) => span(0, context.pick(source, "left", near(source)), context.pick(source, "right", near(source)), feature, side));
}

function depth(context: DimensionContext, source: BoundSource, side: 1 | -1, feature = side === 1 ? source.bounds.right : source.bounds.left) {
  const target: PreviewVector = [feature, 0, source.bounds.top];
  return span(1, context.pick(source, "back", target), context.pick(source, "front", target), feature, side);
}

function wallSpans(context: DimensionContext) {
  const { run } = context;
  return (run.walls ?? []).flatMap((wall) => {
    const ring = wall.prism?.outline ?? [];
    return ring.flatMap(([x, y], i): Span[] => {
      const z = wall.prism!.z1, [nx, ny] = ring[(i + 1) % ring.length]!;
      const point: PreviewVector = [x, y, z], end: PreviewVector = [nx, ny, z];
      const a = localCoordinates(point, run.facing), b = localCoordinates(end, run.facing);
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (length < 20 || length > 3000) return [];
      const ref: DimensionWitness = { point, source: "wall", id: wall.id, label: wall.description || wall.name };
      if (Math.abs(a[1] - b[1]) <= GEOMETRY_EPSILON) {
        if (context.cabinets.some(({ source: { bounds } }) => Math.abs(bounds.right - bounds.left - length) <= 2)) return [];
        return [span(0, ref, { ...ref, point: end }, a[1], -1)];
      }
      return Math.abs(a[0] - b[0]) <= GEOMETRY_EPSILON ? [span(1, ref, { ...ref, point: end }, a[0], 1)] : [];
    });
  });
}

function openings(context: DimensionContext): Span[] {
  const { run } = context;
  return context.cabinets.flatMap(({ source: { bounds }, parts }) => {
    const fronts = new Set(doorAndFrontIndices(parts.map(({ part }) => part)));
    const members = parts.filter((_, i) => !fronts.has(i));
    const sides = members.filter(({ part, source: { bounds: b } }) =>
      context.sidePanels.some((side) => side.part === part) && b.top - b.bottom > (bounds.top - bounds.bottom) * .7)
      .sort((a, b) => a.source.bounds.left - b.source.bounds.left);
    const witness = ({ part, source }: (typeof parts)[number], x: number, d: number, z: number) => {
      const point = assemblyPoint(run, x, d, z);
      return technicalPartFaces(part).some((face) => pointOnTechnicalFace(point, face.outer, face.holes ?? []))
        ? { ...source.points[0]!, point } : undefined;
    };
    return sides.slice(1).flatMap((rightSide, i) => {
      const leftSide = sides[i]!;
      const l = leftSide.source.bounds, r = rightSide.source.bounds;
      const x = (l.right + r.left) / 2, back = Math.max(l.back, r.back), front = Math.min(l.front, r.front);
      const bottom = Math.max(l.bottom, r.bottom), top = Math.min(l.top, r.top);
      if (r.left - l.right < 1 || front <= back || top <= bottom) return [];
      const height = bottom + (top - bottom) * .8, depth = (front + back) / 2;
      const a = witness(leftSide, l.right, depth, height), b = witness(rightSide, r.left, depth, height);
      const shelves = members.filter(({ source: { bounds: b } }) =>
        b.top - b.bottom <= 50 && b.left <= x && b.right >= x && b.front - b.back >= (bounds.front - bounds.back) * .45)
        .sort((a, b) => a.source.bounds.bottom - b.source.bounds.bottom);
      return [
        ...(a && b ? [span(0, a, b, height, 1, 0)] : []),
        ...shelves.slice(1).flatMap((upper, j) => {
          const lower = shelves[j]!;
          const low = lower.source.bounds, high = upper.source.bounds;
          const rear = Math.max(back, low.back, high.back), face = Math.min(front, low.front, high.front);
          if (high.bottom - low.top < 1 || face <= rear) return [];
          const d = (rear + face) / 2;
          const a = witness(lower, x, d, low.top), b = witness(upper, x, d, high.bottom);
          return a && b ? [span(2, a, b, x, 1, 0)] : [];
        }),
      ];
    });
  });
}

export const EXECUTIVE_RULES: Rule[] = [
  { id: "largura_total_topo", name: "Largura total", description: "Distância entre os extremos físicos do móvel na vista.", views: all,
    spans: (c, k) => widths(c, [c.overall], plan(k) ? c.overall.bounds.back : c.overall.bounds.top, -1) },
  { id: "cadeia_larguras", name: "Larguras dos módulos", description: "Limites de cada módulo importado.", views: all,
    spans: (c, k) => {
      const feature = plan(k) ? c.overall.bounds.back : c.overall.bounds.top;
      const cabinets = c.cabinets.map(({ source }) => source);
      if (k === "lower") return widths(c, cabinets, feature, -1);
      const aerials = c.run.floor === undefined ? [] : cabinets.filter(({ bounds }) => bounds.bottom - c.run.floor! > 1000);
      const sources = [c.declaredBounds, ...(!plan(k) && aerials.length ? aerials : cabinets)];
      return chain(c, sources.flatMap((source) => [c.pick(source, "left", near(source)), c.pick(source, "right", near(source))]), 0, feature, -1);
    } },
  { id: "profundidade_pontas", name: "Profundidade geral", description: "Frente e fundo físicos do conjunto.", views: ["upper", "lower", "top"],
    spans: (c) => [depth(c, c.overall, 1)] },
  { id: "largura_modulo_grupo", name: "Profundidades específicas", description: "Profundidades distintas na planta.", views: ["lower"],
    spans: (c) => {
      const distinct = [c.overall.bounds.front - c.overall.bounds.back];
      return c.cabinets.flatMap(({ source }) => {
        const b = source.bounds, value = b.front - b.back;
        if (distinct.some((other) => Math.abs(value - other) <= GEOMETRY_EPSILON)) return [];
        distinct.push(value);
        return [depth(c, source, -1, (b.left + b.right) / 2)];
      });
    } },
  { id: "faces_parede", name: "Faces da parede", description: "Arestas horizontal e vertical da planta da parede importada.", views: ["lower"], optional: true, spans: wallSpans },
  { id: "recuo_parede", name: "Arestas da parede", description: "Arestas da parede no eixo de profundidade atrás dos aéreos.", views: ["upper"],
    spans: (c) => wallSpans(c).filter((s) => s.axis === 1 && s.feature >= c.overall.bounds.left - 1 && s.feature <= c.overall.bounds.right + 1) },
  { id: "cadeia_alturas", name: "Níveis de montagem", description: "Piso e limites de módulos, tampos, nichos e rodapés encontrados no arquivo.", views: both,
    spans: (c) => {
      const sources = [c.overall, ...(c.groups.length ? c.groups : c.cabinets.map(({ source }) => source))];
      const witnesses = sources.flatMap((source) => [c.pick(source, "bottom", near(source)), c.pick(source, "top", near(source))]);
      const floor = floorWitness(c.run, near(c.overall));
      if (floor) witnesses.push(floor);
      for (const { part, source } of c.parts) {
        if (/^(?:rodap[eé]|tampo|nicho)(?:[ _-]|$)/i.test(part.description.trim() || part.name)) {
          witnesses.push(c.pick(source, "top", near(source)));
          if (/nicho/i.test(part.description || part.name)) witnesses.push(c.pick(source, "bottom", near(source)));
        }
      }
      return chain(c, witnesses, 2, c.overall.bounds.right, 1);
    } },
  { id: "altura_total_conjunto", name: "Altura total do móvel", description: "Do piso importado ou da base física até o topo da montagem.", views: ["facade"],
    spans: (c) => {
      const b = c.overall;
      const base = floorWitness(c.run, near(b)) ?? c.pick(b, "bottom", near(b));
      return [span(2, base, c.pick(b, "top", near(b)), b.bounds.right, 1)];
    } },
  { id: "largura_base", name: "Largura dos módulos inferiores", description: "Largura individual dos módulos inferiores.", views: both,
    spans: (c) => c.run.floor === undefined ? [] : c.cabinets.flatMap(({ source }) =>
      source.bounds.bottom - c.run.floor! <= 1000 ? widths(c, [source], source.bounds.bottom, 1) : []) },
  { id: "altura_total_parede", name: "Altura da parede", description: "Altura real do prisma da parede de apoio.", views: ["interior"],
    spans: (c) => (c.run.walls ?? []).flatMap((wall) => {
      if (!wall.prism?.outline.length) return [];
      const [x, y] = wall.prism.outline[0]!, { z0, z1 } = wall.prism;
      const witness: DimensionWitness = { point: [x, y, z0], source: "wall", id: wall.id, label: wall.description || wall.name };
      return [span(2, witness, { ...witness, point: [x, y, z1] }, c.overall.bounds.left, -1)];
    }) },
  { id: "piso_ate_modulo_alto", name: "Piso até os aéreos", description: "Base dos aéreos em relação ao piso importado.", views: ["interior"],
    spans: (c) => {
      const floor = floorWitness(c.run, near(c.overall));
      if (!floor) return [];
      const sources = c.groups.length ? c.groups : c.cabinets.map(({ source }) => source);
      const aerials = sources.filter(({ bounds }) => bounds.bottom - floor.point[2] > 1000).sort((a, b) => a.bounds.bottom - b.bounds.bottom);
      return aerials.length ? [span(2, floor, c.pick(aerials[0]!, "bottom", near(c.overall)), c.overall.bounds.left, -1)] : [];
    } },
  { id: "deslocamento_entre_grupos", name: "Deslocamento entre níveis", description: "Faces esquerdas dos módulos em níveis diferentes.", views: ["interior"], optional: true,
    spans: (c) => {
      const sources = c.groups.length ? c.groups : c.cabinets.map(({ source }) => source);
      return sources.flatMap((a, i) => sources.slice(i + 1).filter((b) => Math.abs(a.bounds.bottom - b.bounds.bottom) > 120)
        .map((b) => span(0, c.pick(a, "left", near(a)), c.pick(b, "left", near(b)), Math.min(a.bounds.bottom, b.bounds.bottom), 1)));
    } },
  { id: "largura_modulo_interna", name: "Larguras internas", description: "Larguras dos módulos na elevação interna.", views: ["interior"], optional: true,
    spans: (c) => c.cabinets.flatMap(({ source }) => widths(c, [source], (source.bounds.bottom + source.bounds.top) / 2, 1).map((s) => ({ ...s, offset: 0 }))) },
  { id: "vaos_internos", name: "Vãos livres", description: "Faces internas de laterais e prateleiras do mesmo módulo.", views: ["interior"], spans: openings },
  { id: "espessura_tamponamento", name: "Espessuras das laterais", description: "Distância perpendicular entre faces opostas do mesmo painel.", views: all,
    spans: (c, k) => {
      const panels = [...c.sidePanels].sort((a, b) => Number(!!a.thickness[0].issue) - Number(!!b.thickness[0].issue) || a.source.bounds.left - b.source.bounds.left);
      const seen = new Map<string, number[]>();
      return panels.flatMap(({ part, source, thickness }) => {
        const b = source.bounds, width = b.right - b.left;
        const bucket = k === "interior" ? part.moduleId || part.id : "";
        const distinct = seen.get(bucket) ?? [];
        if (distinct.some((value) => Math.abs(width - value) <= GEOMETRY_EPSILON)) return [];
        distinct.push(width);
        seen.set(bucket, distinct);
        const code = /(?:^|[_-])(\d+(?:[.,]\d+)?)mm(?=[_-]|$)/i.exec(part.name);
        const nominal = code ? Number(code[1]!.replace(",", ".")) : NaN;
        const nominalMm = nominal > 0 && Math.abs(width - nominal) <= 1 ? nominal : undefined;
        const feature = plan(k) ? b.back : b.top;
        return [{ ...span(0, thickness[0], thickness[1], feature, -1, k === "interior" ? 0 : undefined),
          description: `Espessura lateral · ${thickness[0].label}`, ...(nominalMm !== undefined && { nominalMm }) }];
      });
    } },
  { id: "original_promob", name: "Cotas originais do Promob", description: "Cotas salvas no projeto com testemunhas conferidas.", views: both, spans: () => [] },
];

export const DEFAULT_DISABLED_EXECUTIVE_RULES = EXECUTIVE_RULES.filter((rule) => rule.optional).map((rule) => rule.id);

export const executiveDimensionLabelWidth = (label: string) => label.length * 1.7 + 1.5;

export function executiveDimensionPlacement(dimension: ExecutiveDimension) {
  const placement = printDimensionPlacement(dimension);
  const [x, y] = dimension.labelOffset ?? [0, 0];
  const label: PrintPoint = [placement.middle[0] + x, placement.middle[1] + y];
  return { ...placement, label };
}

type PaperRect = { left: number; top: number; right: number; bottom: number };
const overlaps = (a: PaperRect, b: PaperRect) =>
  a.left < b.right - 0.05 && b.left < a.right - 0.05 && a.top < b.bottom - 0.05 && b.top < a.bottom - 0.05;

export function executiveDimensionLabelBounds(dimension: ExecutiveDimension): PaperRect {
  const { label: [x, y], readableAngle } = executiveDimensionPlacement(dimension);
  const angle = readableAngle * Math.PI / 180;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const halfWidth = executiveDimensionLabelWidth(dimension.label) / 2;
  const center = [x + 2 * sin, y - 2 * cos];
  const width = Math.abs(cos) * halfWidth + 2 * Math.abs(sin);
  const height = Math.abs(sin) * halfWidth + 2 * Math.abs(cos);
  return { left: center[0]! - width, top: center[1]! - height, right: center[0]! + width, bottom: center[1]! + height };
}

function dimensionLineBounds(dimension: ExecutiveDimension): PaperRect {
  const { start, end } = printDimensionPlacement(dimension);
  return {
    left: Math.min(start[0], end[0]) - 0.2, right: Math.max(start[0], end[0]) + 0.2,
    top: Math.min(start[1], end[1]) - 0.2, bottom: Math.max(start[1], end[1]) + 0.2,
  };
}

const totalRule = (rule: string) => ["largura_total_topo", "altura_total_conjunto", "altura_total_parede"].includes(rule);
function outwardAxis(dimension: ExecutiveDimension) {
  const angle = dimension.angle * Math.PI / 180;
  const axis = Math.abs(Math.cos(angle)) > Math.abs(Math.sin(angle)) ? 0 : 1;
  const sign = Math.sign(axis === 0 ? Math.cos(angle) : Math.sin(angle));
  return { axis, sign, coordinate: dimension.start[axis] * sign, key: `${axis}:${sign}` };
}

/** Cotas internas mantêm suas testemunhas. As externas compartilham faixas no
 * papel e reservam espaço também para o texto; totais ficam na última faixa. */
export function stackExecutiveDimensions(dimensions: readonly ExecutiveDimension[]): ExecutiveDimension[] {
  const boundary = new Map<string, number>();
  for (const dimension of dimensions) {
    if (dimension.offset === 0) continue;
    const { key, coordinate } = outwardAxis(dimension);
    boundary.set(key, Math.max(coordinate, boundary.get(key) ?? -Infinity));
  }
  const usedLanes = new Map<string, number>();
  const result = new Map<ExecutiveDimension, ExecutiveDimension>();
  const labels: PaperRect[] = [];
  const internalLines = new Map(dimensions.filter((dimension) => dimension.offset === 0)
    .map((dimension) => [dimension, dimensionLineBounds(dimension)]));
  const lines = [...internalLines.values()];
  const ordered = [...dimensions].sort((a, b) =>
    Number(a.offset !== 0) - Number(b.offset !== 0) ||
    Number(totalRule(a.rule)) - Number(totalRule(b.rule)) || a.valueMm - b.valueMm);
  for (const dimension of ordered) {
    let selected: ExecutiveDimension | undefined;
    if (dimension.offset === 0) {
      const { start, end } = dimension;
      const length = Math.hypot(end[0] - start[0], end[1] - start[1]);
      const unit: PrintPoint = length ? [(end[0] - start[0]) / length, (end[1] - start[1]) / length] : [1, 0];
      const shifts: PrintPoint[] = [[0, 0]];
      const maxShift = Math.max(0, (length - executiveDimensionLabelWidth(dimension.label)) / 2);
      for (let t = 4; t <= maxShift; t += 4) {
        shifts.push([unit[0] * t, unit[1] * t], [-unit[0] * t, -unit[1] * t]);
      }
      for (const distance of [5, -5, 10, -10, 15, -15]) shifts.push([-unit[1] * distance, unit[0] * distance]);
      for (const labelOffset of shifts) {
        const candidate = { ...dimension, labelOffset };
        const label = executiveDimensionLabelBounds(candidate);
        if (!labels.some((other) => overlaps(label, other)) &&
            !lines.some((other) => other !== internalLines.get(dimension) && overlaps(label, other))) {
          selected = candidate;
          break;
        }
      }
      // Uma cota interna sem posição legível fica fora desta vista; o
      // operador pode liberar espaço desligando outra regra.
      if (!selected) continue;
    } else {
      const { key, coordinate, axis } = outwardAxis(dimension);
      const firstLane = totalRule(dimension.rule) ? (usedLanes.get(key) ?? -1) + 1 : 0;
      const base = boundary.get(key)! - coordinate + 6;
      for (let lane = firstLane; lane < firstLane + 64; lane++) {
        const candidate = { ...dimension, offset: base + lane * 6 };
        const line = dimensionLineBounds(candidate);
        const label = executiveDimensionLabelBounds(candidate);
        if (labels.some((other) => overlaps(label, other) || overlaps(line, other)) ||
            lines.some((other) => overlaps(label, other))) continue;
        // Segmentos adjacentes podem compartilhar a marca da testemunha.
        const overlapsLane = lines.some((other) => axis === 0
          ? Math.abs(line.left - other.left) < 0.05 && Math.min(line.bottom, other.bottom) - Math.max(line.top, other.top) > 0.45
          : Math.abs(line.top - other.top) < 0.05 && Math.min(line.right, other.right) - Math.max(line.left, other.left) > 0.45);
        if (overlapsLane) continue;
        selected = candidate;
        usedLanes.set(key, Math.max(lane, usedLanes.get(key) ?? -1));
        break;
      }
      if (!selected) continue;
      lines.push(dimensionLineBounds(selected));
    }
    labels.push(executiveDimensionLabelBounds(selected));
    result.set(dimension, selected);
  }
  return dimensions.flatMap((dimension) => {
    const placed = result.get(dimension);
    return placed ? [placed] : [];
  });
}

/** Enquadramento em mm de papel, incluindo traços, testemunhas e texto rotacionado. */
export function executiveDrawingBounds(vertices: readonly (readonly [number, number, ...number[]])[], dimensions: readonly ExecutiveDimension[]) {
  const bounds = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  function include(x: number, y: number, pad = 0) {
    bounds.left = Math.min(bounds.left, x - pad);
    bounds.right = Math.max(bounds.right, x + pad);
    bounds.top = Math.min(bounds.top, y - pad);
    bounds.bottom = Math.max(bounds.bottom, y + pad);
  }
  for (const [x, y] of vertices) include(x, y, 0.2);
  for (const dimension of dimensions) {
    const { start, end } = printDimensionPlacement(dimension);
    include(...start, 0.8);
    include(...end, 0.8);
    if (dimension.extensions) {
      for (const [x, y] of dimension.witnesses ?? [dimension.start, dimension.end]) include(x, y, 0.2);
    }
    const label = executiveDimensionLabelBounds(dimension);
    include(label.left, label.top);
    include(label.right, label.bottom);
  }
  return bounds;
}

export function sameExecutiveDimension(a: ExecutiveDimension, b: ExecutiveDimension): boolean {
  return a.rule === b.rule && !!a.evidence && !!b.evidence && a.evidence.axis === b.evidence.axis &&
    a.evidence.witnesses.every((w, i) => {
      const other = b.evidence!.witnesses[i]!;
      return w.id === other.id && w.point.every((value, axis) => Math.abs(value - other.point[axis]!) <= GEOMETRY_EPSILON);
    });
}

export function buildExecutiveLayout(run: ExecutiveRun, kind: ExecutiveView,
  disabled: readonly string[] = DEFAULT_DISABLED_EXECUTIVE_RULES, omit?: readonly ExecutiveDimension[]): ExecutiveLayout {
  const b = run.bounds, isPlan = plan(kind), box = { x: 0, y: 0, width: 277, height: 139 };
  const target = assemblyPoint(run, (b.left + b.right) / 2, (b.back + b.front) / 2, (b.bottom + b.top) / 2);
  const distance = Math.max(1000, Math.hypot(b.right - b.left, b.top - b.bottom));
  const view: PrintView = { box, camera: { target, eye: isPlan ? [target[0], target[1], target[2] + distance] :
    [target[0] + run.facing[0] * distance, target[1] + run.facing[1] * distance, target[2]],
    up: isPlan ? [-run.facing[0], -run.facing[1], 0] : [0, 0, 1], centerX: 0, centerY: 0, scale: 1 } };
  const vertices = [
    ...run.parts.flatMap(physicalVertices),
    ...(run.surfaces ?? []).flatMap(({ outline }) => outline),
    ...(run.executiveEntities ?? []).filter(({ kind: entityKind }) => entityKind === "context").flatMap(({ vertices }) => vertices),
  ];
  if (isPlan) vertices.push(...(run.walls ?? []).flatMap(physicalVertices));
  else if (run.floor !== undefined) {
    vertices.push(assemblyPoint(run, b.left - 80, b.front, run.floor), assemblyPoint(run, b.right + 80, b.front, run.floor));
  }

  const context = dimensionContext(run);
  const spansFor = (viewKind: ExecutiveView) => EXECUTIVE_RULES.flatMap((rule) =>
    rule.views.includes(viewKind) && !disabled.includes(rule.id)
      ? rule.spans(context, viewKind).map((span) => ({ ...span, rule })) : []);
  const activeSpans = spansFor(kind);
  const pairedSpans = isPlan ? [] : spansFor(kind === "facade" ? "interior" : "facade");
  const buildDimensions = (view: PrintView, spans: typeof activeSpans, omit?: readonly ExecutiveDimension[]) => {
    const projector = printProjector(view);
    const projectPoint = (point: PreviewVector): PrintPoint => {
      const [x, y] = projector(point);
      return [x, y];
    };
    const dimensions: ExecutiveDimension[] = [];
    for (const { rule, witnesses, axis, feature, side, offset, description, nominalMm } of spans) {
      if (witnesses.some(({ issue }) => issue)) continue;
      const [a, b] = witnesses.map(({ point }) => localCoordinates(point, run.facing)[axis]);
      const valueMm = Math.abs(b! - a!);
      if (valueMm < 1) continue;
      const linePoint = (value: number) => projectPoint(axis === 0
        ? assemblyPoint(run, value, isPlan ? feature : run.bounds.front, isPlan ? run.bounds.top : feature)
        : assemblyPoint(run, feature, isPlan ? value : run.bounds.front, isPlan ? run.bounds.top : value));
      dimensions.push({ start: linePoint(a!), end: linePoint(b!), label: formatMillimeters(valueMm, false), valueMm,
        rule: rule.id, origin: witnesses.some(({ source }) => source === "xml") ? "declared" : "geometry",
        evidence: { witnesses, axis: (["largura", "profundidade", "altura"] as const)[axis], ...(nominalMm !== undefined && { nominalMm }) }, witnesses: witnesses.map(({ point }) => projectPoint(point)) as [PrintPoint, PrintPoint],
        description: description ?? rule.name, angle: axis === 0 ? side * 90 : side === 1 ? 0 : 180,
        offset: offset ?? 22 * 25.4 / 72, tick: 0.7, extensions: offset !== 0, textAngle: null });
    }
    if (!isPlan && !disabled.includes("original_promob")) {
      const original = originalDimensionsForElevation(run, run.originalDimensions ?? [], projector, true);
      dimensions.unshift(...original.map(({ source, partIds, ...d }): ExecutiveDimension => ({
        ...d, rule: "original_promob", origin: "original", valueMm: source.measured,
        evidence: { originalId: source.id, axis: source.axis === "Z" ? "altura" : "largura", witnesses: [source.start3d, source.end3d].map((point, i) => {
          const part = run.parts.find(({ id }) => id === partIds[i])!;
          return { point, source: "part", id: part.id, label: part.description || part.name, moduleId: part.moduleId };
        }) as [DimensionWitness, DimensionWitness] },
        witnesses: [projectPoint(source.start3d), projectPoint(source.end3d)], offset: 22 * 25.4 / 72, tick: 0.7,
      })));
    }
    if (omit?.length) {
      for (let i = dimensions.length - 1; i >= 0; i--) {
        if (omit.some((other) => sameExecutiveDimension(dimensions[i]!, other))) dimensions.splice(i, 1);
      }
    }
    const samePoint = (a: PrintPoint, b: PrintPoint) => Math.hypot(a[0] - b[0], a[1] - b[1]) / view.camera.scale < GEOMETRY_EPSILON;
    const priority = (rule: string) => totalRule(rule) ? 2 : rule === "espessura_tamponamento" ? 1 : 0;
    dimensions.sort((a, b) => priority(b.rule) - priority(a.rule));
    const unique = dimensions.filter((d, i, all) => !all.slice(0, i).some((other) => {
      if (sameExecutiveDimension(d, other)) return true;
      if ((samePoint(d.start, other.start) && samePoint(d.end, other.end)) ||
          (samePoint(d.end, other.start) && samePoint(d.start, other.end))) return true;
      return false;
    }));
    const counts = new Map<string, number>();
    let visibleInside = 0;
    const room = run.modules.length > 1 ? unique.filter((dimension) => {
      if (dimension.offset !== 0) return true;
      const [a, b] = dimension.evidence!.witnesses;
      const key = a.moduleId && a.moduleId === b.moduleId ? a.moduleId : "";
      const current = counts.get(key) ?? 0;
      if (current >= 2 || visibleInside >= 12) return false;
      counts.set(key, current + 1);
      visibleInside++;
      return true;
    }) : unique;
    const dimensionsOnPaper = stackExecutiveDimensions(room);
    const overflow = unique.filter((d) => !dimensionsOnPaper.some((placed) => placed.evidence === d.evidence));
    return { dimensionsOnPaper, overflow };
  };

  const scales = [1, 2, 5, 10, 20, 25, 30, 40, 50, 100, 200, 500, 1000, 2000, 5000];
  let dimensions: ExecutiveDimension[] = [];
  let overflow: ExecutiveDimension[] = [];
  let denominator = scales.at(-1)!;
  let fitsPaper = false;
  let dx = 0, dy = 0;
  for (const scale of scales) {
    denominator = scale;
    view.camera.scale = 1 / scale;
    view.camera.centerX = 0;
    view.camera.centerY = 0;
    const projector = printProjector(view);
    const projected = vertices.map(projector);
    const drawing = executiveDrawingBounds(projected, []);
    if (scale !== scales.at(-1) && (drawing.right - drawing.left > box.width - 4 ||
        drawing.bottom - drawing.top > box.height - 4)) continue;
    ({ dimensionsOnPaper: dimensions, overflow } = buildDimensions(view, activeSpans, omit));
    // As duas elevações usam a mesma escala e posição para facilitar a comparação.
    const fittingDimensions = isPlan ? dimensions : [...dimensions,
      ...buildDimensions(view, pairedSpans).dimensionsOnPaper];
    const envelope = executiveDrawingBounds(projected, fittingDimensions);
    dx = box.width / 2 - (envelope.left + envelope.right) / 2;
    dy = box.height / 2 - (envelope.top + envelope.bottom) / 2;
    fitsPaper = envelope.right - envelope.left <= box.width - 4 &&
      envelope.bottom - envelope.top <= box.height - 4;
    if (fitsPaper) break;
  }
  view.camera.centerX = -dx * denominator;
  view.camera.centerY = dy * denominator;
  const move = ([x, y]: PrintPoint): PrintPoint => [x + dx, y + dy];
  const pending = [...new Map(context.parts.flatMap(({ source }) => source.points[0]?.issue
    ? [[source.points[0].id, source.points[0]] as const] : [])).values()];
  return { view, run, denominator, fitsPaper, pending, overflow, hiddenInternalDimensions: overflow.length, dimensions: dimensions.map((d) => ({
    ...d, start: move(d.start), end: move(d.end),
    ...(d.witnesses ? { witnesses: [move(d.witnesses[0]), move(d.witnesses[1])] } : {}),
  })) };
}
