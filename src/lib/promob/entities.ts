import type { Promob3DPart } from "../cnc/promob-3d";
import type { AssemblyBounds, AssemblyRun } from "../cnc/technical-assembly";
import type { PreviewVector } from "../cnc/promob-preview-features";
import type { TechnicalPromobSource } from "../cnc/promob-print";
export type ExecutiveEntity = { id: string; sourceId: string; wallId: string | null; groupId: string | null; moduleId?: string | undefined;
  kind: "module" | "group" | "trim" | "panel" | "context"; name: string; vertices: PreviewVector[]; };
export type ExecutiveRun = AssemblyRun & { executiveEntities?: ExecutiveEntity[] };
export type ExecutiveSource = TechnicalPromobSource & { executiveEntities?: ExecutiveEntity[] };
const child = (node: Element | undefined, name: string) => Array.from(node?.children ?? []).find((item) => item.localName === name);
const value = (node: Element | undefined, key: string): number | null => {
  const text = node?.getAttribute(key);
  if (!text?.trim()) return null;
  const n = Number(text.replace(",", ".")); return Number.isFinite(n) ? n : null;
};
const box = (lo: PreviewVector, hi: PreviewVector): PreviewVector[] => [lo[0], hi[0]].flatMap((x) =>
  [lo[1], hi[1]].flatMap((y) => [lo[2], hi[2]].map((z): PreviewVector => [x, y, z])));
function worldBox(point: PreviewVector, lo: PreviewVector, hi: PreviewVector, angle: number): PreviewVector[] {
  const c = Math.cos(angle), s = Math.sin(angle);
  return box(lo, hi).map(([x, y, z]) => [point[0] + x * c - y * s, point[1] + x * s + y * c, point[2] + z]);
}
/** Documentary nominal envelopes, separate from imported manufacturing panels/contours. */
export function readExecutiveEntities(xml: string, walls: readonly Promob3DPart[] = []): ExecutiveEntity[] {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error("Declarações externas não são suportadas.");
  const doc = new DOMParser().parseFromString(xml.replace(/^\uFEFF/, ""), "application/xml");
  if (doc.getElementsByTagName("parsererror").length || doc.documentElement.localName !== "AMBIENT3D") throw new Error("XML Promob inválido.");
  const result: ExecutiveEntity[] = [];
  let serial = 0;
  function visit(node: Element, groupId: string | null, wallId: string | null, parent: ExecutiveEntity | undefined, hidden: boolean, level: number, moduleId?: string): void {
    if (level > 100) throw new Error("Hierarquia do projeto muito profunda.");
    hidden ||= node.getAttribute("VISIBLE") === "N";
    const sourceId = node.getAttribute("ID") ?? "", type = node.getAttribute("TYPE");
    const id = child(node, "ASSOCIATIONREGISTRY")?.getAttribute("UNIQUEID") || `entity-${++serial}`;
    if (/^PAREDE/i.test(sourceId)) {
      wallId = id;
      const prism = walls.find((wall) => wall.id === id)?.prism;
      if (prism) parent = { id, sourceId, wallId: id, groupId: null, kind: "context", name: "Parede",
        vertices: prism.outline.flatMap(([x, y]): PreviewVector[] => [[x, y, prism.z0], [x, y, prism.z1]]) };
    }
    const kind = /^pla_/i.test(sourceId) ? "module" : type === "GROUPENTITY" ? "group" : /^tmp_/i.test(sourceId) ? "trim" : /^(lat_|bas_|pra_int|cnj_tra|con_fnd|fre_tot|pnl_sim.*fec)/i.test(sourceId) ? "panel" :
      node.parentElement?.parentElement?.getAttribute("TYPE") === "WALL" && !/^(PISOTETO|PAREDE|PISO|TETO)$/i.test(sourceId) ? "context" : null;
    const insertion = child(node, "POSICAOINSERCAO"), base = child(insertion, "PONTOBASE"), dim = child(node, "INSERTDIMENSION");
    const coordinates = [value(base, "X"), value(base, "Y"), value(base, "Z")];
    const sizes = [value(dim, "WIDTH"), value(dim, "DEPTH"), value(dim, "HEIGHT")];
    const rotationNode = child(insertion, "ROTATION");
    const rotation = rotationNode ? value(rotationNode, "Z") ?? value(rotationNode, "ANGLE") ?? Number(rotationNode.textContent) : 0;
    let entity: ExecutiveEntity | undefined;
    if (!hidden && kind && coordinates.every((n) => n !== null) && sizes.every((n) => n !== null && n > 0) && Number.isFinite(rotation)) {
      const point = coordinates as PreviewVector, [width, depth, height] = sizes as [number, number, number];
      let vertices = worldBox(point, [0, -depth, 0], [width, 0, height], rotation * Math.PI / 180);
      if (kind === "context") {
        const limits = child(node, "LIMITS"), min = child(limits, "MIN"), max = child(limits, "MAX");
        const lo = [value(min, "X"), value(min, "Y"), value(min, "Z")], hi = [value(max, "X"), value(max, "Y"), value(max, "Z")];
        if (!lo.every((n) => n !== null) || !hi.every((n) => n !== null)) vertices = [];
        else vertices = worldBox(point, lo as PreviewVector, hi as PreviewVector, rotation * Math.PI / 180);
      }
      if (kind === "trim" || kind === "panel") {
        vertices = [];
        const normal = child(insertion, "NORMAL"), n = [value(normal, "A") ?? 0, value(normal, "B") ?? 0, value(normal, "C") ?? 0];
        const axis = n.findIndex((v) => Math.abs(v) === 1);
        if (axis >= 0 && n.filter((v) => v !== 0).length === 1 ) {
          const others = [0, 2, 1].filter((a) => a !== axis);
          const candidates: PreviewVector[][] = [];
          for (const swap of [false, true]) for (const aSign of [others[0] === 1 ? -1 : 1, others[0] === 1 ? 1 : -1])
            for (const bSign of [others[1] === 1 ? -1 : 1, others[1] === 1 ? 1 : -1]) {
              const delta: PreviewVector = [0, 0, 0]; delta[axis] = height * n[axis]!;
              delta[others[0]!] = (swap ? depth : width) * aSign; delta[others[1]!] = (swap ? width : depth) * bSign;
              candidates.push(box(point, point.map((v, i) => v + delta[i]!) as PreviewVector));
            }
          vertices = candidates.find((candidate) => !parent || candidate.every((p) => p.every((v, i) =>
            v >= Math.min(...parent.vertices.map((p) => p[i]!)) - 1 && v <= Math.max(...parent.vertices.map((p) => p[i]!)) + 1))) ?? [];
        }
      }
      const description = Array.from(child(node, "ATTRIBUTES")?.children ?? []).find((a) => a.getAttribute("ID") === "DESCRIPTION")?.getAttribute("VALUE") ?? sourceId;
      if (vertices.length && !(width === 1 && depth === 1 && height === 1)) {
        entity = { id, sourceId, wallId, groupId, moduleId: kind === "module" ? id : moduleId, kind, vertices, name: description.replace(/\$[^$]*\$/g, "").trim() };
        result.push(entity);
      }
    }
    const nextGroup = type === "GROUPENTITY" ? id : groupId;
    for (const item of Array.from(child(node, "INFORMACOESCOLECAO")?.children ?? [])) if (item.localName === "INFORMACOES")
      visit(item, nextGroup, wallId, entity?.kind === "group" || entity?.kind === "module" ? entity : parent, hidden, level + 1, kind === "module" ? id : moduleId);
  }
  for (const node of Array.from(doc.documentElement.children)) if (node.localName === "INFORMACOES") visit(node, null, null, undefined, false, 0);
  return result;
}
export function entityBounds(entity: ExecutiveEntity, facing: [number, number]): AssemblyBounds {
  const points = entity.vertices.map(([x, y, z]) => [-facing[1] * x + facing[0] * y, facing[0] * x + facing[1] * y, z]);
  return { left: Math.min(...points.map((p) => p[0]!)), right: Math.max(...points.map((p) => p[0]!)),
    back: Math.min(...points.map((p) => p[1]!)), front: Math.max(...points.map((p) => p[1]!)),
    bottom: Math.min(...points.map((p) => p[2]!)), top: Math.max(...points.map((p) => p[2]!)) };
}
