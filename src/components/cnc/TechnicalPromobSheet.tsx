import { useId, useMemo } from "react";
import type { Promob3DPart, SceneTexture } from "@/lib/cnc/promob-3d";
import type { PrintDimension, PrintPoint } from "@/lib/cnc/promob-print";
import type { AssemblyRun } from "@/lib/cnc/technical-assembly";
import { generatedPrintLayout, PRINT_VIEW_NAMES, printDimensionPlacement, printDimensionSegments, printProjector, projectPrintFaces, type GeneratedPrintView } from "@/lib/cnc/promob-print-geometry";
import { TechnicalTitleBlock, type TechnicalTitleFields, type TechnicalSheetInfo } from "./TechnicalTitleBlock";

function SheetDimension({ dimension }: { dimension: PrintDimension }) {
  const { start, end, middle, readableAngle } = printDimensionPlacement(dimension);
  const line = ([x1, y1]: PrintPoint, [x2, y2]: PrintPoint) => `M${x1} ${y1}L${x2} ${y2}`;
  const tick = ([x, y]: PrintPoint) => line([x - dimension.tick / 2, y + dimension.tick], [x + dimension.tick / 2, y - dimension.tick]);
  const labelWidth = Math.max(3.5, dimension.label.length * 1.7 + 1);
  return (
    <g aria-label={dimension.description ? `${dimension.description} · ${dimension.label} mm` : undefined}>
      <path stroke="#252525" strokeWidth=".16" fill="none" d={
        printDimensionSegments(dimension, start, end).map(([from, to]) => line(from, to)).join("") + tick(start) + tick(end) +
        (dimension.extensions ? line(dimension.witnesses?.[0] ?? dimension.start, start) + line(dimension.witnesses?.[1] ?? dimension.end, end) : "")
      } />
      <g transform={`translate(${middle[0]} ${middle[1]}) rotate(${readableAngle})`}>
        <rect x={-labelWidth / 2} y="-4.7" width={labelWidth} height="3.6" fill="white" />
        <text y="-1.8" textAnchor="middle" fontFamily="Courier New, monospace" fontSize="2.7" fill="#222">{dimension.label}</text>
      </g>
    </g>
  );
}

export function TechnicalPromobSheet({ run, kind, fields, logo, textures, materials, showRoom, info }: {
  run: AssemblyRun; kind: GeneratedPrintView; fields: TechnicalTitleFields; logo?: string | undefined;
  textures?: Record<string, SceneTexture> | undefined;
  showRoom?: boolean;
  info: TechnicalSheetInfo;
  materials?: ReadonlyMap<Promob3DPart, Promob3DPart> | undefined;
}) {
  const { dimensions, guideLines, project, faces, floorPaths } = useMemo(() => {
    const layout = generatedPrintLayout(run, kind, showRoom);
    const project = printProjector(layout.view);
    const parts = materials ? run.parts.map((part) => materials.get(part) ?? part) : run.parts;
    return { ...layout, project, faces: projectPrintFaces([...layout.walls, ...parts], project, textures, run.surfaces) };
  }, [run, kind, textures, materials, showRoom]);
  const id = useId();
  const textureKeys = [...new Set(faces.flatMap(({ texture }) => texture ? [texture.key] : []))];
  const imageIds = new Map(textureKeys.map((key, index) => [key, `${id}-t${index}`]));
  const title = `${PRINT_VIEW_NAMES[kind]} · ${run.name}`;
  return (
    <article className="td-sheet">
      <div className="td-sheet-content td-sheet-promob">
        <h2 className="td-sheet-label">{title}</h2>
        <svg viewBox="10 10 277 156" role="img" aria-label={title}>
          {floorPaths.map((d, index) => <path key={index} d={d} fill="#f6f5f3" stroke="#c3c1bc"
            strokeWidth=".1" data-floor-context />)}
          {guideLines.map(({ start, end }, index) => <line key={index} x1={start[0]} y1={start[1]} x2={end[0]} y2={end[1]}
            stroke="#929292" strokeWidth=".16" />)}
          <defs>
            {textureKeys.map((key) => <image key={key} id={imageIds.get(key)} href={textures?.[key]?.image}
              width="1" height="1" preserveAspectRatio="none" />)}
            {faces.map((face, index) => (face.texture || face.clipped) && (
              <clipPath key={index} id={`${id}-f${index}`}><path d={face.visiblePath} clipRule="evenodd" /></clipPath>
            ))}
          </defs>
          {faces.map((face, index) => (
            <g key={index} opacity={face.opacity}>
              <path d={face.visiblePath} fill={face.fill} fillRule="evenodd" />
              <g clipPath={face.texture || face.clipped ? `url(#${id}-f${index})` : undefined}>
                {face.texture && <use href={`#${imageIds.get(face.texture.key)}`} transform={face.texture.transform} />}
                <path d={face.path} fill="none" stroke={face.opacity ? "#463a2f" : "#62615f"} strokeWidth={face.opacity ? ".26" : ".1"} />
              </g>
            </g>
          ))}
          {run.labels.map((label, index) => {
            const [x, y] = project(label.position);
            const shifted = project([label.position[0], label.position[1], label.position[2] + label.height]);
            const size = Math.max(3.2, Math.min(8, Math.abs(y - shifted[1])));
            return <text key={index} x={x} y={y} data-module-reference fontFamily="Arial, sans-serif" fontSize={size}
              textAnchor="middle" dominantBaseline="central" fill="#b00000">{label.text}</text>;
          })}
          {dimensions.map((item, index) => <SheetDimension key={index} dimension={item} />)}
        </svg>
      </div>
      <TechnicalTitleBlock fields={fields} logo={logo} info={info} />
    </article>
  );
}
