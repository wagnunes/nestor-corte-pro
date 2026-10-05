/**
 * Importação de programas Felder F4Integrate (.f4g) — um arquivo = uma peça.
 * Lê [header] (l/h/t), campos de etiqueta {Campo}=|'valor'| e furos G81.
 * Comandos não interpretados com segurança (G231, G241, G107...) são ignorados
 * com aviso — nunca inventados.
 */
import { NOT_INFORMED, type CNCOperation, type Piece } from "./types";

export interface F4gResult {
  piece: Piece;
  warnings: string[];
}

const num = (v: string | undefined): number | null => {
  if (v === undefined) return null;
  const n = Number(v.replace(",", "."));
  return Number.isFinite(n) ? n : null;
};

/** Comandos de modo/estado do F4Integrate que não viram usinagens internas. */
const IGNORED_CODES = new Set(["17", "40", "41", "42", "43", "49", "107", "241"]);

export function parseF4g(text: string, fileName: string): F4gResult {
  const lines = text.split(/\r?\n/);
  const header: Record<string, string> = {};
  const fields: Record<string, string | null> = {};
  let inHeader = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (/^\[header\]$/i.test(line)) { inHeader = true; continue; }
    if (/^\[\/header\]$/i.test(line)) { inHeader = false; continue; }
    if (inHeader) {
      const m = line.match(/^(\w+)\s*=\s*(.*)$/);
      if (m) header[m[1]!.toLowerCase()] = m[2]!.replace(/^'(.*)'$/, "$1");
      continue;
    }
    const f = line.match(/^\{(\w+)\}\s*=\s*\|'(.*)'\|/);
    if (f) fields[f[1]!.toLowerCase()] = f[2]!.trim() || null;
  }

  if (header["isinch"] === "1") throw new Error(`${fileName}: programa em polegadas não é suportado.`);
  const width = num(header["l"]);
  const height = num(header["h"]);
  const thickness = num(header["t"]);
  if (!width || width <= 0 || !height || height <= 0) {
    throw new Error(`${fileName}: cabeçalho sem medidas válidas (l/h).`);
  }

  const code = fileName.replace(/\.f4g$/i, "");
  const id = `f4g_${code}_${Date.now().toString(36)}`;
  const operations: CNCOperation[] = [];
  const warnings: string[] = [];

  lines.forEach((raw, i) => {
    const line = raw.trim();
    const g = line.match(/G(\d{2,3})(?!\d)/g)?.map((s) => s.slice(1)).filter((c) => c !== "90" && c !== "91");
    if (!g?.length) return;
    // Comandos de modo/estado do F4Integrate, sem usinagem interna:
    // G17 plano XY; G40/G41/G42 cancelamento e compensação de ferramenta
    // (o Nestor aplica a compensação própria no corte externo);
    // G43/G49 compensação de comprimento de ferramenta.
    if (g.some((c) => IGNORED_CODES.has(c))) return;
    if (g.includes("81")) {
      const x = num(line.match(/X(-?[\d.]+)/)?.[1]);
      const y = num(line.match(/Y(-?[\d.]+)/)?.[1]);
      const d = num(line.match(/G81D([\d.]+)/)?.[1]);
      const z = num(line.match(/Z([+-]?[\d.]+)/)?.[1]);
      if (x === null || y === null || d === null || z === null) {
        warnings.push(`${fileName} linha ${i + 1}: furo G81 incompleto ignorado.`);
        return;
      }
      const depth = Math.abs(z);
      const through = thickness !== null && depth >= thickness;
      operations.push({
        id: `${id}_op${operations.length + 1}`,
        pieceId: id,
        type: through ? "THROUGH_HOLE" : "BLIND_HOLE",
        x, y, width: null, height: null,
        diameter: d,
        depth,
        angle: null,
        face: "TOP",
        tool: null,
        metadata: { source: "f4g", line: i + 1 },
      });
      return;
    }
    if (g.includes("231")) {
      // Canal: X/Y = início no eixo do canal, K = comprimento (ao longo de X), P = largura, Z = profundidade.
      const x = num(line.match(/X(-?[\d.]+)/)?.[1]);
      const y = num(line.match(/Y(-?[\d.]+)/)?.[1]);
      const z = num(line.match(/Z([+-]?[\d.]+)/)?.[1]);
      const k = num(line.match(/K([\d.]+)/)?.[1]);
      const p = num(line.match(/P([\d.]+)/)?.[1]);
      if (x === null || y === null || z === null || k === null || p === null || k <= 0 || p <= 0) {
        warnings.push(`${fileName} linha ${i + 1}: canal G231 incompleto ignorado.`);
        return;
      }
      const x0 = Math.max(0, x), x1 = Math.min(width, x + k);
      const y0 = Math.max(0, y - p / 2), y1 = Math.min(height, y + p / 2);
      if (x1 - x0 <= 0 || y1 - y0 <= 0) {
        warnings.push(`${fileName} linha ${i + 1}: canal G231 fora da peça ignorado.`);
        return;
      }
      operations.push({
        id: `${id}_op${operations.length + 1}`,
        pieceId: id,
        type: "CHANNEL",
        x: x0, y: y0, width: x1 - x0, height: y1 - y0,
        diameter: null,
        depth: Math.abs(z),
        angle: 0,
        face: "TOP",
        tool: null,
        metadata: { source: "f4g", line: i + 1 },
      });
      return;
    }
    warnings.push(`${fileName} linha ${i + 1}: comando G${g[0]} não interpretado — ignorado.`);
  });

  const qty = num(fields["quantity"] ?? undefined);
  const piece: Piece = {
    id,
    code,
    name: fields["peca"] ?? fields["programname"] ?? code,
    material: fields["material"] ?? fields["chapa"] ?? NOT_INFORMED,
    thickness,
    width,
    height,
    quantity: qty && qty >= 1 ? Math.round(qty) : 1,
    grainDirection: "unknown",
    rotationLocked: false,
    edgeBanding: { top: false, bottom: false, left: false, right: false },
    face: "TOP",
    operations,
    origin: { file: fileName, line: null, jsonPath: null },
  };
  return { piece, warnings };
}
