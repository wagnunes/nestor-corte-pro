import { describe, expect, it } from "vitest";
import { compactCommonLines, sheetCommonLines } from "./common-line";
import { mapSheetOperations } from "./cnc/operation-mapper";
import { orderOperations } from "./cnc/tap-generator";
import { TEST_CNC_SETTINGS } from "./cnc/test-tools";
import type { NestedSheet, Piece, ProjectSettings } from "./types";

const piece = (id: string, w: number, h: number): Piece =>
  ({ id, code: id, name: id, width: w, height: h, thickness: 18, quantity: 1, material: "MDF", grain: "NONE", operations: [], edges: {} } as unknown as Piece);
const cnc = { ...TEST_CNC_SETTINGS, toolFor: { ...TEST_CNC_SETTINGS.toolFor, OUTER_CUT: 3 }, toolByLayer: {}, commonLineEnabled: true, commonLineMinArea: 350_000 };
const settings = { sheet: { width: 2740, height: 1840, thickness: 18, margin: 15, gap: 12 }, cnc } as unknown as ProjectSettings;
const item = (id: string, x: number, w: number, h: number) => ({ instanceId: id, pieceId: id, code: id, x, y: 15, rotation: 0 as const, width: w, height: h, copyIndex: 1 });
const sheet = (items: ReturnType<typeof item>[]): NestedSheet =>
  ({ index: 1, width: 2740, height: 1840, thickness: 18, material: "MDF", items, usedArea: 0, usableArea: 1, utilization: 0 } as unknown as NestedSheet);

describe("corte por linha única", () => {
  it("aproxima peças ≥ 350.000 mm² ao diâmetro da fresa (6 mm)", () => {
    const pcs = [piece("A", 800, 600), piece("B", 800, 600)];
    const s = compactCommonLines(sheet([item("A", 15, 800, 600), item("B", 827, 800, 600)]), new Map(pcs.map((p) => [p.id, p])), settings);
    expect(s.items[1]!.x).toBe(15 + 800 + 6);
  });

  it("mantém a peça de referência ao lado do ponto zero direito", () => {
    const pcs = [piece("A", 800, 600), piece("B", 800, 600)];
    const settingsRight = { ...settings, cnc: { ...cnc, sheetOrigin: "br" as const } };
    const s = compactCommonLines(sheet([item("A", 15, 800, 600), item("B", 827, 800, 600)]), new Map(pcs.map((p) => [p.id, p])), settingsRight);
    expect(s.items.map(({ x }) => x)).toEqual([21, 827]);
  });

  it("não agrupa peças abaixo de 350.000 mm²", () => {
    const pcs = [piece("A", 500, 600), piece("B", 500, 600)]; // 300.000 mm²
    const s = compactCommonLines(sheet([item("A", 15, 500, 600), item("B", 527, 500, 600)]), new Map(pcs.map((p) => [p.id, p])), settings);
    expect(s.items[1]!.x).toBe(527);
  });

  it("desligado: mantém o GAP", () => {
    const pcs = [piece("A", 800, 600), piece("B", 800, 600)];
    const off = { ...settings, cnc: { ...cnc, commonLineEnabled: false } } as ProjectSettings;
    const s = compactCommonLines(sheet([item("A", 15, 800, 600), item("B", 827, 800, 600)]), new Map(pcs.map((p) => [p.id, p])), off);
    expect(s.items[1]!.x).toBe(827);
  });

  it("no .TAP a divisória vem antes dos contornos e não é repetida", () => {
    const pcs = [piece("A", 800, 600), piece("B", 800, 600)];
    const s = sheet([item("A", 15, 800, 600), item("B", 821, 800, 600)]);
    expect(sheetCommonLines(s, new Map(pcs.map((p) => [p.id, p])), cnc)).toHaveLength(1);
    const { ops } = mapSheetOperations(s, pcs, settings, cnc);
    const ordered = orderOperations(ops);
    const firstOuter = ordered.findIndex((o) => o.kind === "OUTER_CUT" && !o.commonLine && !o.layer.includes("SOBRA"));
    const common = ordered.findIndex((o) => o.commonLine);
    expect(common).toBeGreaterThanOrEqual(0);
    expect(common).toBeLessThan(firstOuter);
    // Linha central x = 815 + 3 aparece só na divisória.
    const onLine = ordered.filter((o) => o.paths.some((p) => {
      const pts = [p.start, ...p.segs];
      return pts.some((q, i) => i > 0 && Math.abs(q.x - 818) < 1e-6 && Math.abs(pts[i - 1]!.x - 818) < 1e-6);
    }));
    expect(onLine).toHaveLength(1);
  });
});
