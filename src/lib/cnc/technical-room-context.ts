import * as Clipper from "clipper-lib";
import type { PreviewVector as Vector } from "./promob-preview-features";
import { assemblyPoint, type AssemblyRun } from "./technical-assembly";

const SCALE = 100;

export function printFloorContext(run: AssemblyRun): Vector[][] {
  if (!run.floorOutlines || run.floor === undefined) return [];
  const z = run.floor;
  const { left, right, back, front } = run.bounds;
  // Limit the visible patch to the vicinity of the furniture, within the authored floor.
  const margin = Math.min(400, (right - left) * 0.12);
  const patch = [
    assemblyPoint(run, left - margin, back - margin / 2, z),
    assemblyPoint(run, right + margin, back - margin / 2, z),
    assemblyPoint(run, right + margin, front + margin, z),
    assemblyPoint(run, left - margin, front + margin, z),
  ];
  const encode = ([x, y]: readonly number[]) => ({ X: Math.round(x! * SCALE), Y: Math.round(y! * SCALE) });
  const clipper = new Clipper.Clipper();
  for (const outline of run.floorOutlines) {
    const ring = outline.map(encode);
    if (!Clipper.Clipper.Orientation(ring)) ring.reverse();
    clipper.AddPath(ring, Clipper.PolyType.ptSubject, true);
  }
  clipper.AddPath(patch.map(encode), Clipper.PolyType.ptClip, true);
  const rings: { X: number; Y: number }[][] = [];
  clipper.Execute(Clipper.ClipType.ctIntersection, rings, Clipper.PolyFillType.pftNonZero, Clipper.PolyFillType.pftEvenOdd);
  return rings.map((ring) => ring.map(({ X, Y }) => [X / SCALE, Y / SCALE, z]));
}
