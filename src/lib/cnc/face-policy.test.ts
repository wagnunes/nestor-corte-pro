import { describe, expect, it } from "vitest";
import { defaultProject } from "./demo";
import {
  DEFAULT_FACE_MACHINING, approvedSheetFace, faceApprovalFingerprint,
  faceSheetKey, filterActiveFacePieces, summarizeSheetFaces,
  type FaceMachiningSettings, type MachiningFace,
} from "./face-policy";
import { exportSheetTap } from "./cnc/cnc-exporter";
import { TEST_CNC_SETTINGS } from "./cnc/test-tools";
import type { CNCOperation, NestedSheet, Piece, ProjectSettings } from "./types";

function make() {
  const settings: ProjectSettings = { ...defaultProject().settings, cnc: TEST_CNC_SETTINGS };
  const hole = (id: string, face: CNCOperation["face"]): CNCOperation => ({
    id, pieceId: "p1", type: "BLIND_HOLE", x: id === "a" ? 60 : 90, y: 70,
    width: null, height: null, diameter: 5, depth: 10, angle: null,
    face, tool: null, metadata: {},
  });
  const piece: Piece = {
    id: "p1", code: "6622", name: "LATERAL", material: "MDF", thickness: 15,
    width: 200, height: 180, quantity: 1, grainDirection: "none", rotationLocked: false,
    edgeBanding: { top: false, bottom: false, left: false, right: false },
    origin: { file: "smart.rhex", line: null, jsonPath: null },
    face: "TOP", operations: [hole("a", "TOP"), hole("b", "BOTTOM")],
  };
  const sheet: NestedSheet = {
    index: 1, materialIndex: 1, width: 2740, height: 1840, material: "MDF", thickness: 15,
    items: [{ instanceId: "6622#1", pieceId: "p1", code: "6622", x: 100, y: 100,
      width: 200, height: 180, rotation: 0, copyIndex: 1 }],
    usedArea: 36000, usableArea: 4600000, utilization: 1,
  };
  return { settings, piece, sheet };
}
function configure(settings: ProjectSettings, sheet: NestedSheet, face: MachiningFace = "TOP"): FaceMachiningSettings {
  const policy: FaceMachiningSettings = {
    ...DEFAULT_FACE_MACHINING,
    selectedFaceBySheet: { [faceSheetKey(sheet)]: face },
    approvals: {},
  };
  settings.faceMachining = policy;
  return policy;
}
function approve(settings: ProjectSettings, sheet: NestedSheet, pieces: Piece[], reason = "") {
  const policy = settings.faceMachining!;
  const summary = summarizeSheetFaces(sheet, pieces, policy);
  policy.approvals[faceSheetKey(sheet)] = {
    fingerprint: faceApprovalFingerprint(sheet, pieces, settings),
    selectedFace: summary.selectedFace!,
    policy: policy.secondaryPolicy, operator: "Operador responsável", reason,
    physicalSideConfirmed: true, fixturesConfirmed: true, approvedAt: "2026-10-18T03:00:00Z",
  };
}

describe("política de face por chapa — segurança de fabricação E1", () => {
  it("conta por instância, desconsidera contorno de origem e exige escolha no empate", () => {
    const { piece, sheet } = make();
    piece.operations.push({
      ...piece.operations[0]!, id: "cont", type: "OUTER_CUT", metadata: { contour: true }, face: "TOP",
    });
    const duplicated = { ...sheet.items[0]!, instanceId: "6622#2", x: 350 };
    sheet.items.push(duplicated);
    const result = summarizeSheetFaces(sheet, [piece]);
    expect(result.topCount).toBe(2);
    expect(result.bottomCount).toBe(2);
    expect(result.all).toHaveLength(4);
    expect(result.suggestedFace).toBeNull();
    expect(result.selectedFace).toBeNull();
  });
  it("sugere a face com maioria na chapa, mesmo com diferentes peças", () => {
    const { piece, sheet } = make();
    piece.operations.push({ ...piece.operations[0]!, id: "c", x: 110 });
    expect(summarizeSheetFaces(sheet, [piece]).suggestedFace).toBe("TOP");
    piece.operations.push({ ...piece.operations[1]!, id: "d", x: 115 }, { ...piece.operations[1]!, id: "e", x: 125 });
    expect(summarizeSheetFaces(sheet, [piece]).suggestedFace).toBe("BOTTOM");
  });
  it("não libera o TAP misto sem política e aprovação por chapa", () => {
    const { settings, sheet, piece } = make();
    expect(exportSheetTap(sheet, [piece], settings).text).toBeNull();
    configure(settings, sheet);
    const noApproval = exportSheetTap(sheet, [piece], settings);
    expect(noApproval.text).toBeNull();
    expect(noApproval.issues.some((x) => x.message.includes("FACE_APPROVAL_REQUIRED"))).toBe(true);
  });
  it("gera TAP da face TOP confirmada sem perder os furos inferiores do projeto", () => {
    const { settings, sheet, piece } = make();
    configure(settings, sheet);
    approve(settings, sheet, [piece]);
    const result = exportSheetTap(sheet, [piece], settings);
    expect(approvedSheetFace(sheet, [piece], settings)).not.toBeNull();
    expect(result.issues.filter((x) => x.level === "ERROR")).toEqual([]);
    expect(result.text).not.toBeNull();
    expect(result.filename).toContain("_FACE_TOP.");
    expect(result.ops.find((op) => op.operationId === "a")).toBeDefined();
    expect(result.ops.find((op) => op.operationId === "b")).toBeUndefined();
    expect(piece.operations).toHaveLength(2);
    expect(filterActiveFacePieces([piece], "TOP")[0]!.operations).toHaveLength(1);
    expect(summarizeSheetFaces(sheet, [piece], settings.faceMachining).secondary[0]?.status).toBe("PENDENTE_SEGUNDA_USINAGEM");
  });
  it("relatório de faces contém operações pendentes por instância e não expõe dados da ferramenta", () => {
    const { settings, sheet, piece } = make();
    configure(settings, sheet);
    approve(settings, sheet, [piece]);
    const result = exportSheetTap(sheet, [piece], settings);
    expect(result.faceAudit).toMatchObject({
      approved: true,
      operator: "Operador responsável",
      activeFace: "TOP",
      secondaryPolicy: "FABRICAR_POSTERIORMENTE",
      counts: { top: 1, bottom: 1, unknown: 0, active: 1, secondary: 1 },
    });
    expect(result.faceAudit?.secondaryOperations).toEqual([expect.objectContaining({
      pieceCode: "6622", instanceId: "6622#1", operationId: "b",
      status: "PENDENTE_SEGUNDA_USINAGEM",
    })]);
    expect(result.faceAudit?.contextReference).toMatch(/^fnv32-/);
  });
  it("nova posição de peça ou ferramenta invalida aprovação anterior", () => {
    const { settings, sheet, piece } = make();
    configure(settings, sheet);
    approve(settings, sheet, [piece]);
    sheet.items[0]!.x = 120;
    expect(approvedSheetFace(sheet, [piece], settings)).toBeNull();
    expect(exportSheetTap(sheet, [piece], settings).text).toBeNull();
  });
  it("política de dispensa exige motivo expresso e preserva identificação das operações", () => {
    const { settings, sheet, piece } = make();
    const policy = configure(settings, sheet);
    policy.secondaryPolicy = "DESCARTAR_DA_FABRICACAO";
    approve(settings, sheet, [piece], "");
    expect(approvedSheetFace(sheet, [piece], settings)).toBeNull();
    approve(settings, sheet, [piece], "Dispensada após revisão pelo responsável");
    expect(approvedSheetFace(sheet, [piece], settings)).not.toBeNull();
    expect(summarizeSheetFaces(sheet, [piece], policy).secondary[0]).toMatchObject({
      pieceCode: "6622", operationId: "b", status: "DISPENSADA_POR_DECISAO",
    });
  });
  it("face BOTTOM selecionada continua bloqueada até virada física homologada", () => {
    const { settings, sheet, piece } = make();
    configure(settings, sheet, "BOTTOM");
    approve(settings, sheet, [piece]);
    const res = exportSheetTap(sheet, [piece], settings);
    expect(res.text).toBeNull();
    expect(res.issues.some((i) => i.message.includes("BOTTOM_FLIP_UNAVAILABLE"))).toBe(true);
  });
  it("operação com face desconhecida nunca é omitida como secundária sem erro", () => {
    const { settings, sheet, piece } = make();
    piece.operations.push({ ...piece.operations[0]!, id: "u", face: "unknown" });
    configure(settings, sheet);
    approve(settings, sheet, [piece]);
    const res = exportSheetTap(sheet, [piece], settings);
    expect(res.text).toBeNull();
    expect(res.issues.some((i) => i.message.includes("FACE_UNKNOWN"))).toBe(true);
  });
  it("projetos antigos só TOP continuam compatíveis até optarem pela política", () => {
    const { settings, sheet, piece } = make();
    piece.operations = piece.operations.filter((op) => op.face === "TOP");
    expect(exportSheetTap(sheet, [piece], settings).text).not.toBeNull();
  });
});
