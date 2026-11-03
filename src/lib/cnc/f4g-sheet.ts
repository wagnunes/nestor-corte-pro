/**
 * Planilha de lote Felder (Nesting - *.xls, na prática TSV em texto).
 * Liga cada linha ao .f4g pelo ProgramName. Geometria sempre vem do .f4g;
 * a planilha só acrescenta material, nome, quantidade e dados de etiqueta.
 */
import { NOT_INFORMED, type GrainDirection, type Piece } from "./types";
import { orientPieceToGrainY } from "./parser";

export interface F4gSheetRow {
  program: string;
  material: string | null;
  quantity: number | null;
  length: number | null;
  width: number | null;
  labels: Record<string, string | null>;
  angle?: number | null;
  mirror?: number | null;
  grain?: string | null;
}

export const normProgram = (s: string) => s.trim().split(/[\\/]/).pop()?.replace(/\.f4g$/i, "").toLowerCase() ?? "";

/** Accept decimal comma and explicitly grouped thousands without rounding. */
const num = (v: string | undefined): number | null => {
  if (!v?.trim()) return null;
  let s = v.trim().replace(/\s*mm$/i, "").replace(/\s/g, "");
  if (/^[+-]?\d{1,3}(?:\.\d{3})+,\d+$/.test(s)) s = s.replace(/\./g, "");
  if (/^[+-]?\d{1,3}(?:,\d{3})+\.\d+$/.test(s)) s = s.replace(/,/g, "");
  s = s.replace(",", ".");
  return /^[+-]?\d+(?:\.\d+)?$/.test(s) && Number.isFinite(Number(s)) ? Number(s) : null;
};

const unquote = (v: string) => {
  let s = v.trim();
  if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) s = s.slice(1, -1).replace(/""/g, '"');
  return s;
};

export function isBinaryExcel(bytes: Uint8Array): boolean {
  const ole = [0xd0, 0xcf, 0x11, 0xe0];
  const zip = [0x50, 0x4b, 0x03, 0x04];
  return ole.every((b, i) => bytes[i] === b) || zip.every((b, i) => bytes[i] === b);
}

export function parseF4gSheet(text: string): Map<string, F4gSheetRow> {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  return parseF4gSheetRows(lines.map((l) => l.split("\t")));
}

/** Excel binário (.xls BIFF / .xlsx): lê todas as abas com o mesmo parser. */
export async function parseF4gSheetWorkbook(bytes: Uint8Array): Promise<Map<string, F4gSheetRow>> {
  const XLSX = await import("xlsx");
  const wb = XLSX.read(bytes, { type: "array" });
  const out = new Map<string, F4gSheetRow>();
  for (const name of wb.SheetNames) {
    const sheet = wb.Sheets[name];
    if (!sheet) continue;
    const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: "" });
    const cells = grid.map((r) => r.map((v) => String(v ?? "")));
    if (!cells.some((r) => r.some((h) => unquote(h).toLowerCase() === "programname"))) continue;
    for (const [k, v] of parseF4gSheetRows(cells)) addF4gSheetRow(out, k, v);
  }
  if (!out.size) throw new Error("Planilha do lote sem a coluna ProgramName.");
  return out;
}

export function parseF4gSheetRows(lines: string[][]): Map<string, F4gSheetRow> {
  if (lines.length < 2) throw new Error("Planilha do lote vazia.");
  const headerIndex = lines.findIndex((r) => r.some((h) => unquote(h.replace(/^\uFEFF/, "")).toLowerCase() === "programname"));
  const header = lines[headerIndex];
  if (!header) throw new Error("Planilha do lote sem a coluna ProgramName.");
  const head = header.map((h) => unquote(h.replace(/^\uFEFF/, "")).toLowerCase());
  const col = (n: string) => head.indexOf(n);
  const iProg = col("programname");
  if (iProg < 0) throw new Error("Planilha do lote sem a coluna ProgramName.");
  const rows = new Map<string, F4gSheetRow>();
  for (const c of lines.slice(headerIndex + 1)) {
    const prog = unquote(c[iProg] ?? "");
    if (!prog) continue;
    const labels: Record<string, string | null> = {};
    head.forEach((h, i) => {
      if (!h.startsWith("labelinfo")) return;
      const raw = unquote(c[i] ?? "");
      const m = raw.match(/^(\w+)\s*=\s*(.*)$/s);
      const value = m ? unquote(m[2] ?? "").replace(/^'(.*)'$/s, "$1").trim() : raw.trim();
      // Explicit keys prevail; positional labels apply only to unkeyed values.
      const positional = ["projeto", "cliente", "id", "peca", "dimensao", "chapa", "obs", "mod", "programaa", "programab"];
      const index = Number(h.replace("labelinfo", "")) - 1;
      const key = m?.[1]?.toLowerCase() ?? positional[index];
      if (key) labels[key] = value || null;
    });
    const at = (n: string) => (col(n) >= 0 ? unquote(c[col(n)] ?? "") : undefined);
    if (prog.toLowerCase() === "programname") continue;
    addF4gSheetRow(rows, normProgram(prog), {
      program: prog,
      material: at("material") || null,
      quantity: num(at("quantity")),
      length: num(at("length")),
      width: num(at("width")),
      labels,
      angle: num(at("angle")),
      mirror: num(at("mirror")),
      grain: at("veio") ?? at("graindirection") ?? at("grain") ?? labels["veio"] ?? labels["grain"] ?? null,
    });
  }
  return rows;
}

/** Never silently overwrite a program from another sheet or workbook. */
export function addF4gSheetRow(rows: Map<string, F4gSheetRow>, key: string, row: F4gSheetRow): void {
  const previous = rows.get(key);
  if (previous) throw new Error(`${row.program}: programa duplicado na planilha; corrija a associação antes de importar.`);
  rows.set(key, row);
}

export function f4gGrain(row: F4gSheetRow, material: string, grainMaterials: string[] = []): GrainDirection {
  const normalized = material.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/\bbranco\s+tx\b/.test(normalized)) return "none";
  const value = row.grain?.trim().toLowerCase();
  if (value && /^(sem veio|sem|none|nao|não|false|0)$/.test(value)) return "none";
  if (value && /^(horizontal|x|comprimento|length|comp)$/.test(value)) return "horizontal";
  if (value && /^(vertical|y|largura|width|prof)$/.test(value)) return "vertical";
  if (grainMaterials.some((name) => name.trim() && normalized.includes(name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase()))) return "vertical";
  // Angle/Mirror are placement codes, not a documented grain declaration.
  return "unknown";
}

type Edge = "top" | "bottom" | "left" | "right";
const LETTER: Record<string, Edge> = { F: "bottom", T: "top", E: "left", D: "right" };

/** Códigos no nome da peça: F=baixo, T=cima, E=esquerda, D=direita + espessura. */
export function edgesFromName(name: string | null): Map<Edge, string> {
  const out = new Map<Edge, string>();
  if (!name) return out;
  for (const m of name.matchAll(/(?<=^|[\s\d])([FTED])(\d+(?:[.,]\d+)?)(?=[FTED]|\s|$)/g)) {
    const edge = LETTER[m[1] ?? ""];
    const thickness = m[2];
    if (edge && thickness && Number(thickness.replace(",", ".")) > 0) out.set(edge, thickness.replace(".", ","));
  }
  return out;
}

/** Observação "Lam 4L", "Lam 1C e 2L", "Lam 2C 1L": C=comprimento (baixo/cima), L=largura (esq/dir). */
export function edgesFromObs(obs: string | null): Set<Edge> | null {
  if (/\bs\s*\/\s*lam\b|\bsem\s+lam/i.test(obs ?? "")) return new Set();
  const m = obs?.match(/\bLam\.?\s*((?:\d\s*[CL]\b[\s,e]*)+)/i);
  if (!m) return null;
  const out = new Set<Edge>();
  for (const p of (m[1] ?? "").matchAll(/(\d)\s*([CL])/gi)) {
    const n = Number(p[1]);
    if (n === 4 && (p[2] ?? "").toUpperCase() === "L") { (["top", "bottom", "left", "right"] as Edge[]).forEach((e) => out.add(e)); continue; }
    if (n < 1 || n > 2) return null;
    const seq: Edge[] = (p[2] ?? "").toUpperCase() === "C" ? ["bottom", "top"] : ["left", "right"];
    seq.slice(0, n).forEach((e) => out.add(e));
  }
  return out;
}

/**
 * Correção de origem confirmada na planilha "578139-Erivelto mesa noite2":
 * a lateral esquerda 1198750 de 416×425×15 mm, Angle=2/Mirror=0,
 * foi indicada pelo usuário com F/T/E (e não F/T/D).
 *
 * O código D continua significando DIREITA em todo o importador.
 * Só esta combinação identificável pode ser normalizada automaticamente.
 * Preserva os dados originais no arquivo importado e emite um aviso auditável.
 */
function verifiedLateralLeftLabels(
  piece: Piece,
  row: F4gSheetRow,
  warnings: string[],
): Record<string, string | null> {
  const labels = row.labels;
  const name = labels["peca"];
  if (!name ||
      !/^\s*1198750\s*-\s*Lateral\s+Esq\b/i.test(name) ||
      !/\bF0[.,]45D0[.,]45T0[.,]45\s*$/i.test(name) ||
      row.angle !== 2 || row.mirror !== 0 ||
      piece.width === null || Math.abs(piece.width - 416) > 0.05 ||
      piece.height === null || Math.abs(piece.height - 425) > 0.05 ||
      piece.thickness === null || Math.abs(piece.thickness - 15) > 0.05 ||
      row.length === null || Math.abs(row.length - 416) > 0.05 ||
      row.width === null || Math.abs(row.width - 425) > 0.05) return labels;

  const correctedName = name.replace(/D(?=0[.,]45T0[.,]45\s*$)/i, "E");
  warnings.push(`${row.program}: fita lateral corrigida de D0.45 (direita) para E0.45 (esquerda) no modelo 1198750-Lateral Esq, conforme referência validada da peça 222042. Confirme a orientação física antes da produção.`);
  return { ...labels, peca: correctedName };
}

/** Espessura no campo chapa: "BRANCO15.5mm" → 15,5; "MDF 18mm" → 18. */
export function thicknessFromChapa(chapa: string | null): number | null {
  const m = chapa?.match(/(\d+(?:[.,]\d+)?)\s*mm/i);
  return m ? num(m[1]) : null;
}

/** Dimensão "451x314x15" → [comp, larg, esp]. */
export function dimsFromLabel(dim: string | null): [number, number, number] | null {
  const m = dim?.match(/(\d+(?:[.,]\d+)?)\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*[x×]\s*(\d+(?:[.,]\d+)?)/i);
  if (!m) return null;
  const values = [num(m[1]), num(m[2]), num(m[3])];
  const [l, w, t] = values;
  return l != null && w != null && t != null && l > 0 && w > 0 && t > 0 ? [l, w, t] : null;
}

export function mergeF4gWithSheet(piece: Piece, row: F4gSheetRow, warnings: string[], options: { grainMaterials?: string[] } = {}): Piece {
  const near = (a: number | null, b: number | null) => a === null || b === null || Math.abs(a - b) < 0.05;
  if (!near(row.length, piece.width) || !near(row.width, piece.height)) {
    warnings.push(`${row.program}: medidas da planilha (${row.length}×${row.width}) diferem do .f4g (${piece.width}×${piece.height}); mantida a do .f4g.`);
  }
  const L = verifiedLateralLeftLabels(piece, row, warnings);
  const dims = dimsFromLabel(L["dimensao"] ?? null);
  if (L["dimensao"] && !dims) warnings.push(`${row.program}: dimensão da etiqueta inválida; mantida a geometria do .f4g.`);
  if (row.length === null || row.width === null || row.length <= 0 || row.width <= 0) warnings.push(`${row.program}: medidas ausentes ou inválidas na planilha; mantida a geometria do .f4g.`);
  if (dims && (!near(dims[0], piece.width) || !near(dims[1], piece.height))) {
    warnings.push(`${row.program}: dimensão da etiqueta (${dims[0]}×${dims[1]}) difere do .f4g (${piece.width}×${piece.height}); mantida a do .f4g.`);
  }
  const chapaT = thicknessFromChapa(L["chapa"] ?? null);
  let thickness = piece.thickness;
  if (chapaT !== null) {
    if (thickness === null) thickness = chapaT;
    else if (!near(chapaT, thickness)) {
      warnings.push(`${row.program}: espessura da chapa (${chapaT} mm) difere do .f4g (${thickness} mm); mantida a do .f4g.`);
    }
  }
  if (thickness === null && dims) thickness = dims[2];
  if (dims && thickness !== null && !near(dims[2], thickness)) {
    warnings.push(`${row.program}: espessura da etiqueta (${dims[2]} mm) difere da peça (${thickness} mm).`);
  }
  const material = row.material ?? (L["chapa"]?.trim() || piece.material);
  if (row.material && L["chapa"]) {
    const declared = L["chapa"].replace(/\s*mm\s*$/i, "").trim();
    // A numeric suffix may describe nominal vs measured thickness, not a new material.
    const materialName = (s: string) => s.replace(/\d+(?:[.,]\d+)?\s*$/, "").trim().toLowerCase();
    if (materialName(row.material) !== materialName(declared)) warnings.push(`${row.program}: Material (${row.material}) difere da chapa da etiqueta (${L["chapa"]}); mantida a coluna Material.`);
  }
  const grainDirection = f4gGrain(row, material, options.grainMaterials);
  // Felder Angle=1: comprimento X do programa acompanha o veio. Gira a
  // geometria completa 90° para colocá-lo no Y (vertical) da chapa no nesting.
  // orientPieceToGrainY também gira fitas, operações e contorno.
  // Angle=2 não impõe novo bloqueio; regras explícitas de veio permanecem válidas.
  const felderGrainRequired = row.angle === 1;
  if (row.angle !== null && row.angle !== 1 && row.angle !== 2)
    warnings.push(`${row.program}: Angle=${row.angle} não reconhecido para restrição de veio; mantidas as demais regras.`);
  if (grainDirection === "unknown" && piece.grainDirection === "unknown") warnings.push(`${row.program}: veio não informado para ${material}; Angle=${row.angle ?? NOT_INFORMED} não define o eixo X/Y do veio.`);
  if (row.mirror !== null && row.mirror !== undefined && row.mirror !== 0) warnings.push(`${row.program}: Mirror=${row.mirror}; geometria mantida exatamente como o .f4g, sem espelhamento adicional.`);
  if (row.quantity !== null && (!Number.isInteger(row.quantity) || row.quantity < 1)) warnings.push(`${row.program}: quantidade inválida na planilha; mantida a do .f4g.`);
  const byName = edgesFromName(L["peca"] ?? null);
  const byObs = edgesFromObs(L["obs"] ?? null);
  if (/\blam\.?\s*\d/i.test(L["obs"] ?? "") && !byObs) warnings.push(`${row.program}: notação Lam não reconhecida; confira as arestas na observação ${L["obs"]}.`);
  const tapes: Record<Edge, string | null> = { top: null, bottom: null, left: null, right: null };
  if (byName.size) {
    for (const [e, t] of byName) tapes[e] = `FITA ${material} ${t}`;
    if (byObs && ([...byObs].some((edge) => !byName.has(edge)) || [...byName.keys()].some((edge) => !byObs.has(edge)))) {
      warnings.push(`${row.program}: fitas do nome (${byName.size} lado(s)) diferem da observação (${byObs.size}); mantido o nome.`);
    }
  } else if (byObs) {
    for (const e of byObs) tapes[e] = `FITA ${material}`;
  }
  if (/acabamento borda diferente|frente fita/i.test(L["obs"] ?? "")) warnings.push(`${row.program}: observação indica fita/acabamento diferente do MDF; confira o material da fita: ${L["obs"]}.`);
  const has = Object.values(tapes).some(Boolean);
  const merged: Piece = {
    ...piece,
    material,
    thickness,
    grainDirection: felderGrainRequired ? "horizontal" : grainDirection === "unknown" ? piece.grainDirection : grainDirection,
    rotationLocked: felderGrainRequired || piece.rotationLocked,
    name: L["peca"] ?? piece.name,
    quantity: row.quantity !== null && Number.isInteger(row.quantity) && row.quantity >= 1 ? row.quantity : piece.quantity,
    module: L["mod"] ? { number: L["mod"], description: null } : piece.module ?? null,
    felderLabelProject: L["projeto"]?.trim() || null,
    felderSheetAngle: row.angle ?? null,
    felderSheetLabels: { ...L },
    edgeBanding: has || byObs !== null
      ? { top: !!tapes.top, bottom: !!tapes.bottom, left: !!tapes.left, right: !!tapes.right }
      : piece.edgeBanding,
    edgeTapes: has || byObs !== null ? tapes : piece.edgeTapes ?? null,
    operations: piece.operations,
  };
  // Rotate the full F4G geometry only when an explicit X grain is present.
  // The shared store normalizer then sees vertical and cannot rotate twice.
  const oriented = orientPieceToGrainY(merged);
  if (oriented === merged || merged.height === null) return oriented;
  const h = merged.height;
  return { ...oriented, operations: oriented.operations.map((op) => {
    const original = op.metadata["points"];
    if (typeof original !== "string") return op;
    const points = original.split(/\s+/).map((point) => {
      const [x, y] = point.split(",").map(Number);
      return x !== undefined && y !== undefined ? `${h - y},${x}` : point;
    }).join(" ");
    return { ...op, metadata: { ...op.metadata, points } };
  }) };
}
