import { useEffect, useRef, useState, type PointerEvent } from "react";
import { graphicOperationAnchor, hitGraphicOperation, makeGraphicOperation, marqueeGraphicIds, snapGraphicPoint,
  type GraphicTool, type GraphicPoint, type SnapResult } from "@/lib/cnc/piece-graphic-editor";
import { importedDxfContourPoints } from "@/lib/cnc/dxf-piece-contours";
import type { Face, Piece } from "@/lib/cnc/types";

export interface PieceGraphicController {
  mode: GraphicTool;
  selectedIds: string[];
  snap: boolean;
  grid32: boolean;
  diameter: number;
  length: number;
  slotWidth: number;
  depth: number;
  face: Face;
  onSelect: (ids: string[]) => void;
  onCreate: (kind: "hole" | "slot", point: GraphicPoint) => void;
  onMove: (ids: string[], dx: number, dy: number) => void;
}
type Interaction =
  | { kind: "marquee"; start: GraphicPoint }
  | { kind: "move"; start: GraphicPoint; ids: string[]; anchor: GraphicPoint; inverse: DOMMatrix }
  | { kind: "place" };
type Preview = { dx: number; dy: number; ids: string[] };
const diff = (a:number,b:number) => Math.abs(a-b);
const n = (x:number) => Number(x.toFixed(3));

export function PieceGraphicLayer({ piece, scale, height, graphic }: {
  piece: Piece; scale: number; height: number; graphic: PieceGraphicController;
}) {
  const [hover, setHover] = useState<{ at: GraphicPoint; snap: SnapResult } | null>(null);
  const [marquee, setMarquee] = useState<{ start: GraphicPoint; end: GraphicPoint } | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const interaction = useRef<Interaction | null>(null);

  useEffect(() => {
    interaction.current = null;
    setPreview(null); setHover(null); setMarquee(null);
  }, [piece.id, graphic.mode]);

  const pointerMatrix = (e: PointerEvent<SVGGElement>): DOMMatrix | null => {
    const m = e.currentTarget.getScreenCTM();
    if (!m || !Number.isFinite(m.a) || Math.abs(m.a*m.d-m.b*m.c)<1e-12) return null;
    return m.inverse();
  };
  const fromPointer = (e: PointerEvent<SVGGElement>, inverse = pointerMatrix(e)): GraphicPoint | null => {
    if (!inverse) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(inverse);
    return {x:p.x/scale,y:(height-p.y)/scale};
  };
  const tol = (e: PointerEvent<SVGGElement>) => {
    const m = e.currentTarget.getScreenCTM();
    return Math.min(25, 10 / Math.max(1e-5, scale * Math.hypot(m?.a??1,m?.b??0)));
  };
  const snapAt = (e:PointerEvent<SVGGElement>, at:GraphicPoint, exclude:string[]=[]):SnapResult =>
    graphic.snap ? snapGraphicPoint(piece,at,tol(e),graphic.grid32,exclude) :
      {point:{x:n(at.x),y:n(at.y)},guideX:null,guideY:null};
  const down = (e:PointerEvent<SVGGElement>) => {
    if (e.button!==0 || e.altKey) return; // Alt conserva navegação/pan.
    const inverse = pointerMatrix(e);
    if (!inverse) return;
    const at = fromPointer(e, inverse); if (!at) return;
    e.stopPropagation(); e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    if (graphic.mode==="hole" || graphic.mode==="slot") {
      interaction.current={kind:"place"};
      setHover({at,snap:snapAt(e,at)});
      return;
    }
    const tolerance = tol(e);
    const hits = piece.operations.filter((op) => hitGraphicOperation(op, at, tolerance)).reverse();
    const hit = hits.find((op) => graphic.selectedIds.includes(op.id) && importedDxfContourPoints(op).length >= 3) ?? hits[0];
    if (hit) {
      const hitId = hit.id;
      const ids=e.shiftKey
        ? graphic.selectedIds.includes(hitId) ? graphic.selectedIds.filter(id=>id!==hitId)
          : [...graphic.selectedIds,hitId]
        : graphic.selectedIds.includes(hitId) ? graphic.selectedIds : [hitId];
      graphic.onSelect(ids);
      const anchor = graphicOperationAnchor(hit);
      if (!e.shiftKey && anchor) {
        interaction.current={kind:"move",start:at,ids,anchor,inverse};
        setPreview({dx:0,dy:0,ids});
      }
      return;
    }
    interaction.current={kind:"marquee",start:at};
    setMarquee({start:at,end:at});
    if (!e.shiftKey) graphic.onSelect([]);
  };
  const move=(e:PointerEvent<SVGGElement>)=>{
    const active=interaction.current;
    const at=fromPointer(e, active?.kind === "move" ? active.inverse : undefined);if(!at)return;
    if (!active) {
      if (graphic.mode==="hole"||graphic.mode==="slot") setHover({at,snap:snapAt(e,at)});
      return;
    }
    e.stopPropagation();
    if (active.kind==="marquee") {
      setMarquee({start:active.start,end:at});
    } else if (active.kind==="move") {
      const target={x:active.anchor.x+at.x-active.start.x,y:active.anchor.y+at.y-active.start.y};
      const snapped=snapAt(e,target,active.ids);
      setHover({at,snap:snapped});
      setPreview({dx:n(snapped.point.x-active.anchor.x),dy:n(snapped.point.y-active.anchor.y),ids:active.ids});
    } else setHover({at,snap:snapAt(e,at)});
  };
  const up=(e:PointerEvent<SVGGElement>)=>{
    const active=interaction.current;
    if (!active) return;
    interaction.current=null;
    e.stopPropagation(); e.preventDefault();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    const at=fromPointer(e);
    if (active.kind==="place" && at) {
      const point=snapAt(e,at).point;
      if (point.x>=0 && point.y>=0 && point.x<=piece.width! && point.y<=piece.height!)
        graphic.onCreate(graphic.mode==="hole"?"hole":"slot",point);
    } else if (active.kind==="marquee" && at) {
      const result=marqueeGraphicIds(piece,active.start,at);
      if (Math.hypot(at.x-active.start.x,at.y-active.start.y)>tol(e))
        graphic.onSelect(e.shiftKey?[...new Set([...graphic.selectedIds,...result])]:result);
    } else if (active.kind==="move" && preview &&
      (diff(preview.dx,0)>1e-6 || diff(preview.dy,0)>1e-6)) {
      graphic.onMove(active.ids,preview.dx,preview.dy);
    }
    setPreview(null);setMarquee(null);
  };
  const cancel=()=>{
    interaction.current=null;
    setPreview(null);setMarquee(null);
  };
  const width=(piece.width??0)*scale;
  const options={diameter:graphic.diameter,length:graphic.length,
    slotWidth:graphic.slotWidth,depth:graphic.depth,face:graphic.face};
  const draft=hover&&(graphic.mode==="hole"||graphic.mode==="slot")
    ? makeGraphicOperation(piece,graphic.mode,hover.snap.point,options,()=> "graphic-preview") : null;
  const selected=piece.operations.filter(op=>graphic.selectedIds.includes(op.id) && graphicOperationAnchor(op));

  return (
    <g className="piece-graphic-layer" onPointerDown={down} onPointerMove={move}
      onPointerUp={up} onPointerCancel={cancel}
      data-graphic-tool={graphic.mode}>
      <rect x={0} y={0} width={width} height={height} fill="transparent"
        pointerEvents="all" aria-label="Área de edição gráfica da peça" />
      {selected.map(op=>{
        const dx=preview?.ids.includes(op.id)?preview.dx:0;
        const dy=preview?.ids.includes(op.id)?preview.dy:0;
        const points = importedDxfContourPoints(op);
        if (points.length >= 3) return (
          <polygon key={op.id} points={points.map((p) => `${(p.x + dx) * scale},${height - (p.y + dy) * scale}`).join(" ")}
            fill="none" stroke="var(--color-info)" strokeWidth={3} strokeDasharray="9 4" pointerEvents="none" />
        );
        const x=(op.x!+dx)*scale,y=height-(op.y!+dy)*scale;
        return op.diameter!=null
          ? <circle key={op.id} cx={x} cy={y} r={Math.max(5,(op.diameter/2)*scale+4)}
              fill="none" stroke="var(--color-info)" strokeWidth={3}
              strokeDasharray="9 4" pointerEvents="none"/>
          : <rect key={op.id} x={x} y={height-(op.y!+dy+op.height!)*scale}
              width={op.width!*scale} height={op.height!*scale} fill="none"
              stroke="var(--color-info)" strokeWidth={3} strokeDasharray="9 4" pointerEvents="none"/>;
      })}
      {marquee && <rect
        x={Math.min(marquee.start.x,marquee.end.x)*scale}
        y={height-Math.max(marquee.start.y,marquee.end.y)*scale}
        width={diff(marquee.start.x,marquee.end.x)*scale}
        height={diff(marquee.start.y,marquee.end.y)*scale}
        fill="var(--color-info)" fillOpacity={0.12}
        stroke="var(--color-info)" strokeWidth={2} strokeDasharray="8 5" pointerEvents="none"/>}
      {hover?.snap.guideX!=null && <line x1={hover.snap.guideX*scale} y1={0}
        x2={hover.snap.guideX*scale} y2={height} stroke="var(--color-info)"
        strokeDasharray="8 5" strokeWidth={1.5} pointerEvents="none"/>}
      {hover?.snap.guideY!=null && <line x1={0} y1={height-hover.snap.guideY*scale}
        x2={width} y2={height-hover.snap.guideY*scale} stroke="var(--color-info)"
        strokeDasharray="8 5" strokeWidth={1.5} pointerEvents="none"/>}
      {draft?.operation && (
        draft.operation.diameter!=null
          ? <circle cx={draft.operation.x!*scale} cy={height-draft.operation.y!*scale}
              r={draft.operation.diameter*scale/2}
              fill="var(--color-info)" fillOpacity={0.16} stroke="var(--color-info)"
              strokeWidth={2} pointerEvents="none"/>
          : <rect x={draft.operation.x!*scale}
              y={height-(draft.operation.y!+draft.operation.height!)*scale}
              width={draft.operation.width!*scale} height={draft.operation.height!*scale}
              fill="var(--color-info)" fillOpacity={0.16} stroke="var(--color-info)"
              strokeWidth={2} pointerEvents="none"/>
      )}
      {hover && (graphic.mode==="hole"||graphic.mode==="slot") &&
        <text x={hover.snap.point.x*scale+10} y={height-hover.snap.point.y*scale-10}
          fontSize={18} fill={draft?.error?"var(--color-critical)":"var(--color-info)"}
          pointerEvents="none">
          {"X "+n(hover.snap.point.x)+" / Y "+n(hover.snap.point.y)+(draft?.error?" (inválido)":"")}
        </text>}
    </g>
  );
}
