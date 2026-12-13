import { useId, useMemo } from "react";
import type { Promob3DPart, SceneTexture } from "@/lib/cnc/promob-3d";
import type { PrintDimension, PrintPoint } from "@/lib/cnc/promob-print";
import type { AssemblyRun } from "@/lib/cnc/technical-assembly";
import { generatedPrintLayout, PRINT_VIEW_NAMES, printDimensionPlacement, printDimensionSegments, printProjector, projectPrintFaces, type GeneratedPrintView } from "@/lib/cnc/promob-print-geometry";
import { formatMillimeters } from "@/lib/cnc/technical-detailing";
import { TechnicalSheetHeader, TechnicalTitleBlock, type TechnicalTitleFields, type TechnicalSheetInfo } from "./TechnicalTitleBlock";

function SheetDimension({ dimension }: { dimension: PrintDimension }) {
  const { start, end, middle, readableAngle } = printDimensionPlacement(dimension);
  const line = ([x1, y1]: PrintPoint, [x2, y2]: PrintPoint) => `M${x1} ${y1}L${x2} ${y2}`;
  const tick = ([x, y]: PrintPoint) => line([x - dimension.tick / 2, y + dimension.tick], [x + dimension.tick / 2, y - dimension.tick]);
  const labelWidth = Math.max(3.5, dimension.label.length * 1.95 + 1.4);
  return (
    <g aria-label={dimension.description ? `${dimension.description} · ${dimension.label} mm` : undefined}>
      <path stroke="#223448" strokeWidth=".24" fill="none" d={
        printDimensionSegments(dimension, start, end).map(([from, to]) => line(from, to)).join("") + tick(start) + tick(end) +
        (dimension.extensions ? line(dimension.witnesses?.[0] ?? dimension.start, start) + line(dimension.witnesses?.[1] ?? dimension.end, end) : "")
      } />
      <g transform={`translate(${middle[0]} ${middle[1]}) rotate(${readableAngle})`}>
        <rect x={-labelWidth / 2} y="-5.1" width={labelWidth} height="4.1" fill="white" />
        <text y="-1.8" textAnchor="middle" fontSize="3.1" fontWeight="650" fill="#14283a">{dimension.label}</text>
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
  const { dimensions, guideLines, project, faces, wallPaths, floorPaths } = useMemo(() => {
    const layout = generatedPrintLayout(run, kind, showRoom);
    const project = printProjector(layout.view);
    const parts = materials ? run.parts.map((part) => materials.get(part) ?? part) : run.parts;
    // Architectural context stays behind furniture in the graphical hierarchy.
    const wallPaths = projectPrintFaces(layout.walls, project).map(({ visiblePath }) => visiblePath);
    return { ...layout, project, wallPaths, faces: projectPrintFaces(parts, project, textures, run.surfaces) };
  }, [run, kind, textures, materials, showRoom]);
  const id = useId();
  const textureKeys = [...new Set(faces.flatMap(({ texture }) => texture ? [texture.key] : []))];
  const imageIds = new Map(textureKeys.map((key, index) => [key, `${id}-t${index}`]));
  const title = `${PRINT_VIEW_NAMES[kind]} · ${run.name}`;
  const b = run.bounds;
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
      <div className="td-sheet-content td-sheet-promob">
        <TechnicalSheetHeader title={PRINT_VIEW_NAMES[kind]} info={info} />
        <svg viewBox="10 10 277 156" role="img" aria-label={title} overflow="hidden">
          {floorPaths.map((d, index) => <path key={index} d={d} fill="#f6f5f3" stroke="#c3c1bc"
            strokeWidth=".1" data-floor-context />)}
          {wallPaths.map((d, index) => <path key={index} d={d} fill="#f2f5f7" fillRule="evenodd"
            stroke="#8797a6" strokeWidth=".24" strokeDasharray="1.6 1.1" data-wall-context />)}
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
          {dimensions.map((item, index) => <SheetDimension key={index} dimension={item} />)}
        </svg>
        <dl className="td-measurements" aria-label="Dimensões externas do conjunto">
          {measurements.map(([label, value]) => <div key={label}>
            <dt>{label}</dt><dd>{formatMillimeters(value)} <span>mm</span></dd>
          </div>)}
        </dl>
      </div>
      <TechnicalTitleBlock fields={fields} logo={logo} info={info} />
    </article>
  );
}
