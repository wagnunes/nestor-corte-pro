import { describe, expect, it } from "vitest";
import { defaultProject } from "./demo";
import { grainGroupError, grainGroupErrors, grainGroupsOf, withGrainGroup } from "./grain-groups";
import { runNesting } from "./nesting";
import { grainMaterialKey } from "./material-grain";
import { DEFAULT_CNC_SETTINGS } from "./cnc/types";
import type { Piece, ProjectSettings } from "./types";

const baseSettings = (): ProjectSettings => ({
  ...defaultProject().settings,
  sheet: { width: 1600, height: 1100, margin: 10, gap: 7, material: "Carvalho", thickness: 18 },
  nestingQuality: "fast",
  groupSameSizeMaterials: ["Carvalho"],
});

const piece = (id: string, width: number, height = 600): Piece => ({
  id, code: id, name: `Frente ${id}`, material: "Carvalho", thickness: 18,
  width, height, quantity: 1, grainDirection: "vertical", rotationLocked: false,
  edgeBanding: { top: true, bottom: false, left: true, right: false },
  face: "TOP",
  operations: [{
    id: `hole_${id}`, pieceId: id, type: "BLIND_HOLE", x: 30, y: 30,
    width: null, height: null, diameter: 5, depth: 10, angle: null,
    face: "TOP", tool: null, metadata: { source: "test" },
  }],
  origin: { file: "teste.csv", line: 2, jsonPath: null },
});

const originals = () => [piece("PORTA-1", 380), piece("PORTA-2", 425), piece("PORTA-3", 360)];

const grouped = (settings = baseSettings()) => {
  const original = originals();
  const result = withGrainGroup(original, original.map((p) => p.id), "grupo-01", settings);
  expect(result.error).toBeNull();
  return result.pieces;
};

const assertGroup = (pieces: Piece[], settings: ProjectSettings, offcuts: any[] = []) => {
  const nesting = runNesting(pieces, settings, undefined, offcuts, { advanced: false });
  expect(nesting.unplaced).toHaveLength(0);
  const group = grainGroupsOf(pieces)[0]!;
  const positions = group.pieces.map((piece) => {
    const sheet = nesting.sheets.find((s) => s.items.some((item) => item.pieceId === piece.id))!;
    const pos = sheet.items.find((item) => item.pieceId === piece.id)!;
    return { sheet, pos, piece };
  });
  expect(new Set(positions.map(({ sheet }) => sheet.index)).size).toBe(1);
  expect(positions.map(({ pos }) => pos.rotation)).toEqual([positions[0]!.pos.rotation, positions[0]!.pos.rotation, positions[0]!.pos.rotation]);
  for (let i = 1; i < positions.length; i++) {
    const last = positions[i - 1]!.pos;
    const current = positions[i]!.pos;
    expect(current.x).toBeCloseTo(last.x + last.width + settings.sheet.gap, 6);
    expect(current.y).toBeCloseTo(last.y, 6);
  }
  return { nesting, positions };
};

describe("grupos de veio: dados, validação e isolamento", () => {
  it("cria e reordena sem alterar furação, dimensões, material ou códigos", () => {
    const source = originals();
    const orig = structuredClone(source);
    const result = withGrainGroup(source, ["PORTA-3", "PORTA-1", "PORTA-2"], "grupo-01", baseSettings());
    expect(result.error).toBeNull();
    expect(grainGroupsOf(result.pieces)[0]!.pieces.map((p) => p.id)).toEqual(["PORTA-3", "PORTA-1", "PORTA-2"]);
    result.pieces.forEach((p, i) => {
      expect(p.operations).toEqual(orig[i]!.operations);
      expect(p.width).toBe(orig[i]!.width);
      expect(p.material).toBe(orig[i]!.material);
      expect(p.code).toBe(orig[i]!.code);
    });
    expect(source.every((p) => !p.grainGroup)).toBe(true);
    const reordered = withGrainGroup(result.pieces, ["PORTA-2", "PORTA-3", "PORTA-1"], "grupo-01", baseSettings());
    expect(reordered.error).toBeNull();
    expect(grainGroupsOf(reordered.pieces)[0]!.pieces.map((p) => p.id)).toEqual(["PORTA-2", "PORTA-3", "PORTA-1"]);
    const ungrouped = withGrainGroup(reordered.pieces, reordered.pieces.map((p) => p.id), null, baseSettings());
    expect(ungrouped.pieces.every((p) => !p.grainGroup)).toBe(true);
  });

  it("impede grupos com quantidade múltipla, materiais diferentes ou sem veio", () => {
    const s = baseSettings();
    const [a, b] = originals();
    expect(grainGroupError([a!, { ...b!, quantity: 2 }], s)).toMatch(/quantidade/i);
    expect(grainGroupError([a!, { ...b!, material: "Branco TX" }], s)).toMatch(/material/i);
    expect(grainGroupError([a!, { ...b!, grainDirection: "none" }], s)).toMatch(/veio/i);
    expect(grainGroupError([a!, { ...b!, contour: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }] }], s))
      .toMatch(/contorno/i);
  });

  it("recusa adicionar membro de outro grupo e ordem parcial", () => {
    const original = grouped();
    const external = { ...piece("QUARTA", 100), grainGroup: { id: "outro", order: 0 } };
    expect(withGrainGroup([...original, external], ["QUARTA", "PORTA-1"], "grupo-01", baseSettings()).error).not.toBeNull();
    expect(withGrainGroup(original, ["PORTA-1", "PORTA-2"], "grupo-01", baseSettings()).error).not.toBeNull();
    expect(grainGroupErrors([...original.slice(0, 2)], baseSettings()).size).toBe(0);
  });
});

describe("nesting com grupo de veio: sequência atômica", () => {
  it("preserva três frentes adjacentes na mesma chapa com GAP de 7 mm e todas as usinagens", () => {
    const pieces = [...grouped(), piece("LATERAL", 260, 700)];
    const { nesting, positions } = assertGroup(pieces, baseSettings());
    expect(positions.map(({ pos }) => pos.rotation)).toEqual([0, 0, 0]);
    expect(nesting.totalPieces).toBe(4);
    expect(new Set(nesting.sheets.flatMap((s) => s.items.map((p) => p.instanceId))).size).toBe(4);
    expect(pieces.every((p) => p.operations[0]?.metadata.source === "test")).toBe(true);
  });

  it("não separa grupo cuja largura total excede a chapa, mesmo se as peças cabem isoladas", () => {
    const settings = { ...baseSettings(), sheet: { ...baseSettings().sheet, width: 700 } };
    const pieces = grouped(settings);
    const result = runNesting(pieces, settings, undefined, [], { advanced: false });
    expect(result.totalPieces).toBe(0);
    expect(result.unplaced).toHaveLength(3);
    expect(result.unplaced.every((u) => /grupo de veio/i.test(u.reason))).toBe(true);
  });

  it("preserva ordem visual nas origens da direita BR e TR", () => {
    const pieces = grouped();
    for (const sheetOrigin of ["br", "tr"] as const) {
      const settings = { ...baseSettings(), cnc: { ...DEFAULT_CNC_SETTINGS, sheetOrigin } };
      const { positions } = assertGroup(pieces, settings);
      expect(positions.map(({ pos }) => pos.rotation)).toEqual([0, 0, 0]);
    }
  });

  it("permite eixo original COMP quando todos os membros giram 90 graus para alinhar o veio na chapa", () => {
    const s = baseSettings();
    const settings: ProjectSettings = { ...s,
      sheet: { ...s.sheet, width: 2100 },
      materialGrainRules: {
        [grainMaterialKey("Carvalho", 18)]: { enabled: true, axis: "COMP" },
      },
    };
    const original = originals();
    const created = withGrainGroup(original, original.map((p) => p.id), "comp", settings);
    expect(created.error).toBeNull();
    const { positions } = assertGroup(created.pieces, settings);
    expect(positions.map(({ pos }) => pos.rotation)).toEqual([90, 90, 90]);
  });

  it("rejeita silenciosa separação se o material de um membro for alterado após agrupar", () => {
    const pieces = grouped();
    const changed = pieces.map((p) => p.id === "PORTA-2" ? { ...p, material: "Branco TX" } : p);
    expect(grainGroupErrors(changed, baseSettings()).size).toBe(3);
    const result = runNesting(changed, baseSettings(), undefined, [], { advanced: false });
    expect(result.unplaced).toHaveLength(3);
    expect(result.totalPieces).toBe(0);
  });
});
