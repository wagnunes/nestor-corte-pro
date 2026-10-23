/** Presets para canais que ultrapassam uma ou duas bordas da peça.
 * Coordenadas no referencial inferior-esquerdo, em milímetros.
 * Mantém a geometria real sem recortar a trajetória ao limite da peça.
 */
export type EdgeChannelExit = "top" | "bottom" | "left" | "right" | "vertical" | "horizontal";
export function edgeChannelPreset(
  width: number, height: number, exit: EdgeChannelExit,
  offset = 20, channelWidth = 6, reach = 100, extension = 10,
): { x: number; y: number; width: number; height: number } | null {
  if (![width, height, offset, channelWidth, reach, extension].every(Number.isFinite) ||
      width <= 0 || height <= 0 || offset < 0 || channelWidth <= 0 || reach <= 0 || extension <= 0) return null;
  const vertical = exit === "top" || exit === "bottom" || exit === "vertical";
  const limit = vertical ? width : height;
  if (offset + channelWidth > limit) return null;
  const span = vertical ? height : width;
  if (exit === "vertical") return { x: offset, y: -extension, width: channelWidth, height: span + 2 * extension };
  if (exit === "horizontal") return { x: -extension, y: offset, width: span + 2 * extension, height: channelWidth };
  const inside = Math.min(reach, span);
  if (exit === "top") return { x: offset, y: span - inside, width: channelWidth, height: inside + extension };
  if (exit === "bottom") return { x: offset, y: -extension, width: channelWidth, height: inside + extension };
  if (exit === "right") return { x: span - inside, y: offset, width: inside + extension, height: channelWidth };
  return { x: -extension, y: offset, width: inside + extension, height: channelWidth };
}
