/** OperationMapper: dados da otimização (peças posicionadas + operações) → operações CNC. */
import { buildHoleLayerMap, isLargeHoleCut, layerNameForOperation, OFFCUT_LAYER, throughCutDepth, toSheet } from "../dxf";
import { fitF4gInnerArcs } from "./f4g-arc-fit";
import { detectOffcuts } from "../offcuts";
import { filterGeneratedOffcuts } from "../offcut-generation";
import { decodePoints } from "../geometry";
import { isRhexVBitBevel, RAIZEN_VBIT, rhexVBitBevelError, VBIT_EDGE_CLEARANCE } from "../rhex-vbit-bevel";
import { rhexOperationEdge, RHEX_EDGE_LABELS } from "../rhex-machining-face";
import type { CNCOperation, NestedSheet, Piece, PlacedPiece, ProjectSettings } from "../types";
import { sheetName } from "../sheet-naming";
import { sheetCommonLines } from "../common-line";
import { circlePath, lineMarkPath, offsetClearPaths, polygonOffsetPath, rectClearPaths, rectOutsidePath } from "./geometry-parser";
import { ToolManager, autoToolForLayer, resolveHole35Tool } from "./tool-manager";
import type { CncIssue, CncOpKind, CncOperation, CncSettings, Pt } from "./types";

export interface MapResult {
  ops: CncOperation[];
  issues: CncIssue[];
  surfaceZ: number | null;
}

function kindOf(op: CNCOperation): CncOpKind | null {
  switch (op.type) {
    case "HOLE":
    case "THROUGH_HOLE":
    case "BLIND_HOLE":
    case "DRILLING":
    case "HINGE":
    case "MINIFIX":
    case "DOWEL":
      return "DRILL";
    case "SLOT":
      return "SLOT";
    case "CHANNEL":
      return "CHANNEL";
    case "POCKET":
      return "POCKET";
    case "RECESS":
      // Recortes (camada 05_RECORTES) comportam-se como recorte interno:
      // contorno com compensação para dentro, corte passante, antes do corte externo.
      return "INNER_CUT";
    case "INNER_CUT":
      return "INNER_CUT";
    case "CUT":
    case "OUTER_CUT":
      return "OUTER_CUT";
    case "MARK":
    case "REFERENCE":
      return "MARK";
    default:
      return op.diameter !== null ? "DRILL" : "POCKET";
  }
}

export function mapSheetOperations(
  sheet: NestedSheet,
  pieces: Piece[],
  settings: ProjectSettings,
  cnc: CncSettings,
): MapResult {
  const tm = new ToolManager(cnc);
  const byId = new Map(pieces.map((p) => [p.id, p]));
  // Mapa de camadas de furo da chapa: mesmos nomes do DXF (02_FUROS_D15_P13, ...).
  const holeMap = buildHoleLayerMap(sheet.items.map((i) => byId.get(i.pieceId)).filter((p): p is Piece => !!p));
  const ops: CncOperation[] = [];
  const issues: CncIssue[] = [];
  const first = sheet.items.map((i) => byId.get(i.pieceId)).find(Boolean);
  const surfaceZ = sheet.thickness ?? first?.thickness ?? null;
  if (surfaceZ === null || !(surfaceZ > 0)) {
    issues.push({ level: "ERROR", message: `${sheetName(sheet)}: espessura da chapa NÃO INFORMADA — impossível calcular Z.` });
    return { ops, issues, surfaceZ: null };
  }
  if (!(sheet.width > 0 && sheet.height > 0)) issues.push({ level: "ERROR", message: "Dimensões da chapa inválidas." });
  if (!(cnc.safeZ > surfaceZ)) issues.push({ level: "ERROR", message: `Altura de segurança Z${cnc.safeZ} não está acima da chapa (${surfaceZ} mm).` });

  // Compensação para dentro no recorte interno (padrão 3 mm), independente do raio da fresa.
  const innerOffset = Number.isFinite(cnc.innerCutOffset) && cnc.innerCutOffset > 0 ? cnc.innerCutOffset : 3;

  let seq = 0;
  // Linha única: lados compartilhados por instância (R/T/L/B).
  const commonLines = sheetCommonLines(sheet, byId, cnc);
  const sharedSides = new Map<string, Set<Side>>();
  const addSide = (id: string, side: Side) => { const set = sharedSides.get(id) ?? new Set<Side>(); set.add(side); sharedSides.set(id, set); };
  for (const c of commonLines) { addSide(c.a, c.axis === "X" ? "R" : "T"); addSide(c.b, c.axis === "X" ? "L" : "B"); }

  const push = (
    kind: CncOpKind,
    placed: PlacedPiece,
    piece: Piece,
    src: CNCOperation | null,
    depth: number | null,
    build: (toolD: number) => Omit<CncOperation, "id" | "kind" | "layer" | "pieceCode" | "operationId" | "tool" | "depth" | "zCut"> | string,
    through = false,
    toolOverride?: number,
  ) => {
    const ref = { pieceCode: piece.code, operationId: src?.id ?? null };
    const issueRef = { ...ref, pieceId: piece.id };
    const layer = src ? layerNameForOperation(src, holeMap) : "01_CORTE";
    // Chapa grossa: a fresa configurada para chapa grossa tem prioridade sobre a
    // ferramenta da camada nos cortes (externo e recorte interno) das peças.
    const thick =
      (kind === "OUTER_CUT" || kind === "INNER_CUT") && cnc.thickCutTool != null &&
      surfaceZ >= (cnc.thickCutMinThickness ?? 25) - 1e-6
        ? cnc.thickCutTool
        : undefined;
    const tool = tm.get(toolOverride ?? thick ?? tm.toolNumberForLayer(layer, kind));
    if (!tm.isValid(tool) || (tool.vBitAngle !== undefined && kind !== "MARK")) {
      issues.push({ level: "ERROR", message: `${piece.code}: operação ${kind} (${layer}) sem ferramenta configurada válida.`, ...issueRef });
      return;
    }
    if (depth === null || !(depth > 0)) {
      issues.push({ level: "ERROR", message: `${piece.code}: operação ${kind} (${layer}) sem profundidade definida.`, ...issueRef });
      return;
    }
    const zCut = surfaceZ - depth - (through ? cnc.throughOvercut : 0);
    if (!Number.isFinite(zCut) || zCut < -2) {
      const diameter = src?.diameter !== null && src?.diameter !== undefined ? ` Ø${src.diameter} mm` : "";
      const requested = src?.depth ?? "não informada";
      issues.push({ level: "ERROR", message:
        `${piece.code}: ${kind}${diameter} desceria a Z${Number.isFinite(zCut) ? zCut.toFixed(3) : "inválido"} (abaixo da mesa). Profundidade pedida: ${requested} mm; espessura da chapa: ${surfaceZ} mm; profundidade programada: ${depth} mm; margem de passagem: ${through ? cnc.throughOvercut : 0} mm.`, ...issueRef });
      return;
    }
    const g = build(tool.diameter);
    if (typeof g === "string") {
      issues.push({ level: "ERROR", message: `${piece.code}: ${g}`, ...issueRef });
      return;
    }
    ops.push({ id: `op${++seq}`, instanceId: placed.instanceId, kind, layer, tool: tool.number, depth, zCut, ...ref, ...g });
  };

  for (const placed of sheet.items) {
    const piece = byId.get(placed.pieceId);
    if (!piece) {
      issues.push({ level: "ERROR", message: `Peça ${placed.code} não encontrada no projeto.`, pieceId: placed.pieceId, pieceCode: placed.code });
      continue;
    }
    const map = (x: number, y: number) => toSheet(placed, piece, x, y);

    // Não usar a profundidade de um furo de borda para programar furação
    // vertical. Para TOP comprovado, truncar a profundidade solicitada à
    // espessura da chapa e acrescentar SOMENTE a margem de passagem configurada.
    // BORE e POCKET não passam por esta regra.
    const pushVerticalDrill = (src: CNCOperation, center: Pt, diameter: number, toolNumber: number) => {
      const requested = src.depth;
      const overDepth = requested !== null && Number.isFinite(requested) && requested > surfaceZ + 0.01;
      const through = src.face === "TOP" && overDepth;
      const before = ops.length;
      push("DRILL", placed, piece, src, through ? surfaceZ : requested,
        () => ({ diameter, point: center, paths: [] }), through, toolNumber);
      if (through && ops.length > before) {
        issues.push({ level: "WARNING", message:
          `${piece.code}: furo Ø${diameter} mm pedia ${requested} mm numa chapa de ${surfaceZ} mm; cortado como passante, com margem de passagem ${cnc.throughOvercut} mm (Z${(-cnc.throughOvercut).toFixed(3)}). Confira a mesa de sacrifício e a fixação antes da CNC.`,
          pieceCode: piece.code, operationId: src.id });
      }
    };

    for (const op of piece.operations) {
      if (isRhexVBitBevel(op)) {
        if (rhexVBitBevelError(piece, op, cnc)) continue; // O gate informa a pendência com a peça.
        const error = (message: string) => issues.push({
          level: "ERROR", message, pieceId: piece.id, pieceCode: piece.code, operationId: op.id,
        });
        if (Math.abs(surfaceZ - piece.thickness!) > 0.001) {
          error("O chanfro exige que a espessura da peça corresponda à espessura da chapa.");
          continue;
        }
        if (piece.operations.some((other) => other !== op && other.type !== "OUTER_CUT")) {
          error("Revise a peça: o chanfro deste perfil requer uma peça sem outras usinagens além do corte externo.");
          continue;
        }
        const a = map(0, 0);
        const b = map(piece.width!, 0);
        const left = Math.min(a.x, b.x) - VBIT_EDGE_CLEARANCE;
        const right = Math.max(a.x, b.x) + VBIT_EDGE_CLEARANCE;
        const bottom = Math.min(a.y, b.y) - VBIT_EDGE_CLEARANCE;
        const top = Math.max(a.y, b.y) + VBIT_EDGE_CLEARANCE;
        const neighbor = sheet.items.find((item) => item.instanceId !== placed.instanceId &&
          item.x < right && item.x + item.width > left && item.y < top && item.y + item.height > bottom);
        if (neighbor || left < -1e-6 || bottom < -1e-6 || right > sheet.width + 1e-6 || top > sheet.height + 1e-6) {
          error(neighbor
            ? `A área percorrida pela T9 invade a peça ${neighbor.code}. Recalcule o Nesting ou afaste as peças.`
            : "A área percorrida pela T9 ultrapassa a borda da chapa. Recalcule o Nesting ou afaste a peça.");
          continue;
        }
        const tool = tm.get(RAIZEN_VBIT.number)!;
        const depth = op.depth!;
        const passes = Math.ceil(depth / tool.passDepth);
        const levels = Array.from({ length: passes }, (_, i) => surfaceZ - depth * (i + 1) / passes);
        ops.push({
          id: `op${++seq}`, instanceId: placed.instanceId, kind: "BEVEL", layer: "CHANFRO_45_VBIT",
          pieceCode: piece.code, operationId: op.id, tool: tool.number, diameter: tool.diameter,
          depth, zCut: surfaceZ - depth, levels, paths: [lineMarkPath(a, b)],
        });
        continue;
      }
      if (op.type === "OUTER_CUT" && op.metadata?.["contour"] === true) continue;
      const lateralFace = rhexOperationEdge(op);
      if (lateralFace) {
        const side = RHEX_EDGE_LABELS[lateralFace];
        const origin = op.diameter !== null
          ? `furo na lateral ${side} não entra no TAP (precisa de furação horizontal); Ø${op.diameter} mm`
          : `usinagem ${op.type} na lateral ${side} não entra no TAP (precisa de usinagem lateral)`;
        issues.push({ level: "WARNING", message:
          `${piece.code}: ${origin}, profundidade pedida ${op.depth ?? "não informada"} mm, espessura da chapa ${surfaceZ} mm.`,
          pieceCode: piece.code, operationId: op.id });
        continue;
      }
      if (op.face === "BOTTOM") {
        issues.push({ level: "WARNING", message: `${piece.code}: operação ${op.type} na face inferior não entra no TAP (exige virar a chapa).`, pieceCode: piece.code, operationId: op.id });
        continue;
      }
      let kind = kindOf(op);
      if (!kind) continue;
      const poly = decodePoints(op.metadata?.["points"]);
      const throughContour = kind === "OUTER_CUT" || (kind === "INNER_CUT" &&
        (op.metadata?.["source"] !== "dxf-contour" || (op.depth !== null && op.depth >= surfaceZ - 1e-6)));

      // Furo maior que Ø35 = recorte circular passante, antes do corte externo.
      if (kind === "DRILL" && isLargeHoleCut(op) && op.diameter !== null && op.x !== null && op.y !== null) {
        const c = map(op.x, op.y);
        const d = op.diameter;
        const full = throughCutDepth(piece, settings);
        if (op.depth !== null && full !== null && op.depth < full - 0.01)
          issues.push({ level: "WARNING", message: `${piece.code}: furo Ø${d} com profundidade ${op.depth} mm será cortado como recorte passante (furos acima de Ø35).`, pieceCode: piece.code, operationId: op.id });
        push("INNER_CUT", placed, piece, op, full, () => {
          const r = d / 2 - innerOffset;
          if (r < 0.05) return `furo Ø${d} pequeno demais para a folga do recorte.`;
          return { diameter: null, paths: [circlePath(c.x, c.y, r)], nominalPaths: [circlePath(c.x, c.y, d / 2)] };
        }, true);
        continue;
      }
      if (kind === "DRILL" && op.diameter !== null && op.x !== null && op.y !== null) {
        const c = map(op.x, op.y);
        const layer = layerNameForOperation(op, holeMap);
        const d = op.diameter;
        // Regra: furo Ø35 é interpolado (BORE) ou furado com a broca Ø35, conforme
        // cnc.hole35Mode; os demais diâmetros usam a broca de mesmo diâmetro do banco.
        if (Math.abs(d - 35) <= 0.05) {
          const drill = cnc.hole35Mode === "DRILL";
          const t35 = resolveHole35Tool(cnc, layer);
          if (!t35) {
            issues.push({
              level: "ERROR",
              message: drill
                ? `${piece.code}: furo Ø35 (${layer}) no modo "broca" sem broca Ø35 cadastrada. Cadastre/importe uma broca Ø35 ou troque para "interpolado com fresa" em Configurações CNC.`
                : `${piece.code}: furo Ø35 (${layer}) no modo "interpolado" sem fresa menor que Ø35 cadastrada. Escolha a ferramenta do Ø35 em Configurações CNC.`,
              pieceCode: piece.code,
              pieceId: piece.id,
              operationId: op.id,
            });
            continue;
          }
          if (drill) {
            pushVerticalDrill(op, c, d, t35.number);
          } else {
            push("BORE", placed, piece, op, op.depth, (toolD) => {
              const r = d / 2 - toolD / 2;
              if (r < 0.05) return `furo Ø${d} menor ou igual à ferramenta Ø${toolD} de interpolação.`;
              return { diameter: d, point: c, paths: [circlePath(c.x, c.y, r)] };
            }, false, t35.number);
          }
          continue;
        }
        const manual = tm.get(cnc.toolByLayer[layer] ?? null);
        const exact = manual && Math.abs(manual.diameter - d) <= 0.05 ? manual : (autoToolForLayer(layer, cnc) ?? undefined);
        if (exact) {
          pushVerticalDrill(op, c, d, exact.number);
        } else {
          // Interpolação: prefere a ferramenta da camada se for menor que o furo; senão, a fresa padrão de BORE.
          const layerTool = tm.get(tm.toolNumberForLayer(layer, "BORE"));
          const boreNum = layerTool && layerTool.diameter < d - 0.05 ? layerTool.number : (cnc.toolFor.BORE ?? undefined);
          push("BORE", placed, piece, op, op.depth, (toolD) => {
            const r = d / 2 - toolD / 2;
            if (r < 0.05) return `furo Ø${d} menor ou igual à ferramenta Ø${toolD} de interpolação.`;
            return { diameter: d, point: c, paths: [circlePath(c.x, c.y, r)] };
          }, false, boreNum);
        }
        continue;
      }

      if (poly.length >= 3) {
        const pts = poly.map((p) => map(p.x, p.y));
        const outward = kind === "OUTER_CUT";
        if (kind === "POCKET" && (cnc.pocketStrategy ?? "OFFSET") === "OFFSET") {
          push(kind, placed, piece, op, op.depth, (toolD) => {
            const paths = offsetClearPaths(pts, toolD, cnc.pocketClimb ?? true);
            return paths ? { diameter: null, paths } : `pocket mais estreito que a ferramenta Ø${toolD}.`;
          });
          continue;
        }
        push(kind, placed, piece, op, op.depth, (toolD) => {
          const off = kind === "INNER_CUT" ? innerOffset : toolD / 2;
          const path = polygonOffsetPath(pts, off, outward);
          return path ? { diameter: null, paths: [kind === "INNER_CUT" && op.metadata?.["source"] === "f4g" ? fitF4gInnerArcs(path) : path], ...(kind === "INNER_CUT" ? { nominalPaths: [polygonPath(pts)] } : {}) } : "polígono inválido.";
        }, throughContour);
        continue;
      }


      if (op.x === null || op.y === null || op.width === null || op.height === null) {
        issues.push({ level: "ERROR", message: `${piece.code}: operação ${op.type} sem geometria completa (X/Y/largura/altura).`, pieceId: piece.id, pieceCode: piece.code, operationId: op.id });
        continue;
      }
      const a = map(op.x, op.y);
      const b = map(op.x + op.width, op.y + op.height);
      const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x);
      const y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);

      if (kind === "MARK") {
        push("MARK", placed, piece, op, op.depth, () => ({ diameter: null, paths: [lineMarkPath(a, b)] }));
        continue;
      }
      if (kind === "INNER_CUT") {
        const pts: Pt[] = [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
        push("INNER_CUT", placed, piece, op, op.depth, () => {
          const path = polygonOffsetPath(pts, innerOffset, false);
          return path ? { diameter: null, paths: [path], nominalPaths: [polygonPath(pts)] } : "recorte inválido.";
        }, throughContour);
        continue;
      }

      if (kind === "OUTER_CUT") {
        push("OUTER_CUT", placed, piece, op, op.depth, (toolD) => ({ diameter: null, paths: [rectOutsidePath(x0, y0, x1, y1, toolD / 2)] }), true);
        continue;
      }
      push(kind, placed, piece, op, op.depth, (toolD) => {
        const offset = kind === "POCKET" && (cnc.pocketStrategy ?? "OFFSET") === "OFFSET";
        const paths = offset
          ? offsetClearPaths([{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }], toolD, cnc.pocketClimb ?? true)
          : rectClearPaths(x0, y0, x1, y1, toolD, kind === "CHANNEL");
        return paths ? { diameter: null, paths } : `${op.type} de ${(x1 - x0).toFixed(1)}×${(y1 - y0).toFixed(1)} mm mais estreito que a ferramenta Ø${toolD}.`;
      });
    }

    // Corte total da peça (01_CORTE)
    const cutDepth = throughCutDepth(piece, settings);
    const contour = piece.contour;
    push("OUTER_CUT", placed, piece, null, cutDepth, (toolD) => {
      if (contour && contour.length >= 3) {
        const path = polygonOffsetPath(contour.map((p) => map(p.x, p.y)), toolD / 2, true);
        return path ? { diameter: null, paths: [path] } : "contorno inválido.";
      }
      const skip = sharedSides.get(placed.instanceId);
      return {
        diameter: null,
        paths: skip?.size
          ? rectOpenPaths(placed.x, placed.y, placed.x + placed.width, placed.y + placed.height, toolD / 2, skip)
          : [rectOutsidePath(placed.x, placed.y, placed.x + placed.width, placed.y + placed.height, toolD / 2)],
      };
    }, true);
    const last = ops[ops.length - 1];
    const areaM2 = (placed.width * placed.height) / 1e6;
    if (last && last.kind === "OUTER_CUT" && last.pieceCode === piece.code && areaM2 < (cnc.smallPieceArea ?? 0.1)) {
      last.small = true;
      const skin = cnc.onionSkin ?? 1;
      if ((cnc.smallPieceTwoPass ?? true) && skin > last.zCut + 1e-6 && skin < surfaceZ - 1e-6) last.levels = [skin, last.zCut];
    }
  }

  // Divisórias compartilhadas: uma passada no centro do espaço (= diâmetro da fresa), cobrindo os cantos.
  for (const c of commonLines) {
    const placed = sheet.items.find((i) => i.instanceId === c.a);
    const piece = placed ? byId.get(placed.pieceId) : undefined;
    if (!placed || !piece) continue;
    const before = ops.length;
    push("OUTER_CUT", placed, piece, null, throughCutDepth(piece, settings), (toolD) => {
      const r = toolD / 2;
      const a = c.axis === "X" ? { x: c.at, y: c.from - r } : { x: c.from - r, y: c.at };
      const b = c.axis === "X" ? { x: c.at, y: c.to + r } : { x: c.to + r, y: c.at };
      return { diameter: null, paths: [{ start: a, segs: [{ kind: "line" as const, x: b.x, y: b.y }], closed: false }] };
    }, true);
    const op = ops[before];
    if (op) { op.commonLine = true; op.instanceId = `linha-${c.a}-${c.b}`; op.pieceCode = `${piece.code} | ${sheet.items.find((i) => i.instanceId === c.b)?.code ?? ""}`; }
  }

  // Sobras detectadas: contorno retangular na camada 13_SOBRA, corte passante pelo lado de fora.
  // A opção "Recortar sobras na CNC" governa os percursos 13_SOBRA.
  // Filtragem exclusiva das sobras; jamais remover peças ou operações normais.
  const offcuts = settings.sheet
    ? filterGeneratedOffcuts(detectOffcuts([sheet], settings.sheet, { pieces: byId, settings: { ...settings, cnc } }), settings, [sheet])
    : [];
  offcuts.forEach((d, i) => {
    const code = `SOBRA ${String(i + 1).padStart(2, "0")}`;
    const thickOffcut =
      cnc.thickCutTool != null && surfaceZ >= (cnc.thickCutMinThickness ?? 25) - 1e-6 ? cnc.thickCutTool : undefined;
    const tool = tm.get(cnc.toolByLayer[OFFCUT_LAYER] ?? thickOffcut ?? autoToolForLayer(OFFCUT_LAYER, cnc)?.number ?? tm.toolNumberForLayer("01_CORTE", "OUTER_CUT"));
    if (!tm.isValid(tool) || tool.vBitAngle !== undefined) {
      issues.push({ level: "ERROR", message: `${code}: camada ${OFFCUT_LAYER} sem ferramenta válida.`, pieceCode: code });
      return;
    }
    ops.push({
      id: `op${++seq}`,
      instanceId: `sobra-${d.key}`,
      kind: "OUTER_CUT",
      layer: OFFCUT_LAYER,
      pieceCode: code,
      operationId: null,
      tool: tool.number,
      depth: surfaceZ,
      zCut: -cnc.throughOvercut,
      diameter: null,
      paths: [rectOutsidePath(d.x, d.y, d.x + d.width, d.y + d.height, tool.diameter / 2)],
    });
  });
  return { ops, issues, surfaceZ };
}

function polygonPath(points: Pt[]) {
  return {
    start: points[0]!,
    segs: [...points.slice(1), points[0]!].map((p) => ({ kind: "line" as const, x: p.x, y: p.y })),
    closed: true,
  };
}

type Side = "R" | "T" | "L" | "B";

/** Contorno retangular compensado sem os lados compartilhados (já cortados pela linha única). */
export function rectOpenPaths(x0: number, y0: number, x1: number, y1: number, r: number, skip: Set<Side>) {
  const c = [
    { x: x1 + r, y: y0 - r }, // BR
    { x: x1 + r, y: y1 + r }, // TR
    { x: x0 - r, y: y1 + r }, // TL
    { x: x0 - r, y: y0 - r }, // BL
  ];
  const sides: Side[] = ["R", "T", "L", "B"]; // lado i vai de c[i] a c[i+1] (CCW)
  const firstSkip = sides.findIndex((sd) => skip.has(sd));
  const out: { start: Pt; segs: { kind: "line"; x: number; y: number }[]; closed: boolean }[] = [];
  let cur: { start: Pt; segs: { kind: "line"; x: number; y: number }[]; closed: boolean } | null = null;
  for (let k = 1; k <= 4; k++) {
    const i = (firstSkip + k) % 4;
    if (skip.has(sides[i]!)) { if (cur) out.push(cur); cur = null; continue; }
    const a = c[i]!, b = c[(i + 1) % 4]!;
    if (!cur) cur = { start: { ...a }, segs: [], closed: false };
    cur.segs.push({ kind: "line", x: b.x, y: b.y });
  }
  if (cur) out.push(cur);
  return out;
}
