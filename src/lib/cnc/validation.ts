import { effectiveGrainAxis } from "./material-grain";
/**
 * validationService — validação geométrica e de fabricabilidade antes do nesting.
 * Nunca corrige automaticamente; apenas classifica.
 */
import { rectContains } from "./geometry";
import { pieceContourProblem } from "./nesting-shapes";
import type { Issue, NestingResult, Piece, ProjectSettings, Severity, Tool, ValidationStatus } from "./types";
import { uid } from "./parser";
import { validateNestingClearances } from "./nesting-validation";

export interface ValidationResult {
  issues: Issue[];
  status: ValidationStatus;
  counts: Record<Severity, number>;
}

function opRect(pieceWidth: number, pieceHeight: number, op: Piece["operations"][number]) {
  if (op.diameter !== null && op.x !== null && op.y !== null) {
    const r = op.diameter / 2;
    return { x: op.x - r, y: op.y - r, width: op.diameter, height: op.diameter };
  }
  if (op.x !== null && op.y !== null && op.width !== null && op.height !== null)
    return { x: op.x, y: op.y, width: op.width, height: op.height };
  if (op.type === "OUTER_CUT" || op.type === "CUT")
    return { x: 0, y: 0, width: pieceWidth, height: pieceHeight };
  return null;
}

export function validateProject(
  pieces: Piece[],
  settings: ProjectSettings,
  tools: Tool[],
  nesting: NestingResult | null = null,
): ValidationResult {
  const issues: Issue[] = [];
  const add = (severity: Severity, code: string, message: string, piece?: Piece, operationId?: string) =>
    issues.push({
      id: uid("is"),
      severity,
      code,
      message,
      ...(piece ? { pieceId: piece.id, pieceCode: piece.code } : {}),
      ...(operationId ? { operationId } : {}),
    });

  const sheet = settings.sheet;
  const usableW = sheet.width - 2 * sheet.margin;
  const usableH = sheet.height - 2 * sheet.margin;
  const minToolDiameter = tools.length ? Math.min(...tools.map((t) => t.diameter)) : settings.defaultToolDiameter;

  const seen = new Set<string>();
  for (const p of pieces) {
    if (seen.has(p.code)) add("WARNING", "DUP_CODE", `Código duplicado: ${p.code}.`, p);
    seen.add(p.code);

    if (p.width === null || p.height === null) {
      add("CRITICAL", "DIM_MISSING", `Dimensão não informada (comprimento/largura).`, p);
      continue;
    }
    if (p.width <= 0 || p.height <= 0) {
      add("CRITICAL", "DIM_INVALID", `Dimensão inválida ${p.width} × ${p.height}.`, p);
      continue;
    }
    // Contorno ausente = retângulo implícito; quando informado, validar os vértices reais.
    const contourProblem = pieceContourProblem(p);
    if (contourProblem) add("ERROR", contourProblem.code, contourProblem.message, p);
    if (p.width * p.height <= 0) add("CRITICAL", "AREA_ZERO", "Área da peça igual a zero.", p);

    if (p.thickness === null) add("WARNING", "THICK_MISSING", "Espessura não informada.", p);
    if (p.material.startsWith("NÃO")) add("WARNING", "MAT_MISSING", "Material não informado.", p);
    if (effectiveGrainAxis(p, settings) === null && settings.grainMandatory)
      add("ERROR", "GRAIN_MISSING", "Veio obrigatório e não informado.", p);
    if (p.quantity <= 0) add("ERROR", "QTY_INVALID", `Quantidade inválida (${p.quantity}).`, p);

    const fitsDirect = p.width <= usableW && p.height <= usableH;
    const fitsRotated = p.height <= usableW && p.width <= usableH;
    if (!fitsDirect && !fitsRotated)
      add("CRITICAL", "OVERSIZE", `Peça maior que a área útil da chapa (${usableW} × ${usableH} mm).`, p);
    else if (!fitsDirect && (p.rotationLocked || !settings.allowRotation))
      add("CRITICAL", "OVERSIZE_LOCKED", "Peça só cabe rotacionada, mas a rotação está bloqueada.", p);

    const outer = { x: 0, y: 0, width: p.width, height: p.height };
    for (const op of p.operations) {
      if (op.face === "BOTTOM") continue; // Face B descartada: não exibir erros das usinagens ignoradas.
      const r = opRect(p.width, p.height, op);
      if (!r) {
        add("ERROR", "OP_COORD_MISSING", `Operação ${op.type} sem coordenadas suficientes.`, p, op.id);
        continue;
      }
      if (!Number.isFinite(r.x) || !Number.isFinite(r.y))
        add("ERROR", "OP_COORD_INVALID", `Operação ${op.type} com coordenadas inválidas.`, p, op.id);
      if (!rectContains(outer, r, 1e-6)) {
        const overlapsX = r.x + r.width > 1e-6 && r.x < p.width - 1e-6;
        const overlapsY = r.y + r.height > 1e-6 && r.y < p.height - 1e-6;
        if (overlapsX && overlapsY) {
          // Operação rompendo a borda: permitido (usinagem de saída / rasgo passante).
          add(
            "INFO",
            "OP_EDGE_BREAK",
            `Operação ${op.type} rompe a borda da peça (usinagem de saída permitida).`,
            p,
            op.id,
          );
        } else {
          add(
            "CRITICAL",
            "OP_OUTSIDE",
            `Operação ${op.type} totalmente fora da peça (${p.width} × ${p.height}).`,
            p,
            op.id,
          );
        }
      }

      // Operações cegas não podem atravessar a peça; recortes passantes podem chegar à espessura.
      const blind = ["BLIND_HOLE", "POCKET", "CHANNEL"].includes(op.type);
      const depthRequired = blind || ["RECESS", "INNER_CUT", "HOLE", "THROUGH_HOLE", "DRILLING", "HINGE", "DOWEL", "MINIFIX"].includes(op.type);
      if (depthRequired && (op.depth === null || !Number.isFinite(op.depth) || op.depth <= 0)) {
        add("ERROR", "DEPTH_MISSING", `Operação ${op.type} sem profundidade positiva válida.`, p, op.id);
      } else if (blind && p.thickness !== null && op.depth !== null && op.depth >= p.thickness) {
        add("ERROR", "DEPTH_EXCEEDS", `Profundidade ${op.depth} mm ≥ espessura ${p.thickness} mm em ${op.type}.`, p, op.id);
      } else if (op.type === "THROUGH_HOLE" && p.thickness !== null &&
                 op.depth !== null && op.depth < p.thickness - 0.01) {
        add("ERROR", "THROUGH_HOLE_SHALLOW", `Furo passante declara apenas ${op.depth} mm numa peça de ${p.thickness} mm.`, p, op.id);
      } else if (op.depth !== null && p.thickness !== null && op.depth > p.thickness + 2) {
        add("ERROR", "DEPTH_OVERTRAVEL", `Profundidade ${op.depth} mm excede a espessura ${p.thickness} mm em mais de 2 mm.`, p, op.id);
      }
      if ((op.type === "HOLE" || op.type === "THROUGH_HOLE" || op.type === "DRILLING") && op.diameter === null)
        add("ERROR", "DIA_MISSING", `Furo sem diâmetro informado.`, p, op.id);

      // Validação de ferramenta
      const tool = op.tool ? tools.find((t) => t.name === op.tool) : null;
      const effectiveDia = tool?.diameter ?? null;
      if (op.tool && !tool) add("WARNING", "TOOL_UNKNOWN", `Ferramenta "${op.tool}" não existe na biblioteca.`, p, op.id);
      const slotWidth =
        op.type === "SLOT" || op.type === "CHANNEL"
          ? Math.min(op.width ?? Infinity, op.height ?? Infinity)
          : null;
      if (slotWidth !== null && Number.isFinite(slotWidth)) {
        const dia = effectiveDia ?? minToolDiameter;
        if (slotWidth < dia)
          add(
            "ERROR",
            "TOOL_INCOMPATIBLE",
            `Operação incompatível: ${op.type} de ${slotWidth} mm com ferramenta Ø${dia} mm.`,
            p,
            op.id,
          );
      }
      const innerRadius = typeof op.metadata["innerRadius"] === "number" ? (op.metadata["innerRadius"] as number) : null;
      if (innerRadius !== null) {
        const dia = effectiveDia ?? minToolDiameter;
        if (innerRadius < dia / 2)
          add(
            "ERROR",
            "RADIUS_INCOMPATIBLE",
            `Raio interno ${innerRadius} mm menor que o raio mínimo da ferramenta (${dia / 2} mm).`,
            p,
            op.id,
          );
      }
    }
  }

  issues.push(...validateNestingClearances(nesting, settings.sheet, pieces, settings).issues);

  const counts: Record<Severity, number> = { CRITICAL: 0, ERROR: 0, WARNING: 0, INFO: 0 };
  for (const i of issues) counts[i.severity] += 1;
  const status: ValidationStatus = counts.CRITICAL
    ? "CRITICAL"
    : counts.ERROR
      ? "ERROR"
      : counts.WARNING
        ? "WARNING"
        : "VALID";
  return { issues, status, counts };
}
