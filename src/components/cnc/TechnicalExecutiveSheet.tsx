import { useMemo, type ReactNode } from "react";
import type { ExecutiveDimension, ExecutiveLayout } from "@/lib/promob/model";
import { executiveDimensionLabelWidth, executiveDimensionPlacement } from "@/lib/promob/cotagem";
import { fitExecutiveDrawing, type ExecutiveDocumentPage } from "@/lib/promob/executive-book";
import { printDimensionSegments, printProjector, projectPrintFaces } from "@/lib/cnc/promob-print-geometry";
import { doorAndFrontIndices } from "@/lib/cnc/shared-scene";
import { assemblyPoint } from "@/lib/cnc/technical-assembly";
import { printFloorContext } from "@/lib/cnc/technical-room-context";
import { formatMillimeters } from "@/lib/cnc/technical-detailing";
import type { PrintBox, PrintPoint, PrintView } from "@/lib/cnc/promob-print";
import type { TechnicalTitleFields, TechnicalSheetInfo } from "./TechnicalTitleBlock";

const ink = "#14283a", muted = "#465c70", accent = "#136c78";
const path = ([a, b]: readonly [number, number, ...number[]], [c, d]: readonly [number, number, ...number[]]) => `M${a} ${b}L${c} ${d}`;
const number = (n: number) => String(n).padStart(2, "0");
const date = (value: string) => value ? value.split("-").reverse().join("/") : "";
const short = (value: string, limit: number) => value.length > limit ? `${value.slice(0, limit - 1)}…` : value;

type Reference = { label: string; number: number };

function SheetFrame({ title, fields, info, scale, references, note, children }: {
  title: string; fields: TechnicalTitleFields; info: TechnicalSheetInfo; scale?: number | undefined;
  references: Reference[]; note?: string; children: ReactNode;
}) {
  const labels = [
    ["Cliente", fields.client], ["Ambiente", fields.environment], ["Data Projeto", date(fields.projectDate)],
    ["Data Aprovação", date(fields.approvalDate)], ["Observação", fields.notes], ["Responsável", fields.responsible],
  ];
  const primary = references.slice(0, 2).map(({ label, number: n }) => `${label} · ${number(n)}`).join("    /    ");
  const detailNumbers = references.slice(2).map(({ number }) => number);
  let rest = "";
  if (detailNumbers.length) {
    const contiguous = detailNumbers.every((n, i) => i === 0 || n === detailNumbers[i - 1]! + 1);
    const ends = detailNumbers.map(number);
    rest = contiguous && ends.length > 2 ? `${ends[0]} a ${ends.at(-1)}` : ends.join(", ");
  }
  return <article className="td-sheet" data-executive-sheet>
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 297 210" width="297mm" height="210mm"
      role="img" aria-label={`${title} · ${info.number} de ${info.total}`} style={{ display: "block", width: "100%", height: "auto" }}>
      <rect width="297" height="210" fill="white" />
      <rect x="5" y="5" width="287" height="200" fill="none" stroke={ink} strokeWidth=".3" />
      <text x="10" y="14" fontSize="4.5" fontFamily="Helvetica" fontWeight="bold" fill={ink}>{short(title, 64)}</text>
      <text x="10" y="20" fontSize="2.8" fontFamily="Helvetica" fill={muted}>
        {short(info.subject, 72)} · {scale ? `escala 1:${scale} · ` : ""}mm · A4 paisagem
      </text>
      <text x="287" y="14" textAnchor="end" fontSize="3" fontFamily="Helvetica">{number(info.number)} / {number(info.total)}</text>
      <g transform="translate(10 25)" fontFamily="Helvetica" fill={ink}>{children}</g>
      <text x="10" y="166.5" fontSize="2.55" fontFamily="Helvetica" fill={muted}>{note}</text>
      {!!references.length && <text x="10" y="171.5" fontSize="2.55" fontFamily="Helvetica" fill={accent}>
        {primary}{rest && `    /    Outras pranchas ${rest}`}
      </text>}
      <rect x="5" y="175" width="287" height="30" fill="white" stroke={ink} strokeWidth=".25" />
      <text x="10" y="190" fontSize="5" fontWeight="bold" fontFamily="Helvetica">{short(fields.brand.trim() || "Nestor Corte Pro", 18)}</text>
      <text x="10" y="198" fontSize="2.2" fontFamily="Helvetica">PROJETO EXECUTIVO</text>
      {labels.map(([label, value], i) => {
        const row = i < 4 ? 0 : 1, col = row === 0 ? i : i - 4;
        const widths = row === 0 ? [85, 49, 43, 43] : [110, 110];
        const x = 72 + widths.slice(0, col).reduce((a, b) => a + b, 0), w = widths[col]!;
        const display = short(value?.trim() || "Não Informado", Math.floor(w / 1.15));
        return <g key={label}>
          <rect x={x} y={175 + row * 15} width={w} height="15" fill="none" stroke={ink} strokeWidth=".2" />
          <text x={x + 2} y={179 + row * 15} fontSize="2.3" fontFamily="Helvetica" fill={muted}>{label}</text>
          <text x={x + 2} y={185 + row * 15} fontSize={Math.min(2.8, (w - 4) / display.length * 1.65)} fontFamily="Helvetica" fill={ink}>{display}</text>
        </g>;
      })}
    </svg>
  </article>;
}

function Furniture({ run, view, interior, room }: {
  run: ExecutiveDocumentPage["run"]; view: PrintView; interior?: boolean; room?: boolean;
}) {
  const project = useMemo(() => printProjector(view), [view]);
  const faces = useMemo(() => {
    const doors = interior ? new Set(doorAndFrontIndices(run.parts)) : undefined;
    const parts = doors ? run.parts.filter((_, i) => !doors.has(i)) : run.parts;
    const ids = new Set(parts.map(({ moduleId }) => moduleId));
    return projectPrintFaces(room ? [...(run.walls ?? []), ...parts] : parts, project, undefined,
      run.surfaces?.filter(({ moduleId }) => ids.has(moduleId)));
  }, [run, interior, room, project]);
  return faces.map((face, index) => <path key={index} d={face.visiblePath} fill={face.fill} fillRule="evenodd"
    stroke="#344457" strokeWidth=".2" opacity={face.opacity ?? 1} />);
}

function PaperDimension({ dimension, inspect }: { dimension: ExecutiveDimension; inspect?: (() => void) | undefined }) {
  const { start, end, middle, label, readableAngle } = executiveDimensionPlacement(dimension);
  const tick = ([x, y]: PrintPoint) => path([x - .6, y + .6], [x + .6, y - .6]);
  const width = executiveDimensionLabelWidth(dimension.label);
  const name = `${dimension.label} mm · ${dimension.description}`;
  return <g data-dimension-rule={dimension.rule} aria-label={name}
    {...(inspect && { tabIndex: 0, role: "button", onClick: inspect, style: { cursor: "pointer" },
      onKeyDown: (event: React.KeyboardEvent) => {
        if (event.key === "Enter" || event.key === " ") { event.preventDefault(); inspect(); }
      } })}>
    <path d={printDimensionSegments(dimension, start, end).map(([a, b]) => path(a, b)).join("") + tick(start) + tick(end) +
      (dimension.extensions ? path(dimension.witnesses?.[0] ?? dimension.start, start) + path(dimension.witnesses?.[1] ?? dimension.end, end) : "")}
      fill="none" stroke="#223448" strokeWidth=".18" />
    {dimension.labelOffset && Math.abs((end[0] - start[0]) * dimension.labelOffset[1] -
      (end[1] - start[1]) * dimension.labelOffset[0]) > .01 && <path d={path(middle, label)} fill="none" stroke="#223448" strokeWidth=".18" />}
    <g transform={`translate(${label[0]} ${label[1]}) rotate(${readableAngle})`}>
      <rect x={-width / 2} y="-3.8" width={width} height="3.7" fill="white" />
      <text y="-1" fontSize="2.822" fontFamily="Courier" textAnchor="middle">{dimension.label}</text>
    </g>
  </g>;
}

function Overview({ page, inspect }: {
  page: Extract<ExecutiveDocumentPage, { type: "overview" }>; inspect?: ((dimension: ExecutiveDimension) => void) | undefined;
}) {
  const { run, kind, layout, section } = page, { view } = layout;
  const project = printProjector(view);
  const isPlan = kind === "upper" || kind === "lower" || kind === "top";
  return <>
    {isPlan && run.walls?.map(({ id, prism }) => prism && <polygon key={id} points={prism.outline.map(([x, y]) =>
      project([x, y, run.bounds.top]).slice(0, 2).join(",")).join(" ")} fill="#f2f2ef" stroke="#a4a4a0" strokeWidth=".2" />)}
    {!isPlan && run.floor !== undefined && <path d={path(
      project(assemblyPoint(run, run.bounds.left - 80, run.bounds.front, run.floor)),
      project(assemblyPoint(run, run.bounds.right + 80, run.bounds.front, run.floor)),
    )} stroke="#909090" strokeWidth=".25" />}
    {run.executiveEntities?.filter(({ kind }) => kind === "context").map((entity) => {
      const points = entity.vertices.map(project);
      const edges = [[0, 1], [0, 2], [0, 4], [1, 3], [1, 5], [2, 3], [2, 6], [3, 7], [4, 5], [4, 6], [5, 7], [6, 7]];
      return <g key={entity.id} data-context-entity={entity.sourceId}>
        <path d={edges.map(([a, b]) => path(points[a!]!, points[b!]!)).join("")} fill="none" stroke="#a4a4a0" strokeWidth=".18" />
        <text x={points.reduce((sum, [x]) => sum + x, 0) / points.length}
          y={points.reduce((sum, [, y]) => sum + y, 0) / points.length} fontSize="2.4" textAnchor="middle" fill={muted}>{entity.name}</text>
      </g>;
    })}
    <Furniture run={run} view={view} interior={kind === "interior"} />
    {section && (() => {
      const [x, a] = project(assemblyPoint(run, section.station, run.bounds.back, run.bounds.top));
      const [, b] = project(assemblyPoint(run, section.station, run.bounds.front, run.bounds.top));
      const top = Math.max(4, Math.min(a, b) - 3), bottom = Math.min(135, Math.max(a, b) + 3);
      return <g aria-label={`Linha de corte ${section.label}–${section.label}`} data-cut-station={section.station}>
        <path d={path([x, top], [x, bottom])} stroke={accent} strokeWidth=".35" strokeDasharray="2 1" />
        {[top, bottom].map((y) => <g key={y}>
          <path d={`M${x} ${y - 1.2}l2.4 1.2l-2.4 1.2Z`} fill={accent} />
          <circle cx={x - 2.4} cy={y} r="2.35" fill="white" stroke={accent} strokeWidth=".3" />
          <text x={x - 2.4} y={y + 1} fill={accent} textAnchor="middle" fontSize="2.8">{section.label}</text>
        </g>)}
      </g>;
    })()}
    {layout.dimensions.map((dimension, i) => <PaperDimension key={i} dimension={dimension} inspect={inspect && (() => inspect(dimension))} />)}
  </>;
}

function Callouts({ page, view, inspect, room, floor }: {
  page: Extract<ExecutiveDocumentPage, { type: "detail" | "iso" }>; view: PrintView;
  inspect?: ((dimension: ExecutiveDimension) => void) | undefined; room: boolean; floor: ReturnType<typeof printFloorContext>;
}) {
  const project = printProjector(view);
  const items = page.type === "detail" ? page.dimensions.map((dimension) => ({
    title: `${dimension.label} mm · ${dimension.evidence?.axis ?? "cota"}`,
    description: dimension.evidence?.nominalMm !== undefined
      ? `Nominal no código: ${formatMillimeters(dimension.evidence.nominalMm, false)} mm` : dimension.description ?? "",
    axis: dimension.evidence?.axis, points: dimension.evidence!.witnesses.map(({ point }) => point),
    codes: [...new Set(dimension.evidence!.witnesses.map(({ id }) => id))].join(" / "),
    onClick: inspect && (() => inspect(dimension)),
  })) : page.notes.map((note) => ({ title: note.title, description: "Indicação do Promob", axis: undefined, points: [note.point], codes: note.partId, onClick: undefined }));
  const rows = items.map((item) => {
    const points = item.points.map(project);
    const a = points[0]!, b = points[1];
    const openEnd: PrintPoint | undefined = b ? item.axis === "largura" ? [b[0], a[1]] : [a[0], b[1]] : undefined;
    const anchor: PrintPoint = openEnd ? [(a[0] + openEnd[0]) / 2, (a[1] + openEnd[1]) / 2] : [a[0], a[1]];
    return { item, points, openEnd, anchor };
  }).sort((a, b) => a.anchor[1] - b.anchor[1]);
  let last = 0;
  return <>
    {floor.map((ring, i) => <polygon key={i} points={ring.map((point) => project(point).slice(0, 2).join(",")).join(" ")}
      fill="#edf0ef" stroke="#b7c1bd" strokeWidth=".2" />)}
    <Furniture run={page.run} view={view} interior={page.type === "detail" && page.kind === "interior"} room={room} />
    {page.type === "iso" && !items.length && page.run.labels.map(({ position, text }, i) => {
      const [x, y] = project(position);
      return x >= 4 && x <= 273 && y >= 4 && y <= 135
        ? <text key={i} x={x} y={y} textAnchor="middle" fontSize="4.2" fill={accent} fontWeight="bold">{text}</text> : null;
    })}
    {!!items.length && <path d="M183 0V138" stroke="#a8b7c3" strokeWidth=".25" />}
    {rows.map(({ item, points, anchor, openEnd }, i) => {
      const y = 10 + i * 16;
      const tagY = Math.max(last + 6, Math.min(133 - (rows.length - i - 1) * 6, anchor[1]));
      last = tagY;
      const [a, b] = points;
      return <g key={i} data-callout={item.title}>
        {b && openEnd && <>
          <path d={path(a!, openEnd)} fill="none" stroke={accent} strokeWidth=".45" />
          <path d={path(openEnd, b)} fill="none" stroke={accent} strokeDasharray="1.2 .8" strokeWidth=".23" />
        </>}
        <path d={path(anchor, [168, tagY])} fill="none" stroke={accent} strokeWidth=".22" opacity=".8" />
        {points.map(([x, cy], j) => <circle key={j} cx={x} cy={cy} r="1" fill={j ? "#b24e17" : accent} stroke="white" strokeWidth=".23" />)}
        <circle cx="171" cy={tagY} r="2.8" fill="white" stroke={accent} strokeWidth=".33" />
        <text x="171" y={tagY + 1} fill={accent} textAnchor="middle" fontSize="2.7">{i + 1}</text>
        <g {...(item.onClick && { role: "button", tabIndex: 0, onClick: item.onClick, style: { cursor: "pointer" },
          onKeyDown: (event: React.KeyboardEvent) => {
            if (event.key === "Enter" || event.key === " ") { event.preventDefault(); item.onClick?.(); }
          } })}>
          <circle cx="191" cy={y} r="2.6" fill={accent} />
          <text x="191" y={y + 1} fill="white" textAnchor="middle" fontSize="2.7">{i + 1}</text>
          <text x="196" y={y + 1} fontSize="3.25" fontWeight="bold">{short(item.title, 42)}</text>
          <text x="196" y={y + 5.1} fontSize="2.55" fill={muted}>{short(item.description, 53)}</text>
          <text x="196" y={y + 9} fontSize="2.5" fill={muted}>{short(item.codes, 62)}</text>
        </g>
      </g>;
    })}
  </>;
}

function AssemblySummary({ page }: { page: Extract<ExecutiveDocumentPage, { type: "summary" }> }) {
  const [front, interior, plan] = page.views;
  const planKind = plan.run === page.run ? "top" : "lower";
  const perspective = fitExecutiveDrawing(page.run, { x: 0, y: 12, width: 75, height: 74 }, "iso").view;
  const at = printProjector(perspective);
  const modules = new Map<string, { color: number[]; material: string }>();
  for (const part of page.run.parts) {
    const material = part.materialName?.trim();
    if (material && !modules.has(material)) modules.set(material, { color: part.color, material });
  }
  const detail = (layout: ExecutiveLayout, kind: "facade" | "interior" | "lower" | "top", title: string, box: PrintBox) => {
    const { view, scale } = fitExecutiveDrawing(layout.run, box, kind);
    const project = printProjector(view);
    const dimensions = layout.dimensions.filter(({ rule }) =>
      rule === "largura_total_topo" || rule === "altura_total_conjunto" || rule === "profundidade_pontas");
    return <g>
      <text x={box.x + 2} y={box.y + box.height + 4} fontSize="3" fontWeight="bold">{title}</text>
      <text x={box.x + 2} y={box.y + box.height + 8} fontSize="2.35" fill={muted}>Escala 1:{scale} · mm</text>
      <Furniture run={layout.run} view={view} interior={kind === "interior"} />
      {kind === "interior" && layout.run.parts.filter((p) => p.technicalRole === "shelf" && !p.shapeIssue && !p.technicalMeasurementIssue)
        .slice(0, 3).map((p, i) => {
          const center = [0, 1, 2].map((axis) => p.vertices.reduce((sum, v) => sum + v[axis]!, 0) / p.vertices.length) as [number, number, number];
          const [x, y] = project(center);
          return <text key={i} x={x} y={y - 1} fontSize="2.15" textAnchor="middle" fill={accent}
            paintOrder="stroke" stroke="white" strokeWidth=".65">Prateleira</text>;
        })}
      {dimensions.map((dimension) => {
        if (!dimension.evidence) return null;
        const [a, b] = dimension.evidence.witnesses.map(({ point }) => project(point));
        const horizontal = dimension.evidence.axis === "largura";
        const y = box.y + 2;
        const x = box.x + box.width - 3;
        const from: PrintPoint = horizontal ? [a![0], y] : [x, a![1]];
        const to: PrintPoint = horizontal ? [b![0], y] : [x, b![1]];
        return <g key={dimension.rule}>
          <path d={path(a!, from) + path(b!, to) + path(from, to)} stroke={accent} strokeWidth=".18" fill="none" />
          <text x={(from[0] + to[0]) / 2} y={(from[1] + to[1]) / 2 - 1}
            textAnchor="middle" fontSize="2.6" paintOrder="stroke" stroke="white" strokeWidth=".8">{dimension.label}</text>
        </g>;
      })}
    </g>;
  };
  return <>
    <path d="M76 1V137 M178 1V82 M77 84H277 M77 1H277" stroke="#adc0c7" strokeWidth=".2" fill="none" />
    <text x="2" y="7" fontSize="3.5" fontWeight="bold">Perspectiva</text>
    <Furniture run={page.run} view={perspective} />
    {page.notes.slice(0, 3).map(({ point, title }, i) => {
      const [x, y] = at(point);
      const row = 89 + i * 5;
      return <g key={i}>
        <circle cx={x} cy={y} r="1.6" fill={accent} />
        <text x={x} y={y + .85} fill="white" textAnchor="middle" fontSize="2.15">{i + 1}</text>
        <text x="2" y={row} fontSize="2.6">{i + 1} · {title}</text>
      </g>;
    })}
    {detail(front, "facade", "Elevação frontal", { x: 79, y: 4, width: 96, height: 67 })}
    {detail(interior, "interior", "Elevação interna", { x: 180, y: 4, width: 96, height: 67 })}
    {detail(plan, planKind, page.planTitle, { x: 79, y: 87, width: 133, height: 44 })}
    <text x="216" y="93" fontWeight="bold" fontSize="3">Materiais</text>
    {[...modules.values()].slice(0, 6).map(({ material, color }, i) => <g key={material}>
      <rect x="216" y={97 + i * 5.3} width="3.5" height="3.5" fill={`rgb(${color.join(",")})`} stroke="#70838e" strokeWidth=".15" />
      <text x="221" y={100 + i * 5.3} fontSize="2.55">{short(material, 36)}</text>
    </g>)}
    {!modules.size && <text x="216" y="101" fontSize="2.6" fill={muted}>Sem material informado no arquivo</text>}
    {modules.size > 6 && <text x="216" y="135" fontSize="2.4" fill={muted}>+ {modules.size - 6} no projeto importado</text>}
  </>;
}

function ThicknessSchedule({ page, inspect }: {
  page: Extract<ExecutiveDocumentPage, { type: "thickness" }>;
  inspect?: ((dimension: ExecutiveDimension) => void) | undefined;
}) {
  const x = [3, 25, 62, 213, 247] as const;
  const columns = ["Módulo", "Código da peça", "Peça no Promob", "Nominal (mm)", "Medida (mm)"];
  return <>
    <rect width="277" height="9" fill="#e6eef1" />
    {columns.map((title, i) => <text key={title} x={x[i]} y="6.2" fontSize="3" fontWeight="bold">{title}</text>)}
    {page.rows.map(({ module, dimension }, i) => {
      const witness = dimension.evidence!.witnesses[0];
      const nominal = dimension.evidence?.nominalMm;
      const y = 9 + i * 9.5;
      const values = [module, witness.id, short(witness.label, 85), nominal === undefined ? "—" : formatMillimeters(nominal, false), dimension.label];
      return <g key={i} data-thickness-row={witness.id}
        {...(inspect && { role: "button", tabIndex: 0, style: { cursor: "pointer" }, onClick: () => inspect(dimension),
          onKeyDown: (event: React.KeyboardEvent) => {
            if (event.key === "Enter" || event.key === " ") { event.preventDefault(); inspect(dimension); }
          } })}>
        <rect x="0" y={y} width="277" height="9.5" fill={i % 2 === 0 ? "#f7f9f9" : "white"} />
        <path d={path([0, y + 9.5], [277, y + 9.5])} stroke="#bac9cf" strokeWidth=".18" />
        {values.map((value, column) => <text key={column} x={x[column]} y={y + 6.3} fontSize="3.15"
          fontWeight={column === 4 ? "bold" : "normal"}>{value}</text>)}
      </g>;
    })}
  </>;
}

function Section({ page }: { page: Extract<ExecutiveDocumentPage, { type: "section" }> }) {
  const { section } = page;
  const points = section.lines.flat();
  const left = Math.min(...points.map(([x]) => x)), right = Math.max(...points.map(([x]) => x));
  const base = Math.min(...points.map(([, z]) => z)), top = Math.max(...points.map(([, z]) => z));
  const scale = [1, 2, 5, 10, 20, 25, 30, 40, 50, 100, 200, 500].find((n) => (right - left) / n <= 120 && (top - base) / n <= 112)
    ?? Math.ceil(Math.max((right - left) / 120, (top - base) / 112));
  // The plan arrows face toward the right. Looking along that axis puts the rear at the right of the section.
  const point = ([x, z]: PrintPoint): PrintPoint => [125 + ((left + right) / 2 - x) / scale, 121 - (z - base) / scale];
  const [far] = point([left, base]), [near] = point([right, base]), [, head] = point([left, top]);
  return <>
    {section.sections.map(({ id, contours, lines }) => <g key={id} data-cut-part={id}>
      {!!contours.length && <path d={contours.map((ring) => ring.map((vertex, i) => `${i ? "L" : "M"}${point(vertex).join(" ")}`).join("") + "Z").join("")}
        fill="#cfdee3" fillRule="evenodd" stroke="none" />}
      <path d={lines.map(([a, b]) => path(point(a), point(b))).join("")} stroke={ink} strokeWidth=".35" fill="none" />
    </g>)}
    <path d={`${path([near, 122], [near, 130])}${path([far, 122], [far, 130])}${path([near, 128], [far, 128])}
      ${path([far + 1, head], [far + 12, head])}${path([far + 1, 121], [far + 12, 121])}${path([far + 10, head], [far + 10, 121])}`}
      stroke={accent} fill="none" strokeWidth=".25" />
    <text x={(far + near) / 2} y="133" textAnchor="middle" fontSize="3">{formatMillimeters(right - left, false)}</text>
    <text x={far + 13} y={(head + 121) / 2} fontSize="3">{formatMillimeters(top - base, false)}</text>
    <text x="198" y="24" fontSize="3.4" fontWeight="bold">Corte à escala 1:{scale}</text>
    <text x="198" y="30" fontSize="2.7" fill={muted}>{section.sections.length} peças interceptadas</text>
    <text x="198" y="43" fontSize="2.8" fill={muted}>Posição desde o extremo esquerdo</text>
    {page.stations.map(({ label, value }, i) => <text key={label} x="198" y={49 + i * 5} fontSize="2.7" fill={muted}>
      {label}–{label} · {formatMillimeters(value - page.run.bounds.left, false)} mm
    </text>)}
    {page.stations.length > 1 && <text x="198" y="62" fontSize="2.7" fill={muted}>Mesmas peças e contornos nos dois cortes</text>}
    {!!section.omitted.length && <text x="198" y="69" fontSize="2.7" fill={muted}>{section.omitted.length} peças a conferir</text>}
  </>;
}

/** The same SVG is rendered for the preview, printing and vector export. */
export function TechnicalExecutiveSheet({ page, fields, info, references, showRoom, inspect }: {
  page: ExecutiveDocumentPage; fields: TechnicalTitleFields; info: TechnicalSheetInfo; references: Reference[];
  showRoom: boolean; inspect?: ((dimension: ExecutiveDimension) => void) | undefined;
}) {
  const hasCallouts = page.type === "detail" || (page.type === "iso" && page.notes.length > 0);
  const room = showRoom && page.type === "iso" && !hasCallouts;
  const floor = useMemo(() => room ? printFloorContext(page.run) : [], [page.run, room]);
  const drawing = useMemo(() => {
    if (page.type !== "detail" && page.type !== "iso") return;
    const points = page.type === "detail" ? page.dimensions.flatMap(({ evidence }) => evidence!.witnesses.map(({ point }) => point))
      : page.notes.map(({ point }) => point);
    return fitExecutiveDrawing(page.run, { x: 0, y: 0, width: hasCallouts ? 160 : 277, height: 139 },
      page.type === "detail" ? page.kind : "iso", [...points, ...floor.flat()], room);
  }, [page, hasCallouts, room, floor]);
  const thickness = page.type === "overview" ? [...new Set(page.layout.dimensions.flatMap((dimension) => {
    const nominal = dimension.evidence?.nominalMm;
    return nominal !== undefined && formatMillimeters(nominal, false) !== dimension.label
      ? [`${formatMillimeters(nominal, false)} nominal / ${dimension.label} medido`] : [];
  }))] : [];
  const notes = [];
  if (page.type === "overview") {
    if (page.layout.pending.length) notes.push(`${page.layout.pending.length} peça(s) a conferir.`);
    if (page.widthDisabled) notes.push("Cota de largura total desativada nas regras.");
    if (thickness.length) notes.push(`Laterais (mm) · ${thickness.join("  •  ")}`);
  } else if (page.type === "detail") {
    notes.push("Os marcadores apontam para os pontos medidos. Os valores são distâncias no eixo indicado.");
  } else if (page.type === "thickness") {
    notes.push("A espessura medida é a distância entre faces do painel. O valor nominal vem do código da peça.");
  }
  const note = short(notes.join("  ") || "Geometria extraída do projeto .promob.", 170);
  return <SheetFrame title={page.title} fields={fields} info={info} references={references} note={note}
    scale={page.type === "overview" ? page.layout.denominator : drawing?.scale}>
    {page.type === "summary" ? <AssemblySummary page={page} /> :
      page.type === "overview" ? <Overview page={page} inspect={inspect} /> :
      page.type === "section" ? <Section page={page} /> :
      page.type === "thickness" ? <ThicknessSchedule page={page} inspect={inspect} /> :
      <Callouts page={page} view={drawing!.view} inspect={inspect} room={room} floor={floor} />}
  </SheetFrame>;
}
