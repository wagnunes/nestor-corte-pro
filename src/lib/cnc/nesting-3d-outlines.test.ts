import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { buildNestingPieceGeometry } from "./nesting-3d-geometry";
import { buildNestingVisualOutlines } from "./nesting-3d-outlines";
import type { CNCOperation, Piece, PlacedPiece, ProjectSettings } from "./types";

const op = (id: string, x: number, y: number, patch: Partial<CNCOperation> = {}): CNCOperation => ({
  id, pieceId: "door", type: "BLIND_HOLE", x, y, diameter: 35, depth: 13,
  width: null, height: null, angle: null, face: "TOP", tool: null, metadata: {}, ...patch,
});
const part = (operations: CNCOperation[]): Piece => ({
  id: "door", code: "PORTA", name: "Porta", material: "Branco TX", thickness: 18,
  width: 240, height: 120, quantity: 1, grainDirection: "none", rotationLocked: false,
  edgeBanding: { top: false, bottom: false, left: false, right: false },
  face: "TOP", operations, origin: { file: "teste", line: null, jsonPath: null },
});
const placed: PlacedPiece = {
  instanceId: "door#1", pieceId: "door", code: "PORTA", x: 10, y: 20,
  width: 240, height: 120, rotation: 0, copyIndex: 1,
};
const settings: ProjectSettings = {
  sheet: { width: 500, height: 500, thickness: 18, material: "Branco TX", margin: 15, gap: 7 },
  unit: "mm", origin: "bottom-left", scale: "1:1", precision: 3,
  allowRotation: true, grainMandatory: false, dogbone: "OFF", defaultToolDiameter: 6,
};

type Segment = { a: THREE.Vector3; b: THREE.Vector3 };
function lines(geometry: THREE.BufferGeometry): Segment[] {
  const p = geometry.getAttribute("position");
  return Array.from({ length: p.count / 2 }, (_, i) => ({
    a: new THREE.Vector3(p.getX(i * 2), p.getY(i * 2), p.getZ(i * 2)),
    b: new THREE.Vector3(p.getX(i * 2 + 1), p.getY(i * 2 + 1), p.getZ(i * 2 + 1)),
  }));
}
function outline(ops: CNCOperation[], placement = placed): Segment[] {
  const solid = buildNestingPieceGeometry(part(ops), placement, settings, 18);
  const geometry = buildNestingVisualOutlines(solid);
  const segments = lines(geometry);
  geometry.dispose();
  solid.dispose();
  return segments;
}
const near = (segment: Segment, x: number, y: number, z: number) =>
  Math.abs(segment.a.z - z) < 0.15 && Math.abs(segment.b.z - z) < 0.15 &&
  Math.hypot((segment.a.x + segment.b.x) / 2 - x, (segment.a.y + segment.b.y) / 2 - y) < 19;

describe("contornos físicos do 3D realista", () => {
  it("não desenha diagonais entre dois furos Ø35 na superfície laminada", () => {
    const segments = outline([op("hole-a", 50, 60), op("hole-b", 175, 60)]);
    const top = segments.filter((s) => Math.abs(s.a.z - 18.04) < 0.15);
    expect(top.length).toBeGreaterThan(100); // círculo em 64 segmentos × 2 + perímetro
    const interior = top.filter((s) => {
      const middleX = (s.a.x + s.b.x) / 2, middleY = (s.a.y + s.b.y) / 2;
      return middleX > placed.x + 3 && middleX < placed.x + placed.width - 3 &&
        middleY > placed.y + 3 && middleY < placed.y + placed.height - 3;
    });
    expect(interior.length).toBeGreaterThan(100);
    expect(interior.every((s) => s.a.distanceTo(s.b) < 6)).toBe(true);
    expect(top.some((s) => near(s, 60, 80, 18))).toBe(true);
    expect(top.some((s) => near(s, 185, 80, 18))).toBe(true);
    // Evita a linha diagonal que a malha triangulada fazia entre os furos.
    expect(interior.some((s) => s.a.distanceTo(s.b) > 40)).toBe(false);
  });

  it("mostra os dois pisos reais de furos cegos sem conectá-los", () => {
    const segments = outline([op("hole-a", 50, 60, { depth: 5 }),
      op("hole-b", 175, 60, { depth: 10 })]);
    expect(segments.some((s) => near(s, 60, 80, 13))).toBe(true);
    expect(segments.some((s) => near(s, 185, 80, 8))).toBe(true);
    expect(segments.filter((s) => s.a.z > 1 && s.a.z < 17)
      .every((s) => s.a.distanceTo(s.b) < 6)).toBe(true);
  });

  it("preserva o perímetro e os contornos dos furos passantes", () => {
    const segments = outline([op("hole-a", 50, 60, { type: "THROUGH_HOLE", depth: 18 })]);
    const top = segments.filter((s) => s.a.z > 17.9);
    const bottom = segments.filter((s) => s.a.z < 0.1);
    expect(top.length).toBeGreaterThan(60);
    expect(bottom.length).toBeGreaterThan(60);
    expect(top.some((s) => s.a.distanceTo(s.b) > 200)).toBe(true); // borda externa
    expect(top.some((s) => near(s, 60, 80, 18))).toBe(true); // furo no tampo
    expect(bottom.some((s) => near(s, 60, 80, 0))).toBe(true); // furo inferior
  });

  it("acompanha deslocamento e rotação reais, sem editar a geometria de produção", () => {
    const partOriginal = part([op("hole", 50, 60)]);
    const before = JSON.stringify({ partOriginal, placed, settings });
    const solid = buildNestingPieceGeometry(partOriginal, placed, settings, 18);
    const count = solid.getAttribute("position").count;
    const outlines = buildNestingVisualOutlines(solid);
    expect(outlines.getAttribute("position").count).toBeGreaterThan(8);
    expect(solid.getAttribute("position").count).toBe(count);
    expect(JSON.stringify({ partOriginal, placed, settings })).toBe(before);
    solid.dispose();
    outlines.dispose();
    const rotated = outline([op("hole", 50, 60)], {
      ...placed, x: 30, y: 40, rotation: 180,
    });
    expect(rotated.length).toBeGreaterThan(8);
    expect(rotated.every((s) => [s.a.x, s.a.y, s.a.z, s.b.x, s.b.y, s.b.z]
      .every(Number.isFinite))).toBe(true);
  });

  it("não cria linhas para geometria vazia", () => {
    const empty = buildNestingVisualOutlines(new THREE.BufferGeometry());
    expect(empty.getAttribute("position")).toBeUndefined();
    empty.dispose();
  });
});
