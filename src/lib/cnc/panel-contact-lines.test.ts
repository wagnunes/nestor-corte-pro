import { describe, expect, it } from "vitest";
import { panelContactLines, PANEL_CONTACT_TOLERANCE_MM, type ContactPanel, type ContactPoint } from "./panel-contact-lines";

function box(lo: ContactPoint, hi: ContactPoint, moduleId = "A"): ContactPanel {
  const vertices: ContactPoint[] = [];
  for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]]) vertices.push([x, y, z]);
  return { vertices, kind: "painel", moduleId };
}
export function whiteCabinetPanels(): ContactPanel[] {
  return [
    box([-5, 494, -5], [605, 500, 805]), // inset back extends behind sides/base/top
    box([0, 0, 0], [18, 500, 800]),
    box([582, 0, 0], [600, 500, 800]),
    box([18, 0, 0], [582, 500, 18]),
    box([18, 0, 782], [582, 500, 800]),
    box([18, 0, 390], [582, 500, 408]),
  ];
}
const has = (panels: ContactPanel[], a: ContactPoint, b: ContactPoint, options = {}) => panelContactLines(panels, options).some((line) =>
  ([line.a, line.b].every((p, i) => p.every((v, k) => Math.abs(v - ((i === 0 ? a : b)[k] ?? 0)) < 1e-5))) ||
  ([line.b, line.a].every((p, i) => p.every((v, k) => Math.abs(v - ((i === 0 ? a : b)[k] ?? 0)) < 1e-5))));

describe("uniões internas visuais de painéis", () => {
  it("desenha limites fundo-lateral que não são arestas de nenhuma caixa", () => {
    const cabinet = whiteCabinetPanels();
    expect(has(cabinet, [18, 494, 0], [18, 494, 800])).toBe(true);
    expect(has(cabinet, [582, 494, 0], [582, 494, 800])).toBe(true);
  });
  it("recorta fundo-base/tampo/prateleira ao intervalo comum, não à extensão do fundo", () => {
    const cabinet = whiteCabinetPanels();
    for (const z of [18, 782, 390, 408]) expect(has(cabinet, [18, 494, z], [582, 494, z])).toBe(true);
  });
  it("não cria contorno para folga significativa em mm", () => {
    expect(PANEL_CONTACT_TOLERANCE_MM).toBe(0.2);
    expect(panelContactLines([box([0, 494, 0], [600, 500, 800]), box([0, 0, 0], [18, 493, 800])])).toEqual([]);
  });
  it("aceita somente pequena diferença de arredondamento, sem estender segmentos", () => {
    const near = [box([0, 494, 0], [600, 500, 800]), box([0, 0, 10], [18, 493.9, 790])];
    expect(has(near, [18, 494, 10], [18, 494, 790])).toBe(true);
    expect(panelContactLines(near).every((l) => [l.a, l.b].every((p) => p[2] >= 10 && p[2] <= 790))).toBe(true);
  });
  it("mantém referências locais quando todo o armário gira e desloca", () => {
    const angle = 0.43, c = Math.cos(angle), s = Math.sin(angle);
    const transform = ([x, y, z]: ContactPoint): ContactPoint => [x * c - y * s + 1200, x * s + y * c - 80, z + 220];
    const rotated = whiteCabinetPanels().map((p) => ({ ...p, vertices: p.vertices.map(transform) }));
    expect(has(rotated, transform([18, 494, 0]), transform([18, 494, 800]))).toBe(true);
    expect(panelContactLines(rotated)).toHaveLength(panelContactLines(whiteCabinetPanels()).length);
  });
  it("exclui ocultos e módulos inativos, sem linhas fantasmas", () => {
    const cabinet = whiteCabinetPanels();
    expect(panelContactLines(cabinet, { hidden: new Set([0]) }).some((l) => l.panels.includes(0))).toBe(false);
    expect(panelContactLines(cabinet, { hidden: new Set([0, 1, 2, 3, 4, 5]) })).toEqual([]);
    expect(panelContactLines([cabinet[0] as ContactPanel, { ...cabinet[1] as ContactPanel, moduleId: "B" }], { activeModule: "A" })).toEqual([]);
  });
  it("recalcula contato na posição explodida, em vez de arrastar união antiga", () => {
    const panels = [box([-5, 494, -5], [605, 500, 805]), box([0, 0, 0], [18, 500, 800])];
    expect(panelContactLines(panels).length).toBeGreaterThan(0);
    expect(panelContactLines(panels, { explode: 1, center: [300, 250, 400] })).toEqual([]);
  });
  it("pula paredes, contornos especiais/molduras e caixas inválidas sem modificar nada", () => {
    const back = whiteCabinetPanels()[0];
    if (!back) throw new Error("fixture ausente");
    const side = box([0, 0, 0], [18, 500, 800]);
    for (const unsupported of [{ ...side, kind: "parede" }, { ...side, shape: { outline: [[0, 0]] } }, { ...side, prism: {} }, { ...side, shapeIssue: "contorno rejeitado" }, { ...side, vertices: side.vertices.slice(1) }]) {
      const panels = [back, unsupported], before = JSON.stringify(panels);
      expect(panelContactLines(panels)).toEqual([]);
      expect(JSON.stringify(panels)).toBe(before);
    }
  });
  it("é determinístico, imutável e elimina segmentos duplicados", () => {
    const panels = whiteCabinetPanels(), before = JSON.stringify(panels);
    const first = panelContactLines(panels);
    expect(panelContactLines(panels)).toEqual(first);
    expect(JSON.stringify(panels)).toBe(before);
    const keys = first.map((l) => [l.a, l.b].map((p) => p.join(",")).sort().join("|"));
    expect(new Set(keys).size).toBe(keys.length);
  });
  it("filtra volumes distantes e não inventa contato só porque os AABBs se sobrepõem", () => {
    const panels = Array.from({ length: 500 }, (_, i) => box([i * 1000, 0, 0], [i * 1000 + 18, 500, 800]));
    expect(panelContactLines(panels)).toEqual([]);
    expect(panelContactLines([box([0, 0, 0], [18, 500, 800]), box([3, 10, 20], [6, 490, 780])])).toEqual([]);
  });
});