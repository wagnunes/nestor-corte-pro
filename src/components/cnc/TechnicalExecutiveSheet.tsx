import { useId, useMemo } from "react";
import type { ExecutiveLayout, ExecutiveView } from "@/lib/promob/model";
import { EXECUTIVE_TITLES } from "@/lib/promob/model";
import { executiveDimensionLabelWidth, executiveDimensionPlacement } from "@/lib/promob/cotagem";
import { printDimensionSegments, printProjector, projectPrintFaces } from "@/lib/cnc/promob-print-geometry";
import { doorAndFrontIndices } from "@/lib/cnc/shared-scene";
import { assemblyBounds, assemblyPoint } from "@/lib/cnc/technical-assembly";
import type { PrintPoint } from "@/lib/cnc/promob-print";
import type { TechnicalTitleFields, TechnicalSheetInfo } from "./TechnicalTitleBlock";

const path = ([a, b]: readonly [number, number, ...number[]], [c, d]: readonly [number, number, ...number[]]) => `M${a} ${b}L${c} ${d}`;
function printedDate(value: string) {
  if (!value) return "Não Informado";
  const [y, m, d] = value.split("-"); return `${d}/${m}/${y}`;
}
/** One complete SVG = one A4 landscape page, shared by preview and vector PDF. */
export function TechnicalExecutiveSheet({ layout, kind, fields, info, groovedDoors }: {
  layout: ExecutiveLayout; kind: ExecutiveView; fields: TechnicalTitleFields; info: TechnicalSheetInfo; groovedDoors: readonly number[];
}) {
  const id = useId().replaceAll(":", "");
  const { run, view, dimensions, denominator } = layout;
  const project = useMemo(() => printProjector(view), [view]);
  const doors = doorAndFrontIndices(run.parts);
  const orderedDoors = [...doors].filter((index) => {
    const b = assemblyBounds([run.parts[index]!], run.facing);
    return run.floor !== undefined && b.bottom - run.floor > 1000;
  }).sort((a, b) => assemblyBounds([run.parts[a]!], run.facing).left - assemblyBounds([run.parts[b]!], run.facing).left);
  const selectedDoors = new Set(groovedDoors.map((n) => orderedDoors[n - 1]).filter((n) => n !== undefined));
  const parts = run.parts.filter((_, index) => kind !== "interior" || !doors.includes(index));
  const faces = useMemo(() => projectPrintFaces(parts, project, undefined, run.surfaces), [parts, project, run.surfaces]);
  const title = EXECUTIVE_TITLES[kind];
  const context = (run.executiveEntities ?? []).filter((e) => e.kind === "context");
  const labels = [
    ["Cliente", fields.client], ["Ambiente", fields.environment], ["Data Projeto", printedDate(fields.projectDate)],
    ["Data Aprovação", printedDate(fields.approvalDate)], ["Observação", fields.notes], ["Responsável", fields.responsible],
  ];
  return <article className="td-sheet" data-executive-sheet>
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 297 210" width="297mm" height="210mm"
      role="img" aria-label={`${title} · ${info.number} de ${info.total}`} style={{ display: "block", width: "100%", height: "auto" }}>
      <rect width="297" height="210" fill="white" />
      <rect x="5" y="5" width="287" height="200" fill="none" stroke="#14283a" strokeWidth=".3" />
      <text x="10" y="14" fontSize="4.5" fontFamily="Helvetica" fontWeight="bold" fill="#14283a">{title}</text>
      <text x="10" y="20" fontSize="2.8" fontFamily="Helvetica" fill="#465c70">{info.subject} · escala 1:{denominator} · mm · A4 paisagem</text>
      <text x="287" y="14" textAnchor="end" fontSize="3" fontFamily="Helvetica">{String(info.number).padStart(2, "0")} / {String(info.total).padStart(2, "0")}</text>
      <defs><clipPath id={`${id}-drawing`}><rect width="277" height="139" /></clipPath></defs>
      <g transform="translate(10 25)" clipPath={`url(#${id}-drawing)`}>
        {(run.walls ?? []).map((wall, i) => {
          if (!wall.prism) return null;
          if (kind === "upper" || kind === "lower") {
            const points = wall.prism.outline.map(([x, y]) => project([x, y, run.bounds.top]));
            return <path key={i} d={`${points.map(([x, y], j) => `${j ? "L" : "M"}${x} ${y}`).join("")}Z`}
              fill="#f2f2ef" stroke="#a4a4a0" strokeWidth=".2" />;
          }
          return null;
        })}
        {run.floor !== undefined && (kind === "facade" || kind === "interior") && (() => {
          const a = project(assemblyPoint(run, run.bounds.left - 80, run.bounds.front, run.floor));
          const b = project(assemblyPoint(run, run.bounds.right + 80, run.bounds.front, run.floor));
          return <path d={path(a, b)} fill="none" stroke="#909090" strokeWidth=".2" />;
        })()}
        {context.map((entity) => {
          const points = entity.vertices.map(project);
          // Oriented LIMITS edges, not a new manufacturing contour.
          const edges = [[0, 1], [0, 2], [0, 4], [1, 3], [1, 5], [2, 3], [2, 6], [3, 7], [4, 5], [4, 6], [5, 7], [6, 7]];
          const x = points.reduce((sum, p) => sum + p[0], 0) / points.length;
          const y = points.reduce((sum, p) => sum + p[1], 0) / points.length;
          return <g key={entity.id} data-context-entity={entity.sourceId}>
            <path d={edges.map(([a, b]) => path(points[a!]!, points[b!]!)).join("")} fill="none" stroke="#b0b0b0" strokeWidth=".18" />
            <text x={x} y={y} fontSize="2.4" fontFamily="Helvetica" textAnchor="middle" fill="#8c8c8c">{entity.name}</text>
          </g>;
        })}
        {faces.map((face, index) => <path key={index} d={face.visiblePath} fill={face.fill} fillRule="evenodd"
          stroke="#344457" strokeWidth=".2" opacity={face.opacity ?? 1} />)}
        {kind === "facade" && [...selectedDoors].map((index) => {
          const b = assemblyBounds([run.parts[index]!], run.facing);
          const corners = [[b.left, b.bottom], [b.right, b.bottom], [b.right, b.top], [b.left, b.top]].map(([x, z]) =>
            project(assemblyPoint(run, x!, b.front, z!)));
          const clip = `${id}-door-${index}`;
          return <g key={index} data-grooved-door={orderedDoors.indexOf(index) + 1}>
            <defs><clipPath id={clip}><path d={`${corners.map(([x, y], j) => `${j ? "L" : "M"}${x} ${y}`).join("")}Z`} /></clipPath></defs>
            <g clipPath={`url(#${clip})`}>
              {Array.from({ length: Math.ceil((b.top - b.bottom) / 35) }, (_, i) => {
                const z = b.bottom + (i + 1) * 35;
                return <path key={i} d={path(project(assemblyPoint(run, b.left, b.front, z)), project(assemblyPoint(run, b.right, b.front, z)))}
                  stroke="#815c41" strokeWidth=".15" fill="none" />;
              })}
            </g>
          </g>;
        })}
        {dimensions.map((dimension, index) => {
          const { start, end, middle, label, readableAngle } = executiveDimensionPlacement(dimension);
          const tick = ([x, y]: PrintPoint) => path([x - .6, y + .6], [x + .6, y - .6]);
          const width = executiveDimensionLabelWidth(dimension.label);
          return <g key={index} data-dimension-rule={dimension.rule} aria-label={`${dimension.label} mm · ${dimension.description}`}>
            <path d={printDimensionSegments(dimension, start, end).map(([a, b]) => path(a, b)).join("") + tick(start) + tick(end) +
              (dimension.extensions ? path(dimension.witnesses?.[0] ?? dimension.start, start) + path(dimension.witnesses?.[1] ?? dimension.end, end) : "")}
              fill="none" stroke="#223448" strokeWidth=".18" />
            {dimension.labelOffset && Math.abs((end[0] - start[0]) * dimension.labelOffset[1] -
              (end[1] - start[1]) * dimension.labelOffset[0]) > 0.01 &&
              <path d={path(middle, label)} fill="none" stroke="#223448" strokeWidth=".18" />}
            <g transform={`translate(${label[0]} ${label[1]}) rotate(${readableAngle})`}>
              <rect x={-width / 2} y="-3.8" width={width} height="3.7" fill="white" />
              <text y="-1" fontSize="2.822" fontFamily="Courier" textAnchor="middle" fill="#14283a">{dimension.label}</text>
            </g>
          </g>;
        })}
      </g>
      <text x="10" y="168" fontSize="2.4" fontFamily="Helvetica" fill="#465c70">
        Cotas em mm.{layout.hiddenInternalDimensions > 0 && ` Cotas internas omitidas por falta de espaço: ${layout.hiddenInternalDimensions}.`}
      </text>
      {groovedDoors.length > 0 && <text x="10" y="172" fontSize="2.4" fontFamily="Helvetica">Ranhuras: indicação visual, não representa usinagem.</text>}
      <rect x="5" y="175" width="287" height="30" fill="white" stroke="#14283a" strokeWidth=".25" />
      <text x="10" y="190" fontSize="5" fontWeight="bold" fontFamily="Helvetica">DIVINIZE</text>
      <text x="10" y="198" fontSize="2.2" fontFamily="Helvetica">PROJETO EXECUTIVO</text>
      {labels.map(([label, value], i) => {
        const row = i < 4 ? 0 : 1, col = row === 0 ? i : i - 4;
        const widths = row === 0 ? [85, 49, 43, 43] : [110, 110];
        const x = 72 + widths.slice(0, col).reduce((a, b) => a + b, 0), w = widths[col]!;
        return <g key={label}>
          <rect x={x} y={175 + row * 15} width={w} height="15" fill="none" stroke="#14283a" strokeWidth=".2" />
          <text x={x + 2} y={179 + row * 15} fontSize="2.3" fontFamily="Helvetica" fill="#465c70">{label}</text>
          <text x={x + 2} y={185 + row * 15} fontSize={Math.min(2.8, (w - 4) / Math.max(1, (value?.trim() || "Não Informado").length) * 1.65)} fontFamily="Helvetica" fill="#14283a">
            {value?.trim() || "Não Informado"}
          </text>
        </g>;
      })}
    </svg>
  </article>;
}
