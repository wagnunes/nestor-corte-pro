/**
 * Planilha de lote Felder (Nesting - *.xls, na prática TSV em texto).
 * Liga cada linha ao .f4g pelo ProgramName. Geometria sempre vem do .f4g;
 * a planilha só acrescenta material, nome, quantidade e dados de etiqueta.
 */
import type { Piece } from "./types";

export interface F4gSheetRow {
  program: string;
  material: string | null;
  quantity: number | null;
  length: number | null;
  width: number | null;
  labels: Record<string, string | null>;
}

export const normProgram = (s: string) => s.trim().replace(/\.f4g$/i, "").toLowerCase();

const num = (v: string | undefined) => {
  if (v === undefined || v.trim() === "") return null;
  const n = Number(v.replace(",", "."));
  return Number.isFinite(n) ? n : null;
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
    const grid = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name]!, { header: 1, raw: false, defval: "" });
    const cells = grid.map((r) => r.map((v) => String(v ?? "")));
    if (cells.length < 2 || !cells[0]!.some((h) => h.trim().toLowerCase() === "programname")) continue;
    for (const [k, v] of parseF4gSheetRows(cells)) out.set(k, v);
  }
  if (!out.size) throw new Error("Planilha do lote sem a coluna ProgramName.");
  return out;
}

export function parseF4gSheetRows(lines: string[][]): Map<string, F4gSheetRow> {
  if (lines.length < 2) throw new Error("Planilha do lote vazia.");
  const head = lines[0]!.map((h) => unquote(h).toLowerCase());
  const col = (n: string) => head.indexOf(n);
  const iProg = col("programname");
  if (iProg < 0) throw new Error("Planilha do lote sem a coluna ProgramName.");
  const rows = new Map<string, F4gSheetRow>();
  for (const c of lines.slice(1)) {
    const prog = unquote(c[iProg] ?? "");
    if (!prog) continue;
    const labels: Record<string, string | null> = {};
    head.forEach((h, i) => {
      if (!h.startsWith("labelinfo")) return;
      const raw = unquote(c[i] ?? "");
      const m = raw.match(/^(\w+)\s*=\s*(.*)$/s);
      const value = m ? unquote(m[2]!).replace(/^'(.*)'$/s, "$1").trim() : raw.trim();
      if (m) labels[m[1]!.toLowerCase()] = value || null;
      // LabelInfo1/LabelInfo2 também podem conter somente o valor da célula.
      if (h === "labelinfo1") labels["projeto"] = value || null;
      if (h === "labelinfo2") labels["cliente"] = value || null;
      if (h === "labelinfo2") labels["cliente"] = (m ? m[2] : raw).trim() || null;
    });
    const at = (n: string) => (col(n) >= 0 ? unquote(c[col(n)] ?? "") : undefined);
    rows.set(normProgram(prog), {
      program: prog,
      material: at("material") || null,
      quantity: num(at("quantity")),
      length: num(at("length")),
      width: num(at("width")),
      labels,
    });
  }
  return rows;
}

type Edge = "top" | "bottom" | "left" | "right";
const LETTER: Record<string, Edge> = { F: "bottom", T: "top", E: "left", D: "right" };

/** Códigos no nome da peça: F=baixo, T=cima, E=esquerda, D=direita + espessura. */
export function edgesFromName(name: string | null): Map<Edge, string> {
  const out = new Map<Edge, string>();
  if (!name) return out;
  for (const m of name.matchAll(/(?<=^|[\s\d])([FTED])(\d+(?:[.,]\d+)?)(?=[FTED]|\s|$)/g)) {
    out.set(LETTER[m[1]!]!, m[2]!.replace(".", ","));
  }
  return out;
}

/** Observação "Lam 4L", "Lam 1C e 2L", "Lam 2C 1L": C=comprimento (baixo/cima), L=largura (esq/dir). */
export function edgesFromObs(obs: string | null): Set<Edge> | null {
  const m = obs?.match(/\bLam\.?\s*((?:\d\s*[CL]\b[\s,e]*)+)/i);
  if (!m) return null;
  const out = new Set<Edge>();
  for (const p of m[1]!.matchAll(/(\d)\s*([CL])/gi)) {
    const n = Number(p[1]);
    if (n >= 4) { (["top", "bottom", "left", "right"] as Edge[]).forEach((e) => out.add(e)); continue; }
    const seq: Edge[] = p[2]!.toUpperCase() === "C" ? ["bottom", "top"] : ["left", "right"];
    seq.slice(0, n).forEach((e) => out.add(e));
  }
  return out;
}

/** Espessura no campo chapa: "BRANCO15.5mm" → 15,5; "MDF 18mm" → 18. */
export function thicknessFromChapa(chapa: string | null): number | null {
  const m = chapa?.match(/(\d+(?:[.,]\d+)?)\s*mm/i);
  return m ? Number(m[1]!.replace(",", ".")) : null;
}

/** Dimensão "451x314x15" → [comp, larg, esp]. */
export function dimsFromLabel(dim: string | null): [number, number, number] | null {
  const m = dim?.match(/(\d+(?:[.,]\d+)?)\s*x\s*(\d+(?:[.,]\d+)?)\s*x\s*(\d+(?:[.,]\d+)?)/i);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

export function mergeF4gWithSheet(piece: Piece, row: F4gSheetRow, warnings: string[]): Piece {
  const near = (a: number | null, b: number | null) => a === null || b === null || Math.abs(a - b) < 0.05;
  if (!near(row.length, piece.width) || !near(row.width, piece.height)) {
    warnings.push(`${row.program}: medidas da planilha (${row.length}×${row.width}) diferem do .f4g (${piece.width}×${piece.height}); mantida a do .f4g.`);
  }
  const L = row.labels;
  const dims = dimsFromLabel(L["dimensao"] ?? null);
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
  if (dims && thickness !== null && !near(dims[2], thickness)) {
    warnings.push(`${row.program}: espessura da etiqueta (${dims[2]} mm) difere da peça (${thickness} mm).`);
  }
  const material = row.material ?? piece.material;
  const byName = edgesFromName(L["peca"] ?? null);
  const byObs = edgesFromObs(L["obs"] ?? null);
  const tapes: Record<Edge, string | null> = { top: null, bottom: null, left: null, right: null };
  if (byName.size) {
    for (const [e, t] of byName) tapes[e] = `FITA ${material} ${t}`;
    if (byObs && byObs.size !== byName.size) {
      warnings.push(`${row.program}: fitas do nome (${byName.size} lado(s)) diferem da observação (${byObs.size}); mantido o nome.`);
    }
  } else if (byObs) {
    for (const e of byObs) tapes[e] = `FITA ${material}`;
  }
  const has = Object.values(tapes).some(Boolean);
  return {
    ...piece,
    material,
    thickness,
    name: L["peca"] ?? piece.name,
    quantity: row.quantity && row.quantity >= 1 ? Math.round(row.quantity) : piece.quantity,
    module: L["mod"] ? { number: L["mod"], description: null } : piece.module ?? null,
    edgeBanding: has
      ? { top: !!tapes.top, bottom: !!tapes.bottom, left: !!tapes.left, right: !!tapes.right }
      : piece.edgeBanding,
    edgeTapes: has ? tapes : piece.edgeTapes ?? null,
    operations: piece.operations,
  };
}
