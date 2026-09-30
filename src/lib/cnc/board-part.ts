/**
 * Formato padrão de importação JSON (peça única por arquivo, "BoardPart DTO").
 * Referência: 1525.json enviado pelo cliente.
 *
 *  { UniqueID, Description, Observation, Unit, Width, Height, Depth, Quantity,
 *    VeinAlignment, RawMaterial{ Type:"BoardMaterialDTO", BoardCode, Name, Description,
 *    Material, Finishing, Width, Height, Depth }, Parent{ UniqueID, Description,
 *    Attributes{KEY,REFERENCE,CODE}, ID }, Faces[{ Points, Operations[{Type,...}], Normal }],
 *    Attributes{ CODE, KEY, NESTING_KEY, ... }, ID }
 *
 * Aceita um objeto, um array de objetos ou { Parts: [...] }. Medidas em mm.
 * Nada é inventado: campos ausentes viram null / NÃO INFORMADO.
 */
import { orientPieceToGrainY, uid } from "./parser";
import { NOT_INFORMED } from "./types";
import type { GrainDirection, Piece } from "./types";
import type { PromobResult } from "./promob";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Rec = { [k: string]: any } & { Parts?: unknown; RawMaterial?: unknown; Parent?: unknown; Attributes?: unknown; UniqueID?: unknown; CODE?: unknown; Description?: unknown; Width?: unknown; Height?: unknown; Depth?: unknown; Quantity?: unknown; Unit?: unknown; Faces?: unknown; Operations?: unknown; Type?: unknown; Name?: unknown; Material?: unknown; VeinAlignment?: unknown };

const num = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim()) {
    const n = Number(v.trim().replace(",", "."));
    return Number.isFinite(n) ? n : null;
  }
  return null;
};
const r1 = (v: number | null) => (v === null ? null : Math.round(v * 10) / 10);
const str = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const isObj = (v: unknown): v is Rec => !!v && typeof v === "object" && !Array.isArray(v);

const isPart = (p: unknown): p is Rec =>
  isObj(p) && "UniqueID" in p && "Width" in p && "Height" in p && ("RawMaterial" in p || "Faces" in p);

function partsOf(data: unknown): Rec[] {
  if (Array.isArray(data)) return data.filter(isPart);
  if (isPart(data)) return [data];
  if (isObj(data) && Array.isArray(data.Parts)) return data.Parts.filter(isPart);
  return [];
}

export function isBoardPartData(data: unknown): boolean {
  return partsOf(data).length > 0;
}

function grainOf(v: unknown): GrainDirection {
  const s = str(v).toLowerCase();
  if (!s || s === "none") return "none";
  if (s.includes("horiz") || s === "x" || s.includes("width") || s.includes("length")) return "horizontal";
  if (s.includes("vert") || s === "y" || s.includes("height")) return "vertical";
  return "unknown";
}

export function parseBoardPart(data: unknown, fileName: string): PromobResult {
  const parts = partsOf(data);
  const warnings: string[] = [];
  const pieces: Piece[] = [];
  const thicknessUse = new Map<number, number>();
  let sheet: PromobResult["sheet"] = { width: null, height: null, thickness: null };
  let environment = "";

  parts.forEach((part, index) => {
    const raw = isObj(part.RawMaterial) ? part.RawMaterial : {};
    const parent = isObj(part.Parent) ? part.Parent : {};
    const attrs = isObj(part.Attributes) ? part.Attributes : {};
    const uniqueId = str(part.UniqueID);
    const code = uniqueId || str(attrs.CODE) || `PEÇA_${index + 1}`;
    const desc = str(part.Description);
    const name = (uniqueId && desc.startsWith(`${uniqueId}-`) ? desc.slice(uniqueId.length + 1) : desc) || NOT_INFORMED;
    const width = r1(num(part.Width));
    const height = r1(num(part.Height));
    const thickness = r1(num(part.Depth) ?? num(raw.Depth));
    const quantity = num(part.Quantity) ?? 1;
    const unit = str(part.Unit).toUpperCase();
    if (unit && unit !== "UN") warnings.push(`Peça ${code}: unidade "${unit}" — quantidade lida como unidades.`);

    // Operações: contorno retangular = corte externo padrão; demais tipos avisados.
    for (const face of Array.isArray(part.Faces) ? part.Faces : []) {
      if (!isObj(face) || !Array.isArray(face.Operations)) continue;
      for (const op of face.Operations) {
        if (!isObj(op)) continue;
        const t = str(op.Type);
        if (t === "ContourDTO") {
          const w = num(op.Width), h = num(op.Height);
          if (w !== null && h !== null && width !== null && height !== null &&
              (Math.abs(w - width) > 1 || Math.abs(h - height) > 1))
            warnings.push(`Peça ${code}: contorno (${w} × ${h} mm) difere das dimensões (${width} × ${height} mm).`);
          continue;
        }
        warnings.push(`Peça ${code}: operação "${t || "sem tipo"}" ainda não mapeada — não importada.`);
      }
    }

    if (width === null || height === null) warnings.push(`Peça ${code}: dimensões ausentes no arquivo.`);
    if (thickness === null) warnings.push(`Peça ${code}: espessura não informada.`);
    else thicknessUse.set(thickness, (thicknessUse.get(thickness) ?? 0) + quantity);

    if (sheet.width === null) {
      const sw = num(raw.Width), sh = num(raw.Height);
      if (sw !== null && sh !== null) sheet = { width: sw, height: sh, thickness: r1(num(raw.Depth)) };
    }
    environment ||= str(parent.Description);

    const grain = grainOf(part.VeinAlignment);
    const parentNo = str(parent.UniqueID);
    pieces.push(orientPieceToGrainY({
      id: uid("pc"),
      code,
      name,
      material: str(raw.Name) || str(raw.Material) || str(raw.Description) || NOT_INFORMED,
      thickness,
      width,
      height,
      quantity,
      grainDirection: grain,
      rotationLocked: grain === "horizontal" || grain === "vertical",
      edgeBanding: { top: false, bottom: false, left: false, right: false },
      edgeTapes: null,
      module: parentNo || str(parent.Description)
        ? { number: parentNo || null, description: str(parent.Description) || null }
        : null,
      face: "unknown",
      operations: [],
      contour: null,
      origin: { file: fileName, line: null, jsonPath: Array.isArray(data) || !isPart(data) ? `[${index}]` : "$" },
    }));
  });

  let main: number | null = null, best = -1;
  for (const [t, n] of thicknessUse) if (n > best) ((best = n), (main = t));

  return {
    pieces,
    warnings,
    structure: [
      "formato padrão (BoardPart)",
      `peças (${pieces.length})`,
      `espessuras (${[...thicknessUse.keys()].join(" / ") || "—"} mm)`,
    ],
    sheet: { ...sheet, thickness: main ?? sheet.thickness },
    client: NOT_INFORMED,
    environment: environment || NOT_INFORMED,
  };
}
