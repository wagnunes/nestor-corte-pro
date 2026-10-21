import type { CNCOperation, Face } from "./types";

/** Only Ø35 hole operations use Face A when the source omits the face. */
export function isHole35(op: CNCOperation): boolean {
  return ["HOLE", "THROUGH_HOLE", "BLIND_HOLE", "DRILLING", "HINGE", "MINIFIX", "DOWEL"].includes(op.type)
    && op.diameter !== null && Math.abs(op.diameter - 35) <= 0.05;
}

export function operationFace(op: CNCOperation): Face {
  if (op.face === "TOP" || op.face === "BOTTOM") return op.face;
  return isHole35(op) ? "TOP" : "unknown";
}