/** OperationMapper: dados da otimização (peças posicionadas + operações) → operações CNC. */
import { buildHoleLayerMap, isLargeHoleCut, layerNameForOperation, OFFCUT_LAYER, throughCutDepth, toSheet } from "../dxf";
import { detectOffcuts } from "../offcuts";
import { decodePoints } from "../geometry";
import { isSourceContourOperation } from "../contour-operations";
import { pieceContourProblem } from "../nesting-shapes";
import type { CNCOperation, NestedSheet, Piece, PlacedPiece, ProjectSettings } from "../types";
import { sheetName } from "../sheet-naming";
import { circlePath, lineMarkPath, offsetClearPaths, polygonOffsetPath, rectClearPaths, rectOutsidePath } from "./geometry-parser";
import { ToolManager, autoToolForLayer, isDrillTool, resolveHole35Tool } from "./tool-manager";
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

  // Centro da fresa = raio real da ferramenta + sobremetal opcional (legado de 3 mm é ignorado).
  const allowance = cnc.innerCutStockAllowance ?? 0;
  if (!Number.isFinite(allowance) || allowance < 0)
    issues.push({ level: "ERROR", message: "Sobremetal de recorte interno inválido (deve ser ≥ 0 mm)." });
  const innerRadius = (toolD: number) => toolD / 2 + allowance;

  let seq = 0;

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
    const layer = src ? layerNameForOperation(src, holeMap) : "01_CORTE";
    // Chapa grossa: a fresa configurada para chapa grossa tem prioridade sobre a
    // ferramenta da camada nos cortes (externo e recorte interno) das peças.
    const thick =
      (kind === "OUTER_CUT" || kind === "INNER_CUT") && cnc.thickCutTool != null &&
      surfaceZ >= (cnc.thickCutMinThickness ?? 25) - 1e-6
        ? cnc.thickCutTool
        : undefined;
    const tool = tm.get(toolOverride ?? thick ?? tm.toolNumberForLayer(layer, kind));
    if (!tm.isValid(tool)) {
      issues.push({ level: "ERROR", message: `${piece.code}: operação ${kind} (${layer}) sem ferramenta configurada válida.`, ...ref });
      return;
    }
    if (kind !== "DRILL" && isDrillTool(tool)) {
      issues.push({ level: "ERROR", message: `${piece.code}: T${tool.number} ${tool.description} é broca e não pode fazer ${kind} (${layer}). Escolha uma fresa.`, ...ref });
      return;
    }
    if (depth === null || !Number.isFinite(depth) || !(depth > 0)) {
      issues.push({ level: "ERROR", message: `${piece.code}: operação ${kind} (${layer}) sem profundidade definida.`, ...ref });
      return;
    }
    const zCut = surfaceZ - depth - (through ? cnc.throughOvercut : 0);
    if (zCut < -2) {
      issues.push({ level: "ERROR", message: `${piece.code}: ${kind} desceria a Z${zCut.toFixed(3)} (abaixo da mesa).`, ...ref });
      return;
    }
    const g = build(tool.diameter);
    if (typeof g === "string") {
      issues.push({ level: "ERROR", message: `${piece.code}: ${g}`, ...ref });
      return;
    }
    if (kind === "DRILL" && isDrillTool(tool) && g.diameter != null && Math.abs(g.diameter - tool.diameter) > 0.05) {
      issues.push({ level: "ERROR", message: `${piece.code}: broca T${tool.number} Ø${tool.diameter} não corresponde ao furo Ø${g.diameter} (${layer}).`, ...ref });
      return;
    }
    ops.push({ id: `op${++seq}`, instanceId: placed.instanceId, kind, layer, tool: tool.number, depth, zCut, ...ref, ...g });
  };

  for (const placed of sheet.items) {
    const piece = byId.get(placed.pieceId);
    if (!piece) {
      issues.push({ level: "ERROR", message: `Peça ${placed.code} não encontrada no projeto.` });
      continue;
    }
    if (piece.thickness === null || !Number.isFinite(piece.thickness) || piece.thickness <= 0) {
      issues.push({ level: "ERROR", message: `${piece.code}: espessura real da peça não informada ou inválida.`, pieceCode: piece.code });
      continue;
    }
    if (Math.abs(piece.thickness - surfaceZ) > 0.01) {
      issues.push({ level: "ERROR", message: `${piece.code}: espessura ${piece.thickness} mm difere da chapa ${surfaceZ} mm.`, pieceCode: piece.code });
      continue;
    }
    const map = (x: number, y: number) => toSheet(placed, piece, x, y);

    for (const op of piece.operations) {
      if (isSourceContourOperation(op)) continue;
      // Face B é descartada da fabricação; não bloqueia o TAP da Face A.
      if (op.face === "BOTTOM") continue;
      let kind = kindOf(op);
      if (!kind) continue;
      const thickness = piece.thickness;
      // Recortes internos parciais são bolsões, jamais percursos de corte passante.
      if (kind === "INNER_CUT" && op.depth !== null && thickness !== null && op.depth < thickness - 0.01)
        kind = "POCKET";
      const poly = decodePoints(op.metadata?.["points"]);

      // Furos Ø>35: cegos esvaziam o pocket somente até seu Z; passantes viram INNER_CUT.
      // A profundidade declarada NUNCA é substituída automaticamente pela espessura.
      if (kind === "DRILL" && isLargeHoleCut(op) && op.diameter !== null && op.x !== null && op.y !== null) {
        const c = map(op.x, op.y);
        const d = op.diameter;
        const depth = op.depth;
        const thickness = piece.thickness;
        if (depth === null || !Number.isFinite(depth) || depth <= 0 ||
            thickness === null || !Number.isFinite(thickness) || thickness <= 0) {
          issues.push({ level: "ERROR", message: `${piece.code}: furo Ø${d} exige profundidade e espessura reais válidas.`, pieceCode: piece.code, operationId: op.id });
          continue;
        }
        const through = depth >= thickness - 0.01;
        if ((op.type === "THROUGH_HOLE" && !through) || (op.type === "BLIND_HOLE" && through)) {
          issues.push({ level: "ERROR", message: `${piece.code}: tipo de furo incompatível com profundidade ${depth} mm e espessura ${thickness} mm.`, pieceCode: piece.code, operationId: op.id });
          continue;
        }
        if (through) {
          push("INNER_CUT", placed, piece, op, depth, (toolD) => {
            const r = d / 2 - innerRadius(toolD);
            if (r <= 0.05) return `furo Ø${d} não comporta fresa Ø${toolD} com sobremetal ${allowance} mm.`;
            return { diameter: null, paths: [circlePath(c.x, c.y, r)], nominalPaths: [circlePath(c.x, c.y, d / 2)] };
          }, depth <= thickness + 0.01);
        } else {
          push("POCKET", placed, piece, op, depth, (toolD) => {
            const radius = d / 2 - allowance;
            const pts = Array.from({ length: 128 }, (_, i) => ({
              x: c.x + radius * Math.cos((i / 128) * 2 * Math.PI),
              y: c.y + radius * Math.sin((i / 128) * 2 * Math.PI),
            }));
            const paths = radius > toolD / 2 ? offsetClearPaths(pts, toolD, cnc.pocketClimb ?? true) : null;
            return paths
              ? { diameter: null, paths, nominalPaths: [circlePath(c.x, c.y, d / 2)] }
              : `furo cego Ø${d} não comporta pocket com fresa Ø${toolD}.`;
          });
        }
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
              operationId: op.id,
            });
            continue;
          }
          if (drill) {
            push("DRILL", placed, piece, op, op.depth, () => ({ diameter: d, point: c, paths: [] }), false, t35.number);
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
          push("DRILL", placed, piece, op, op.depth, () => ({ diameter: d, point: c, paths: [] }), false, exact.number);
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
        if (kind === "POCKET" && ((cnc.pocketStrategy ?? "OFFSET") === "OFFSET" || op.type === "RECESS" || op.type === "INNER_CUT")) {
          push(kind, placed, piece, op, op.depth, (toolD) => {
            const paths = offsetClearPaths(pts, toolD, cnc.pocketClimb ?? true);
            return paths ? { diameter: null, paths } : `pocket mais estreito que a ferramenta Ø${toolD}.`;
          });
          continue;
        }
        push(kind, placed, piece, op, op.depth, (toolD) => {
          const off = kind === "INNER_CUT" ? innerRadius(toolD) : toolD / 2;
          const path = polygonOffsetPath(pts, off, outward);
          return path ? { diameter: null, paths: [path], ...(kind === "INNER_CUT" ? { nominalPaths: [polygonPath(pts)] } : {}) } : "polígono inválido.";
        }, (kind === "OUTER_CUT" || kind === "INNER_CUT") && op.depth !== null && piece.thickness !== null && op.depth <= piece.thickness + 0.01 && op.depth >= piece.thickness - 0.01);
        continue;
      }


      if (op.x === null || op.y === null || op.width === null || op.height === null) {
        issues.push({ level: "ERROR", message: `${piece.code}: operação ${op.type} sem geometria completa (X/Y/largura/altura).`, pieceCode: piece.code, operationId: op.id });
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
        push("INNER_CUT", placed, piece, op, op.depth, (toolD) => {
          const path = polygonOffsetPath(pts, innerRadius(toolD), false);
          return path ? { diameter: null, paths: [path], nominalPaths: [polygonPath(pts)] } : "recorte inválido.";
        }, op.depth !== null && piece.thickness !== null && Math.abs(op.depth - piece.thickness) <= 0.01);
        continue;
      }

      if (kind === "OUTER_CUT") {
        push("OUTER_CUT", placed, piece, op, op.depth, (toolD) => ({ diameter: null, paths: [rectOutsidePath(x0, y0, x1, y1, toolD / 2)] }), op.depth !== null && piece.thickness !== null && Math.abs(op.depth - piece.thickness) <= 0.01);
        continue;
      }
      push(kind, placed, piece, op, op.depth, (toolD) => {
        const offset = kind === "POCKET" && (cnc.pocketStrategy ?? "OFFSET") === "OFFSET";
        const paths = offset
          ? offsetClearPaths([{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }], toolD, cnc.pocketClimb ?? true)
          : rectClearPaths(x0, y0, x1, y1, toolD);
        return paths ? { diameter: null, paths } : `${op.type} de ${(x1 - x0).toFixed(1)}×${(y1 - y0).toFixed(1)} mm mais estreito que a ferramenta Ø${toolD}.`;
      });
    }

    // Corte total da peça (01_CORTE)
    const cutDepth = throughCutDepth(piece, settings);
    const contour = piece.contour;
    const contourProblem = pieceContourProblem(piece);
    if (contourProblem) {
      issues.push({ level: "ERROR", message: `${piece.code}: ${contourProblem.message}`, pieceCode: piece.code });
      continue;
    }
    push("OUTER_CUT", placed, piece, null, cutDepth, (toolD) => {
      if (contour != null) {
        const path = polygonOffsetPath(contour.map((p) => map(p.x, p.y)), toolD / 2, true);
        return path ? { diameter: null, paths: [path] } : "contorno inválido.";
      }
      return {
        diameter: null,
        paths: [rectOutsidePath(placed.x, placed.y, placed.x + placed.width, placed.y + placed.height, toolD / 2)],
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

  // Sobras detectadas: contorno retangular na camada 13_SOBRA, corte passante pelo lado de fora.
  const offcuts = settings.sheet ? detectOffcuts([sheet], settings.sheet) : [];
  offcuts.forEach((d, i) => {
    const code = `SOBRA ${String(i + 1).padStart(2, "0")}`;
    const thickOffcut =
      cnc.thickCutTool != null && surfaceZ >= (cnc.thickCutMinThickness ?? 25) - 1e-6 ? cnc.thickCutTool : undefined;
    const tool = tm.get(cnc.toolByLayer[OFFCUT_LAYER] ?? thickOffcut ?? autoToolForLayer(OFFCUT_LAYER, cnc)?.number ?? tm.toolNumberForLayer("01_CORTE", "OUTER_CUT"));
    if (!tm.isValid(tool)) {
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
