/** CNCExporter: orquestra dados da otimização → operações → ferramentas → pós → TAP validado. */
import JSZip from "jszip";
import { evaluateSheetManufacturingGate } from "../manufacturing-gate";
import { approvedSheetFace, createFaceMachiningAudit, filterActiveFacePieces, summarizeSheetFaces, type FaceMachiningAudit } from "../face-policy";
import type { NestedSheet, Piece, ProjectSettings } from "../types";
import { sheetFileBase } from "../sheet-naming";
import { toMachineXY, type SheetOrigin } from "../coordinates";
import { mapSheetOperations } from "./operation-mapper";
import { RaizenPostProcessor, type PostProcessor } from "./raizen-post";
import { generateTap, orderOperations } from "./tap-generator";
import { validateTap } from "./tap-validator";
import { DEFAULT_CNC_SETTINGS, type CncIssue, type CncMove, type CncOperation, type CncOpKind, type CncSettings } from "./types";
import { parseVectricPp, vectricPostProcessor } from "./vectric-pp";
import { builtinPost } from "./builtin-posts";

export interface SheetTapResult {
  filename: string;
  sheet: NestedSheet;
  /** Referencial X/Y dos movimentos emitidos, fixado no momento da geração. */
  sheetOrigin: SheetOrigin;
  /** Movimentos com coordenadas negativas a partir do zero (sem espelhamento). */
  negativeCoords: boolean;
  /** null quando há erro — nunca liberar arquivo perigoso */
  text: string | null;
  ops: CncOperation[];
  moves: CncMove[];
  issues: CncIssue[];
  /** Relatório separado do TAP, com operações que ficaram pendentes/dispensadas. */
  faceAudit?: FaceMachiningAudit | null;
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

/** Resolve o pós ativo: Raizen embutido ou um .pp Vectric importado no projeto. */
/** Sinal das coordenadas de um pós importado: escolha salva ou padrão pelo nome (TURBO_DUO → negativas). */
export function postUsesNegativeCoords(p: { name: string; negativeCoords?: boolean } | null | undefined): boolean {
  if (!p) return false;
  return p.negativeCoords ?? /TURBO[_\s-]?DUO/i.test(p.name);
}

export function resolvePost(cnc: CncSettings): { post: PostProcessor; isRaizen: boolean; negative?: boolean } | { error: string } {
  if (!cnc.activePostId) return { post: RaizenPostProcessor, isRaizen: true, negative: false };
  const entry = builtinPost(cnc.activePostId) ?? cnc.customPosts?.find((p) => p.id === cnc.activePostId);
  if (!entry) return { error: "Pós-processador selecionado não encontrado no projeto." };
  try {
    return { post: vectricPostProcessor(parseVectricPp(entry.source)), isRaizen: false, negative: postUsesNegativeCoords(entry) };
  } catch (e) {
    return { error: `Pós-processador "${entry.name}": ${e instanceof Error ? e.message : "falha ao ler o arquivo"}` };
  }
}

export function sheetTapName(sheet: NestedSheet, extension = "tap"): string {
  return `${sheetFileBase(sheet)}.${extension}`;
}

/** Limites X/Y/Z das operações ordenadas, para as variáveis XMIN/XMAX/... do pós. */
function boundsOf(ordered: CncOperation[], cnc: CncSettings, sheet: { width: number; height: number }) {
  const origin = cnc.sheetOrigin ?? "bl";
  let xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity;
  let zmin = Infinity, zmax = -Infinity;
  const pt = (x0: number, y0: number) => {
    const { x, y } = toMachineXY(x0, y0, sheet.width, sheet.height, origin, !!cnc.negativeCoords);
    xmin = Math.min(xmin, x); xmax = Math.max(xmax, x);
    ymin = Math.min(ymin, y); ymax = Math.max(ymax, y);
  };
  for (const op of ordered) {
    if (op.point) pt(op.point.x, op.point.y);
    for (const path of op.paths) {
      pt(path.start.x, path.start.y);
      for (const sg of path.segs) pt(sg.x, sg.y);
    }
    zmin = Math.min(zmin, op.zCut);
    zmax = Math.max(zmax, op.zCut + (op.depth ?? 0));
  }
  if (!Number.isFinite(xmin)) return undefined;
  return { xmin, xmax, ymin, ymax, zmin, zmax: Math.max(zmax, cnc.safeZ) };
}

export function exportSheetTap(
  sheet: NestedSheet,
  pieces: Piece[],
  settings: ProjectSettings,
  postOverride?: PostProcessor,
): SheetTapResult {
  const base = cncSettingsOf(settings);
  const resolved0 = postOverride ? null : resolvePost(base);
  const negative = resolved0 && !("error" in resolved0) ? !!resolved0.negative : false;
  const cnc: CncSettings = { ...base, negativeCoords: negative };
  const resolved = postOverride
    ? { post: postOverride, isRaizen: postOverride === RaizenPostProcessor }
    : resolved0!;
  const gate = evaluateSheetManufacturingGate(sheet, pieces, settings);
  const policy = settings.faceMachining;
  const faceSummary = summarizeSheetFaces(sheet, pieces, policy);
  const approval = approvedSheetFace(sheet, pieces, settings);
  // Somente operações da face TOP podem ser emitidas nesta etapa.
  // Face BOTTOM exige transformação física validada e continua bloqueada.
  const scoped = policy && faceSummary.selectedFace
    ? filterActiveFacePieces(pieces, faceSummary.selectedFace) : pieces;
  const mapped = mapSheetOperations(sheet, scoped, settings, cnc);
  const ordered = orderOperations(mapped.ops);
  const counts = { DRILL: 0, BORE: 0, SLOT: 0, CHANNEL: 0, POCKET: 0, MARK: 0, INNER_CUT: 0, OUTER_CUT: 0 };
  for (const o of ordered) counts[o.kind]++;
  const issues = [...mapped.issues, ...gate.blockers.map((blocker) => ({ level: "ERROR" as const, message: `[${blocker.code}] ${blocker.message}` }))];
  if (faceSummary.unknownCount > 0) {
    issues.push({ level: "ERROR", message: `[FACE_UNKNOWN] ${faceSummary.unknownCount} operação(ões) sem face definida. Revise a importação.` });
  }
  if (faceSummary.bottomCount > 0 && !policy) {
    issues.push({ level: "ERROR", message: "[FACE_POLICY_REQUIRED] Configure a política de faces do projeto e confirme a orientação da chapa." });
  }
  if (policy) {
    if (!faceSummary.selectedFace) {
      issues.push({ level: "ERROR", message: "[FACE_TIE] Escolha explicitamente a face ativa da chapa." });
    } else if (!approval) {
      issues.push({ level: "ERROR", message: "[FACE_APPROVAL_REQUIRED] Confirme face exposta, fixação e política do projeto. Alterações invalidam a autorização anterior." });
    }
    if (faceSummary.selectedFace === "BOTTOM") {
      issues.push({ level: "ERROR", message: "[BOTTOM_FLIP_UNAVAILABLE] Face inferior selecionada: TAP bloqueado até a homologação da virada física e do pós-processador (etapa E2)." });
    }
    if (policy.secondaryPolicy === "DESCARTAR_DA_FABRICACAO" && faceSummary.secondary.length > 0 && !approval) {
      issues.push({ level: "ERROR", message: `[DISCARD_CONFIRMATION] ${faceSummary.secondary.length} usinagem(ns) secundária(s) só podem ser dispensadas mediante responsável e justificativa.` });
    }
  }
  let filename = sheetTapName(sheet);
  let text: string | null = null;
  let moves: CncMove[] = [];
  let toolsUsed: number[] = [];
  if ("error" in resolved) {
    issues.push({ level: "ERROR", message: resolved.error });
  } else if (ordered.length) {
    const post = resolved.post;
    filename = policy && faceSummary.selectedFace
      ? sheetTapName(sheet, post.extension).replace(/\.[^.]+$/, `_FACE_${faceSummary.selectedFace}.${post.extension}`)
      : sheetTapName(sheet, post.extension);
    try {
      post.setContext?.({ filename, tools: cnc.tools, safeZ: cnc.safeZ, sheet: { width: sheet.width, height: sheet.height, thickness: sheet.thickness }, bounds: boundsOf(ordered, cnc, sheet) });
      const g = generateTap(ordered, cnc, post, { width: sheet.width, height: sheet.height });
      moves = g.moves;
      toolsUsed = g.toolsUsed;
      issues.push(...validateTap(g.lines, cnc, resolved.isRaizen));
      text = g.text;
    } catch (error) {
      issues.push({ level: "ERROR", message: error instanceof Error ? error.message : "Falha ao gerar o arquivo do pós-processador." });
    }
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
  return { filename, sheet, sheetOrigin: cnc.sheetOrigin ?? "bl", negativeCoords: negative, text, ops: ordered, moves, issues, counts, smallPieces: ordered.filter((o) => o.small).length, travel, moveCounts, toolsUsed, faceAudit: createFaceMachiningAudit(sheet, pieces, settings) };
}

export async function buildAllTapsZip(results: SheetTapResult[]): Promise<Blob | null> {
  if (results.some((r) => r.text === null)) return null;
  const zip = new JSZip();
  for (const r of results) {
    zip.file(r.filename, r.text!);
    if (r.faceAudit) zip.file(r.filename.replace(/\.[^.]+$/, ".faces.json"), JSON.stringify(r.faceAudit, null, 2));
  }
  return zip.generateAsync({ type: "blob" });
}
