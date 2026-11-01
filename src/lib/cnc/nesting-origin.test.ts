import { describe, expect, it } from "vitest";
import { runNesting } from "./nesting";
import { toSheet } from "./dxf";
import { mapSheetOperations } from "./cnc/operation-mapper";
import { TEST_CNC_SETTINGS } from "./cnc/test-tools";
import { defaultProject } from "./demo";
import type { Piece } from "./types";
import type { SheetOrigin } from "./coordinates";

const sample = (overrides: Partial<Piece> = {}): Piece => ({
  id: "one", code: "P1", name: "P1", material: "MDF", thickness: 15,
  width: 400, height: 300, quantity: 1, grainDirection: "vertical", rotationLocked: false,
  edgeBanding: { top: false, bottom: false, left: false, right: false },
  face: "TOP", origin: { file: "teste", line: 1, jsonPath: null },
  operations: [{ id: "f1", pieceId: "one", type: "HOLE", x: 45, y: 60,
    width: null, height: null, diameter: 5, depth: 10, angle: null,
    face: "TOP", tool: null, metadata: {} }],
  ...overrides,
});

function result(origin?: SheetOrigin, piece = sample(), sheetSize: { width: number; height: number } = { width: 1000, height: 1200 }) {
  const settings = defaultProject().settings;
  settings.sheet = { ...settings.sheet, width: sheetSize.width, height: sheetSize.height, margin: 10, gap: 12, material: "MDF", thickness: 15 };
  settings.cnc = { ...TEST_CNC_SETTINGS, ...(origin ? { sheetOrigin: origin } : {}) };
  settings.allowRotation = true;
  const sheet = runNesting([piece], settings).sheets[0];
  expect(sheet).toBeDefined();
  const item = sheet?.items[0];
  expect(item).toBeDefined();
  return { sheet: sheet!, item: item!, settings, piece };
}

describe("orientação física do nesting pelo ponto zero", () => {
  it("mantém o plano anterior sem origem definida (inferior esquerdo)", () => {
    const { item } = result();
    expect(item).toMatchObject({ x: 10, y: 10, rotation: 0 });
  });

  it.each(["bl", "br", "tl", "tr"] as const)("ancora no canto %s sem mudar área, margem ou dimensões", (origin) => {
    const base = result();
    const { sheet, item } = result(origin);
    expect(item.x).toBe(origin === "br" || origin === "tr" ? sheet.width - base.item.x - item.width : base.item.x);
    expect(item.y).toBe(origin === "tl" || origin === "tr" ? sheet.height - base.item.y - item.height : base.item.y);
    expect(item.x).toBeGreaterThanOrEqual(10);
    expect(item.y).toBeGreaterThanOrEqual(10);
    expect(item.x + item.width).toBeLessThanOrEqual(sheet.width - 10);
    expect(item.y + item.height).toBeLessThanOrEqual(sheet.height - 10);
    expect(sheet.utilization).toBe(base.sheet.utilization);
    expect(item.width).toBe(base.item.width);
    expect(item.height).toBe(base.item.height);
    expect(item.rotation).toBe(origin === "tr" ? 180 : 0);
  });

  it("gira também a posição do furo no modelo compartilhado pelo DXF e pelo CNC", () => {
    const base = result("bl");
    const turned = result("tr");
    const p0 = toSheet(base.item, base.piece, 45, 60);
    const p1 = toSheet(turned.item, turned.piece, 45, 60);
    expect(p1).toEqual({ x: turned.sheet.width - p0.x, y: turned.sheet.height - p0.y });
    const mapped = mapSheetOperations(turned.sheet, [turned.piece], turned.settings, turned.settings.cnc!);
    expect(mapped.ops.some((op) => op.kind === "DRILL" && op.point?.x === p1.x && op.point?.y === p1.y)).toBe(true);
  });

  it("não gira peças com rotação bloqueada, mas as ancora no canto escolhido", () => {
    const { sheet, item } = result("tr", sample({ rotationLocked: true }));
    expect(item.rotation).toBe(0);
    expect(item.x + item.width).toBe(sheet.width - 10);
    expect(item.y + item.height).toBe(sheet.height - 10);
  });

  it("mantém GAP e inverte a orientação 90° para 270° nas peças sem veio", () => {
    const piece = sample({ width: 850, height: 300, quantity: 2, grainDirection: "none" });
    const base = result("bl", piece);
    const turned = result("tr", piece);
    expect(base.sheet.items).toHaveLength(2);
    for (const original of base.sheet.items) {
      const rotated = turned.sheet.items.find((item) => item.instanceId === original.instanceId);
      expect(rotated).toMatchObject({
        x: turned.sheet.width - original.x - original.width,
        y: turned.sheet.height - original.y - original.height,
        rotation: (original.rotation + 180) % 360,
      });
    }
  });

  it("transforma 90° em 270° quando a chapa exige a rotação original", () => {
    // Na chapa padrão as duas peças podem caber a 0°; a rotação
    // deve ser forçada pela geometria, não presumida pela heurística.
    const piece = sample({ width: 850, height: 300, grainDirection: "none" });
    const bl = result("bl", piece, { width: 500, height: 1200 });
    const tr = result("tr", piece, { width: 500, height: 1200 });
    expect(bl.item.rotation).toBe(90);
    expect(tr.item.rotation).toBe(270);
    expect(tr.item.instanceId).toBe(bl.item.instanceId);
    expect(tr.item.x).toBe(tr.sheet.width - bl.item.x - bl.item.width);
    expect(tr.item.y).toBe(tr.sheet.height - bl.item.y - bl.item.height);
  });

  it("posiciona também as sobras no canto escolhido, usando suas dimensões reais", () => {
    const { settings, piece } = result("tr");
    const sheet = runNesting([piece], settings, undefined, [{ id: "s1", material: "MDF", thickness: 15, width: 700, height: 800 }]).sheets[0];
    expect(sheet?.offcutId).toBe("s1");
    expect(sheet?.items[0]?.x).toBe(700 - 10 - 400);
    expect(sheet?.items[0]?.y).toBe(800 - 10 - 300);
  });
});