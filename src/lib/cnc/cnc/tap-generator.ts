/** TapGenerator: ordena operações, agrupa por ferramenta e monta o arquivo com o pós. */
import { CNC_OP_LABELS, type CncMove, type CncOperation, type CncOpKind, type CncSettings, type Pt } from "./types";
import { originMirrorsArcs, SHEET_ORIGIN_LABELS, toMachineXY, type SheetOrigin } from "../coordinates";
import type { PostProcessor } from "./raizen-post";
import { ToolManager } from "./tool-manager";

const PRIORITY: Record<CncOpKind, number> = {
  DRILL: 1, BORE: 2, SLOT: 3, CHANNEL: 3, POCKET: 4, MARK: 5, BEVEL: 6, INNER_CUT: 6, OUTER_CUT: 7,
};

function entry(op: CncOperation): Pt {
  return op.point && op.kind === "DRILL" ? op.point : op.paths[0]?.start ?? { x: 0, y: 0 };
}

function exitOf(o: CncOperation): Pt {
  if (o.kind === "BEVEL" && o.levels && o.levels.length % 2 === 0) return entry(o);
  const last = o.paths[o.paths.length - 1];
  const lastSeg = last?.segs[last.segs.length - 1];
  return lastSeg ? { x: lastSeg.x, y: lastSeg.y } : entry(o);
}

/** Deslocamento em vazio de uma sequência a partir de `start`. */
export function routeTravel(seq: CncOperation[], start: Pt = { x: 0, y: 0 }): number {
  let d = 0, p = start;
  for (const o of seq) { const e = entry(o); d += Math.hypot(e.x - p.x, e.y - p.y); p = exitOf(o); }
  return d;
}

/**
 * Melhora a rota do vizinho mais próximo com 2-opt (só para operações cuja
 * entrada = saída, onde inverter um trecho não muda a geometria) e Or-opt
 * (reinsere cada operação na melhor posição). Aceita apenas reduções.
 */
function improveRoute(seq: CncOperation[], start: Pt): CncOperation[] {
  if (seq.length < 3 || seq.length > 600) return seq;
  let best = [...seq];
  let bestD = routeTravel(best, start);
  const symmetric = best.every((o) => { const a = entry(o), b = exitOf(o); return Math.hypot(a.x - b.x, a.y - b.y) < 1e-6; });
  const deadline = Date.now() + 400;
  for (let round = 0; round < 8 && Date.now() < deadline; round++) {
    let gained = false;
    if (symmetric) {
      for (let i = 0; i < best.length - 1 && Date.now() < deadline; i++) {
        for (let k = i + 1; k < best.length; k++) {
          const cand = [...best.slice(0, i), ...best.slice(i, k + 1).reverse(), ...best.slice(k + 1)];
          const d = routeTravel(cand, start);
          if (d < bestD - 1e-6) { best = cand; bestD = d; gained = true; }
        }
      }
    }
    for (let i = 0; i < best.length && Date.now() < deadline; i++) {
      const without = [...best.slice(0, i), ...best.slice(i + 1)];
      for (let j = 0; j <= without.length; j++) {
        if (j === i) continue;
        const cand = [...without.slice(0, j), best[i]!, ...without.slice(j)];
        const d = routeTravel(cand, start);
        if (d < bestD - 1e-6) { best = cand; bestD = d; gained = true; break; }
      }
    }
    if (!gained) break;
  }
  return best;
}

/** Ordem determinística: não-externos agrupados por ferramenta, corte externo sempre por último. */
export function orderOperations(ops: CncOperation[]): CncOperation[] {
  const byGroup = (list: CncOperation[], startTool: number | null) => {
    const tools = [...new Set(list.map((o) => o.tool!))].sort((a, b) => {
      if (a === startTool) return -1;
      if (b === startTool) return 1;
      const pa = Math.min(...list.filter((o) => o.tool === a).map((o) => PRIORITY[o.kind]));
      const pb = Math.min(...list.filter((o) => o.tool === b).map((o) => PRIORITY[o.kind]));
      return pa - pb || a - b;
    });
    const out: CncOperation[] = [];
    let pos: Pt = { x: 0, y: 0 };
    for (const t of tools) {
      const ofTool = list.filter((o) => o.tool === t);
      const prios = [...new Set(ofTool.map((o) => PRIORITY[o.kind]))].sort((a, b) => a - b);
      for (const p of prios) {
        const rest = ofTool.filter((o) => PRIORITY[o.kind] === p).sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
        const seq: CncOperation[] = [];
        let cur = pos;
        while (rest.length) {
          let best = 0, bd = Infinity;
          rest.forEach((o, i) => {
            const e = entry(o);
            const d = Math.hypot(e.x - cur.x, e.y - cur.y);
            if (d < bd - 1e-9) { bd = d; best = i; }
          });
          const o = rest.splice(best, 1)[0]!;
          seq.push(o);
          cur = exitOf(o);
        }
        const improved = improveRoute(seq, pos);
        out.push(...improved);
        if (improved.length) pos = exitOf(improved[improved.length - 1]!);
      }
    }
    return out;
  };
  const inner = byGroup(ops.filter((o) => o.kind !== "OUTER_CUT"), null);
  // Linha única: divisórias compartilhadas antes de qualquer contorno externo (bloco preso pelo vácuo).
  const commons = byGroup(ops.filter((o) => o.kind === "OUTER_CUT" && o.commonLine), inner.length ? inner[inner.length - 1]!.tool : null);
  inner.push(...commons);
  const lastTool = inner.length ? inner[inner.length - 1]!.tool : null;
  // Corte externo por fixação/vácuo: peças pequenas (duas passadas) primeiro,
  // depois peças críticas (área ≤ 0,15 m² ou menor lado ≤ 200 mm) enquanto a
  // chapa ainda veda a mesa, e por fim as grandes, estáveis pela área de contato.
  const small = byGroup(ops.filter((o) => o.kind === "OUTER_CUT" && !o.commonLine && o.small), lastTool);
  const smallTool = small.length ? small[small.length - 1]!.tool : lastTool;
  const rest = ops.filter((o) => o.kind === "OUTER_CUT" && !o.commonLine && !o.small);
  const critical = byGroup(rest.filter(isVacuumCritical), smallTool);
  const critTool = critical.length ? critical[critical.length - 1]!.tool : smallTool;
  return [...inner, ...small, ...critical, ...byGroup(rest.filter((o) => !isVacuumCritical(o)), critTool)];
}

/** Peça com pouca área de sucção: deve sair antes que a chapa perca vedação. */
export function isVacuumCritical(o: CncOperation): boolean {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of o.paths) {
    for (const q of [p.start, ...p.segs]) {
      minX = Math.min(minX, q.x); maxX = Math.max(maxX, q.x);
      minY = Math.min(minY, q.y); maxY = Math.max(maxY, q.y);
    }
  }
  if (!Number.isFinite(minX)) return false;
  const w = maxX - minX, h = maxY - minY;
  return w * h <= 150000 || Math.min(w, h) <= 200;
}

export interface GenerateResult {
  text: string;
  lines: string[];
  moves: CncMove[];
  toolsUsed: number[];
}

export function generateTap(
  ordered: CncOperation[],
  cnc: CncSettings,
  post: PostProcessor,
  sheet?: { width: number; height: number },
): GenerateResult {
  // X/Y seguem a origem inferior-esquerda da chapa, convertidas ao ponto zero
  // escolhido (cnc.sheetOrigin) na emissão de cada movimento. Z+ afasta da mesa.
  const origin: SheetOrigin = cnc.sheetOrigin ?? "bl";
  const negative = !!cnc.negativeCoords;
  const flipArc = !negative && originMirrorsArcs(origin);
  const tx = (x: number, y: number): Pt =>
    sheet ? toMachineXY(x, y, sheet.width, sheet.height, origin, negative) : { x, y };
  const tm = new ToolManager(cnc);
  const raw: string[] = [];
  const moves: CncMove[] = [];
  const toolsUsed: number[] = [];
  let tool: number | null = null;
  let lastF: number | undefined;
  let afterRapid = true;
  let pos: Pt = { x: 0, y: 0 };
  let firstMoveAfterChange = true;
  let lastSegmentName = "";
  let currentKind: CncOpKind | undefined;
  let currentOperationId: string | undefined;
  let currentPass: number | undefined;

  const rapid = (x: number, y: number, z: number | null) => {
    const p = tx(x, y);
    raw.push(post.rapid(p.x, p.y, z));
    moves.push({ g: "G00", x: p.x, y: p.y, z, tool: tool!, kind: currentKind, operationId: currentOperationId, pass: currentPass });
    pos = { x, y };
    afterRapid = true;
  };
  const feedF = (f: number) => {
    const out = afterRapid || f !== lastF ? f : undefined;
    lastF = f;
    afterRapid = false;
    return out;
  };
  const feed = (x: number, y: number, z: number, f: number) => {
    const ff = feedF(f);
    const p = tx(x, y);
    raw.push(post.feed(p.x, p.y, z, ff));
    moves.push({ g: "G1", x: p.x, y: p.y, z, f: ff, tool: tool!, kind: currentKind, operationId: currentOperationId, pass: currentPass });
    pos = { x, y };
  };
  const arc = (cw: boolean, x: number, y: number, cx: number, cy: number, f: number) => {
    const ff = feedF(f);
    const p = tx(x, y);
    const c = tx(cx, cy);
    const from = tx(pos.x, pos.y);
    const i = c.x - from.x, j = c.y - from.y;
    // Espelhar exatamente um eixo inverte o sentido do arco (G2 ↔ G3).
    const outCw = flipArc ? !cw : cw;
    raw.push(post.arc(outCw, p.x, p.y, i, j, ff));
    moves.push({ g: outCw ? "G2" : "G3", x: p.x, y: p.y, i, j, f: ff, tool: tool!, fromX: from.x, fromY: from.y, kind: currentKind, operationId: currentOperationId, pass: currentPass });
    pos = { x, y };
  };

  for (const op of ordered) {
    currentOperationId = op.id;
    currentPass = undefined;
    const t = tm.get(op.tool)!;
    if (tool === null) {
      raw.push(...post.header(t.number, t.spindle, cnc.author));
      if (post.emitOriginComment !== false) raw.push(`( PONTO ZERO: ${SHEET_ORIGIN_LABELS[origin].toUpperCase()} )`);
      tool = t.number;
      toolsUsed.push(tool);
      firstMoveAfterChange = true;
      // como no TAP de referência, o 1º bloco segue direto o cabeçalho (sem comentário de segmento)
      lastSegmentName = CNC_OP_LABELS[op.kind];
    } else if (tool !== t.number) {
      const rp = tx(pos.x, pos.y);
      raw.push(post.rapid(rp.x, rp.y, cnc.toolChangeZ));
      moves.push({ g: "G00", x: rp.x, y: rp.y, z: cnc.toolChangeZ, tool, kind: currentKind });
      raw.push(...post.toolChange(t.number, t.spindle));
      tool = t.number;
      if (!toolsUsed.includes(tool)) toolsUsed.push(tool);
      firstMoveAfterChange = true;
      lastF = undefined;
      lastSegmentName = "";
    }
    currentKind = op.kind;
    const segName = CNC_OP_LABELS[op.kind];
    if (segName !== lastSegmentName) {
      raw.push(...post.segment(segName));
      lastSegmentName = segName;
    }

    const top = op.zCut + (op.depth ?? 0);
    const levels: number[] = op.levels ? [...op.levels] : [];
    if (!op.levels && t.passDepth > 0) {
      for (let z = top - t.passDepth; z > op.zCut + 1e-6; z -= t.passDepth) levels.push(z);
    }
    if (!op.levels) levels.push(op.zCut);

    const s = entry(op);
    if (firstMoveAfterChange) {
      rapid(s.x, s.y, null);
      firstMoveAfterChange = false;
    }
    rapid(s.x, s.y, cnc.safeZ);

    if (op.kind === "BEVEL") {
      const end = op.paths[0]!.segs[0]!;
      let start = s, finish: Pt = end;
      for (const [index, z] of levels.entries()) {
        currentPass = index + 1;
        feed(start.x, start.y, z, t.plungeFeed);
        feed(finish.x, finish.y, z, t.feed);
        [start, finish] = [finish, start];
      }
      rapid(pos.x, pos.y, cnc.safeZ);
      continue;
    }
    if (op.kind === "DRILL" && op.point) {
      for (const z of levels) feed(op.point.x, op.point.y, z, t.plungeFeed);
      rapid(op.point.x, op.point.y, cnc.safeZ);
      continue;
    }
    for (let pi = 0; pi < op.paths.length; pi++) {
      const path = op.paths[pi]!;
      if (pi > 0) rapid(path.start.x, path.start.y, cnc.safeZ);
      const rampL = cnc.rampDistance ?? 40;
      // Rampa da T3 também aplicada a CANAL e RECORTE INTERNO, qualquer que seja a ferramenta.
      const rampKind = op.kind === "CHANNEL" || op.kind === "INNER_CUT";
      const rampTools = cnc.rampTools ?? [cnc.rampTool ?? 3];
      // Brocas nunca usam rampa (incluídas por projetos antigos ou marcação acidental).
      const isDrillTool = /broca/i.test(t.description);
      const useRamp = (cnc.rampEnabled ?? true) && !isDrillTool && (rampTools.includes(t.number) || rampKind) && rampL > 0
        && path.segs[0]?.kind === "line";
      const centerEntry = op.kind === "CHANNEL" && path.channelCenterEntry;
      for (let li = 0; li < levels.length; li++) {
        currentPass = op.kind === "OUTER_CUT" && op.levels?.length === 2 ? li + 1 : undefined;
        const z = levels[li]!;
        if (li > 0 && centerEntry && useRamp) rapid(pos.x, pos.y, cnc.safeZ);
        if (li > 0 && (!path.closed || centerEntry)) rapid(path.start.x, path.start.y, cnc.safeZ);
        if (useRamp && !path.closed) {
          // Caminho aberto: desce em rampa no início, volta ao ponto inicial na profundidade e segue o percurso.
          const zFrom = li > 0 ? levels[li - 1]! : top;
          feed(path.start.x, path.start.y, zFrom, t.plungeFeed);
          const L = rampL;
          let acc = 0, p = { ...path.start };
          for (const sg of path.segs) {
            if (sg.kind !== "line") break;
            const d = Math.hypot(sg.x - p.x, sg.y - p.y);
            if (d <= 1e-9) continue;
            if (acc + d >= L - 1e-9) {
              const k = (L - acc) / d;
              acc = L;
              feed(p.x + (sg.x - p.x) * k, p.y + (sg.y - p.y) * k, z, t.feed);
              break;
            }
            acc += d;
            feed(sg.x, sg.y, zFrom + (z - zFrom) * (acc / L), t.feed);
            p = { x: sg.x, y: sg.y };
          }
          if (acc < L) feed(pos.x, pos.y, z, t.plungeFeed);
          feed(path.start.x, path.start.y, z, t.feed);
          for (const sg of path.segs) {
            if (sg.kind === "line") feed(sg.x, sg.y, z, t.feed);
            else arc(sg.cw, sg.x, sg.y, sg.cx, sg.cy, t.feed);
          }
          continue;
        }
        if (useRamp) {
          // Rampa suave: desce do nível anterior (ou topo) até z ao longo dos primeiros segmentos retos.
          const zFrom = li > 0 ? levels[li - 1]! : top;
          if (li === 0 || centerEntry) feed(path.start.x, path.start.y, zFrom, t.plungeFeed);
          const rampFeed = centerEntry ? t.plungeFeed : t.feed;
          let total = 0;
          {
            let q = { ...path.start };
            for (const sg of path.segs) {
              if (sg.kind !== "line" || total >= rampL) break;
              total += Math.hypot(sg.x - q.x, sg.y - q.y);
              q = { x: sg.x, y: sg.y };
            }
          }
          const L = Math.min(rampL, Math.max(total, 1e-6));
          let acc = 0, p = { ...path.start }, done = false;
          for (const sg of path.segs) {
            if (sg.kind !== "line") break;
            const d = Math.hypot(sg.x - p.x, sg.y - p.y);
            if (acc + d >= L - 1e-9) {
              const k = (L - acc) / d;
              feed(p.x + (sg.x - p.x) * k, p.y + (sg.y - p.y) * k, z, rampFeed);
              done = true;
              break;
            }
            acc += d;
            feed(sg.x, sg.y, zFrom + (z - zFrom) * (acc / L), rampFeed);
            p = { x: sg.x, y: sg.y };
          }
          if (!done) feed(pos.x, pos.y, z, t.plungeFeed);
          // Volta completa na profundidade a partir do ponto atual, depois repassa o trecho da rampa.
          const rampEnd = { ...pos };
          acc = 0; p = { ...path.start };
          let started = false;
          for (const sg of path.segs) {
            const d = sg.kind === "line" ? Math.hypot(sg.x - p.x, sg.y - p.y) : 0;
            if (!started && sg.kind === "line" && acc + d < L - 1e-9) { acc += d; p = { x: sg.x, y: sg.y }; continue; }
            started = true;
            if (sg.kind === "line") feed(sg.x, sg.y, z, t.feed);
            else arc(sg.cw, sg.x, sg.y, sg.cx, sg.cy, t.feed);
            p = { x: sg.x, y: sg.y };
          }
          // repasse do trecho da rampa na profundidade final
          p = { ...path.start };
          for (const sg of path.segs) {
            if (sg.kind !== "line") break;
            const d = Math.hypot(sg.x - p.x, sg.y - p.y);
            const nextAcc = Math.hypot(sg.x - p.x, sg.y - p.y);
            void nextAcc;
            if (Math.hypot(rampEnd.x - p.x, rampEnd.y - p.y) <= d + 1e-6 &&
                Math.abs(Math.hypot(rampEnd.x - p.x, rampEnd.y - p.y) + Math.hypot(sg.x - rampEnd.x, sg.y - rampEnd.y) - d) < 1e-6) {
              feed(rampEnd.x, rampEnd.y, z, t.feed);
              break;
            }
            feed(sg.x, sg.y, z, t.feed);
            p = { x: sg.x, y: sg.y };
          }
          continue;
        }
        feed(path.start.x, path.start.y, z, t.plungeFeed);
        for (const sg of path.segs) {
          if (sg.kind === "line") feed(sg.x, sg.y, z, t.feed);
          else arc(sg.cw, sg.x, sg.y, sg.cx, sg.cy, t.feed);
        }
      }
      rapid(pos.x, pos.y, cnc.safeZ);
    }
  }
  const footer = post.footer();
  raw.push(...footer);

  const lines = raw.map((l, idx) => l.replace("[N]", `N${idx + 1}`));
  if (footer.length || post.endMark) lines.push(post.endMark);
  return { text: lines.join(post.lineEnding) + post.lineEnding, lines, moves, toolsUsed };
}
