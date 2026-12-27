import type { CncSettings, CncTool } from "./cnc/types";
import type { CNCOperation, Piece } from "./types";

export const RHEX_VBIT_BEVEL_LABEL = "Chanfro 45° (V-bit)";
export const RHEX_VBIT_BEVEL_PENDING =
  "Informe no Editor de Peça a profundidade do chanfro a partir da face superior.";
export const RAIZEN_VBIT: CncTool = {
  number: 9, description: "CORTE 45 · V-bit 90°", diameter: 32, vBitAngle: 90,
  spindle: 20000, feed: 4000, plungeFeed: 2000, passDepth: 8,
};
export const VBIT_EDGE_CLEARANCE = RAIZEN_VBIT.diameter / 2 + 0.01;

export function isRhexVBitBevel(op: CNCOperation): boolean {
  return op.type === "CUSTOM" && op.metadata["source"] === "rhex" &&
    op.metadata["rhexMachining"] === "45GINF";
}

export function isRaizenVBit(tool: CncTool): boolean {
  return tool.number === RAIZEN_VBIT.number && tool.diameter === RAIZEN_VBIT.diameter &&
    tool.vBitAngle === RAIZEN_VBIT.vBitAngle && tool.spindle === RAIZEN_VBIT.spindle &&
    tool.feed === RAIZEN_VBIT.feed && tool.plungeFeed === RAIZEN_VBIT.plungeFeed &&
    tool.passDepth === RAIZEN_VBIT.passDepth;
}

/** Aceita o segmento documentado na exportação SMART, na unidade original mm. */
function hasRhexLowerEdge(piece: Piece, op: CNCOperation): boolean {
  const reference = op.metadata["rhexBevelReference"];
  if (typeof reference !== "string" || piece.contour?.length || piece.grainDirection !== "none" ||
      !piece.width || !piece.height) return false;
  try {
    const job = JSON.parse(reference);
    const points = job?.Vertices;
    return job?.Face === "Upper" && job.Strategy === "Center" && job.Depth === 0 &&
      job.ToolDiameter === 0 && job.Cross === true && Array.isArray(points) && points.length === 2 &&
      points.every((p) => p?.Y === 0 && !p.Curve && !p.Bulge) &&
      points.some((p) => p.X === 0) && points.some((p) => p.X === piece.width);
  } catch {
    return false;
  }
}

export function rhexVBitBevelError(piece: Piece, op: CNCOperation, cnc?: CncSettings): string | null {
  const depth = op.depth;
  if (depth === null) return RHEX_VBIT_BEVEL_PENDING;
  if (!hasRhexLowerEdge(piece, op)) return "O chanfro exige a borda reta inferior registrada no SMART e uma peça retangular sem veio.";
  if (!piece.thickness || !Number.isFinite(depth) || depth < 0.001 || depth > RAIZEN_VBIT.diameter / 2 ||
      depth > piece.thickness + 0.1 + 1e-8 || depth >= piece.height!) {
    return "A profundidade do chanfro deve respeitar o limite de 16 mm da T9 e, no máximo, 0,10 mm além da espessura da peça.";
  }
  if (cnc?.activePostId) return "O chanfro V-bit de referência requer o pós Raizen embutido.";
  if (cnc?.commonLineEnabled) return "Desative o corte por linha única para usar o chanfro V-bit.";
  if (cnc && (!Number.isFinite(cnc.safeZ) || !Number.isFinite(cnc.toolChangeZ) ||
      cnc.safeZ <= piece.thickness || cnc.toolChangeZ < cnc.safeZ)) {
    return "Confira as alturas Z de segurança e da troca de ferramenta para o chanfro V-bit.";
  }
  const tools = cnc?.tools.filter((tool) => tool.number === RAIZEN_VBIT.number) ?? [];
  if (tools.length !== 1 || !isRaizenVBit(tools[0]!)) {
    return "Cadastre ou confirme a T9 V-bit de 90° e Ø32 mm em Configurações CNC.";
  }
  return null;
}
