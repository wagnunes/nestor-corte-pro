import type { CncOpKind, CncSettings, CncTool } from "./types";

/** Broca: só fura na vertical — nunca pode cortar, fresar ou interpolar. */
export function isDrillTool(t: CncTool | null | undefined): boolean {
  return !!t && /BROCA/i.test(t.description);
}

/** Ferramenta que pode se deslocar lateralmente no material. */
export function canMill(t: CncTool | null | undefined): boolean {
  return !!t && !isDrillTool(t);
}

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
  if (!/CORTE|RECORTES|CANAIS|SOBRA/i.test(layer)) return null;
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

/** Ferramenta compatível com o furo Ø35 no modo atual: broca Ø35 (DRILL) ou fresa menor que Ø35 (BORE). */
export function isHole35Compatible(t: CncTool, mode: "BORE" | "DRILL"): boolean {
  if (mode === "DRILL") return /BROCA/i.test(t.description) && Math.abs(t.diameter - 35) <= 0.05;
  return !/BROCA/i.test(t.description) && t.diameter > 0 && t.diameter < 34.9;
}

/** Ferramentas compatíveis com o Ø35, em ordem de sugestão. */
export function hole35Candidates(s: CncSettings): CncTool[] {
  const mode = s.hole35Mode === "DRILL" ? "DRILL" : "BORE";
  const list = s.tools.filter((t) => isHole35Compatible(t, mode)).sort((a, b) => a.number - b.number);
  if (mode === "BORE") {
    const score = (t: CncTool) => (/FRESA/i.test(t.description) ? 0 : 2) + (/CORTE/i.test(t.description) ? 0 : 1);
    list.sort((a, b) => score(a) - score(b) || a.number - b.number);
  }
  return list;
}

/** Sugestão automática para o Ø35. */
export function autoHole35Tool(s: CncSettings): CncTool | null {
  return hole35Candidates(s)[0] ?? null;
}

/** Resolve a ferramenta do Ø35: camada manual → escolha do operador → padrão por tipo (BORE) → automática. */
export function resolveHole35Tool(s: CncSettings, layer?: string): CncTool | null {
  const mode = s.hole35Mode === "DRILL" ? "DRILL" : "BORE";
  const pick = (n: number | null | undefined) => {
    if (n === null || n === undefined) return null;
    const t = s.tools.find((x) => x.number === n);
    return t && isHole35Compatible(t, mode) ? t : null;
  };
  return (
    (layer ? pick(s.toolByLayer[layer]) : null) ??
    pick(s.hole35Tool) ??
    (mode === "BORE" ? pick(s.toolFor.BORE) : null) ??
    autoHole35Tool(s)
  );
}

/** ToolManager: resolve ferramenta, avanços e rotação a partir da configuração do usuário. */
export class ToolManager {
  constructor(private readonly settings: CncSettings) {}

  toolNumberFor(kind: CncOpKind): number | null {
    return this.settings.toolFor[kind] ?? null;
  }

  /** Ferramenta da camada (ex.: "02_FUROS_D15_P13"); cai no padrão por tipo quando não definida. */
  toolNumberForLayer(layer: string, kind: CncOpKind): number | null {
    const manual = this.settings.toolByLayer[layer];
    if (manual != null) return manual;
    const auto = autoToolForLayer(layer, this.settings);
    // Automático nunca entrega broca para operação de fresagem.
    if (auto && (kind === "DRILL" || canMill(auto))) return auto.number;
    return this.toolNumberFor(kind);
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
