import { useId, useMemo } from "react";
import { doorAndFrontIndices } from "@/lib/cnc/shared-scene";
import type { PrintDimension, PrintPoint } from "@/lib/cnc/promob-print";
import { hasUnverifiedTechnicalGeometry, type AssemblyRun } from "@/lib/cnc/technical-assembly";
import { ELEVATION_PAPER, generatedPrintLayout, printDimensionPlacement, printDimensionSegments, printProjector, projectPrintFaces, type GeneratedPrintView } from "@/lib/cnc/promob-print-geometry";
import { formatMillimeters } from "@/lib/cnc/technical-detailing";
import { TechnicalInstallationDrawing } from "./TechnicalInstallationSheet";
import { TechnicalSheetHeader, TechnicalTitleBlock, type TechnicalTitleFields, type TechnicalSheetInfo } from "./TechnicalTitleBlock";

function SheetDimension({ dimension }: { dimension: PrintDimension }) {
  const { start, end, middle, readableAngle } = printDimensionPlacement(dimension);
  const line = ([x1, y1]: PrintPoint, [x2, y2]: PrintPoint) => `M${x1} ${y1}L${x2} ${y2}`;
  const tick = ([x, y]: PrintPoint) => line([x - dimension.tick / 2, y + dimension.tick], [x + dimension.tick / 2, y - dimension.tick]);
  const labelWidth = Math.max(3.5, dimension.label.length * 2.35 + 1.4);
  if (dimension.level) return (
    <g aria-label={dimension.description}>
      <path d={`M${middle[0] - 1.6} ${middle[1] + 1.3}l1.6 -1.3 1.6 1.3`} fill="none" stroke="#274b61" strokeWidth=".28" />
      <rect x={middle[0] - labelWidth / 2} y={middle[1] - 5.8} width={labelWidth} height="4.5" fill="white" />
      <text x={middle[0]} y={middle[1] - 2.2} textAnchor="middle" fontSize="3.3" fontWeight="650" fill="#274b61">{dimension.label}</text>
    </g>
  );
  return (
    <g aria-label={dimension.description ? `${dimension.description} · ${dimension.label} mm` : undefined}>
      <path stroke="#223448" strokeWidth=".24" fill="none" d={
        printDimensionSegments(dimension, start, end).map(([from, to]) => line(from, to)).join("") + tick(start) + tick(end) +
        (dimension.extensions ? line(dimension.witnesses?.[0] ?? dimension.start, start) + line(dimension.witnesses?.[1] ?? dimension.end, end) : "")
      } />
      <g transform={`translate(${middle[0]} ${middle[1]}) rotate(${readableAngle})`}>
        <rect x={-labelWidth / 2} y="-6.1" width={labelWidth} height="5.1" fill="white" />
        <text y="-1.8" textAnchor="middle" fontSize="4" fontWeight="650" fill="#14283a">{dimension.label}</text>
      </g>
    </g>
  );
}

function FurnitureView({ run, kind, title, interior = false, showRoom = false, paperLayout }: {
  run: AssemblyRun; kind: GeneratedPrintView; title: string; interior?: boolean; showRoom?: boolean; paperLayout?: ReturnType<typeof generatedPrintLayout>;
}) {
  const paper = !!paperLayout;
  const { dimensions, guideLines, project, faces, wallPaths, floorPaths, hiddenFronts, denominator, view } = useMemo(() => {
    // Both elevations keep the same camera, axes and scale from the full set.
    const layout = paperLayout ?? generatedPrintLayout(run, kind, showRoom);
    const project = printProjector(layout.view);
    const hidden = new Set(interior ? doorAndFrontIndices(run.parts) : []);
    const parts = run.parts.filter((_, index) => !hidden.has(index));
    const wallPaths = projectPrintFaces(layout.walls, project).map(({ visiblePath }) => visiblePath);
    const faces = projectPrintFaces(parts, project, undefined, run.surfaces);
    return { ...layout, project, wallPaths, faces, hiddenFronts: hidden.size };
  }, [run, kind, interior, showRoom, paperLayout]);
  const id = useId();
  return (
    <figure className={paper ? "td-paper-elevation" : "td-furniture-view"}>
      <figcaption>
        {paper ? `Escala de impressão 1:${denominator} · A4 · Tamanho real (100%)` : title}
        {paper && dimensions.some(({ description }) => description?.startsWith("Cota original")) &&
          <small> · Inclui cotas originais do Promob</small>}
        {interior && hiddenFronts === 0 && <small> · Frentes não identificadas</small>}
        {paper && interior && dimensions.some(({ label }) => label.startsWith("+")) &&
          <small> · + indica nível acima da base do conjunto</small>}
      </figcaption>
        <svg viewBox={`${view.box.x} ${view.box.y} ${view.box.width} ${view.box.height}`}
          role="img" aria-label={title} overflow="hidden" data-print-scale={denominator}
          style={paper ? { width: `${ELEVATION_PAPER.width}mm`, height: `${ELEVATION_PAPER.height}mm` } : undefined}>
          {floorPaths.map((d, index) => <path key={index} d={d} fill="#f6f5f3" stroke="#c3c1bc"
            strokeWidth=".1" data-floor-context />)}
          {wallPaths.map((d, index) => <path key={index} d={d} fill="#f2f5f7" fillRule="evenodd"
            stroke="#8797a6" strokeWidth=".24" strokeDasharray="1.6 1.1" data-wall-context />)}
          {guideLines.map(({ start, end }, index) => <line key={index} x1={start[0]} y1={start[1]} x2={end[0]} y2={end[1]}
            stroke="#929292" strokeWidth=".16" />)}
          <defs>
            {faces.map((face, index) => face.clipped && (
              <clipPath key={index} id={`${id}-f${index}`}><path d={face.visiblePath} clipRule="evenodd" /></clipPath>
            ))}
          </defs>
          {faces.map((face, index) => (
            <g key={index} opacity={face.opacity}>
              <path d={face.visiblePath} fill={paper && !face.opacity ? "#f6f7f8" : face.fill} fillRule="evenodd" />
              <g clipPath={face.clipped ? `url(#${id}-f${index})` : undefined}>
                <path d={face.path} fill="none" stroke="#344457" strokeWidth={face.opacity ? ".23" : ".29"} />
              </g>
            </g>
          ))}
          {run.labels.map((label, index) => {
            const [x, y] = project(label.position);
            const shifted = project([label.position[0], label.position[1], label.position[2] + label.height]);
            const size = Math.max(3.2, Math.min(8, Math.abs(y - shifted[1])));
            return <text key={index} x={x} y={y} data-module-reference fontSize={size} fontWeight="700"
              textAnchor="middle" dominantBaseline="central" fill="#80341a" stroke="white"
              strokeWidth=".8" paintOrder="stroke">{label.text}</text>;
          })}
          {paper && dimensions.map((item, index) => <SheetDimension key={index} dimension={item} />)}
        </svg>
    </figure>
  );
}

export function TechnicalPromobSheet({ run, fields, showRoom, info }: {
  run: AssemblyRun; fields: TechnicalTitleFields; showRoom: boolean; info: TechnicalSheetInfo;
}) {
  const b = run.bounds;
  const verified = !hasUnverifiedTechnicalGeometry(run.parts);
  const measurements: [string, number][] = [
    ["Largura total", b.right - b.left],
    ["Altura do conjunto", b.top - b.bottom],
    ["Profundidade total", b.front - b.back],
  ];
  if (run.floor !== undefined && b.bottom - run.floor > 0.1) {
    measurements.push(["Do piso ao topo", b.top - run.floor]);
  }
  return (
    <article className="td-sheet">
      <div className="td-sheet-content td-combined">
        <TechnicalSheetHeader title="Detalhamento do conjunto" info={info} />
        <div className="td-combined-views">
          <div className="td-combined-column">
            <FurnitureView run={run} kind="front" title="Elevação frontal" />
            <FurnitureView run={run} kind="front" title="Elevação interna" interior />
          </div>
          <div className="td-combined-column">
            <TechnicalInstallationDrawing run={run} compact />
            <FurnitureView run={run} kind="detail" title="Perspectiva isométrica" showRoom={showRoom} />
          </div>
        </div>
        {verified ? <dl className="td-measurements" aria-label="Dimensões externas do conjunto">
          {measurements.map(([label, value]) => <div key={label}>
            <dt>{label}</dt><dd>{formatMillimeters(value)} <span>mm</span></dd>
          </div>)}
        </dl> : <p className="td-measurements">Cotas omitidas. O Promob contém geometria que exige conferência neste conjunto.</p>}
      </div>
      <TechnicalTitleBlock fields={fields} info={info} />
    </article>
  );
}

export function TechnicalElevationSheet({ run, fields, info, interior }: {
  run: AssemblyRun; fields: TechnicalTitleFields; info: TechnicalSheetInfo; interior: boolean;
}) {
  const title = interior ? "Elevação interna cotada" : "Elevação frontal cotada";
  const layout = useMemo(() => generatedPrintLayout(run, "front", false, interior ? "interior" : "facade"), [run, interior]);
  return (
    <article className="td-sheet">
      <div className="td-sheet-content td-elevation-content">
        <TechnicalSheetHeader title={title} info={info} />
        <FurnitureView run={run} kind="front" title={title} interior={interior} paperLayout={layout} />
        {hasUnverifiedTechnicalGeometry(run.parts) && <p>Cotas omitidas. Confira os contornos no Promob.</p>}
      </div>
      <TechnicalTitleBlock fields={fields} info={info} scale={layout.denominator} />
    </article>
  );
}
