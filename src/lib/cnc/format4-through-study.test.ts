import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { defaultProject } from "./demo";
import { buildFormat4ProfitH100, buildFormat4ProfitH100Complete, format4ProfitH100Zip } from "./format4-f4g";
import { auditFormat4ThroughStudy, format4ThroughStudyCsv, format4ThroughStudySummaryCsv } from "./format4-through-study";
import type { CNCOperation, Piece } from "./types";

const hole = (diameter: number | null, face: CNCOperation["face"] = "TOP"): CNCOperation => ({
  id: "hole", pieceId: "P", type: "THROUGH_HOLE", face,
  diameter, x: 12.3456789, y: 98.7654321, depth: 15.5,
  width: null, height: null, angle: null, tool: null, metadata: {},
});
const piece = (operations: CNCOperation[], overrides: Partial<Piece> = {}): Piece => ({
  id: "P", code: "CODE", name: "Peça", material: "MDF", width: 500,
  height: 300, thickness: 15.5, quantity: 7, grainDirection: "none",
  rotationLocked: false, face: "TOP",
  edgeBanding: { top: false, bottom: false, left: false, right: false },
  origin: { file: "original.rhex", line: null, jsonPath: null }, operations, ...overrides,
});
const readZip = async (pieces: Piece[]) => {
  const result = buildFormat4ProfitH100Complete(defaultProject(), pieces);
  const zip = await JSZip.loadAsync(await (await format4ProfitH100Zip(result)).arrayBuffer());
  return { result, zip };
};

describe("all original Format4 through holes available for study only", () => {
  it.each([3, 4, 5, 8, 35])("releases Ø%s without any toolchain or physical confirmation", diameter => {
    expect(auditFormat4ThroughStudy([piece([hole(diameter)])])).toEqual([
      expect.objectContaining({ diameterMm: diameter,
        status: "LIBERADO_PARA_ESTUDO_SEM_HOMOLOGACAO", warning: "NAO_LIBERADO_PARA_EXECUCAO" }),
    ]);
  });
  it.each(["TOP", "BOTTOM", "unknown"] as const)("keeps %s face and original XY", face => {
    expect(auditFormat4ThroughStudy([piece([hole(8, face)])])[0]).toMatchObject({
      face, x: 12.3456789, y: 98.7654321, status: "LIBERADO_PARA_ESTUDO_SEM_HOMOLOGACAO",
    });
  });
  it("keeps runtime LEFT face without inventing a face transform or CNC", async () => {
    // Imports may carry unmodelled face strings; do not broaden manufacturing Face.
    const lateral = JSON.parse(JSON.stringify({ ...hole(5), face: "LEFT" })) as CNCOperation;
    const { result, zip } = await readZip([piece([lateral])]);
    expect(auditFormat4ThroughStudy(result.originalStudyPieces ?? [])[0]).toMatchObject({
      face: "LEFT", x: 12.3456789, y: 98.7654321,
    });
    expect(zip.file(/^F4G\/.*\.f4g$/)).toHaveLength(1);
    expect(result.programs[0]?.text).not.toContain("G90G81");
    expect(zip.file(/^F4G_PASSANTES_TODOS.*\.dxf$/)).toHaveLength(0);
  });
  it("captures lateral metadata without replacing original unknown face", () => {
    const op = hole(4, "unknown");
    op.metadata = { rhexRawFace: "Side", rhexLateralFace: "Left" };
    expect(auditFormat4ThroughStudy([piece([op])])[0]).toMatchObject({
      face: "unknown", sourceFace: "Side", lateralFace: "Left", missingFields: ["face"],
    });
  });
  it("includes every operation on pieces blocked for invalid dimensions or other operations", async () => {
    const input = [piece([hole(3), { ...hole(4), id: "other", type: "CUSTOM" }], { width: null }),
      piece([{ ...hole(35, "BOTTOM"), id: "bottom" }], { id: "B", code: "SECOND", thickness: null })];
    const { result, zip } = await readZip(input);
    expect(result.blocked).toHaveLength(2);
    const rows = auditFormat4ThroughStudy(result.originalStudyPieces ?? []);
    expect(rows.map(row => row.operationId)).toEqual(["hole", "bottom"]);
    expect(rows.every(row => row.status === "LIBERADO_PARA_ESTUDO_SEM_HOMOLOGACAO")).toBe(true);
    expect(await zip.file("F4G_PASSANTES_TODOS_MODO_LIVRE.csv")?.async("string"))
      .toContain('"SECOND";"MDF";"bottom";"BOTTOM"');
  });
  it("does not gate study by missing fields, nor substitute depth/diameter/XY", () => {
    const input = piece([{ ...hole(null, "unknown"), depth: null, x: null, y: null }],
      { thickness: null, material: "" });
    const rows = auditFormat4ThroughStudy([input]);
    expect(rows[0]).toMatchObject({ diameterMm: null, thicknessMm: null, depthMm: null,
      x: null, y: null, material: null, status: "LIBERADO_PARA_ESTUDO_SEM_HOMOLOGACAO" });
    expect(rows[0]?.missingFields).toEqual(["material", "diameterMm", "thicknessMm", "depthMm", "x", "y", "face"]);
    expect(format4ThroughStudyCsv(rows)).toContain('"NAO INFORMADO"');
  });
  it("retains fidelity, one row per operation not quantity, and immutable independent originals", async () => {
    const input = piece([hole(3), { ...hole(4), id: "four", depth: 99.1234567 }],
      { material: 'MDF; "Branco"' });
    const project = defaultProject();
    const before = JSON.stringify({ input, project });
    const rows = auditFormat4ThroughStudy([input]);
    expect(rows).toHaveLength(2);
    expect(rows[1]?.depthMm).toBe(99.1234567);
    const result = buildFormat4ProfitH100Complete(project, [input]);
    await format4ProfitH100Zip(result);
    expect(JSON.stringify({ input, project })).toBe(before);
    expect(result.originalStudyPieces).toEqual([input]);
    expect(result.originalStudyPieces?.[0]).not.toBe(input);
    input.operations[0] = hole(35, "BOTTOM");
    expect(auditFormat4ThroughStudy(result.originalStudyPieces ?? [])[0]?.diameterMm).toBe(3);
    expect(format4ThroughStudyCsv(rows)).toContain('"12.3456789";"98.7654321"');
    expect(format4ThroughStudyCsv(rows)).toContain('"MDF; ""Branco"""');
  });
  it.each([{ pieces: [] }, { pieces: [piece([{ ...hole(3), type: "BLIND_HOLE", depth: 5 }])] }])(
    "always includes both CSVs with zero through holes", async ({ pieces: input }) => {
      const { zip } = await readZip(input);
      const detail = await zip.file("F4G_PASSANTES_TODOS_MODO_LIVRE.csv")?.async("string");
      expect(detail?.split("\r\n")).toHaveLength(1);
      expect(await zip.file("F4G_PASSANTES_TODOS_RESUMO.csv")?.async("string"))
        .toContain('"TODOS";"TODAS";"0"');
    });
  it("groups totals by exact diameter and face including unknown", () => {
    const rows = auditFormat4ThroughStudy([piece([hole(3), { ...hole(3), id: "two" },
      hole(3, "BOTTOM"), hole(35, "unknown")])]);
    const summary = format4ThroughStudySummaryCsv(rows);
    expect(summary).toContain('"3";"TOP";"2"');
    expect(summary).toContain('"3";"BOTTOM";"1"');
    expect(summary).toContain('"35";"unknown";"1"');
    expect(summary).toContain('"TODOS";"TODAS";"4"');
  });
  it("leaves operational programs, blocked reasons, XLSX rows and Outfit audit unchanged", async () => {
    const project = defaultProject();
    const input = [piece([hole(3)]), piece([{ ...hole(5), type: "BLIND_HOLE", depth: 5 }],
      { id: "SAFE", code: "BLIND" })];
    const baseline = buildFormat4ProfitH100(project, input);
    const complete = buildFormat4ProfitH100Complete(project, input);
    expect(complete.programs).toEqual(baseline.programs);
    expect(complete.blocked).toEqual(baseline.blocked);
    expect(complete.through3mmOutfitValidation).toEqual(baseline.through3mmOutfitValidation);
    expect(complete.through3mmOutfitValidation?.[0]).toMatchObject({
      offset_validacao_outfit_mm: -0.2, z_referencia_outfit_mm: -15.7, releasedForProduction: 0,
    });
    const zip = await JSZip.loadAsync(await (await format4ProfitH100Zip(complete)).arrayBuffer());
    const programs = zip.file(/^F4G\/.*\.f4g$/i);
    expect(programs).toHaveLength(1);
    expect(await programs[0]?.async("string")).toContain("G90G81D5;0");
    expect(await programs[0]?.async("string")).not.toContain("G90G81D3");
    expect(zip.file(/^F4G_PASSANTES_3MM_SIMULACAO\/.*\.f4g$/i)).toHaveLength(0);
    const XLSX = await import("xlsx");
    const bytes = await zip.file("F4G/Lista de pecas Felder.xlsx")?.async("uint8array");
    if (!bytes) throw Error("operational XLSX absent");
    const workbook = XLSX.read(bytes, { type: "array" });
    const sheet = workbook.Sheets["Worksheet"];
    if (!sheet) throw Error("operational sheet absent");
    expect(XLSX.utils.sheet_to_json(sheet, { header: 1 }).slice(1))
      .toEqual(baseline.programs.map(program => program.sheetRow));
  });
});