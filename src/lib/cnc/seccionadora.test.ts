import { describe, expect, it } from "vitest";
import { defaultProject } from "./demo";
import { optimizeSeccionadora, type SawSettings } from "./seccionadora";
import { sawPiecesCsv, sawCutsCsv, sawOffcutsCsv, sawPlanJson, sawPrintHtml } from "./seccionadora-export";
import { withGrainGroup } from "./grain-groups";
import type { Piece, ProjectSettings } from "./types";

const settings = (): ProjectSettings => ({ ...defaultProject().settings, allowRotation: false });
const config = (extra: Partial<SawSettings> = {}): SawSettings => ({
  width: 1200, height: 2400, kerf: 4, margin: 0, minOffcutSide: 100, direction: "X", ...extra,
});
const piece = (id: string, width: number, height: number, quantity = 1): Piece => ({
  id, code: id, name: id, material: "CARVALHO", thickness: 15,
  width, height, quantity, grainDirection: "none", rotationLocked: false,
  edgeBanding: { top: false, bottom: false, left: false, right: false },
  face: "TOP", operations: [],
  origin: { file: "teste.csv", line: 1, jsonPath: null },
});

describe("seccionadora: duas etapas guilhotinadas", () => {
  it("posiciona peças da mesma largura na faixa e aplica 4 mm de serra entre cortes", () => {
    const original = [piece("A", 500, 700), piece("B", 500, 800), piece("C", 500, 500), piece("D", 600, 400)];
    const plan = optimizeSeccionadora(original, settings(), config());
    expect(plan.kind).toBe("NESTOR_SECCIONADORA_2_ETAPAS");
    expect(plan.unplaced).toHaveLength(0);
    expect(plan.sheets).toHaveLength(1);
    const sh = plan.sheets[0]!;
    expect(sh.items).toHaveLength(4);
    expect(sh.direction).toBe("X");
    expect(sh.strips).toHaveLength(2);
    expect(sh.strips[0]!.x).toBe(0);
    expect(sh.strips[1]!.x).toBe(sh.strips[0]!.width + 4);
    for (const strip of sh.strips) {
      for (let i = 1; i < strip.items.length; i++) {
        const prev = strip.items[i - 1]!;
        const curr = strip.items[i]!;
        expect(curr.y).toBe(prev.y + prev.height + 4);
        expect(curr.width).toBe(prev.width);
      }
    }
    expect(sh.cuts.every((c) => c.stage === 1 || c.stage === 2)).toBe(true);
    expect(sh.cuts.map((c) => c.order)).toEqual(sh.cuts.map((_, i) => i + 1));
    expect(sh.cuts.findIndex((c) => c.stage === 2)).toBeGreaterThan(0);
    expect(sh.cuts.filter((c) => c.stage === 1).every((c) => c.axis === "X")).toBe(true);
    expect(sh.cuts.filter((c) => c.stage === 2).every((c) => c.axis === "Y")).toBe(true);
  });

  it("mantém materiais e espessuras separados, mesmo com mesmo código de dimensões", () => {
    const p = piece("A", 250, 600);
    const plan = optimizeSeccionadora([p, { ...p, id: "B", code: "B", thickness: 18 },
      { ...p, id: "C", code: "C", material: "AREIA" }], settings(), config());
    expect(plan.unplaced).toHaveLength(0);
    expect(plan.sheets).toHaveLength(3);
    expect(new Set(plan.sheets.map((s) => s.material + ":" + s.thickness)).size).toBe(3);
  });

  it("mantém grupos de veio unidos e na ordem, e rejeita grupos que não caibam inteiros", () => {
    const s = settings();
    const three = [piece("PORTA1", 250, 600), piece("PORTA2", 270, 600), piece("PORTA3", 240, 600)]
      .map((p) => ({ ...p, grainDirection: "vertical" as const }));
    const grouped = withGrainGroup(three, three.map((p) => p.id), "grupo-01", s);
    expect(grouped.error).toBeNull();
    const plan = optimizeSeccionadora(grouped.pieces, s, config());
    expect(plan.unplaced).toHaveLength(0);
    expect(plan.sheets).toHaveLength(1);
    const sorted = plan.sheets[0]!.items;
    expect(sorted.map((p) => p.code)).toEqual(["PORTA1", "PORTA2", "PORTA3"]);
    expect(sorted.map((p) => p.y)).toEqual([0, 0, 0]);
    expect(sorted[1]!.x).toBe(sorted[0]!.width + 4);
    expect(sorted[2]!.x).toBe(sorted[0]!.width + 4 + sorted[1]!.width + 4);
    const narrow = optimizeSeccionadora(grouped.pieces, s, config({ width: 600 }));
    expect(narrow.sheets).toHaveLength(0);
    expect(narrow.unplaced).toHaveLength(3);
  });

  it("trava o grupo em direção X quando o operador solicita a direção Y", () => {
    const s = settings();
    const two = [piece("P1", 200, 600), piece("P2", 200, 600)]
      .map((p) => ({ ...p, grainDirection: "vertical" as const }));
    const grouped = withGrainGroup(two, two.map((p) => p.id), "gr1", s).pieces;
    const result = optimizeSeccionadora(grouped, s, config({ direction: "Y" }));
    expect(result.sheets[0]!.direction).toBe("X");
  });

  it("separa apenas peças retangulares, sem modificar ou apagar operações CNC", () => {
    const drilled = { ...piece("FURADA", 250, 450), operations: [{
      id: "f1", pieceId: "FURADA", type: "BLIND_HOLE" as const,
      x: 30, y: 30, width: null, height: null, diameter: 5, depth: 10,
      angle: null, face: "TOP" as const, tool: null, metadata: {},
    }] };
    const before = JSON.stringify(drilled);
    const plan = optimizeSeccionadora([drilled], settings(), config());
    expect(JSON.stringify(drilled)).toBe(before);
    expect(plan.warnings.join(" ")).toMatch(/usinagens/i);
    expect(plan.totalPieces).toBe(1);
    const shaped = { ...piece("CURVA", 250, 450), contour: [
      { x: 0, y: 0 }, { x: 250, y: 0 }, { x: 250, y: 450 }, { x: 0, y: 450 },
    ] };
    const skipped = optimizeSeccionadora([shaped], settings(), config());
    expect(skipped.unplaced).toHaveLength(1);
    expect(skipped.sheets).toHaveLength(0);
  });

  it("respeita margem pré-refilo e reporta sobras retangulares", () => {
    const plan = optimizeSeccionadora([piece("P1", 250, 450)], settings(),
      config({ margin: 10, minOffcutSide: 100 }));
    expect(plan.unplaced).toHaveLength(0);
    expect(plan.sheets[0]!.items[0]).toMatchObject({ x: 10, y: 10 });
    expect(plan.sheets[0]!.offcuts.length).toBeGreaterThan(0);
    expect(plan.warnings.join(" ")).toMatch(/pré-refilo/i);
  });

  it("rejeita parâmetros sem largura de serra válida", () => {
    expect(() => optimizeSeccionadora([piece("X", 200, 500)], settings(), config({ kerf: 0 })))
      .toThrow(/serra/i);
    expect(() => optimizeSeccionadora([piece("X", 200, 500)], settings(), config({ margin: 700 })))
      .toThrow(/margem/i);
  });

  it("exporta CSV/JSON com peças e etapas, sem comandos executáveis", () => {
    const plan = optimizeSeccionadora([piece("A", 500, 600)], settings(), config());
    expect(sawPiecesCsv(plan)).toContain('"Codigo"');
    expect(sawPiecesCsv(plan)).toContain('"A"');
    expect(sawCutsCsv(plan)).toContain('"Etapa"');
    expect(sawOffcutsCsv(plan)).toContain('"Area_m2"');
    const json = JSON.parse(sawPlanJson(plan));
    expect(json.machineProgram).toBe(false);
    expect(json.format).toBe("NESTOR_SECCIONADORA_UNIVERSAL_V1");
    expect(json.sheets[0].cuts.every((c: { stage: number }) => c.stage === 1 || c.stage === 2)).toBe(true);
    const html = sawPrintHtml(plan, "Plano <Segurança>");
    expect(html).toContain("Plano &lt;Segurança&gt;");
    expect(html).toContain("NÃO É ARQUIVO DE COMANDO");
    expect(html).not.toContain("Plano <Segurança>");
  });

  it("bloqueia exportação com qualquer peça não posicionada", () => {
    const plan = optimizeSeccionadora([piece("OK", 200, 500), piece("GIGANTE", 1400, 500)],
      settings(), config());
    expect(plan.unplaced).toHaveLength(1);
    expect(() => sawCutsCsv(plan)).toThrow(/incompleto/i);
    expect(() => sawPiecesCsv(plan)).toThrow(/incompleto/i);
    expect(() => sawPlanJson(plan)).toThrow(/incompleto/i);
  });

  it("não agrupa por engano faixas com larguras diferentes para cortar em apenas duas etapas", () => {
    const plan = optimizeSeccionadora([piece("A", 245, 700), piece("B", 246, 700)],
      settings(), config());
    const stripFor = (code: string) => plan.sheets.flatMap((s) => s.strips)
      .find((strip) => strip.items.some((item) => item.code === code))!;
    expect(stripFor("A").index).not.toBe(stripFor("B").index);
  });
});
