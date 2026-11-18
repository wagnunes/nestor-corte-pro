import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { orbitViewCubeOffset, projectViewCube, safeViewCubeDirection, VIEW_CUBE_FACES } from "./nesting-view-cube";

const cameraFacing = (x: number, y: number, z: number) => {
  const camera = new THREE.PerspectiveCamera();
  camera.up.set(0, 0, 1);
  camera.position.set(x, y, z);
  camera.lookAt(0, 0, 0);
  return camera.quaternion;
};

describe("ViewCube 3D do nesting", () => {
  it("mostra TOP, FRONT e LEFT na vista isométrica padrão", () => {
    const projected = projectViewCube(cameraFacing(-0.6, -1, 0.9));
    expect(projected.faces.map((f) => f.id).sort()).toEqual(["front", "left", "top"]);
    expect(projected.faces.every((f) => f.points.length === 4)).toBe(true);
    expect(projected.faces.every((f) => Number.isFinite(f.center.x) && Number.isFinite(f.center.y))).toBe(true);
  });

  it("acompanha a orientação atual da câmera: direita, trás e parte inferior", () => {
    const right = projectViewCube(cameraFacing(1, -0.25, 0.7));
    expect(right.faces.map((f) => f.id).sort()).toEqual(["front", "right", "top"]);
    const back = projectViewCube(cameraFacing(0.5, 1, -0.7));
    expect(back.faces.map((f) => f.id).sort()).toEqual(["back", "bottom", "right"]);
  });

  it("oferece as seis direções nomeadas e pontos clicáveis em diagonais", () => {
    expect(VIEW_CUBE_FACES.map((f) => f.id).sort()).toEqual(
      ["back", "bottom", "front", "left", "right", "top"],
    );
    const { edges, corners } = projectViewCube(cameraFacing(-0.6, -1, 0.9));
    expect(edges.length).toBeGreaterThan(0);
    expect(corners.length).toBeGreaterThan(0);
    for (const edge of edges) {
      expect(edge.direction.filter(Boolean)).toHaveLength(2);
      expect(edge.description).toMatch(/^Vista /);
    }
    for (const corner of corners) {
      expect(corner.direction.every((v) => Math.abs(v) === 1)).toBe(true);
      expect(corner.description).toMatch(/^Vista /);
    }
  });

  it("arrastar o cubo gira em X e Y sem mudar distância nem centro da câmera", () => {
    const offset = new THREE.Vector3(-600, -1000, 900);
    const rotated = orbitViewCubeOffset(offset, 35, -20);
    expect(rotated.distanceTo(offset)).toBeGreaterThan(20);
    expect(rotated.length()).toBeCloseTo(offset.length(), 8);
    expect(rotated.x).not.toBeCloseTo(offset.x, 4);
    expect(rotated.z).not.toBeCloseTo(offset.z, 4);
    expect(orbitViewCubeOffset(offset, 0, 0)).toEqual(offset);
  });

  it("inverte o arraste vertical: puxar para baixo mostra o topo, empurrar para cima mostra a base", () => {
    const original = new THREE.Vector3(0, -1000, 1000);
    // dy negativo = ponteiro para cima; dy positivo = ponteiro para baixo.
    const bottom = orbitViewCubeOffset(original, 0, -50_000);
    const top = orbitViewCubeOffset(original, 0, 50_000);
    expect(top.z).toBeGreaterThan(0);
    expect(bottom.z).toBeLessThan(0);
    // Sentido invertido: o ângulo polar cresce com o arraste para cima.
    expect(Math.acos(bottom.z / bottom.length())).toBeGreaterThan(Math.acos(original.z / original.length()));
    expect(Math.acos(top.z / top.length())).toBeLessThan(Math.acos(original.z / original.length()));
  });

  it("limita a inclinação vertical nos polos e preserva raio no arraste grande", () => {
    const original = new THREE.Vector3(0, -10, 1000);
    const bottom = orbitViewCubeOffset(original, 0, -50_000);
    const top = orbitViewCubeOffset(original, 0, 50_000);
    expect(top.length()).toBeCloseTo(original.length(), 8);
    expect(bottom.length()).toBeCloseTo(original.length(), 8);
    expect(top.z).toBeGreaterThan(0);
    expect(bottom.z).toBeLessThan(0);
    expect(Math.abs(top.z)).toBeLessThan(original.length());
    expect(Math.abs(bottom.z)).toBeLessThan(original.length());
    expect([top.x, top.y, top.z, bottom.x, bottom.y, bottom.z].every(Number.isFinite)).toBe(true);
  });

  it("protege a vista superior/inferior de singularidades de câmera", () => {
    for (const sign of [-1, 1]) {
      const direction = safeViewCubeDirection([0, 0, sign]);
      expect(Math.abs(direction.length() - 1)).toBeLessThan(1e-9);
      expect(direction.y).not.toBe(0);
      const camera = new THREE.PerspectiveCamera();
      camera.up.set(0, 0, 1);
      camera.position.copy(direction);
      camera.lookAt(0, 0, 0);
      expect(Number.isFinite(camera.quaternion.x)).toBe(true);
      expect(Number.isFinite(camera.quaternion.w)).toBe(true);
    }
  });
});
