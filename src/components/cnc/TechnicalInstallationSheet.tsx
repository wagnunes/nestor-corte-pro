import { assemblyPoint, hasUnverifiedTechnicalGeometry, type AssemblyRun } from "@/lib/cnc/technical-assembly";
import { installationPlan, installationSection } from "@/lib/cnc/technical-installation";
import { printProjector, projectPrintFaces } from "@/lib/cnc/promob-print-geometry";
import { formatMillimeters } from "@/lib/cnc/technical-detailing";
import type { PrintPoint } from "@/lib/cnc/promob-print";
import { TechnicalSheetHeader, TechnicalTitleBlock, type TechnicalSheetInfo, type TechnicalTitleFields } from "./TechnicalTitleBlock";

const label = formatMillimeters;
const svgLine = ([x1, y1]: PrintPoint, [x2, y2]: PrintPoint) => `M${x1} ${y1}L${x2} ${y2}`;

export function TechnicalInstallationDrawing({ run, pointOffset = 0, compact = false }: {
  run: AssemblyRun; pointOffset?: number; compact?: boolean;
}) {
  const positions = compact ? [] : (run.installations ?? []).slice(pointOffset, pointOffset + 15);
  const { view, offsets } = installationPlan(run, positions, { x: 0, y: 0, width: 150, height: 100 });
  const projection = printProjector(view);
  const project = (point: Parameters<typeof projection>[0]): PrintPoint => {
    const [x, y] = projection(point);
    return [x, y];
  };
  const markers = positions.map(({ name, position }, index) => ({
    name, number: pointOffset + index + 1, center: project(position),
  })).sort((a, b) => a.center[0] - b.center[0]);
  const markerLabels: number[] = [];
  for (const [index, { center: [x] }] of markers.entries()) {
    const spaceOnRight = (markers.length - index - 1) * 8;
    const left = index === 0 ? 8 : markerLabels[index - 1]! + 8;
    markerLabels.push(Math.min(142 - spaceOnRight, Math.max(left, x)));
  }
  const walls = projectPrintFaces(run.walls ?? [], projection);
  const faces = projectPrintFaces(run.parts, projection);
  const section = installationSection(run);
  const b = run.bounds;
  const verified = !hasUnverifiedTechnicalGeometry(run.parts);
  const floor = run.floor ?? b.bottom;
  const cutLine = [
    assemblyPoint(run, section.station, b.back, b.top),
    assemblyPoint(run, section.station, b.front, b.top),
  ] as const;
  const scale = Math.min(65 / Math.max(1, b.front - b.back), 76 / Math.max(1, b.top - floor));
  const sectionPoint = ([a, z]: PrintPoint): PrintPoint => [
    62 + (a - (b.front + b.back) / 2) * scale, 88 - (z - floor) * scale,
  ];
  const [fx, fy] = run.facing;
  return (
    <>
      <div className={compact ? "td-views td-views-compact" : "td-views"}>
        <figure>
          <figcaption><strong>{compact ? "Vista superior" : "Planta de implantação"}</strong></figcaption>
          <svg viewBox="0 0 150 100" role="img" aria-label={compact ? "Vista superior" : "Planta de implantação"} overflow="hidden">
            {walls.map((face, index) => <path key={index} d={face.visiblePath} fill="#e8edf1"
              fillRule="evenodd" stroke="#8190a1" strokeWidth=".24" />)}
            {faces.map((face, index) => <path key={index} d={face.visiblePath} fill="#526b81" fillRule="evenodd"
              stroke="#223448" strokeWidth=".35" />)}
            <path d={svgLine(project(cutLine[0]), project(cutLine[1]))} stroke="#075985" strokeWidth=".5" strokeDasharray="2 1" />
            <text x={project(cutLine[0])[0]} y={project(cutLine[0])[1] - 3} textAnchor="middle" fontSize="3" fill="#075985">A</text>
            <text x={project(cutLine[1])[0]} y={project(cutLine[1])[1] + 5} textAnchor="middle" fontSize="3" fill="#075985">A</text>
            {!compact && offsets.map(({ start, end, side }) => <path key={side} aria-label={side}
              d={svgLine(project(start), project(end))} stroke="#27272a" strokeWidth=".5" />)}
            {markers.map(({ name, number, center: [x, y] }, index) => {
              const labelX = markerLabels[index]!;
              return <g key={number} aria-label={name}>
                <path d={svgLine([labelX, 8], [x, y])} stroke="#991b1b" strokeWidth=".3" />
                <circle cx={x} cy={y} r="1.5" fill="#b91c1c" />
                <text x={labelX} y="6.5" textAnchor="middle" fontSize="3.2" fill="#991b1b">I{number}</text>
              </g>;
            })}
          </svg>
          <div className="td-plan-legend"><span>Parede</span><span>Mobiliário</span><span>Linha de corte</span></div>
        </figure>
        <figure>
          <figcaption><strong>Corte A–A</strong>{verified && <> · {label(section.station - b.left)} mm da extremidade esquerda</>}</figcaption>
          <svg viewBox="0 0 125 100" role="img" aria-label="Corte vertical A–A">
            {section.sections.map((part, index) => <path key={`section-${index}`}
              aria-label={`${part.name || part.id} · espessura importada ${label(part.thickness)} mm`}
              d={part.contours.map((ring) => ring.map((point, i) => {
                const [x, y] = sectionPoint(point); return `${i ? "L" : "M"}${x} ${y}`;
              }).join("") + "Z").join("")} fill="#c8d1da" fillRule="evenodd" />)}
            {section.lines.map(([a, z], i) => <path key={i}
              d={svgLine(sectionPoint(a), sectionPoint(z))} stroke="#334155" strokeWidth=".4" />)}
            {run.floor !== undefined && <path d={svgLine(sectionPoint([b.back - 100, floor]), sectionPoint([b.front + 100, floor]))}
              stroke="#94a3b8" strokeWidth=".3" />}
            {section.depthSpan && (() => {
              const [a, c] = section.depthSpan;
              const start = sectionPoint([a, floor]), end = sectionPoint([c, floor]);
              return <g aria-label={`Profundidade real no corte · ${label(c - a)} mm`}>
                <path d={svgLine([start[0], 94], [end[0], 94]) + svgLine([start[0], 92], [start[0], 96]) +
                  svgLine([end[0], 92], [end[0], 96])} stroke="#223448" strokeWidth=".25" fill="none" />
                <text x={(start[0] + end[0]) / 2} y="92" fontSize="3" textAnchor="middle">{label(c - a)}</text>
              </g>;
            })()}
            {section.clearHeights.map(([low, high], index) => {
              const a = sectionPoint([b.front, low]), c = sectionPoint([b.front, high]);
              if (Math.abs(a[1] - c[1]) < 6) return null;
              const x = 106;
              return <g key={`gap-${index}`} aria-label={`Vão livre no corte · ${label(high - low)} mm`}>
                <path d={svgLine([x, a[1]], [x, c[1]]) + svgLine([x - 1, a[1]], [x + 1, a[1]]) +
                  svgLine([x - 1, c[1]], [x + 1, c[1]])} stroke="#223448" strokeWidth=".25" fill="none" />
                <text x={x + 2} y={(a[1] + c[1]) / 2} fontSize="3">{label(high - low)}</text>
              </g>;
            })}
          </svg>
          {section.omitted.length > 0 && <p>Peças omitidas do corte por geometria não verificável: {section.omitted.join(", ")}.</p>}
          <p className="td-cut-measures">Espessuras das peças interceptadas: {[...new Set(section.sections.map(({ thickness }) => label(thickness)))].join(" / ") || "NÃO INFORMADO"} mm. Seção pela geometria real; não inclui fixações ausentes do arquivo.</p>
          <p className="td-cut-measures">{verified ? <>Altura do conjunto <strong>{label(b.top - b.bottom)} mm</strong> · Profundidade <strong>{label(b.front - b.back)} mm</strong></> : "Cotas omitidas por geometria a conferir."}</p>
        </figure>
      </div>
      {!compact && <div className="td-installation-notes">
      {offsets.map(({ side, label: distance }) => <p key={side}><strong>{side}</strong> · Afastamento de {distance} mm</p>)}
      {positions.length > 0 && verified && <p><strong>Pontos identificados</strong> · lateral desde a esquerda / profundidade desde a face posterior / altura desde o piso, em mm.</p>}
      {positions.length > 0 && (
        <ol className="td-install-points">
          {positions.map(({ name, position: [x, y, z] }, i) => <li key={i}>
            I{pointOffset + i + 1} {name}{verified && <> · {label(-fy * x + fx * y - b.left)} / {label(fx * x + fy * y - b.back)} / {run.floor === undefined ? "—" : label(z - floor)}</>}
          </li>)}
        </ol>
      )}
      {positions.length === 0 && <p>Pontos de instalações a conferir em obra.</p>}
      <p>Confira interferências, folgas de instalação e pontos de fixação com o projeto e no local.</p>
      </div>}
    </>
  );
}

export function TechnicalInstallationSheet({ run, fields, info, pointOffset }: {
  run: AssemblyRun; fields: TechnicalTitleFields; info: TechnicalSheetInfo; pointOffset: number;
}) {
  return (
    <article className="td-sheet">
      <div className="td-sheet-content td-installation">
        <TechnicalSheetHeader title="Implantação e corte" info={info} />
        <TechnicalInstallationDrawing run={run} pointOffset={pointOffset} />
      </div>
      <TechnicalTitleBlock fields={fields} info={info} />
    </article>
  );
}
