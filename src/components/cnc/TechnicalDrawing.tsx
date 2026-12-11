import type { PreviewVector } from "@/lib/cnc/promob-preview-features";
import {
  formatMillimeters, projectTechnicalPoint, technicalEdges, TECHNICAL_VIEWS,
  type TechnicalPanel, type TechnicalView,
} from "@/lib/cnc/technical-detailing";

type Callout = { reference: string; position: PreviewVector; lines?: [PreviewVector, PreviewVector][] };

const WIDTH = 430;
const HEIGHT = 210;
const MARGIN = 54;
const projectCenter = (panel: TechnicalPanel): PreviewVector => {
  const first = panel.part.vertices[0]!;
  const last = panel.part.vertices[7]!;
  return [(first[0] + last[0]) / 2, (first[1] + last[1]) / 2, (first[2] + last[2]) / 2];
};

export function TechnicalDrawing({ panels, view, identified = [], callouts = [] }: {
  panels: TechnicalPanel[];
  view: TechnicalView;
  identified?: TechnicalPanel[];
  callouts?: Callout[];
}) {
  const viewSpec = TECHNICAL_VIEWS[view];
  const markers = [
    ...identified.map((panel): Callout => ({ reference: panel.reference, position: projectCenter(panel) })),
    ...callouts,
  ];
  let xMin = Infinity, yMin = Infinity, xMax = -Infinity, yMax = -Infinity;
  function expand(point: PreviewVector) {
    const [x, y] = projectTechnicalPoint(point, view);
    xMin = Math.min(xMin, x);
    xMax = Math.max(xMax, x);
    yMin = Math.min(yMin, y);
    yMax = Math.max(yMax, y);
  }
  for (const { part } of panels) {
    for (const vertex of part.shape ? [...part.shape.bottom, ...part.shape.top] : part.vertices) expand(vertex);
  }
  for (const marker of markers) {
    expand(marker.position);
    for (const [a, b] of marker.lines ?? []) { expand(a); expand(b); }
  }
  const width = xMax - xMin;
  const height = yMax - yMin;
  const scale = Math.min((WIDTH - 2 * MARGIN) / Math.max(width, 1), (HEIGHT - 48) / Math.max(height, 1));
  const left = (WIDTH - width * scale) / 2;
  const top = (HEIGHT - height * scale) / 2 + 4;
  const right = left + width * scale;
  const bottom = top + height * scale;
  function project(point: PreviewVector): [number, number] {
    const [x, y] = projectTechnicalPoint(point, view);
    return [left + (x - xMin) * scale, top + (yMax - y) * scale];
  }
  function path(edges: Iterable<[PreviewVector, PreviewVector]>) {
    const commands = [];
    for (const [start, end] of edges) {
      const [x1, y1] = project(start).map((v) => v.toFixed(2));
      const [x2, y2] = project(end).map((v) => v.toFixed(2));
      if (x1 !== x2 || y1 !== y2) commands.push(`M${x1} ${y1}L${x2} ${y2}`);
    }
    return commands.join("");
  }

  const active = new Set(identified);
  const projectedMarkers = markers.map(({ reference, position }) => ({ reference, coordinates: project(position) }))
    .sort((a, b) => a.coordinates[0] - b.coordinates[0]);
  const columns = [projectedMarkers.slice(0, Math.ceil(markers.length / 2)), projectedMarkers.slice(Math.ceil(markers.length / 2))];

  return (
    <figure className="td-drawing">
      <figcaption>{viewSpec.label}</figcaption>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={viewSpec.label}>
        <g fill="none" stroke={markers.length ? "#617487" : "#31465b"} strokeWidth={markers.length ? 0.65 : 0.85}>
          {panels.map((panel, index) => (
            <path key={index} d={path(technicalEdges(panel.part))}
              stroke={active.has(panel) ? "#075e87" : undefined} strokeWidth={active.has(panel) ? 1.4 : undefined} />
          ))}
        </g>
        {viewSpec.axes && (
          <g stroke="#006589" strokeWidth=".8" fill="none">
            <path d={`M${left} ${top - 14}V${top - 2}M${right} ${top - 14}V${top - 2}M${left} ${top - 10}H${right}M${right + 2} ${top}H${right + 15}M${right + 2} ${bottom}H${right + 15}M${right + 11} ${top}V${bottom}`} />
            <g stroke="none" fill="#004f6b" fontSize="10" fontWeight="600">
              <text x={(left + right) / 2} y={top - 14} textAnchor="middle">{viewSpec.axes[0]} {formatMillimeters(width)}</text>
              <text x={right + 15} y={(top + bottom) / 2} dominantBaseline="central">{viewSpec.axes[1]} {formatMillimeters(height)}</text>
            </g>
          </g>
        )}
        {callouts.map(({ reference, lines }) => <path key={reference} d={path(lines ?? [])}
          fill="none" stroke="#9b3c15" strokeWidth="1.45" />)}
        {columns.map((column, side) => column.sort((a, b) => a.coordinates[1] - b.coordinates[1]).map(({ reference, coordinates: [x, y] }, index) => {
          const tagX = side ? WIDTH - 25 : 25;
          const tagY = HEIGHT / 2 + (index - (column.length - 1) / 2) * 35;
          const color = callouts.length ? "#9b3c15" : "#075e87";
          return (
            <g key={reference}>
              <path d={`M${x} ${y}L${side ? tagX - 22 : tagX + 22} ${tagY - 4}`} stroke={color} strokeWidth=".8" />
              <circle cx={x} cy={y} r="2.2" fill={color} />
              <rect x={tagX - 20} y={tagY - 13} width="40" height="18" rx="4" fill="#fff" stroke={color} />
              <text x={tagX} y={tagY} textAnchor="middle" fontSize="11" fontWeight="700" fill={color}>{reference}</text>
            </g>
          );
        }))}
      </svg>
    </figure>
  );
}
