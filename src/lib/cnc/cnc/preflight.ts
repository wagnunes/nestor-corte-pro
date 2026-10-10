import type { SheetTapResult } from "./cnc-exporter";
import type { CncMove, CncTool } from "./types";

/** Avanço rápido usado na estimativa quando a máquina não declara outro (mm/min). */
export const DEFAULT_RAPID_FEED = 20000;

export interface MachiningEstimate {
  /** segundos totais estimados */
  seconds: number;
  rapidSeconds: number;
  cutSeconds: number;
  toolChanges: number;
}

function moveLength(m: CncMove, prev: { x: number; y: number; z: number }): { xy: number; z: number } {
  if (m.g === "G2" || m.g === "G3") {
    const cx = m.fromX + m.i, cy = m.fromY + m.j;
    const r = Math.hypot(m.i, m.j);
    let a0 = Math.atan2(m.fromY - cy, m.fromX - cx);
    let a1 = Math.atan2(m.y - cy, m.x - cx);
    let sweep = m.g === "G3" ? a1 - a0 : a0 - a1;
    while (sweep <= 1e-9) sweep += Math.PI * 2;
    if (Math.hypot(m.x - m.fromX, m.y - m.fromY) < 1e-6 && sweep < 1e-6) sweep = Math.PI * 2;
    void a0; void a1;
    return { xy: r * sweep, z: 0 };
  }
  const z = (m as { z: number | null }).z ?? prev.z;
  return { xy: Math.hypot(m.x - prev.x, m.y - prev.y), z: Math.abs(z - prev.z) };
}

/**
 * Estimativa de ciclo a partir dos movimentos emitidos no .TAP: G00 no avanço rápido,
 * G1/G2/G3 no F do movimento (ou da ferramenta). Mergulho puro usa plungeFeed.
 */
export function estimateMachining(moves: CncMove[], tools: CncTool[], rapidFeed = DEFAULT_RAPID_FEED): MachiningEstimate {
  const byNum = new Map(tools.map((t) => [t.number, t]));
  let pos = { x: 0, y: 0, z: 0 };
  let rapid = 0, cut = 0, changes = 0, lastTool: number | null = null;
  let feed = 0;
  for (const m of moves) {
    if (m.tool !== lastTool) { if (lastTool !== null) changes++; lastTool = m.tool; }
    const len = moveLength(m, pos);
    const tool = byNum.get(m.tool);
    if (m.f && m.f > 0) feed = m.f;
    if (m.g === "G00") {
      rapid += (Math.hypot(len.xy, len.z) / rapidFeed) * 60;
    } else {
      const plungeOnly = len.xy < 1e-6 && len.z > 0;
      const f = plungeOnly ? (tool?.plungeFeed || m.f || feed) : (m.f || feed || tool?.feed || 0);
      if (f > 0) cut += (Math.hypot(len.xy, len.z) / f) * 60;
    }
    pos = { x: m.x, y: m.y, z: m.g === "G2" || m.g === "G3" ? pos.z : ((m as { z: number | null }).z ?? pos.z) };
  }
  return { seconds: rapid + cut, rapidSeconds: rapid, cutSeconds: cut, toolChanges: changes };
}

export function formatDuration(seconds: number): string {
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h > 0 ? `${h} h ${m} min` : `${m} min ${String(r).padStart(2, "0")} s`;
}

export type CheckStatus = "ok" | "warn" | "fail";
export interface PreflightCheck { id: string; label: string; status: CheckStatus; detail: string }

/** Checklist pré-voo de uma chapa antes de liberar o .TAP. */
export function preflightChecks(
  r: SheetTapResult,
  ctx: { tools: CncTool[]; nestingStale: boolean; hasProfile: boolean; conflicts: number },
): PreflightCheck[] {
  const toolNums = new Set(ctx.tools.map((t) => t.number));
  const noTool = r.ops.filter((o) => o.tool == null).length;
  const missingTool = [...new Set(r.ops.map((o) => o.tool).filter((t): t is number => t != null && !toolNums.has(t)))];
  const errors = r.issues.filter((i) => i.level === "ERROR");
  const warns = r.issues.filter((i) => i.level === "WARNING");
  return [
    { id: "plan", label: "Plano atualizado", status: ctx.nestingStale ? "fail" : "ok",
      detail: ctx.nestingStale ? "Gere o nesting de novo antes de exportar." : "O plano corresponde às peças atuais." },
    { id: "geometry", label: "Peças dentro da chapa e sem colisão", status: ctx.conflicts > 0 ? "fail" : "ok",
      detail: ctx.conflicts > 0 ? `${ctx.conflicts} peça(s) com folga ou margem insuficiente.` : "GAP e margens respeitados." },
    { id: "tools", label: "Ferramentas atribuídas", status: noTool || missingTool.length ? "fail" : "ok",
      detail: noTool ? `${noTool} operação(ões) sem ferramenta.` : missingTool.length ? `Ferramenta(s) ${missingTool.map((t) => `T${t}`).join(", ")} fora do banco.` : `${r.toolsUsed.length} ferramenta(s) em uso.` },
    { id: "machine", label: "Máquina selecionada", status: ctx.hasProfile ? "ok" : "warn",
      detail: ctx.hasProfile ? `Ponto zero: ${r.sheetOrigin.toUpperCase()}.` : "Nenhum perfil de máquina em uso." },
    { id: "validator", label: "Validação do código G", status: !r.text || errors.length ? "fail" : warns.length ? "warn" : "ok",
      detail: errors.length ? `${errors.length} erro(s) bloqueiam a exportação.` : warns.length ? `${warns.length} aviso(s) para conferir.` : "Sem erros nem avisos." },
  ];
}

export function preflightStatus(checks: PreflightCheck[]): CheckStatus {
  return checks.some((c) => c.status === "fail") ? "fail" : checks.some((c) => c.status === "warn") ? "warn" : "ok";
}
