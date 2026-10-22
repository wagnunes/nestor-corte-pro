/**
 * Importador JSON CorteCloud: { parts: [{ quantity, c, l, function, complement,
 * c1, c2, l1, l2, material: "Nuvem 18mm", machining?: { verticalDrills[],
 * horizontalDrills[], furrowMachining } }] }.
 * c = comprimento (X), l = largura (Y). Nada é inventado: ausente = null.
 * Face "i"/"s" do CorteCloud = face usinada voltada para cima na CNC (TOP),
 * para que furos e rasgos entrem no 3D e no .TAP.
 */
import { orientPieceToGrainY, uid } from "./parser";
import { normalizeTapeName } from "./tapes";
import { NOT_INFORMED } from "./types";
import type { CNCOperation, Piece } from "./types";

type Rec = Record<string, unknown>;
const num = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim()) {
    const n = Number(v.trim().replace(",", "."));
    return Number.isFinite(n) ? n : null;
  }
  return null;
};
const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

export function isCorteCloudData(data: unknown): boolean {
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  const parts = (data as Rec)["parts"];
  if (!Array.isArray(parts) || parts.length === 0) return false;
  const p = parts[0] as Rec;
  return !!p && typeof p === "object" && "c" in p && "l" in p && ("c1" in p || "function" in p);
}

export function splitMaterial(raw: string | null): { material: string; thickness: number | null } {
  if (!raw) return { material: NOT_INFORMED, thickness: null };
  const m = raw.match(/^(.*?)\s*(\d+(?:[.,]\d+)?)\s*mm\s*$/i);
  if (!m) return { material: raw, thickness: null };
  return { material: m[1]!.trim() || NOT_INFORMED, thickness: Number(m[2]!.replace(",", ".")) };
}

export function parseCorteCloud(data: unknown, fileName: string) {
  const parts = ((data as Rec)["parts"] as Rec[]) ?? [];
  const warnings: string[] = [];
  let holes = 0, channels = 0, horiz = 0;
  const pieces: Piece[] = parts.map((p, i) => {
    const id = uid("pc");
    const width = num(p["c"]);
    const height = num(p["l"]);
    const split = splitMaterial(s(p["material"]));
    const thickness = split.thickness;
    const material = thickness != null && split.material !== NOT_INFORMED
      ? `${split.material} ${String(thickness).replace(".", ",")}mm`
      : split.material;
    const fn = s(p["function"]);
    const rawComplement = p["complement"];
    const comp = typeof rawComplement === "number" && Number.isFinite(rawComplement)
      ? String(rawComplement)
      : s(rawComplement);
    const moduleLetter = fn?.match(/^([A-Za-z0-9]+)\(/)?.[1] ?? null;
    const code = comp ?? `CC_${i + 1}`;
    const ops: CNCOperation[] = [];
    const m = (p["machining"] ?? null) as Rec | null;
    if (m) {
      // startSide=1: o CorteCloud gira a peça (machining.x = l, machining.y = c);
      // as usinagens vêm nesse referencial e precisam trocar X↔Y para a peça c×l.
      const mx = num(m["x"]), my = num(m["y"]);
      const swapped = num(m["startSide"]) === 1 ||
        (mx !== null && my !== null && mx === height && my === width && mx !== width);
      for (const d of (Array.isArray(m["verticalDrills"]) ? m["verticalDrills"] : []) as Rec[]) {
        const depth = num(d["depth"]);
        const through = depth !== null && thickness !== null && depth >= thickness;
        const dx = num(d["x"]), dy = num(d["y"]);
        ops.push({
          id: uid("op"), pieceId: id, type: through ? "THROUGH_HOLE" : "BLIND_HOLE",
          x: swapped ? dy : dx, y: swapped ? dx : dy, width: null, height: null,
          diameter: num(d["diameter"]), depth, angle: null,
          face: "TOP", tool: null,
          metadata: { source: "cortecloud", ccFace: s(d["face"]), corner: num(d["corner"]), startSide: swapped ? 1 : 0 },
        });
        holes++;
      }
      const hd = Array.isArray(m["horizontalDrills"]) ? (m["horizontalDrills"] as Rec[]) : [];
      horiz += hd.length;
      for (const key of ["furrowMachining", "furrowMachiningPair"]) {
        const f = m[key] as Rec | null;
        if (!f || width === null || height === null) continue;
        const w = num(f["width"]);
        const dist = num(f["distance"]);
        if (w === null || dist === null) {
          warnings.push(`${code}: rasgo sem largura/distância ignorado.`);
          continue;
        }
        ops.push({
          id: uid("op"), pieceId: id, type: "CHANNEL",
          ...(swapped ? { x: dist, y: 0, width: w, height } : { x: 0, y: dist, width, height: w }),
          diameter: null, depth: num(f["depth"]), angle: null, face: "TOP", tool: null,
          metadata: { source: "cortecloud", ccFace: s(f["face"]), distanceFromBottom: dist },
        });
        channels++;
      }
    }
    const t = (k: string) => normalizeTapeName(p[k]);
    const tapes = { top: t("l2"), bottom: t("l1"), left: t("c1"), right: t("c2") };
    const piece: Piece = {
      id, code, name: fn ? `${fn}${fn.includes("(") && !fn.includes(")") ? ")" : ""}` : NOT_INFORMED,
      material, thickness, width, height,
      quantity: num(p["quantity"]) ?? 1,
      grainDirection: "unknown", rotationLocked: false,
      edgeBanding: { top: !!tapes.top, bottom: !!tapes.bottom, left: !!tapes.left, right: !!tapes.right },
      edgeTapes: tapes,
      module: moduleLetter ? { number: moduleLetter, description: null } : null,
      face: "TOP", operations: ops,
      origin: { file: fileName, line: null, jsonPath: `parts[${i}]` },
    };
    return orientPieceToGrainY(piece);
  });
  if (holes || channels) warnings.push(`${fileName}: usinagens da face "i" foram colocadas na face de cima da CNC — confira a primeira peça.`);
  if (horiz) warnings.push(`${fileName}: ${horiz} furo(s) horizontal(is) não entram no .TAP (CNC só fura na vertical).`);
  if (pieces.length) warnings.push(`${fileName}: sentido do veio NÃO INFORMADO no CorteCloud. A textura é apenas visual; confira o veio na tela Peças antes de gerar o nesting.`);
  return { pieces, warnings, structure: [`peças (${pieces.length})`, `furos (${holes})`, `rasgos (${channels})`] };
}
