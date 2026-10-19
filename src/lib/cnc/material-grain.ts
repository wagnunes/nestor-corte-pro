import type { Piece, ProjectSettings, Rotation } from "./types";

/** Preferências persistidas no projeto. Chave sem acentos e com espessura incluída. */
export type MaterialGrainRule = { enabled: boolean; axis: "COMP" | "PROF" };
export function grainMaterialKey(material: string, thickness: number | null | undefined): string {
  return `${material.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().replace(/\s+/g, " ").toLocaleLowerCase("pt-BR")}|${thickness ?? "?"}`;
}
export function grainRuleFor(piece: Pick<Piece, "material" | "thickness">, settings: ProjectSettings): MaterialGrainRule | undefined {
  return settings.materialGrainRules?.[grainMaterialKey(piece.material, piece.thickness)];
}
/** COMP é o eixo X original do CorteCloud; PROF corresponde ao eixo Y. */
export function effectiveGrainAxis(piece: Piece, settings: ProjectSettings): "COMP" | "PROF" | null {
  const rule = grainRuleFor(piece, settings);
  if (rule) return rule.enabled ? rule.axis : null;
  // Compatibilidade: importações antigas já tratavam ambos os valores como eixo Y.
  if (piece.grainDirection === "horizontal") return "PROF";
  if (piece.grainDirection === "vertical") return "PROF";
  return null;
}
export function permittedGrainRotations(piece: Piece, settings: ProjectSettings): Rotation[] {
  const axis = effectiveGrainAxis(piece, settings);
  if (piece.rotationLocked || !settings.allowRotation) {
    // Não alterar geometria bloqueada: impedir encaixe inseguro se eixo incompatível.
    return axis === "COMP" ? [] : [0];
  }
  if (axis === "COMP") return [90, 270];
  if (axis === "PROF") return [0, 180];
  return [0, 90, 180, 270];
}
