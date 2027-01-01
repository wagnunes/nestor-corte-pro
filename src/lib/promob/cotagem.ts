import { entityBounds, type ExecutiveRun } from "./entities";
import { assemblyBounds, assemblyPoint, hasUnverifiedTechnicalGeometry, physicalVertices, type AssemblyRun } from "../cnc/technical-assembly";
import { originalDimensionsForElevation } from "../cnc/promob-original-print";
import { printDimensionPlacement, printProjector } from "../cnc/promob-print-geometry";
import { formatMillimeters } from "../cnc/technical-detailing";
import type { PrintPoint, PrintView } from "../cnc/promob-print";
import type { ExecutiveDimension, ExecutiveLayout, ExecutiveView } from "./model";

type Span = { axis: "h" | "v"; a: number; b: number; feature: number; side: 1 | -1; offset?: number };
type Rule = { id: string; name: string; description: string; views: ExecutiveView[]; optional?: boolean; spans(run: ExecutiveRun, kind: ExecutiveView): Span[] };
const both: ExecutiveView[] = ["facade", "interior"];
const all: ExecutiveView[] = ["upper", "lower", ...both];
const horizontal = (a: number, b: number, feature: number, side: 1 | -1 = -1): Span => ({ axis: "h", a, b, feature, side });
const vertical = (a: number, b: number, feature: number, side: 1 | -1 = 1): Span => ({ axis: "v", a, b, feature, side });
const levels = (values: number[]) => values.sort((a, b) => a - b).filter((v, i, list) => !i || v - list[i - 1]! > 0.01);
const chain = (values: number[], feature: number, axis: "h" | "v", side: 1 | -1): Span[] =>
  levels(values).slice(1).map((b, i, list) => ({ a: i ? list[i - 1]! : Math.min(...values), b, feature, axis, side }));
const plan = (kind: ExecutiveView) => kind === "upper" || kind === "lower";
const top = (run: ExecutiveRun, kind: ExecutiveView) => plan(kind) ? run.bounds.back : run.bounds.top;
function openings(run: ExecutiveRun): Span[] {
  const results: Span[] = [];
  for (const cabinet of run.cabinetBounds) {
    const nominal = (run.executiveEntities ?? []).filter((e) => e.kind === "panel").map((e) => entityBounds(e, run.facing));
    const parts = (nominal.length ? nominal : run.parts.map((part) => assemblyBounds([part], run.facing))).filter((b) =>
      b.left < cabinet.right - 0.01 && b.right > cabinet.left + 0.01 && b.bottom >= cabinet.bottom - 1 && b.top <= cabinet.top + 1);
    const sides = parts.filter((b) => b.right - b.left <= 50 && b.top - b.bottom > (cabinet.top - cabinet.bottom) * 0.7)
      .sort((a, b) => a.left - b.left);
    for (let i = 1; i < sides.length; i++) {
      const left = sides[i - 1]!.right, right = sides[i]!.left;
      if (right - left < 1) continue;
      const x = (left + right) / 2;
      // Back panels do not obstruct shelf openings; only real horizontal panels crossing this column do.
      const shelves = parts.filter((b) => b.top - b.bottom <= 50 && b.left <= x && b.right >= x && b.front - b.back >= (cabinet.front - cabinet.back) * 0.45)
        .sort((a, b) => a.bottom - b.bottom);
      for (let j = 1; j < shelves.length; j++) {
        const low = shelves[j - 1]!.top, high = shelves[j]!.bottom;
        if (high - low >= 1) results.push({ ...vertical(low, high, x), offset: 0 });
      }
      results.push({ ...horizontal(left, right, cabinet.bottom + (cabinet.top - cabinet.bottom) * 0.8, 1), offset: 0 });
    }
  }
  return results;
}
function declaredBounds(run: ExecutiveRun) {
  const bounds = (run.executiveEntities ?? []).filter((e) => ["module", "group", "trim"].includes(e.kind)).map((e) => entityBounds(e, run.facing));
  return bounds.length ? { ...run.bounds, left: Math.min(...bounds.map((b) => b.left)), right: Math.max(...bounds.map((b) => b.right)) } : run.bounds;
}
function declaredGroups(run: ExecutiveRun) {
  return (run.executiveEntities ?? []).filter((e) => e.kind === "group").map((e) => entityBounds(e, run.facing));
}
const sameSpan = (a: number, b: number, c: number, d: number) =>
  Math.abs(Math.min(a, b) - Math.min(c, d)) < 0.01 && Math.abs(Math.max(a, b) - Math.max(c, d)) < 0.01;

export const EXECUTIVE_RULES: Rule[] = [
  { id: "largura_total_topo", name: "Largura total", description: "Extremos reais do conjunto no eixo horizontal da vista.", views: all,
    spans: (r, k) => [horizontal(declaredBounds(r).left, declaredBounds(r).right, top(r, k))] },
  { id: "cadeia_larguras", name: "Larguras dos módulos", description: "Limites de cada módulo e tamponamento, sem distribuir folgas artificiais.", views: all,
    spans: (r, k) => {
      if (k === "lower") return r.cabinetBounds.map((b) => horizontal(b.left, b.right, r.bounds.back));
      const cabinets = !plan(k) && r.floor !== undefined && r.cabinetBounds.some((b) => b.bottom - r.floor! > 1000)
        ? r.cabinetBounds.filter((b) => b.bottom - r.floor! > 1000) : r.cabinetBounds;
      const b = declaredBounds(r);
      return chain([b.left, b.right, ...cabinets.flatMap((b) => [b.left, b.right])], top(r, k), "h", -1);
    } },
  { id: "profundidade_pontas", name: "Profundidades nas pontas", description: "Envelope físico do conjunto, incluindo as frentes importadas.", views: ["upper", "lower"],
    spans: (r, kind) => {
      const trims = (r.executiveEntities ?? []).filter((e) => e.kind === "trim").map((e) => entityBounds(e, r.facing))
        .filter((b) => b.right - b.left <= 50).sort((a, b) => a.left - b.left);
      if (kind === "upper" && trims.length > 1) return [vertical(trims[0]!.back, trims[0]!.front, trims[0]!.left, -1),
        vertical(trims.at(-1)!.back, trims.at(-1)!.front, trims.at(-1)!.right)];
      if (kind === "lower") return [vertical(r.bounds.back, r.bounds.front, r.bounds.right)];
      const groups = declaredGroups(r);
      const b = groups[0] ?? r.bounds;
      return [vertical(b.back, b.front, b.left, -1), vertical(b.back, b.front, b.right)];
    } },
  { id: "largura_modulo_grupo", name: "Profundidades específicas", description: "Frentes e fundos de módulos que diferem da profundidade geral do balcão.", views: ["lower"],
    spans: (r) => {
      const distinct = [r.bounds];
      return r.cabinetBounds.flatMap((b) => {
        if (distinct.some((other) => sameSpan(b.back, b.front, other.back, other.front))) return [];
        distinct.push(b);
        return [vertical(b.back, b.front, (b.left + b.right) / 2, -1)];
      });
    } },
  { id: "faces_parede", name: "Faces da parede", description: "Cotas de contexto para conferência das arestas importadas.", views: ["lower"], optional: true,
    spans: (r) => (r.walls ?? []).flatMap((wall) => (wall.prism?.outline ?? []).flatMap(([x, y], i, ring) => {
      const end = ring[(i + 1) % ring.length]!;
      const local = ([a, b]: PrintPoint): PrintPoint => [-r.facing[1] * a + r.facing[0] * b, r.facing[0] * a + r.facing[1] * b];
      const a = local([x, y]), b = local(end);
      const length = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (length < 20 || length > 3000) return [];
      if (Math.abs(a[1] - b[1]) < 0.01) {
        if (r.cabinetBounds.some((m) => Math.abs(m.right - m.left - length) <= 2)) return [];
        return [horizontal(a[0], b[0], a[1])];
      }
      return Math.abs(a[0] - b[0]) < 0.01 ? [vertical(a[1], b[1], a[0])] : [];
    })) },
  { id: "recuo_parede", name: "Recuos da parede", description: "Arestas reais da parede no eixo de profundidade atrás dos aéreos.", views: ["upper"],
    spans: (r) => EXECUTIVE_RULES.find((rule) => rule.id === "faces_parede")!.spans(r, "lower")
      .filter((span) => span.axis === "v" && span.feature >= r.bounds.left - 1 && span.feature <= r.bounds.right + 1)
      .map((span) => ({ ...span, offset: 9 * 25.4 / 72 })) },
  { id: "cadeia_alturas", name: "Cadeia de alturas", description: "Cadeia entre limites verticais dos módulos e fechamento.", views: both,
    spans: (r, k) => chain([r.bounds.bottom, r.bounds.top, ...(k === "interior" && r.floor !== undefined ? [r.floor] : []),
      ...(declaredGroups(r).length ? declaredGroups(r) : r.cabinetBounds).flatMap((b) => [b.bottom, b.top])], r.bounds.right, "v", 1) },
  { id: "largura_base", name: "Largura dos módulos inferiores", description: "Largura individual dos módulos até 1000 mm do piso comprovado.", views: both,
    spans: (r) => r.floor === undefined ? [] : r.cabinetBounds.filter((b) => b.bottom - r.floor! <= 1000).map((b) => horizontal(b.left, b.right, b.bottom, 1)) },
  { id: "altura_total_parede", name: "Altura da parede", description: "Altura real da parede de apoio, lida no prisma importado.", views: ["interior"],
    spans: (r) => (r.walls ?? []).flatMap((w) => w.prism ? [vertical(w.prism.z0, w.prism.z1, r.bounds.left, -1)] : []) },
  { id: "piso_ate_modulo_alto", name: "Piso até os aéreos", description: "Altura da base dos aéreos em relação ao piso comprovado.", views: ["interior"],
    spans: (r) => r.floor === undefined ? [] : (declaredGroups(r).length ? declaredGroups(r) : r.cabinetBounds).filter((b) => b.bottom - r.floor! > 1000).map((b) => vertical(r.floor!, b.bottom, r.bounds.left, -1)) },
  { id: "deslocamento_entre_grupos", name: "Deslocamento entre níveis", description: "Distância entre laterais esquerdas dos módulos em níveis diferentes.", views: ["interior"], optional: true,
    spans: (r) => (declaredGroups(r).length ? declaredGroups(r) : r.cabinetBounds).flatMap((a, i, all) => all.slice(i + 1).filter((b) => Math.abs(a.bottom - b.bottom) > 120)
      .map((b) => horizontal(a.left, b.left, Math.min(a.bottom, b.bottom), 1))) },
  { id: "largura_modulo_interna", name: "Larguras internas", description: "Larguras dos módulos posicionadas dentro da elevação.", views: ["interior"],
    spans: (r) => r.cabinetBounds.map((b) => ({ ...horizontal(b.left, b.right, b.bottom + (b.top - b.bottom) * 0.6, 1), offset: 0 })) },
  { id: "vaos_internos", name: "Vãos livres", description: "Faces internas de laterais e prateleiras; fundos não contam como obstáculos horizontais.", views: ["interior"], spans: openings },
  { id: "espessura_tamponamento", name: "Espessuras dos tamponamentos", description: "Espessura física dos painéis estruturais verticais importados.", views: ["interior"],
    spans: (r) => {
      const trims = (r.executiveEntities ?? []).filter((e) => e.kind === "trim").map((e) => entityBounds(e, r.facing))
        .filter((b) => b.right - b.left <= 50);
      if (!trims.length) return (r.structuralParts ?? []).flatMap((p) => {
        const b = assemblyBounds([p], r.facing);
        return b.right - b.left <= 50 ? [{ ...horizontal(b.left, b.right, b.top), offset: 0 }] : [];
      });
      return trims.flatMap((a, i) => [{ ...horizontal(a.left, a.right, a.top), offset: 0 },
        ...trims.slice(i + 1).filter((b) => Math.abs(a.right - b.left) < .01 && Math.abs(a.top - b.top) < .01)
          .map((b) => ({ ...horizontal(a.left, b.right, a.top), offset: 0 }))]);
    } },
  { id: "original_promob", name: "Cotas originais do Promob", description: "Texto original somente quando suas testemunhas correspondem à geometria e ao eixo da vista.", views: both, spans: () => [] },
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

const totalRule = (rule: string) => ["largura_total_topo", "altura_total_parede"].includes(rule);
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
    let selected = dimension;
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
      if (selected === dimension) continue;
    } else {
      const { key, coordinate, axis } = outwardAxis(dimension);
      const firstLane = totalRule(dimension.rule) ? (usedLanes.get(key) ?? -1) + 1 : 0;
      const base = boundary.get(key)! - coordinate + 6;
      for (let lane = firstLane; lane < firstLane + 64; lane++) {
        const candidate = { ...dimension, offset: base + lane * 6 };
        const line = dimensionLineBounds(candidate);
        const label = executiveDimensionLabelBounds(candidate);
        selected = candidate;
        if (labels.some((other) => overlaps(label, other) || overlaps(line, other)) ||
            lines.some((other) => overlaps(label, other))) continue;
        // Segmentos adjacentes podem compartilhar a marca da testemunha.
        const overlapsLane = lines.some((other) => axis === 0
          ? Math.abs(line.left - other.left) < 0.05 && Math.min(line.bottom, other.bottom) - Math.max(line.top, other.top) > 0.45
          : Math.abs(line.top - other.top) < 0.05 && Math.min(line.right, other.right) - Math.max(line.left, other.left) > 0.45);
        if (overlapsLane) continue;
        usedLanes.set(key, Math.max(lane, usedLanes.get(key) ?? -1));
        break;
      }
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

export function buildExecutiveLayout(run: ExecutiveRun, kind: ExecutiveView, disabled: readonly string[] = DEFAULT_DISABLED_EXECUTIVE_RULES): ExecutiveLayout {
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

  const buildDimensions = (view: PrintView, kind: ExecutiveView, denominator: number) => {
    const projector = printProjector(view);
    const project = (u: number, v: number): PrintPoint => {
      const point = isPlan ? assemblyPoint(run, u, v, b.top) : assemblyPoint(run, u, b.front, v);
      const [x, y] = projector(point); return [x, y];
    };
    const dimensions: ExecutiveDimension[] = [];
    if (!hasUnverifiedTechnicalGeometry(run.parts)) {
      for (const rule of EXECUTIVE_RULES) {
        if (!rule.views.includes(kind) || disabled.includes(rule.id)) continue;
        for (const span of rule.spans(run, kind)) {
          const valueMm = Math.abs(span.b - span.a);
          if (valueMm < 1) continue;
          const start = span.axis === "h" ? project(span.a, span.feature) : project(span.feature, span.a);
          const end = span.axis === "h" ? project(span.b, span.feature) : project(span.feature, span.b);
          dimensions.push({ start, end, label: formatMillimeters(valueMm, false), valueMm, rule: rule.id, origin: run.executiveEntities?.length && rule.id !== "vaos_internos" && rule.id !== "espessura_tamponamento" ? "declared" : "geometry",
            description: rule.name, angle: span.axis === "h" ? span.side * 90 : span.side === 1 ? 0 : 180,
            offset: span.offset ?? 22 * 25.4 / 72, tick: 0.7, extensions: span.offset !== 0, textAngle: null });
        }
      }
      if (!isPlan && !disabled.includes("original_promob")) {
        const original = originalDimensionsForElevation(run, run.originalDimensions ?? [], projector);
        dimensions.unshift(...original.map((d): ExecutiveDimension => ({ ...d, rule: "original_promob", origin: "original",
          valueMm: Math.hypot(d.start[0] - d.end[0], d.start[1] - d.end[1]) * denominator,
          offset: 22 * 25.4 / 72, tick: 0.7 })));
      }
    }
    const samePoint = (a: PrintPoint, b: PrintPoint) => Math.hypot(a[0] - b[0], a[1] - b[1]) * denominator < 0.01;
    const unique = dimensions.filter((d, i, all) => !all.slice(0, i).some((other) => {
      if ((samePoint(d.start, other.start) && samePoint(d.end, other.end)) ||
          (samePoint(d.end, other.start) && samePoint(d.start, other.end))) return true;
      if (kind !== "lower" || d.rule !== "faces_parede") return false;
      const axis = Math.abs(d.start[0] - d.end[0]) > Math.abs(d.start[1] - d.end[1]) ? 0 : 1;
      return Math.abs(other.start[1 - axis]! - other.end[1 - axis]!) * denominator < 0.01 &&
        sameSpan(d.start[axis] * denominator, d.end[axis] * denominator,
          other.start[axis] * denominator, other.end[axis] * denominator);
    }));
    const dimensionsOnPaper = stackExecutiveDimensions(unique);
    return { dimensionsOnPaper, hiddenInternalDimensions: unique.length - dimensionsOnPaper.length };
  };

  const scales = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000, 2000, 5000];
  let dimensions: ExecutiveDimension[] = [];
  let hiddenInternalDimensions = 0;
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
    ({ dimensionsOnPaper: dimensions, hiddenInternalDimensions } = buildDimensions(view, kind, scale));
    // As duas elevações usam a mesma escala e posição para facilitar a comparação.
    const fittingDimensions = isPlan ? dimensions : [...dimensions,
      ...buildDimensions(view, kind === "facade" ? "interior" : "facade", scale).dimensionsOnPaper];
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
  return { view, run, denominator, fitsPaper, hiddenInternalDimensions, dimensions: dimensions.map((d) => ({
    ...d, start: move(d.start), end: move(d.end),
    ...(d.witnesses ? { witnesses: [move(d.witnesses[0]), move(d.witnesses[1])] } : {}),
  })) };
}
