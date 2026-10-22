import type { CNCOperation, Piece, Face } from "./types";

export type HardwareBrand = "Blum" | "Häfele" | "FGVTN" | "Hettich";
export type HardwareKind = "door" | "drawer";
export const HARDWARE_BRANDS: HardwareBrand[] = ["Blum", "Häfele", "FGVTN", "Hettich"];
export const HARDWARE_MODELS: Record<HardwareBrand, { door: string; drawer: string }> = {
  Blum: { door: "CLIP top BLUMOTION 110°", drawer: "TANDEMBOX — fixador de frente" },
  "Häfele": { door: "Metalla 510 110°", drawer: "Fixador frontal — modelo a confirmar" },
  FGVTN: { door: "MS Slow", drawer: "Sistema de gaveta — modelo a confirmar" },
  Hettich: { door: "Sensys 8645i 110°", drawer: "Sistema de gaveta — modelo a confirmar" },
};

export function detectHardwareKind(piece: Pick<Piece, "name">): HardwareKind | null {
  const name = piece.name.toUpperCase();
  if (/FRT[_\s-]*GAV|FRENTE.*GAV/.test(name)) return "drawer";
  if (/PTA[_\s-]|PORTA/.test(name)) return "door";
  return null;
}

export type DoorTemplateConfig = {
  kind: "door"; brand: HardwareBrand; model: string; face?: Face;
  hingeEdge: "left" | "right" | "top" | "bottom";
  count: number; endOffset: number; edgeDistance: number; diameter: number; depth: number;
};
export type DrawerTemplateConfig = {
  kind: "drawer"; brand: HardwareBrand; model: string; face?: Face;
  leftOffset: number; rightOffset: number; bottomOffset: number; diameter: number; depth: number;
};
export type HardwareTemplateConfig = DoorTemplateConfig | DrawerTemplateConfig;

export function buildHardwareTemplate(piece: Piece, config: HardwareTemplateConfig): { operations: CNCOperation[]; error: string | null } {
  const w = piece.width, h = piece.height, t = piece.thickness;
  if (w === null || h === null || t === null || w <= 0 || h <= 0 || t <= 0) return { operations: [], error: "Dimensões e espessura devem estar informadas." };
  const values = config.kind === "door"
    ? [config.count, config.endOffset, config.edgeDistance, config.diameter, config.depth]
    : [config.leftOffset, config.rightOffset, config.bottomOffset, config.diameter, config.depth];
  if (values.some((n) => !Number.isFinite(n) || n <= 0)) return { operations: [], error: "Informe todas as medidas positivas do gabarito." };
  if (config.depth >= t) return { operations: [], error: "A profundidade deve ser menor que a espessura (furo cego)." };
  if (!config.model.trim()) return { operations: [], error: "Selecione e confirme o modelo da ferragem." };
  const centers: { x: number; y: number }[] = [];
  if (config.kind === "door") {
    if (!Number.isInteger(config.count) || config.count < 2 || config.count > 8) return { operations: [], error: "A quantidade de dobradiças deve ser entre 2 e 8." };
    const vertical = config.hingeEdge === "left" || config.hingeEdge === "right";
    const length = vertical ? h : w;
    if (2 * config.endOffset >= length) return { operations: [], error: "As posições das dobradiças ultrapassam o comprimento útil." };
    for (let i = 0; i < config.count; i++) {
      const along = config.endOffset + (length - 2 * config.endOffset) * i / (config.count - 1);
      centers.push(vertical
        ? { x: config.hingeEdge === "left" ? config.edgeDistance : w - config.edgeDistance, y: along }
        : { x: along, y: config.hingeEdge === "bottom" ? config.edgeDistance : h - config.edgeDistance });
    }
  } else {
    if (config.leftOffset + config.rightOffset >= w) return { operations: [], error: "Os fixadores se sobrepõem na largura da frente." };
    centers.push({ x: config.leftOffset, y: config.bottomOffset }, { x: w - config.rightOffset, y: config.bottomOffset });
  }
  const diameter = config.diameter;
  if (centers.some(({ x, y }) => x - diameter / 2 < 0 || x + diameter / 2 > w || y - diameter / 2 < 0 || y + diameter / 2 > h))
    return { operations: [], error: "Um ou mais furos ultrapassam os limites físicos da peça." };
  for (let i = 0; i < centers.length; i++) {
    for (let j = i + 1; j < centers.length; j++) {
      if (Math.hypot(centers[i]!.x - centers[j]!.x, centers[i]!.y - centers[j]!.y) < diameter + 1)
        return { operations: [], error: "Furos do gabarito sobrepostos. Ajuste as distâncias." };
    }
  }
  for (const center of centers) {
    if (piece.operations.some((op) => op.x !== null && op.y !== null && op.diameter !== null &&
      Math.hypot(center.x - op.x, center.y - op.y) < (diameter + op.diameter) / 2 + 1))
      return { operations: [], error: "O gabarito interfere em uma furação existente. Nenhum furo foi aplicado." };
  }
  const operations: CNCOperation[] = centers.map((center, index) => ({
    id: `hardware_${crypto.randomUUID()}`, pieceId: piece.id, type: config.kind === "door" ? "HINGE" : "BLIND_HOLE",
    x: Math.round(center.x * 1000) / 1000, y: Math.round(center.y * 1000) / 1000,
    width: null, height: null, diameter, depth: config.depth, angle: null, face: config.face ?? "TOP", tool: null,
    metadata: { source: "hardware-template", brand: config.brand, model: config.model, templateKind: config.kind, position: index + 1 },
  }));
  return { operations, error: null };
}
