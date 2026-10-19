/**
 * Importador JSON "CorteCloud": { parts: [{ quantity, c, l, function, complement,
 * material, c1, c2, l1, l2, machining?{ x, y, z, startSide, verticalDrills[], furrowMachining } }] }.
 * c = comprimento (X), l = largura (Y), mm. Nada é inventado.
 */
import { orientPieceToGrainY, uid } from "./parser";
import { NOT_INFORMED } from "./types";
import type { CNCOperation, Face, Piece } from "./types";
import type { PromobResult } from "./promob";
import { DEFAULT_GRAIN_MATERIALS } from "./rhex";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Rec = { [k: string]: any } & { c?: any; l?: any; c1?: any; c2?: any; l1?: any; l2?: any; function?: any; material?: any; machining?: any; quantity?: any; complement?: any; parts?: any; z?: any; verticalDrills?: any; furrowMachining?: any; startSide?: any; depth?: any; face?: any; x?: any; y?: any; diameter?: any; corner?: any; bolthole?: any; width?: any; distance?: any };
const isObj = (v: unknown): v is Rec => !!v && typeof v === "object" && !Array.isArray(v);
const num = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim()) { const n = Number(v.trim().replace(",", ".")); return Number.isFinite(n) ? n : null; }
  return null;
};
const str = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

const isPart = (p: unknown): p is Rec => isObj(p) && "c" in p && "l" in p && "material" in p && "function" in p;

export function isCorteCloudData(data: unknown): boolean {
  return isObj(data) && Array.isArray(data.parts) && data.parts.length > 0 && data.parts.some(isPart);
}

/** "Nuvem 18mm" → { name: "Nuvem", thickness: 18 } */
export function splitMaterial(m: string): { name: string; thickness: number | null } {
  const r = /^(.*?)\s*(\d+(?:[.,]\d+)?)\s*mm\s*$/i.exec(m);
  if (!r) return { name: m, thickness: null };
  return { name: r[1]!.trim() || m, thickness: Number(r[2]!.replace(",", ".")) };
}

/** "A(LAT_ESQ" → { module: "A", name: "LAT_ESQ" }; "(PNL" → { module: null, name: "PNL" } */
export function splitFunction(f: string): { module: string | null; name: string } {
  const i = f.indexOf("(");
  if (i < 0) return { module: null, name: f };
  return { module: f.slice(0, i).trim() || null, name: f.slice(i + 1).trim() };
}

const faceOf = (v: unknown): Face => (str(v).toLowerCase() === "i" ? "BOTTOM" : str(v).toLowerCase() === "s" ? "TOP" : "unknown");

export function parseCorteCloud(data: unknown, fileName: string, options: { grainMaterials?: string[] | undefined } = {}): PromobResult {
  const parts = isObj(data) && Array.isArray(data.parts) ? data.parts.filter(isPart) : [];
  const grainList = (options.grainMaterials ?? DEFAULT_GRAIN_MATERIALS).map(norm).filter(Boolean);
  const warnings: string[] = [];
  const pieces: Piece[] = [];
  const thicknessUse = new Map<number, number>();
  let bottomOps = 0, furrows = 0;

  parts.forEach((p, index) => {
    const fn = splitFunction(str(p.function));
    const mat = splitMaterial(str(p.material));
    const m = isObj(p.machining) ? p.machining : null;
    const width = num(p.c);
    const height = num(p.l);
    const thickness = num(m?.z) ?? mat.thickness;
    const quantity = num(p.quantity) ?? 1;
    const complement = str(p.complement);
    const code = [complement, fn.name].filter(Boolean).join("-") || `PEÇA_${index + 1}`;
    const id = uid("pc");
    if (width === null || height === null) warnings.push(`Peça ${code}: dimensões ausentes no arquivo.`);
    if (thickness === null) warnings.push(`Peça ${code}: espessura não informada.`);
    else thicknessUse.set(thickness, (thicknessUse.get(thickness) ?? 0) + quantity);

    const ops: CNCOperation[] = [];
    for (const d of Array.isArray(m?.verticalDrills) ? m!.verticalDrills : []) {
      if (!isObj(d)) continue;
      const depth = num(d.depth);
      const face = faceOf(d.face);
      if (face === "BOTTOM") bottomOps++;
      ops.push({
        id: uid("op"), pieceId: id,
        type: depth === null || thickness === null ? "HOLE" : depth >= thickness - 0.01 ? "THROUGH_HOLE" : "BLIND_HOLE",
        x: num(d.x), y: num(d.y), width: null, height: null, diameter: num(d.diameter), depth, angle: null,
        face, tool: null,
        metadata: { source: "cortecloud", corner: num(d.corner), bolthole: d.bolthole === true },
      });
    }
    const fr = isObj(m?.furrowMachining) ? m!.furrowMachining : null;
    if (fr && width !== null && height !== null) {
      const w = num(fr.width), dist = num(fr.distance);
      if (w !== null && dist !== null) {
        furrows++;
        const face = faceOf(fr.face);
        if (face === "BOTTOM") bottomOps++;
        ops.push({
          id: uid("op"), pieceId: id, type: "CHANNEL",
          x: 0, y: height - dist - w, width, height: w, diameter: null, depth: num(fr.depth), angle: 0,
          face, tool: null,
          metadata: { source: "cortecloud", distance: dist, reference: "l2", startSide: num(m?.startSide) },
        });
      } else warnings.push(`Peça ${code}: rasgo sem largura/distância — não importado.`);
    }

    const tape = (v: unknown) => str(v) || null;
    const edgeTapes = { bottom: tape(p.c1), top: tape(p.c2), left: tape(p.l1), right: tape(p.l2) };
    const n = norm(mat.name);
    const grain = !!n && grainList.some((g) => n.includes(g));
    pieces.push(orientPieceToGrainY({
      id, code, name: fn.name || NOT_INFORMED,
      material: mat.name || NOT_INFORMED, thickness, width, height, quantity,
      grainDirection: grain ? "horizontal" : "none",
      rotationLocked: grain,
      edgeBanding: { top: !!edgeTapes.top, bottom: !!edgeTapes.bottom, left: !!edgeTapes.left, right: !!edgeTapes.right },
      edgeTapes,
      module: fn.module || complement ? { number: fn.module ?? null, description: complement || null } : null,
      face: ops.some((o) => o.face === "BOTTOM") ? "BOTTOM" : "unknown",
      operations: ops, contour: null,
      origin: { file: fileName, line: null, jsonPath: `parts[${index}]` },
    }));
  });

  if (bottomOps) warnings.push(`${fileName}: ${bottomOps} usinagem(ns) na face "i" (inferior) — confira o lado de usinagem.`);
  if (furrows) warnings.push(`${fileName}: ${furrows} rasgo(s) posicionados pela distância da borda l2 (superior) — confira na peça.`);

  let main: number | null = null, best = -1;
  for (const [t, c] of thicknessUse) if (c > best) ((best = c), (main = t));
  return {
    pieces, warnings,
    structure: ["formato CorteCloud", `peças (${pieces.length})`, `espessuras (${[...thicknessUse.keys()].join(" / ") || "—"} mm)`],
    sheet: { width: null, height: null, thickness: main },
    client: NOT_INFORMED,
    environment: NOT_INFORMED,
  };
}
