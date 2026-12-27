import type { CNCOperation } from "./types";

const EDGE_BY_SOURCE_FACE = {
  LEFT: "LEFT",
  RIGHT: "RIGHT",
  TOP: "FRONT",
  BOTTOM: "BACK",
} as const;

type RhexMachiningEdge = typeof EDGE_BY_SOURCE_FACE[keyof typeof EDGE_BY_SOURCE_FACE];

export interface RhexEdgeHole {
  jobIndex: number;
  edge: RhexMachiningEdge;
  x: number | null;
  y: number | null;
  diameter: number;
  depth: number | null;
}

export const RHEX_EDGE_LABELS: Record<RhexMachiningEdge, string> = {
  LEFT: "ESQUERDA",
  RIGHT: "DIREITA",
  FRONT: "FRONTAL",
  BACK: "TRASEIRA",
};

/** No SMART, Top/Bottom são bordas. Upper e Under identificam as faces. */
export function rhexMachiningEdge(raw: unknown): RhexMachiningEdge | null {
  const face = typeof raw === "string" ? raw.trim().toUpperCase() : "";
  return Object.hasOwn(EDGE_BY_SOURCE_FACE, face)
    ? EDGE_BY_SOURCE_FACE[face as keyof typeof EDGE_BY_SOURCE_FACE]
    : null;
}

export function rhexOperationEdge(op: CNCOperation): RhexMachiningEdge | null {
  const savedEdge = op.metadata["rhexLateralFace"];
  if (savedEdge === "LEFT" || savedEdge === "RIGHT" || savedEdge === "FRONT" || savedEdge === "BACK") return savedEdge;
  return op.metadata["source"] === "rhex" ? rhexMachiningEdge(op.metadata["rhexRawFace"]) : null;
}
