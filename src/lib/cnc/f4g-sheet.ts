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
      const m = unquote(c[i] ?? "").match(/^(\w+)\s*=\s*"(.*)"$/s);
      if (m) labels[m[1]!.toLowerCase()] = m[2]!.trim() || null;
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

export function mergeF4gWithSheet(piece: Piece, row: F4gSheetRow, warnings: string[]): Piece {
  const near = (a: number | null, b: number | null) => a === null || b === null || Math.abs(a - b) < 0.05;
  if (!near(row.length, piece.width) || !near(row.width, piece.height)) {
    warnings.push(`${row.program}: medidas da planilha (${row.length}×${row.width}) diferem do .f4g (${piece.width}×${piece.height}); mantida a do .f4g.`);
  }
  const L = row.labels;
  return {
    ...piece,
    material: row.material ?? piece.material,
    name: L["peca"] ?? piece.name,
    quantity: row.quantity && row.quantity >= 1 ? Math.round(row.quantity) : piece.quantity,
    module: L["mod"] ? { number: L["mod"], description: null } : piece.module ?? null,
    operations: piece.operations,
  };
}
