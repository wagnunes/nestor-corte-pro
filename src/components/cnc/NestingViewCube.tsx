import { type KeyboardEvent, useMemo, useState } from "react";
import * as THREE from "three";
import { projectViewCube, type CubeDirection, type CubeFaceId } from "./nesting-view-cube";

interface Props {
  orientation: THREE.Quaternion;
  onNavigate: (direction: CubeDirection) => void;
}

/** Non-WebGL overlay: a miniature camera-synced cube, independent of the CNC model. */
export function NestingViewCube({ orientation, onNavigate }: Props) {
  const { faces, edges, corners } = useMemo(() => projectViewCube(orientation), [orientation]);
  const [hovered, setHovered] = useState<string | null>(null);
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
      className="pointer-events-auto absolute right-2 top-2 z-20 w-[144px] select-none rounded-xl border border-white/15 bg-[#111923]/85 p-1 shadow-xl backdrop-blur-sm sm:right-3 sm:top-3 sm:w-[168px]"
      aria-label="ViewCube: orientação e navegação da câmera 3D"
      data-testid="nesting-viewcube"
    >
      <svg viewBox="0 0 160 160" className="block h-auto w-full" aria-label="Cubo de orientação interativo" role="group">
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
        className="mx-auto mb-1 block rounded px-3 py-0.5 text-[11px] font-semibold tracking-wide text-slate-200 transition-colors hover:bg-slate-600/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400"
        aria-label="Restaurar vista isométrica">
        ISOMÉTRICA
      </button>
    </div>
  );
}
