import { type KeyboardEvent, type MouseEvent, type PointerEvent, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { projectViewCube, type CubeDirection, type CubeFaceId } from "./nesting-view-cube";

interface Props {
  orientation: THREE.Quaternion;
  onNavigate: (direction: CubeDirection) => void;
  onRotate: (dx: number, dy: number) => void;
}

/** Non-WebGL overlay: a miniature camera-synced cube, independent of the CNC model. */
export function NestingViewCube({ orientation, onNavigate, onRotate }: Props) {
  const { faces, edges, corners } = useMemo(() => projectViewCube(orientation), [orientation]);
  const [hovered, setHovered] = useState<string | null>(null);
  const drag = useRef<{ id: number; startX: number; startY: number; x: number; y: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);
  const beginDrag = (event: PointerEvent<SVGSVGElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    suppressClick.current = false;
    drag.current = {
      id: event.pointerId, startX: event.clientX, startY: event.clientY,
      x: event.clientX, y: event.clientY, moved: false,
    };
    // Capture only after an actual drag: capturing immediately would retarget
    // the click from polygon/edge/corner to <svg> and break face navigation.
  };
  const moveDrag = (event: PointerEvent<SVGSVGElement>) => {
    const current = drag.current;
    if (!current || current.id !== event.pointerId) return;
    const dx = event.clientX - current.x, dy = event.clientY - current.y;
    current.x = event.clientX; current.y = event.clientY;
    if (!current.moved && Math.hypot(current.x - current.startX, current.y - current.startY) <= 4) return;
    if (!current.moved) {
      current.moved = true;
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    suppressClick.current = true;
    if (dx || dy) onRotate(dx, dy);
  };
  const endDrag = (event: PointerEvent<SVGSVGElement>) => {
    if (!drag.current || drag.current.id !== event.pointerId) return;
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
  };
  const cancelDrag = (event: PointerEvent<SVGSVGElement>) => {
    if (drag.current?.id !== event.pointerId) return;
    suppressClick.current = true;
    endDrag(event);
  };
  const captureClick = (event: MouseEvent<SVGSVGElement>) => {
    // Dragged face/edge/corner must not snap to a view on pointerup.
    if (suppressClick.current) {
      event.preventDefault();
      event.stopPropagation();
      suppressClick.current = false;
    }
  };
  const fill: Record<CubeFaceId, string> = {
    top: "#e2e7ec", bottom: "#9aa8b8",
    front: "#c4cfd9", back: "#a9b7c5",
    left: "#afbdca", right: "#becbd5",
  };
  const go = (direction: CubeDirection) => onNavigate(direction);
  const keyboard = (event: KeyboardEvent, direction: CubeDirection) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      go(direction);
    }
  };
  return (
    <div
      className="pointer-events-auto absolute right-2 top-2 z-20 w-[72px] select-none rounded-lg border border-white/15 bg-[#111923]/85 p-0.5 shadow-xl backdrop-blur-sm sm:right-3 sm:top-3 sm:w-[84px]"
      aria-label="ViewCube: clique para escolher a vista ou arraste para girar o modelo 3D"
      data-testid="nesting-viewcube"
    >
      <svg viewBox="0 0 160 160" className="block h-auto w-full cursor-grab touch-none active:cursor-grabbing"
        aria-label="Cubo de orientação interativo: arraste para girar"
        role="group"
        onPointerDown={beginDrag} onPointerMove={moveDrag} onPointerUp={endDrag}
        onPointerCancel={cancelDrag} onClickCapture={captureClick}>
        <ellipse cx="80" cy="105" rx="71" ry="35" fill="none" stroke="#8192a6" strokeOpacity=".33" strokeWidth="2" />
        <ellipse cx="80" cy="105" rx="58" ry="28" fill="none" stroke="#8192a6" strokeOpacity=".16" strokeDasharray="4 5" />
        {faces.map((face) => {
          const key = `face-${face.id}`;
          const active = hovered === key;
          return (
            <g key={key}>
              <polygon
                points={face.points.map((v) => `${v.x.toFixed(2)},${v.y.toFixed(2)}`).join(" ")}
                fill={active ? "#f3fbff" : fill[face.id]}
                stroke="#657586" strokeWidth="1.4" strokeLinejoin="round"
                className="cursor-pointer outline-none focus-visible:stroke-sky-400"
                role="button" tabIndex={0} aria-label={face.description}
                onClick={() => go(face.direction)} onKeyDown={(event) => keyboard(event, face.direction)}
                onPointerEnter={() => setHovered(key)} onPointerLeave={() => setHovered(null)}
              >
                <title>{face.description}</title>
              </polygon>
              <text x={face.center.x} y={face.center.y + 3}
                textAnchor="middle" fontFamily="system-ui, sans-serif" fontSize={face.label === "BOTTOM" ? 8 : 9.5}
                fontWeight="700" fill="#334155" letterSpacing=".2" pointerEvents="none">
                {face.label}
              </text>
            </g>
          );
        })}
        {edges.map((edge) => {
          const key = `edge-${edge.key}`;
          return (
            <g key={key} role="button" tabIndex={0} aria-label={edge.description}
              className="cursor-pointer outline-none"
              onClick={() => go(edge.direction)} onKeyDown={(event) => keyboard(event, edge.direction)}
              onPointerEnter={() => setHovered(key)} onPointerLeave={() => setHovered(null)}>
              <title>{edge.description}</title>
              <line x1={edge.a.x} y1={edge.a.y} x2={edge.b.x} y2={edge.b.y}
                stroke={hovered === key ? "#38bdf8" : "#697b8c"} strokeWidth={hovered === key ? 5 : 2.2} />
              <line x1={edge.a.x} y1={edge.a.y} x2={edge.b.x} y2={edge.b.y}
                stroke="transparent" strokeWidth="12" pointerEvents="stroke" />
            </g>
          );
        })}
        {corners.map((corner) => {
          const key = corner.key;
          return (
            <circle key={key} cx={corner.point.x} cy={corner.point.y}
              r={hovered === key ? 6.5 : 4} fill={hovered === key ? "#38bdf8" : "#e5edf3"}
              stroke="#667788" strokeWidth="1.1"
              className="cursor-pointer outline-none focus-visible:stroke-sky-400"
              role="button" tabIndex={0} aria-label={corner.description}
              onClick={() => go(corner.direction)} onKeyDown={(event) => keyboard(event, corner.direction)}
              onPointerEnter={() => setHovered(key)} onPointerLeave={() => setHovered(null)}>
              <title>{corner.description}</title>
            </circle>
          );
        })}
      </svg>
      <button type="button" onClick={() => go([-0.6, -1, 0.9])}
        className="mx-auto mb-0.5 block rounded px-1 py-0 text-[7px] font-semibold tracking-wide text-slate-200 transition-colors hover:bg-slate-600/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400"
        aria-label="Restaurar vista isométrica">
        ISOMÉTRICA
      </button>
    </div>
  );
}
