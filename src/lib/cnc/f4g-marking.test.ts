import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseF4g } from "./f4g-import";
import { defaultProject } from "./demo";
import { buildFormat4ProfitH100 } from "./format4-f4g";
import { exportSheetTap } from "./cnc/cnc-exporter";
import { TEST_CNC_SETTINGS } from "./cnc/test-tools";
import { parseFormat4ToolboxJson } from "./format4-toolbox";
import { parseFormat4OutfitAuditJson } from "./format4-toolchain";
import type { NestedSheet } from "./types";

const header = "[header]\nl=400\nh=800\nt=15\n[/header]\n";

describe("marcação autorizada exclusivamente na importação Felder", () => {
  it.each([3, 4, 5, 8, 35])("atribui exatamente 2 mm ao furo Ø%i sem Z", diameter => {
    const raw = `G90G81D${diameter};1X100Y200F2000U0S6000`;
    const { piece } = parseF4g(header + raw, "mark.f4g");
    expect(piece.operations[0]).toMatchObject({
      type: "BLIND_HOLE", diameter, depth: 2, face: "TOP", x: 100, y: 200,
      metadata: { format4RawG81: raw, format4ZExpression: null, format4MarkingAuthorized: true },
    });
  });

  it("preserva profundidade explícita e furos passantes comprovados", () => {
    const { piece } = parseF4g(header + "G90G81D4;0X100Y200Z-6\nG90G81D4;0X100Y250Z-15", "explicit.f4g");
    expect(piece.operations[0]).toMatchObject({ type: "BLIND_HOLE", depth: 6 });
    expect(piece.operations[1]).toMatchObject({ type: "THROUGH_HOLE", depth: 15, metadata: { format4G81Unverified: true } });
    expect(buildFormat4ProfitH100(defaultProject(), [piece]).programs).toHaveLength(0);
  });

  it.each(["G91G81D4;1X100Y200Z+5", "G90G81D4;1X(x)Y200Z+5"])("não libera coordenadas não comprovadas: %s", raw => {
    const { piece } = parseF4g(header + raw, "unknown.f4g");
    expect(piece.operations[0]).toMatchObject({ depth: null, face: "unknown", metadata: { format4G81Unverified: true } });
  });

  it.each(["t=2", "t=1", "t=0", "t=desconhecida"])("não aplica marcação quando a espessura é insuficiente: %s", thickness => {
    const { piece } = parseF4g(header.replace("t=15", thickness) + "G90G81D4;1X100Y200Z+5", "thin.f4g");
    expect(piece.operations[0]).toMatchObject({ depth: null, metadata: { format4G81Unverified: true } });
  });

  it("exporta os 14 furos da peça 215161 a 2 mm, sem reaproveitar Z+5 e sem mutação", () => {
    const source = readFileSync(new URL("./__fixtures__/215161.f4g", import.meta.url), "utf8");
    const { piece } = parseF4g(source, "215161.f4g");
    const snapshot = structuredClone(piece);
    const project = { ...defaultProject(), felderToolchain: {
      toolbox: parseFormat4ToolboxJson(JSON.stringify({ tools: [{ type: "BlindDrill", data: {
        ToolId: "BD_4", IsDrill: true, UsableDiameter: 4, UsableLength: 20,
        MinRPM: 3000, Max_RPM: 6000, PworkingRPM: 6000, WorkingFeed: 2000,
        EntryFeed: 2000, ExitFeed: 2000, Measures: [{ Length: 20, Diameter: 4 }],
      } }] })),
      toolboxFilename: "test-toolbox.json",
      outfit: parseFormat4OutfitAuditJson(JSON.stringify({ source: "test", outfitName: "test", drillSlots: [{
        slot: "V104", toolId: "BD_4", outfitEquipped: "CBD_4", toolPresentInLibrary: true,
        type: "BlindDrill", diameterMm: 4, toolPenetrationMm: 0, rpmDefaultOutfit: 0,
      }] })),
      outfitFilename: "test-outfit.json",
    } };
    const exported = buildFormat4ProfitH100(project, [piece]);
    expect(exported.blocked).toEqual([]);
    expect(exported.programs).toHaveLength(1);
    const drills = exported.programs[0]?.text.split(/\r?\n/).filter(line => line.includes("G81"));
    expect(drills).toHaveLength(14);
    expect(drills?.every(line => /G81D4;0X.*Y.*Z-2F/.test(line))).toBe(true);
    expect(piece).toEqual(snapshot);

    const sheet: NestedSheet = {
      index: 1, width: 2740, height: 1840, thickness: 15, material: piece.material,
      items: [{ instanceId: "i1", pieceId: piece.id, code: piece.code, x: 20, y: 20,
        rotation: 0, width: 2557, height: 390, copyIndex: 0 }],
      usedArea: 0, usableArea: 0, utilization: 0,
    };
    const settings = { ...defaultProject().settings, cnc: { ...TEST_CNC_SETTINGS,
      tools: [...TEST_CNC_SETTINGS.tools, { number: 44, description: "Broca teste 4 mm", diameter: 4,
        spindle: 6000, feed: 600, plungeFeed: 600, passDepth: 0 }] } };
    const tap = exportSheetTap(sheet, [piece], settings);
    expect(tap.issues.filter(issue => issue.level === "ERROR")).toEqual([]);
    expect(tap.text).not.toBeNull();
    const holes = tap.ops.filter(op => op.operationId && piece.operations.some(src => src.id === op.operationId && src.diameter === 4));
    expect(holes).toHaveLength(14);
    for (const hole of holes) expect(hole).toMatchObject({ depth: 2, zCut: 13 });
    expect(piece).toEqual(snapshot);
  });
});