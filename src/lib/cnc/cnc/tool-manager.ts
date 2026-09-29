import type { CncOpKind, CncSettings, CncTool } from "./types";

/** Diâmetro declarado no nome da camada de furo (ex.: "05_FUROS_D8_P11" → 8). */
export function layerHoleDiameter(layer: string): number | null {
  const m = /_FUROS_D([\d.,]+)_P/i.exec(layer);
  if (!m) return null;
  const d = Number(m[1]!.replace(",", "."));
  return Number.isFinite(d) && d > 0 ? d : null;
}

/**
 * Fresa do banco para camadas de corte/recorte/canal (01_CORTE, 05_RECORTES, 04_CANAIS).
 * Procura fresas Ø6 ("FRESA" na descrição); prefere a que cita "CORTE"
 * (a fresa de corte da máquina), depois a de menor número.
 */
function autoMillForLayer(layer: string, s: CncSettings): CncTool | null {
  if (!/CORTE|RECORTES|CANAIS/i.test(layer)) return null;
  const mills = s.tools
    .filter((t) => /FRESA/i.test(t.description) && Math.abs(t.diameter - 6) <= 0.05)
    .sort((a, b) => a.number - b.number);
  if (mills.length === 0) return null;
  return mills.find((t) => /CORTE/i.test(t.description)) ?? mills[0]!;
}

/** Ferramenta automática da camada: broca de mesmo diâmetro para furos; fresa Ø6 para corte/recorte/canal. Ø35 só quando hole35Mode = DRILL. */
export function autoToolForLayer(layer: string, s: CncSettings): CncTool | null {
  const d = layerHoleDiameter(layer);
  if (d === null) return autoMillForLayer(layer, s);
  if (Math.abs(d - 35) <= 0.05 && s.hole35Mode !== "DRILL") return null;
  const hits = s.tools
    .filter((t) => /BROCA/i.test(t.description) && Math.abs(t.diameter - d) <= 0.05)
    .sort((a, b) => a.number - b.number);
  return hits[0] ?? null;
}

/** ToolManager: resolve ferramenta, avanços e rotação a partir da configuração do usuário. */
export class ToolManager {
  constructor(private readonly settings: CncSettings) {}

  toolNumberFor(kind: CncOpKind): number | null {
    return this.settings.toolFor[kind] ?? null;
  }

  /** Ferramenta da camada (ex.: "02_FUROS_D15_P13"); cai no padrão por tipo quando não definida. */
  toolNumberForLayer(layer: string, kind: CncOpKind): number | null {
    return this.settings.toolByLayer[layer] ?? autoToolForLayer(layer, this.settings)?.number ?? this.toolNumberFor(kind);
  }

  get(number: number | null): CncTool | null {
    if (number === null) return null;
    return this.settings.tools.find((t) => t.number === number) ?? null;
  }

  isValid(t: CncTool | null): t is CncTool {
    return (
      !!t &&
      Number.isInteger(t.number) && t.number > 0 &&
      t.diameter > 0 && t.spindle > 0 && t.feed > 0 && t.plungeFeed > 0 &&
      t.passDepth >= 0
    );
  }
}
