import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { generatePieceDxf, layerNameForOperation } from "./dxf";
import { buildNestingPieceGeometry } from "./nesting-3d-geometry";
import { operationFace } from "./operation-face";
import { exportSheetTap } from "./cnc/cnc-exporter";
import { TEST_CNC_SETTINGS } from "./cnc/test-tools";
import type { CNCOperation, NestedSheet, Piece, ProjectSettings } from "./types";

const hole: CNCOperation = { id: "h35", pieceId: "p", type: "BLIND_HOLE", x: 50, y: 50, diameter: 35, depth: 13, width: null, height: null, angle: null, face: "unknown", tool: null, metadata: {} };
const piece: Piece = { id: "p", code: "8649", name: "LATERAL", material: "MDF", thickness: 18, width: 200, height: 120, quantity: 1, grainDirection: "none", rotationLocked: false, edgeBanding: { top: false, bottom: false, left: false, right: false }, face: "unknown", operations: [hole], origin: { file: "test", line: null, jsonPath: null } };
const item = { instanceId: "p:0", pieceId: "p", code: "8649", x: 20, y: 20, width: 200, height: 120, copyIndex: 0, rotation: 0 as const };
const sheet: NestedSheet = { index: 1, width: 500, height: 500, thickness: 18, material: "MDF", items: [item], usedArea: 24000, usableArea: 250000, utilization: 0.096 };
const settings: ProjectSettings = { sheet: { width: 500, height: 500, thickness: 18, material: "MDF", margin: 15, gap: 7 }, unit: "mm", origin: "bottom-left", scale: "1:1", precision: 3, allowRotation: true, grainMandatory: false, dogbone: "OFF", defaultToolDiameter: 6, cnc: TEST_CNC_SETTINGS };

function surfaceZ(p: Piece, bottom = false) {
  const geometry = buildNestingPieceGeometry(p, item, settings, 18);
  const material = new THREE.MeshBasicMaterial();
  const mesh = new THREE.Mesh(geometry, [material, material]);
  mesh.updateMatrixWorld();
  const ray = new THREE.Raycaster(new THREE.Vector3(70, 70, bottom ? -20 : 40), new THREE.Vector3(0, 0, bottom ? 1 : -1));
  const z = ray.intersectObject(mesh)[0]?.point.z;
  geometry.dispose(); material.dispose();
  return z;
}

describe("Ø35 DXF / realistic 3D / TAP", () => {
  it("defaults unknown Ø35 to TOP, preserving diameter, position and depth across the three outputs", () => {
    const before = JSON.stringify(piece);
    const records = generatePieceDxf(piece).split(/\r?\n/);
    const circleAt = records.findIndex((value, i) => value === "CIRCLE" && records[i - 1]?.trim() === "0");
    expect(circleAt).toBeGreaterThan(0);
    const circle = records.slice(circleAt + 1, records.findIndex((value, i) => i > circleAt && value.trim() === "0"));
    const field = (code: string) => circle.findIndex((value, i) => i % 2 === 0 && value.trim() === code);
    expect(Number(circle[field("40") + 1])).toBe(17.5);
    expect(Number(circle[field("10") + 1])).toBe(50);
    expect(Number(circle[field("20") + 1])).toBe(50);
    expect(surfaceZ(piece)).toBeCloseTo(5);
    const result = exportSheetTap(sheet, [piece], settings);
    expect(result.issues.filter((issue) => issue.level === "ERROR")).toEqual([]);
    expect(result.text).not.toBeNull();
    const mapped = result.ops.find((op) => op.operationId === "h35");
    expect(mapped).toMatchObject({ kind: "BORE", diameter: 35, depth: 13, zCut: 5, point: { x: 70, y: 70 } });
    expect(result.moves.some((move) => move.operationId === mapped?.id && move.g === "G3")).toBe(true);
    expect(result.moves.some((move) => move.operationId === mapped?.id && move.g === "G1" && move.z === 5)).toBe(true);
    expect(result.issues.some((issue) => issue.level === "WARNING" && issue.operationId === "h35")).toBe(true);
    expect(JSON.stringify(piece)).toBe(before);
  });

  it("keeps explicit Face B underneath and omits it from TAP with a warning", () => {
    const p = { ...piece, operations: [{ ...hole, face: "BOTTOM" as const }] };
    expect(operationFace(p.operations[0] ?? hole)).toBe("BOTTOM");
    expect(surfaceZ(p)).toBeCloseTo(18);
    expect(surfaceZ(p, true)).toBeCloseTo(13);
    const result = exportSheetTap(sheet, [p], settings);
    expect(result.ops.some((op) => op.operationId === "h35")).toBe(false);
    expect(result.issues.some((issue) => issue.operationId === "h35" && issue.level === "WARNING")).toBe(true);
  });

  it("does not default other diameters or pockets to Face A", () => {
    expect(operationFace({ ...hole, diameter: 8 })).toBe("unknown");
    expect(operationFace({ ...hole, type: "POCKET" })).toBe("unknown");
  });

  it("does not invent missing Ø35 depth and blocks TAP", () => {
    const p = { ...piece, operations: [{ ...hole, depth: null }] };
    expect(surfaceZ(p)).toBeCloseTo(18);
    const result = exportSheetTap(sheet, [p], settings);
    expect(result.text).toBeNull();
    expect(result.issues.some((issue) => issue.operationId === "h35" && issue.level === "ERROR")).toBe(true);
  });

  it.each(["BORE", "DRILL"] as const)("blocks TAP with an operation diagnostic when %s has no compatible tool", (mode) => {
    const tools = TEST_CNC_SETTINGS.tools.filter((tool) => mode === "BORE" ? /BROCA/.test(tool.description) : !/BROCA/.test(tool.description));
    const result = exportSheetTap(sheet, [piece], { ...settings, cnc: { ...TEST_CNC_SETTINGS, tools, hole35Mode: mode } });
    expect(result.text).toBeNull();
    expect(result.ops.some((op) => op.operationId === "h35")).toBe(false);
    expect(result.issues.some((issue) => issue.operationId === "h35" && issue.level === "ERROR" && issue.message.includes("Ø35"))).toBe(true);
  });

  it("emits unknown-face Ø35 with the configured drill in DRILL mode", () => {
    const result = exportSheetTap(sheet, [piece], { ...settings, cnc: { ...TEST_CNC_SETTINGS, hole35Mode: "DRILL" } });
    expect(result.text).not.toBeNull();
    expect(result.ops.find((op) => op.operationId === "h35")).toMatchObject({ kind: "DRILL", tool: 35, depth: 13, zCut: 5 });
  });

  it.each([null, 35])("uses the resolved mill when the per-layer selection is %s", (number) => {
    const cnc = { ...TEST_CNC_SETTINGS, toolByLayer: { [layerNameForOperation(hole)]: number }, hole35Mode: "BORE" as const, hole35Tool: 8 };
    const result = exportSheetTap(sheet, [piece], { ...settings, cnc });
    expect(result.text).not.toBeNull();
    expect(result.ops.find((op) => op.operationId === "h35")?.tool).toBe(8);
  });

  it("reports invalid Ø35 cutting parameters and blocks export", () => {
    const tools = TEST_CNC_SETTINGS.tools.map((tool) => tool.number === 8 ? { ...tool, feed: 0 } : tool);
    const result = exportSheetTap(sheet, [piece], { ...settings, cnc: { ...TEST_CNC_SETTINGS, tools, hole35Tool: 8 } });
    expect(result.text).toBeNull();
    expect(result.issues.some((issue) => issue.operationId === "h35" && issue.level === "ERROR" && issue.message.includes("Ø35"))).toBe(true);
  });
});