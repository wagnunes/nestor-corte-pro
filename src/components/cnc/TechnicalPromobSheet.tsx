import { useId } from "react";
import type { PrintDimension, PrintPoint, PrintView, PromobPrintPage, TechnicalPrintScene } from "@/lib/cnc/promob-print";
import { printDimensionPlacement, printProjector, projectPrintFaces } from "@/lib/cnc/promob-print-geometry";
import { TechnicalTitleBlock, type TechnicalTitleFields } from "./TechnicalTitleBlock";

function NativeDimension({ dimension }: { dimension: PrintDimension }) {
  const { start, end, middle, readableAngle } = printDimensionPlacement(dimension);
  const line = ([x1, y1]: PrintPoint, [x2, y2]: PrintPoint) => `M${x1} ${y1}L${x2} ${y2}`;
  const tick = ([x, y]: PrintPoint) => line([x - dimension.tick / 2, y + dimension.tick], [x + dimension.tick / 2, y - dimension.tick]);
  const labelWidth = Math.max(3.5, dimension.label.length * 1.7 + 1);
  return (
    <g>
      <path stroke="#252525" strokeWidth=".16" fill="none" d={
        line(start, end) + tick(start) + tick(end) +
        (dimension.extensions ? line(dimension.start, start) + line(dimension.end, end) : "")
      } />
      <g transform={`translate(${middle[0]} ${middle[1]}) rotate(${readableAngle})`}>
        <rect x={-labelWidth / 2} y="-4.7" width={labelWidth} height="3.6" fill="white" />
        <text y="-1.8" textAnchor="middle" fontFamily="Courier New, monospace" fontSize="2.7" fill="#222">{dimension.label}</text>
      </g>
    </g>
  );
}

function NativeView({ view, scene }: { view: PrintView; scene: TechnicalPrintScene }) {
  const id = useId();
  const project = printProjector(view);
  const isHidden = (reference?: { ids: readonly string[]; layer: string }) => reference &&
    (view.hiddenLayers.has(reference.layer) || reference.ids.some((id) => view.hidden.has(id)));
  const parts = scene.parts.filter((part, index) => !view.hidden.has(part.id) && !isHidden(scene.partRefs[index]));
  const faces = projectPrintFaces(parts, project);
  return (
    <g clipPath={`url(#${id})`}>
      <defs><clipPath id={id}><rect x={view.box.x} y={view.box.y} width={view.box.width} height={view.box.height} /></clipPath></defs>
      {faces.map((face, index) => (
        <path key={index} d={face.path} fill={face.fill} fillRule="evenodd" stroke="#62615f" strokeWidth=".10" />
      ))}
      {scene.labels.filter((label) => !isHidden(label)).map((label, index) => {
        const [x, y] = project(label.position);
        const shifted = project([label.position[0], label.position[1], label.position[2] + label.height]);
        const size = Math.abs(y - shifted[1]);
        return Number.isFinite(x + y + size) && size > 0 ? (
          <text key={index} x={x} y={y} fontFamily="Arial, sans-serif" fontSize={size}
            textAnchor="middle" dominantBaseline="central" fill="#b00000">{label.text}</text>
        ) : null;
      })}
    </g>
  );
}

export function TechnicalPromobSheet({ page, scene, fields, useImportedLogo }: {
  page: PromobPrintPage; scene: TechnicalPrintScene; fields: TechnicalTitleFields; useImportedLogo: boolean;
}) {
  return (
    <article className="td-sheet">
      <div className="td-sheet-content td-sheet-promob">
        <h2 className="td-sheet-label">{page.name}</h2>
        <svg viewBox="10 10 277 156" role="img" aria-label={page.name}>
          {page.views.map((view, index) => <NativeView key={index} view={view} scene={scene} />)}
          {page.dimensions.map((dimension, index) => <NativeDimension key={index} dimension={dimension} />)}
        </svg>
      </div>
      <TechnicalTitleBlock fields={fields} logo={useImportedLogo ? page.logo : undefined} />
    </article>
  );
}
