/** CNCExporter: orquestra dados da otimização → operações → ferramentas → pós → TAP validado. */
import JSZip from "jszip";
import type { NestedSheet, Piece, ProjectSettings } from "../types";
import { sheetFileBase } from "../sheet-naming";
import { mapSheetOperations } from "./operation-mapper";
import { RaizenPostProcessor, type PostProcessor } from "./raizen-post";
import { generateTap, orderOperations } from "./tap-generator";
import { validateTap } from "./tap-validator";
import { DEFAULT_CNC_SETTINGS, type CncIssue, type CncMove, type CncOperation, type CncOpKind, type CncSettings } from "./types";

export interface SheetTapResult {
  filename: string;
  sheet: NestedSheet;
  /** null quando há erro — nunca liberar arquivo perigoso */
  text: string | null;
  ops: CncOperation[];
  moves: CncMove[];
  issues: CncIssue[];
  counts: Record<CncOpKind, number>;
  smallPieces: number;
  /** Distância em vazio (G00, mm) e de corte (G1/G2/G3, mm). */
  travel: { rapid: number; cut: number };
  moveCounts: Record<"G00" | "G1" | "G2" | "G3", number>;
  toolsUsed: number[];
}

export function cncSettingsOf(settings: ProjectSettings): CncSettings {
  const c = settings.cnc;
  return c
    ? { ...DEFAULT_CNC_SETTINGS, ...c, toolFor: { ...DEFAULT_CNC_SETTINGS.toolFor, ...c.toolFor }, toolByLayer: { ...c.toolByLayer } }
    : DEFAULT_CNC_SETTINGS;
}

export function sheetTapName(sheet: NestedSheet): string {
  return `${sheetFileBase(sheet)}.tap`;
}

export function exportSheetTap(
  sheet: NestedSheet,
  pieces: Piece[],
  settings: ProjectSettings,
  post: PostProcessor = RaizenPostProcessor,
): SheetTapResult {
  const cnc = cncSettingsOf(settings);
  const mapped = mapSheetOperations(sheet, pieces, settings, cnc);
  const ordered = orderOperations(mapped.ops);
  const counts = { DRILL: 0, BORE: 0, SLOT: 0, CHANNEL: 0, POCKET: 0, MARK: 0, INNER_CUT: 0, OUTER_CUT: 0 };
  for (const o of ordered) counts[o.kind]++;
  const issues = [...mapped.issues];
  let text: string | null = null;
  let moves: CncMove[] = [];
  let toolsUsed: number[] = [];
  if (ordered.length) {
    const g = generateTap(ordered, cnc, post, { width: sheet.width, height: sheet.height });
    moves = g.moves;
    toolsUsed = g.toolsUsed;
    issues.push(...validateTap(g.lines, cnc));
    text = g.text;
  } else issues.push({ level: "ERROR", message: "Nenhuma geometria válida para usinar nesta chapa." });
  const moveCounts = { G00: 0, G1: 0, G2: 0, G3: 0 };
  for (const m of moves) moveCounts[m.g]++;
  if (issues.some((i) => i.level === "ERROR")) text = null;
  const travel = { rapid: 0, cut: 0 };
  let px = 0, py = 0;
  for (const m of moves) {
    const x = m.x ?? px, y = m.y ?? py;
    const d = Math.hypot(x - px, y - py);
    if (m.g === "G00") travel.rapid += d; else travel.cut += d;
    px = x; py = y;
  }
  return { filename: sheetTapName(sheet), sheet, text, ops: ordered, moves, issues, counts, smallPieces: ordered.filter((o) => o.small).length, travel, moveCounts, toolsUsed };
}

export async function buildAllTapsZip(results: SheetTapResult[]): Promise<Blob | null> {
  if (results.some((r) => r.text === null)) return null;
  const zip = new JSZip();
  for (const r of results) zip.file(r.filename, r.text!);
  return zip.generateAsync({ type: "blob" });
}
