import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { buildNestingPieceGeometry, machiningProfile } from "./nesting-3d-geometry";
import type { CNCOperation, Piece, PlacedPiece, ProjectSettings } from "./types";

const operation = (patch: Partial<CNCOperation> = {}): CNCOperation => ({ id: "hole", pieceId: "p", type: "BLIND_HOLE", x: 50, y: 50, diameter: 35, depth: 13, width: null, height: null, angle: null, face: "TOP", tool: null, metadata: {}, ...patch });
const piece = (ops: CNCOperation[]): Piece => ({ id: "p", code: "P", name: "P", material: "MDF", thickness: 18, width: 200, height: 120, quantity: 1, grainDirection: "none", rotationLocked: false, edgeBanding: { top: false, bottom: false, left: false, right: false }, face: "TOP", operations: ops, origin: { file: "test", line: null, jsonPath: null } });
const item: PlacedPiece = { instanceId: "p:0", pieceId: "p", code: "P", x: 0, y: 0, width: 200, height: 120, copyIndex: 0, rotation: 0 };
const settings: ProjectSettings = { sheet: { width: 500, height: 500, thickness: 18, material: "MDF", margin: 0, gap: 7 }, unit: "mm", origin: "bottom-left", scale: "1:1", precision: 3, allowRotation: true, grainMandatory: false, dogbone: "OFF", defaultToolDiameter: 6 };
function hit(ops: CNCOperation[], x: number, y: number, bottom = false, placed = item) {
  const geo = buildNestingPieceGeometry(piece(ops), placed, settings, 18);
  const mat = new THREE.MeshBasicMaterial();
  const mesh = new THREE.Mesh(geo, [mat, mat]); mesh.updateMatrixWorld();
  const ray = new THREE.Raycaster(new THREE.Vector3(x, y, bottom ? -20 : 40), new THREE.Vector3(0, 0, bottom ? 1 : -1));
  const hits = ray.intersectObject(mesh);
  const z = hits[0]?.point.z;
  geo.dispose(); mat.dispose(); return z;
}

describe("real machining depth in nesting 3D", () => {
  it("maps core UVs proportionally in mm without changing laminate UVs", () => {
    const geo = buildNestingPieceGeometry(piece([operation()]), item, settings, 18);
    const pos = geo.getAttribute("position"), uv = geo.getAttribute("uv"), normal = geo.getAttribute("normal");
    for (const group of geo.groups) for (let i = group.start; i < group.start + group.count; i++) {
      expect(Number.isFinite(uv.getX(i)) && Number.isFinite(uv.getY(i))).toBe(true);
      if (Math.abs(normal.getZ(i)) > 0.99) {
        const scale = group.materialIndex === 1 ? 100 : 1;
        expect(uv.getX(i)).toBeCloseTo(pos.getX(i) / scale);
        expect(uv.getY(i)).toBeCloseTo(pos.getY(i) / scale);
      } else if (group.materialIndex === 1) expect(uv.getY(i)).toBeCloseTo(pos.getZ(i) / 100);
    }
    geo.dispose();
  });
  it("removes the top cap of Ø35 × 13 and leaves its floor at Z5", () => {
    expect(hit([operation()], 50, 50)).toBeCloseTo(5);
    expect(hit([operation()], 90, 50)).toBeCloseTo(18);
  });
  it("leaves floors at different actual depths", () => {
    const ops = [operation({ depth: 5 }), operation({ x: 100, depth: 10 })];
    expect(hit(ops, 50, 50)).toBeCloseTo(13);
    expect(hit(ops, 100, 50)).toBeCloseTo(8);
  });
  it("opens a through hole without a false floor", () => {
    expect(hit([operation({ type: "THROUGH_HOLE", depth: 18 })], 50, 50)).toBeUndefined();
  });
  it("cuts the bottom face upward to its real depth without opening the top", () => {
    expect(hit([operation({ face: "BOTTOM", depth: 6 })], 50, 50, true)).toBeCloseTo(6);
    expect(hit([operation({ face: "BOTTOM", depth: 6 })], 50, 50)).toBeCloseTo(18);
  });
  it("cuts rounded slots and channels with a floor at Z14", () => {
    for (const type of ["SLOT", "CHANNEL"] as const) {
      const op = operation({ type, diameter: null, x: 20, y: 30, width: 140, height: 20, depth: 4 });
      expect(hit([op], 80, 40)).toBeCloseTo(14);
      expect(hit([op], 20.5, 30.5)).toBeCloseTo(18);
      expect(machiningProfile(op).length).toBeGreaterThan(50);
    }
  });
  it("uses the deepest removed volume when cavities overlap", () => {
    expect(hit([operation({ depth: 4 }), operation({ depth: 12, x: 55 })], 52, 50)).toBeCloseTo(6);
  });
  it("clips edge-open channels to the real outline", () => {
    const op = operation({ type: "POCKET", diameter: null, x: -10, y: 30, width: 60, height: 20, depth: 5 });
    expect(hit([op], 10, 40)).toBeCloseTo(13);
    expect(hit([op], -5, 40)).toBeUndefined();
  });
  it("maps all four nesting rotations identically to DXF", () => {
    const locations = [[50, 50], [70, 50], [150, 70], [50, 150]];
    ([0, 90, 180, 270] as const).forEach((rotation, i) => {
      const at = locations[i]; if (!at) return;
      expect(hit([operation()], at[0] ?? 0, at[1] ?? 0, false, { ...item, rotation })).toBeCloseTo(5);
    });
  });
  it("does not guess missing depth or face", () => {
    expect(hit([operation({ depth: null })], 50, 50)).toBeCloseTo(18);
    expect(hit([operation({ face: "unknown" })], 50, 50)).toBeCloseTo(18);
  });
  it("keeps polygon pockets and existing large through cutouts", () => {
    expect(hit([operation({ type: "POCKET", diameter: null, depth: 7, metadata: { points: "20,20 80,20 50,80" } })], 50, 40)).toBeCloseTo(11);
    // Antes Ø50 com 3 mm em MDF 18 mm desaparecia até a base.
    // Agora deixa fundo de 15 mm; só depth=18 e tipo passante abre a peça.
    expect(hit([operation({ diameter: 50, depth: 3 })], 50, 50)).toBeCloseTo(15);
    expect(hit([operation({ diameter: 50, depth: 18, type: "THROUGH_HOLE" })], 50, 50)).toBeUndefined();
  });
  it("never mutates production inputs", () => {
    const p = piece([operation()]); const before = JSON.stringify({ p, item, settings });
    buildNestingPieceGeometry(p, item, settings, 18).dispose();
    expect(JSON.stringify({ p, item, settings })).toBe(before);
  });
});