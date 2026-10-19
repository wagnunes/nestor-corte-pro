/** Laminate UVs are already sheet-space millimetres. Do not rotate them again
 * by the placed piece's rotation: that would break grain continuity. */
export function nestingTextureRotation(grain: string | undefined, calibrationRotation: number): number {
  return ((grain === "horizontal" ? 90 : 0) + calibrationRotation) * Math.PI / 180;
}