/** TapValidator: confere o arquivo final antes de liberar o download. */
import type { CncIssue, CncSettings } from "./types";

export function validateTap(lines: string[], cnc: CncSettings, raizen = true): CncIssue[] {
  const issues: CncIssue[] = [];
  const err = (message: string) => issues.push({ level: "ERROR", message });
  const body = lines.filter((l) => l.length);
  if (!body.length) return [{ level: "ERROR", message: "Arquivo vazio." }];

  if (raizen) {
    if (!body[0]!.startsWith("(RAIZEN - Solid")) err("Cabeçalho RAIZEN ausente.");
    for (const cmd of ["M157", "M158", "M162", "M150"])
      if (!lines.slice(0, 12).some((l) => new RegExp(`^N\\d+ ${cmd}$`).test(l))) err(`Cabeçalho sem ${cmd}.`);
    const footer = ["M5", "M159", "M163", "M151", "G53 Z-5", "G53 X30 Y2800", "M30"];
    const tail = lines.slice(-footer.length - 1, -1).map((l) => l.replace(/^N\d+ /, ""));
    if (tail.join("|") !== footer.join("|")) err("Rodapé diferente do pós-processador RAIZEN.");
    if (lines[lines.length - 1] !== "%") err("Arquivo não termina com %.");
  }

  let pos: { x: number; y: number } | null = null;
  let loaded: number | null = null;
  let spindleOff = true;
  let moveCount = 0;
  // Pós importados podem omitir X/Y/Z repetidos e o código G (modal).
  let modal: { x: number | null; y: number | null; g: string } = { x: null, y: null, g: "" };
  lines.forEach((l, idx) => {
    if (raizen) {
      const nm = /^N(\d+)/.exec(l);
      if (nm && Number(nm[1]) !== idx + 1) err(`Linha ${idx + 1}: numeração N${nm[1]} fora de sequência.`);
    }
    if (/NaN|Infinity|undefined|null/.test(l)) err(`Linha ${idx + 1}: valor inválido (${l}).`);
    if (raizen) {
      const tc = / T(\d+) M6$/.exec(l);
      if (tc) {
        if (loaded !== null && !spindleOff) err(`Linha ${idx + 1}: troca de ferramenta sem M5 antes.`);
        if (!cnc.tools.some((t) => t.number === Number(tc[1]))) err(`Linha ${idx + 1}: ferramenta T${tc[1]} não configurada.`);
        loaded = Number(tc[1]);
      }
      if (/ M5$/.test(l)) spindleOff = true;
      if (/ M3 S\d+$/.test(l)) spindleOff = false;
    }
    let mv = /^(?:N\d+\s*)?(G00|G0\d|G0|G1|G2|G3)(?![\d])(.*)$/.exec(l.trim());
    if (!mv && !raizen && modal.g && /^(?:N\d+\s*)?[XYZIJ]-?\d/.test(l.trim()))
      mv = [l, modal.g, l.trim().replace(/^N\d+\s*/, "")] as unknown as RegExpExecArray;
    if (!mv) return;
    if (!raizen) modal.g = mv[1]!;
    moveCount++;
    if (raizen && (loaded === null || spindleOff)) err(`Linha ${idx + 1}: movimento sem ferramenta/spindle ativo.`);
    const v = (k: string) => {
      const m = new RegExp(`${k}(-?\\d+(?:\\.\\d+)?)`).exec(mv[2]!);
      return m ? Number(m[1]) : null;
    };
    let x = v("X"), y = v("Y");
    const z = v("Z");
    if (!raizen) { x ??= modal.x ?? pos?.x ?? null; y ??= modal.y ?? pos?.y ?? null; modal.x = x; modal.y = y; }
    if (raizen && (x === null || y === null)) err(`Linha ${idx + 1}: movimento sem X/Y válidos.`);
    if (raizen && (mv[1] === "G1" || mv[1] === "G01") && z === null) err(`Linha ${idx + 1}: G1 sem Z.`);
    if (mv[1] === "G2" || mv[1] === "G3" || mv[1] === "G02" || mv[1] === "G03") {
      const i = v("I"), j = v("J");
      if (i === null || j === null || !pos || x === null || y === null) err(`Linha ${idx + 1}: arco sem I/J válidos.`);
      else {
        const cx = pos.x + i, cy = pos.y + j;
        const r1 = Math.hypot(pos.x - cx, pos.y - cy);
        const r2 = Math.hypot(x - cx, y - cy);
        if (r1 < 1e-3 || Math.abs(r1 - r2) > 0.01) err(`Linha ${idx + 1}: arco com raio inconsistente (${r1.toFixed(3)} × ${r2.toFixed(3)}).`);
      }
    }
    if (x !== null && y !== null) pos = { x, y };
  });
  if (!moveCount) err("Nenhum movimento de usinagem gerado.");
  return issues;
}
