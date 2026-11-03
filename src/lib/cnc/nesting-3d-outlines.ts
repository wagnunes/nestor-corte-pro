import * as THREE from "three";

/**
 * Contornos físicos das superfícies horizontais do nesting 3D.
 *
 * ShapeGeometry triangula áreas com furos, rasgos e bolsões. EdgesGeometry
 * pode mostrar diagonais internas dessa triangulação (até ligando furos).
 * Aqui só sobrevivem as arestas usadas por UM triângulo coplanar:
 * perímetro da peça e limites REAIS das aberturas e dos pisos de usinagem.
 *
 * A geometria de fabricação e a malha sólida NÃO são modificadas.
 */
export function buildNestingVisualOutlines(solid: THREE.BufferGeometry): THREE.BufferGeometry {
  const result = new THREE.BufferGeometry();
  const position = solid.getAttribute("position");
  if (!position) return result;

  const index = solid.getIndex();
  const count = index?.count ?? position.count;
  if (count < 3) return result;

  const tolerance = 0.001; // mm, só para identificar vértices compartilhados
  const keyOf = (p: THREE.Vector3) =>
    `${Math.round(p.x / tolerance)}:${Math.round(p.y / tolerance)}:${Math.round(p.z / tolerance)}`;
  type Edge = { a: THREE.Vector3; b: THREE.Vector3; count: number; facing: number };
  const edges = new Map<string, Edge>();

  const vertex = (i: number) => {
    const n = index ? index.getX(i) : i;
    return new THREE.Vector3(position.getX(n), position.getY(n), position.getZ(n));
  };

  for (let i = 0; i + 2 < count; i += 3) {
    const a = vertex(i), b = vertex(i + 1), c = vertex(i + 2);
    // Só superfícies planas horizontais: nunca use diagonais das paredes.
    if (Math.abs(a.z - b.z) > tolerance || Math.abs(a.z - c.z) > tolerance) continue;
    const cross = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
    if (Math.abs(cross.z) < 1e-9) continue; // triângulo degenerado
    const facing = Math.sign(cross.z);

    const triangleEdges: Array<[THREE.Vector3, THREE.Vector3]> = [[a, b], [b, c], [c, a]];
    for (const [start, end] of triangleEdges) {
      const k1 = keyOf(start), k2 = keyOf(end);
      if (k1 === k2) continue;
      const id = k1 < k2 ? `${k1}|${k2}` : `${k2}|${k1}`;
      const existing = edges.get(id);
      if (existing) existing.count++;
      else edges.set(id, { a: start, b: end, count: 1, facing });
    }
  }

  const data: number[] = [];
  for (const edge of edges.values()) {
    // Aresta comum a dois triângulos = divisão interna da malha, não usinagem.
    if (edge.count !== 1) continue;
    // Deslocamento visual de 0,04 mm na direção normal evita z-fighting.
    const dz = edge.facing * 0.04;
    data.push(edge.a.x, edge.a.y, edge.a.z + dz, edge.b.x, edge.b.y, edge.b.z + dz);
  }
  result.setAttribute("position", new THREE.Float32BufferAttribute(data, 3));
  return result;
}
