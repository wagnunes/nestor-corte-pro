import type { CNCOperation } from "./types";

export const RHEX_VBIT_BEVEL_LABEL = "Chanfro 45° (V-bit)";
export const RHEX_VBIT_BEVEL_PENDING =
  "O roteiro SMART indica um chanfro de 45°. Faltam a profundidade e o percurso com a fresa V-bit para liberar a exportação.";

export function isRhexVBitBevel(op: CNCOperation): boolean {
  return op.type === "CUSTOM" && op.metadata["source"] === "rhex" &&
    op.metadata["rhexMachining"] === "45GINF";
}
