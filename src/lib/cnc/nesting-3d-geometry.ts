import * as THREE from "three";
import * as Clipper from "clipper-lib";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { createSlot, decodePoints, type Point } from "./geometry";
import { isLargeHoleCut, layerForOperation, toSheet } from "./dxf";
import { outerContour, cutoutContours } from "./nesting-shapes";
import type { CNCOperation, Piece, PlacedPiece, ProjectSettings } from "./types";

const SCALE = 1000;
const path = (points: Point[]): Clipper.Path => points.map((p) => ({ X: Math.round(p.x * SCALE), Y: Math.round(p.y * SCALE) }));

/** Nominal machining footprint, using the same conventions as DXF. */
export function machiningProfile(op: CNCOperation): Point[] {
  const polygon = decodePoints(op.metadata?.["points"]);
  if (polygon.length >= 3) return polygon;
  if (op.x === null || op.y === null) return [];
  const x = op.x, y = op.y;
  if (op.diameter !== null && op.diameter > 0) {
    const r = op.diameter / 2;
    return Array.from({ length: 64 }, (_, i) => ({ x: x + r * Math.cos(i * Math.PI / 32), y: y + r * Math.sin(i * Math.PI / 32) }));
  }
  if (op.width === null || op.height === null || op.width <= 0 || op.height <= 0) return [];
  if (op.type === "SLOT" || op.type === "CHANNEL") {
    return createSlot(x, y, op.width, op.height).flatMap((g) => {
      if (g.kind === "polyline") return g.points;
      if (g.kind !== "arc") return [];
      const end = g.endAngle <= g.startAngle ? g.endAngle + 360 : g.endAngle;
      return Array.from({ length: 33 }, (_, i) => {
        const a = (g.startAngle + (end - g.startAngle) * i / 32) * Math.PI / 180;
        return { x: g.center.x + g.radius * Math.cos(a), y: g.center.y + g.radius * Math.sin(a) };
      });
    });
  }
  return [{ x, y }, { x: x + op.width, y }, { x: x + op.width, y: y + op.height }, { x, y: y + op.height }];
}

function difference(subject: Clipper.Paths, clips: Clipper.Paths): Clipper.PolyTree {
  const result = new Clipper.PolyTree();
  if (!subject.length) return result;
  const c = new Clipper.Clipper();
  c.AddPaths(subject, Clipper.PolyType.ptSubject, true);
  if (clips.length) c.AddPaths(clips, Clipper.PolyType.ptClip, true);
  c.Execute(Clipper.ClipType.ctDifference, result, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftNonZero);
  return result;
}

function shapes(tree: Clipper.PolyTree): THREE.Shape[] {
  const result: THREE.Shape[] = [];
  const vectors = (p: Clipper.Path) => p.map((q) => new THREE.Vector2(q.X / SCALE, q.Y / SCALE));
  const visit = (node: Clipper.PolyNode) => {
    if (!node.IsHole() && node.Contour().length >= 3) {
      const s = new THREE.Shape(vectors(node.Contour()));
      for (const child of node.Childs()) if (child.IsHole()) s.holes.push(new THREE.Path(vectors(child.Contour())));
      result.push(s);
    }
    for (const child of node.Childs()) visit(child);
  };
  for (const child of tree.Childs()) visit(child);
  return result;
}

/** Boolean XY sections at actual Z boundaries produce real floors, walls and
 * openings. Material 0 = laminate, 1 = exposed core. Source data is untouched. */
export function buildNestingPieceGeometry(piece: Piece, item: PlacedPiece, settings: ProjectSettings, thickness: number): THREE.BufferGeometry {
  if (!Number.isFinite(thickness) || thickness <= 0) return new THREE.BufferGeometry();
  const outer = [path(outerContour(piece, item))];
  const through = cutoutContours(piece, item, settings).map(path);
  const cavities: { points: Point[]; bottom: number; top: number }[] = [];
  for (const op of piece.operations) {
    if (op.face === "BOTTOM") continue; // Face B descartada da fabricação.
    // Furos grandes só são vazios no nesting quando atravessam a espessura real.
    // Furos grandes cegos devem gerar uma cavidade com piso, como seu TAP POCKET.
    if (!["02_FUROS", "03_RASGOS", "04_CANAIS", "10_POCKETS", "05_RECORTES"].includes(layerForOperation(op.type))) continue;
    if (isLargeHoleCut(op) && piece.thickness !== null &&
        op.depth !== null && op.depth >= piece.thickness - 0.01) continue;
    if (op.depth === null || !Number.isFinite(op.depth) || op.depth <= 0) continue;
    if (op.face !== "TOP" && op.face !== "BOTTOM") continue;
    const points = machiningProfile(op).map((q) => toSheet(item, piece, q.x, q.y));
    if (points.length < 3 || points.some((q) => !Number.isFinite(q.x) || !Number.isFinite(q.y))) continue;
    const depth = Math.min(op.depth, thickness);
    cavities.push({ points, bottom: op.face === "BOTTOM" ? 0 : thickness - depth, top: op.face === "BOTTOM" ? depth : thickness });
  }
  const levels = [...new Set([0, thickness, ...cavities.flatMap((c) => [c.bottom, c.top])])].sort((a, b) => a - b);
  const sections = levels.slice(0, -1).map((z, i) => {
    const mid = (z + (levels[i + 1] ?? thickness)) / 2;
    return difference(outer, [...through, ...cavities.filter((c) => c.bottom < mid && c.top > mid).map((c) => path(c.points))]);
  });
  const parts: THREE.BufferGeometry[] = [];
  const roles: number[] = [];
  const addSurface = (tree: Clipper.PolyTree, z: number, up: boolean) => {
    const ss = shapes(tree); if (!ss.length) return;
    const indexed = new THREE.ShapeGeometry(ss);
    const g = indexed.toNonIndexed(); indexed.dispose();
    if (!up) {
      for (const attr of Object.values(g.attributes)) {
        for (let i = 0; i < attr.count; i += 3) for (let k = 0; k < attr.itemSize; k++) {
          const a = attr.array[(i + 1) * attr.itemSize + k];
          const b = attr.array[(i + 2) * attr.itemSize + k];
          if (a === undefined || b === undefined) continue;
          attr.array[(i + 1) * attr.itemSize + k] = b;
          attr.array[(i + 2) * attr.itemSize + k] = a;
        }
      }
      g.computeVertexNormals();
    }
    g.translate(0, 0, z); parts.push(g); roles.push(z === 0 || z === thickness ? 0 : 1);
  };
  for (let i = 0; i < levels.length; i++) {
    const z = levels[i] ?? 0;
    const below = sections[i - 1], above = sections[i];
    const bp = below ? Clipper.Clipper.PolyTreeToPaths(below) : [];
    const ap = above ? Clipper.Clipper.PolyTreeToPaths(above) : [];
    addSurface(difference(bp, ap), z, true);
    addSurface(difference(ap, bp), z, false);
    if (!above) continue;
    const ss = shapes(above); if (!ss.length) continue;
    const extruded = new THREE.ExtrudeGeometry(ss, { depth: (levels[i + 1] ?? thickness) - z, bevelEnabled: false });
    for (const group of extruded.groups) {
      if (group.materialIndex !== 1) continue;
      const wall = new THREE.BufferGeometry();
      for (const [name, attr] of Object.entries(extruded.attributes)) {
        const start = group.start * attr.itemSize, end = (group.start + group.count) * attr.itemSize;
        wall.setAttribute(name, new THREE.Float32BufferAttribute(Array.from(attr.array.slice(start, end)), attr.itemSize));
      }
      wall.translate(0, 0, z); parts.push(wall); roles.push(1);
    }
    extruded.dispose();
  }
  const merged = mergeGeometries(parts) ?? new THREE.BufferGeometry();
  let start = 0;
  parts.forEach((g, i) => {
    const count = g.getAttribute("position").count;
    merged.addGroup(start, count, roles[i] ?? 0); start += count; g.dispose();
  });
  // Core-only planar mapping in physical mm: wall height must not stretch
  // the fiber pattern. Laminate UVs remain unchanged.
  const positions = merged.getAttribute("position");
  const normals = merged.getAttribute("normal");
  const uv = merged.getAttribute("uv");
  const patternSize = 100; // Visual repeat size, not a manufacturing dimension.
  if (positions && normals && uv) for (const group of merged.groups) {
    if (group.materialIndex !== 1) continue;
    for (let i = group.start; i < group.start + group.count; i += 3) {
      const nx = Math.abs(normals.getX(i)), ny = Math.abs(normals.getY(i)), nz = Math.abs(normals.getZ(i));
      for (let j = i; j < i + 3; j++) {
        const x = positions.getX(j), y = positions.getY(j), z = positions.getZ(j);
        uv.setXY(j, (nz >= nx && nz >= ny ? x : nx >= ny ? y : x) / patternSize,
          (nz >= nx && nz >= ny ? y : z) / patternSize);
      }
    }
  }
  merged.computeBoundingBox();
  return merged;
}