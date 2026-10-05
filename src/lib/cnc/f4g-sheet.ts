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
  if (lines.length < 2) throw new Error("Planilha do lote vazia.");
  const head = lines[0]!.split("\t").map((h) => unquote(h).toLowerCase());
  const col = (n: string) => head.indexOf(n);
  const iProg = col("programname");
  if (iProg < 0) throw new Error("Planilha do lote sem a coluna ProgramName.");
  const rows = new Map<string, F4gSheetRow>();
  for (const line of lines.slice(1)) {
    const c = line.split("\t");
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
