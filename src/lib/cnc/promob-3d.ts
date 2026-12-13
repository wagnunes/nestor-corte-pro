// @ts-nocheck -- geometria portada do Sofistkato 3D com índices fixos (vértices 0..7, eixos 0..2)
/**
 * Leitor de arquivos nativos .promob (ZIP com cena .ambient3d em XML).
 * Portado do Sofistkato 3D: reconstrói cada painel como caixa orientada em mm,
 * com material, fita, módulo e ID único. Também converte painéis em peças de corte.
 */
import { readTechnicalGlazing, type TechnicalSurface } from "./promob-technical-surfaces";
import { readPromobTechnicalFaces, type PromobTechnicalFace } from "./promob-technical-faces";
import type { Piece } from "./types";
import { openPromobArchive, readPromobSceneXml } from "./promob-archive";
import { classifyShape, needsShape, ringFromVertices, validatePanelShape, type PanelShapeKind } from "./panel-shape";
import { promobFrame, readPromobPreviewFeature, type PromobPreviewFeature } from "./promob-preview-features";

type PromobReadOptions = {
  allowWallOnly?: boolean;
  readTechnicalFaces?: boolean;
  onPreviewFeature?: (feature: PromobPreviewFeature, panelIndex?: number) => void;
  onTechnicalModule?: (module: { id: string; front: [number, number]; cabinet: boolean; wallId?: string }) => void;
  onTechnicalLabel?: (label: { text: string; position: [number, number, number]; height: number }) => void;
  onTechnicalFloor?: (height: number, outline?: [number, number][]) => void;
  onTechnicalInstallation?: (id: string, position: [number, number, number], wallId?: string) => void;
  onTechnicalSurface?: (surface: TechnicalSurface) => void;
};

export interface Promob3DPart {
  id: string;
  name: string;
  description: string;
  /** dimensões declaradas no Promob (texto original) */
  dimensions: { WIDTH: string; HEIGHT: string; DEPTH: string };
  /** tamanhos reais da caixa local (mm), ordem X/Y/Z local */
  size: [number, number, number];
  /** 8 vértices da caixa no espaço da cena (mm) */
  vertices: [number, number, number][];
  color: [number, number, number];
  edgeColor: [number, number, number];
  material: string;
  edgeMaterial: string;
  materialName: string;
  kind: string;
  module: string;
  moduleId: string;
  appearanceSource?: "original" | "catalog" | "missing";
  textureKey?: string | undefined;
  edgeTextureKey?: string | undefined;
  /** Só paredes: contorno real da planta (mm, mundo) extrudado de z0 a z1. */
  prism?: { outline: [number, number][]; z0: number; z1: number };
  /** Painéis não retangulares (L, recortes): contorno local real e seus vértices no mundo (base/topo). */
  shape?: {
    outline: [number, number][]; bottom: [number, number, number][]; top: [number, number, number][];
    holes?: { outline: [number, number][]; bottom: [number, number, number][]; top: [number, number, number][] }[];
    kind?: PanelShapeKind;
    /** Referencial local → mundo: origem, eixos a/b e normal n (mm). */
    frame?: { o: number[]; a: number[]; b: number[]; n: number[]; z0: number; z1: number };
  };
  /** Aviso quando o contorno do arquivo foi rejeitado e a peça ficou como caixa. */
  shapeIssue?: string;
  technicalFaces?: PromobTechnicalFace[];
  technicalMeasurementIssue?: string;
  technicalRole?: "shelf";
}

export interface SceneTexture {
  /** Bounded raster copy, not a private Storage URL. */
  image: string;
  aspect: number;
  grainDirection: string;
}

export interface Promob3DScene {
  name: string;
  parts: Promob3DPart[];
  materialNames: Record<string, string>;
  unknownMaterials: string[];
  entityCount: number;
  textures?: Record<string, SceneTexture>;
  /** Calibração visual por materialKey(nome do material). */
  calibrations?: Record<string, import("./scene-appearance").SceneMaterialCalibration>;
}

const MAX_PARTS = 15000;

const child = (e: Element | null | undefined, name: string) =>
  e ? Array.from(e.children).find((c) => c.localName === name) ?? null : null;
const children = (e: Element | null | undefined, name: string) =>
  e ? Array.from(e.children).filter((c) => c.localName === name) : [];
const attr = (e: Element | null | undefined, k: string, fallback = "") => e?.getAttribute(k) ?? fallback;
/** Remove macros do Promob não preenchidas (ex.: "#DESC_AMB#!#DESC_AGR#") da descrição da peça. */
function cleanDescription(v: string | undefined): string {
  return (v ?? "")
    .replace(/#[A-Za-z_]+#/g, " ")
    .replace(/[\s!|]+/g, " ")
    .trim();
}
function num(e: Element | null | undefined, k: string, fallback = 0) {
  const v = Number(attr(e, k, String(fallback)));
  if (!Number.isFinite(v)) throw new Error("O projeto contém dimensões ou posições inválidas.");
  return v;
}
const vec = (e: Element | null | undefined, keys = "XYZ", fb: number[] = [0, 0, 0]) =>
  [...keys].map((k, i) => num(e, k, fb[i])) as [number, number, number];

/** Contorno real da parede no Promob: região superior (+Z) ou inferior (C=-1, X espelhado). */
export function wallOutline(e: Element): [number, number][] | null {
  const regions = child(e, "REGIONS");
  if (!regions) return null;
  const all = Array.from(regions.children);
  const read = (r: Element, mirror: boolean) => {
    const pos = child(r, "POSITION"), base = vec(child(pos, "PONTOBASE"));
    const pts = children(child(r, "POINTS"), "POINT").map((pt) => {
      const x = num(pt, "X"), y = num(pt, "Y");
      return [Math.round((base[0] + (mirror ? -x : x)) * 1000) / 1000, Math.round((base[1] + y) * 1000) / 1000] as [number, number];
    });
    return pts.length >= 3 ? pts : null;
  };
  const top = all.find((r) => /_FACE_SUPERIOR_/i.test(attr(r, "ID")));
  if (top) { const o = read(top, false); if (o) return o; }
  const bottom = all.find((r) => /_FACE_INFERIOR_/i.test(attr(r, "ID")));
  if (bottom && num(child(child(bottom, "POSITION"), "NORMAL"), "C") < 0) return read(bottom, true);
  return null;
}

/** Contorno local real do painel: anéis das faces superior (e inferior espelhada), com bulge quando houver. */
export function panelShapeFromXml(e: Element, lo: number[], hi: number[]): { shape?: PanelShapeLocal; issue?: string } {
  const regions = child(e, "REGIONS");
  if (!regions) return {};
  const all = Array.from(regions.children);
  const read = (r: Element, mirror: boolean) => {
    const frame = promobFrame(child(r, "POSITION"));
    if (!frame || Math.abs(frame.n[2]) < 0.99999) return { ring: [], curved: false };
    const vs = children(child(r, "POINTS"), "POINT").map((pt) => {
      const bulge = pt.getAttribute("BULGE");
      const x = num(pt, "X"), y = num(pt, "Y");
      const [u, v] = frame.world(x, y, 0);
      return { x: u, y: v, ...(bulge != null && Number.isFinite(Number(bulge)) ? { bulge: (mirror ? -1 : 1) * Number(bulge) } : {}) };
    });
    return ringFromVertices(vs);
  };
  const tops = all.filter((r) => /_FACE_SUPERIOR_/i.test(attr(r, "ID"))).map((r) => read(r, false)).filter((r) => r.ring.length >= 3);
  const bottoms = all.filter((r) => /_FACE_INFERIOR_/i.test(attr(r, "ID")) && num(child(child(r, "POSITION"), "NORMAL"), "C") < 0)
    .map((r) => read(r, true)).filter((r) => r.ring.length >= 3);
  const rings = tops.length ? tops : bottoms;
  if (!rings.length) return {};
  // Maior anel = contorno externo; demais anéis da mesma face = recortes vazados.
  const ar = (r: [number, number][]) => Math.abs(r.reduce((s, a, i) => { const b = r[(i + 1) % r.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;
  const sorted = [...rings].sort((a, b) => ar(b.ring) - ar(a.ring));
  const outer = sorted[0].ring, holes = sorted.slice(1).map((r) => r.ring);
  const sameLimits = (
    Math.abs(Math.min(...outer.map(([x]) => x)) - lo[0]) < 0.005 &&
    Math.abs(Math.max(...outer.map(([x]) => x)) - hi[0]) < 0.005 &&
    Math.abs(Math.min(...outer.map(([, y]) => y)) - lo[1]) < 0.005 &&
    Math.abs(Math.max(...outer.map(([, y]) => y)) - hi[1]) < 0.005
  );
  if (!needsShape(outer, holes) && sameLimits) return {};
  const other = tops.length && bottoms.length ? [...bottoms].sort((a, b) => ar(b.ring) - ar(a.ring))[0].ring : null;
  const issue = validatePanelShape(outer, holes, lo, hi, other);
  if (issue) return { issue: "Contorno do Promob inválido: " + issue };
  return { shape: { outline: outer, holes, kind: classifyShape(outer, holes, sorted.some((r) => r.curved)) } };
}

export interface PanelShapeLocal { outline: [number, number][]; holes: [number, number][][]; kind: PanelShapeKind }

/** Ear-clipping para polígonos simples (côncavos); devolve índices em sentido anti-horário. */
export function triangulatePolygon(pts: [number, number][]): [number, number, number][] {
  const n = pts.length;
  if (n < 3) return [];
  let area = 0;
  for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; area += a[0] * b[1] - b[0] * a[1]; }
  const idx = [...Array(n).keys()];
  if (area < 0) idx.reverse();
  const cross = (a: number[], b: number[], c: number[]) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const inside = (p: number[], a: number[], b: number[], c: number[]) =>
    cross(a, b, p) >= -1e-9 && cross(b, c, p) >= -1e-9 && cross(c, a, p) >= -1e-9;
  const out: [number, number, number][] = [];
  let guard = 0;
  while (idx.length > 3 && guard++ < n * n) {
    let clipped = false;
    for (let k = 0; k < idx.length; k++) {
      const i0 = idx[(k + idx.length - 1) % idx.length], i1 = idx[k], i2 = idx[(k + 1) % idx.length];
      const a = pts[i0], b = pts[i1], c = pts[i2];
      if (cross(a, b, c) <= 1e-9) continue;
      if (idx.some((j) => j !== i0 && j !== i1 && j !== i2 && inside(pts[j], a, b, c))) continue;
      out.push([i0, i1, i2]); idx.splice(k, 1); clipped = true; break;
    }
    if (!clipped) idx.splice(0, 1); // degenerado (colinear): descarta o vértice
  }
  if (idx.length === 3) out.push([idx[0], idx[1], idx[2]]);
  return out;
}

export async function promobZipXml(buffer: ArrayBuffer): Promise<string> {
  return readPromobSceneXml(openPromobArchive(buffer));
}

const MATERIAL_NAMES: Record<string, string> = {
  cru_mdf: "MDF cru",
  branco_tx_mdf: "Branco TX MDF",
  guararapes_savana: "Guararapes Savana",
  berneck_opera: "Berneck Ópera",
  esquadria: "Esquadria",
};

export function parsePromobSceneRoot(root: Element, options?: PromobReadOptions): Promob3DScene {
  const parts: Promob3DPart[] = [];
  const names: Record<string, string> = {};
  const unknown = new Set<string>();
  let entityCount = 0, currentModule = "Sem módulo", currentModuleId = "";
  const models = (e: Element) => children(child(e, "MODELS"), "MODEL");
  const isPanel = (e: Element) => models(e).some((m) => attr(m, "IDMODELTYPE").includes("faces_"));

  function findMaterial(model: Element) {
    let found: string | null = null;
    const visit = (m: Element) => {
      const type = attr(m, "IDMODELTYPE");
      if (MATERIAL_NAMES[type]) { found = type; return; }
      const list = children(m, "MODEL");
      if (!list.length && !/faces_|bordas_/.test(type)) found = type;
      for (const c of list) { visit(c); if (found) return; }
    };
    visit(model);
    return found as string | null;
  }
  function color(id: string): [number, number, number] {
    names[id] = MATERIAL_NAMES[id] ?? (id === "nao_identificado" ? "Material não identificado" : id.replaceAll("_", " "));
    unknown.add(id);
    return [190, 194, 197];
  }
  function add(e: Element, lo: number[], hi: number[], material: string, edgeMaterial: string, parent?: Element, kind = "painel") {
    if (parts.length >= MAX_PARTS) throw new Error("O projeto excede o limite de 15.000 peças.");
    const p = child(e, "POSICAOINSERCAO");
    if (!p) return;
    const frame = promobFrame(p);
    if (!frame) throw new Error("Posição ou orientação de peça inválida.");
    const { a, b, n, origin } = frame;
    const world = (x: number, y: number, z: number) =>
      options?.readTechnicalFaces ? frame.world(x, y, z) : frame.world(x, y, z).map((coordinate) => Math.round(coordinate * 10000) / 10000) as [number, number, number];
    const vertices: [number, number, number][] = [];
    for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]])
      vertices.push(world(x, y, z));
    if (vertices.some((vv) => vv.some((x) => !Number.isFinite(x) || Math.abs(x) > 1e8))) throw new Error("Coordenadas inválidas no projeto.");
    // Só usa o contorno real quando a menor dimensão é a espessura (eixo Z local) — evita desenhar errado.
    const flat = hi[2] - lo[2] > 0 && hi[2] - lo[2] <= Math.min(hi[0] - lo[0], hi[1] - lo[1]);
    const read = flat ? panelShapeFromXml(e, lo, hi) : {};
    const ringW = (r: [number, number][]) => ({ outline: r, bottom: r.map(([x, y]) => world(x, y, lo[2])), top: r.map(([x, y]) => world(x, y, hi[2])) });
    const shape = read.shape ? { ...ringW(read.shape.outline), holes: read.shape.holes.map(ringW), kind: read.shape.kind, frame: { o: origin, a, b, n, z0: lo[2], z1: hi[2] } } : undefined;
    // A through-cut needs its inner rings. A closed set of face regions preserves the original 3D profile otherwise.
    const localFaces = options?.readTechnicalFaces && !shape?.holes?.length ? readPromobTechnicalFaces(e) : undefined;
    const technicalFaces = localFaces?.map((face) => ({ ...face, outer: face.outer.map(([x, y, z]) => frame.world(x, y, z)) }));
    const realizedSize = localFaces && [0, 1, 2].map((axis) => {
      let min = Infinity, max = -Infinity;
      for (const { outer } of localFaces) for (const point of outer) {
        min = Math.min(min, point[axis]);
        max = Math.max(max, point[axis]);
      }
      return max - min;
    });
    const curved = options?.readTechnicalFaces && (shape?.kind === "curva" ||
      children(child(e, "REGIONS"), "REGION").some((region) =>
        children(child(region, "POINTS"), "POINT").some((point) => Number(point.getAttribute("BULGE") ?? 0) !== 0)));
    const dims = child(e, "INSERTDIMENSION");
    const attributes = children(child(e, "ATTRIBUTES"), "ATTRIBUTE");
    const col = color(material), ecol = color(edgeMaterial);
    const shelf = options?.readTechnicalFaces && [e, parent, parent?.parentElement?.parentElement]
      .some((node) => /^(?:pra|prateleira)(?:_|$)/i.test(attr(node, "ID")));
    parts.push({
      id: attr(child(e, "ASSOCIATIONREGISTRY"), "UNIQUEID", String(entityCount)),
      name: attr(e, "ID", "Peça"),
      description: cleanDescription(attr(attributes.find((x) => attr(x, "ID") === "DESCRIPTION"), "VALUE")),
      dimensions: { WIDTH: attr(dims, "WIDTH", "0"), HEIGHT: attr(dims, "HEIGHT", "0"), DEPTH: attr(dims, "DEPTH", "0") },
      size: realizedSize ?? [Math.abs(hi[0] - lo[0]), Math.abs(hi[1] - lo[1]), Math.abs(hi[2] - lo[2])],
      vertices, color: col, edgeColor: ecol, material, edgeMaterial, materialName: names[material], kind, appearanceSource: "missing",
      module: currentModule, moduleId: currentModuleId,
      ...(shape ? { shape } : {}),
      ...(technicalFaces ? { technicalFaces } : {}),
      ...(shelf ? { technicalRole: "shelf" } : {}),
      ...(curved ? { technicalMeasurementIssue: "Contorno curvo discretizado no desenho." } : {}),
      ...(read.issue && !technicalFaces ? { shapeIssue: read.issue } : {}),
    });
  }
  function walk(e: Element, hidden = false, level = 0, moduleId = "", parent?: Element, panelIndex?: number, wallId?: string) {
    if (level > 100) throw new Error("Hierarquia do projeto muito profunda.");
    entityCount++;
    hidden = hidden || attr(e, "VISIBLE") === "N";
    const desc = children(child(e, "INFORMACOESCOLECAO"), "INFORMACOES");
    const ownId = attr(child(e, "ASSOCIATIONREGISTRY"), "UNIQUEID");
    const attachedWall = /^PAREDE/i.test(attr(e, "ID")) ? ownId || wallId : wallId;
    if (!hidden && options?.onTechnicalLabel) {
      const letter = /^com_ilu_let_([a-z])(?:_|$)/i.exec(attr(e, "ID"));
      const limits = letter && child(e, "LIMITS");
      const position = limits && promobFrame(child(e, "POSICAOINSERCAO"));
      if (position) {
        const lo = vec(child(limits, "MIN")), hi = vec(child(limits, "MAX"));
        const height = Math.max(...hi.map((value, axis) => value - lo[axis]));
        if (height > 0) options.onTechnicalLabel({
          text: letter[1].toUpperCase(), height,
          position: position.world(...lo.map((value, axis) => (value + hi[axis]) / 2)),
        });
      }
    }
    const environment = /^(PISOTETO|PAREDE|PISO|TETO|AMBIENTE)$/i.test(attr(e, "ID"));
    const nextModule = moduleId || (!environment ? ownId : "");
    if (!hidden && options?.onTechnicalInstallation && /^(?:S_|TOMADA)/i.test(attr(e, "ID"))) {
      const base = child(child(e, "POSICAOINSERCAO"), "PONTOBASE");
      if (base) {
        const position: [number, number, number] = [
          Number(attr(base, "X")), Number(attr(base, "Y")), Number(attr(base, "Z")),
        ];
        if (position.every((value) => Math.abs(value) <= 1e8)) {
          options.onTechnicalInstallation(attr(e, "ID"), position, attachedWall);
        }
      }
    }
    if (!hidden && options?.onTechnicalSurface) {
      const surface = readTechnicalGlazing(e, nextModule);
      if (surface) options.onTechnicalSurface(surface);
    }
    if (!hidden && options?.onTechnicalModule && nextModule && nextModule !== moduleId) {
      const frame = promobFrame(child(e, "POSICAOINSERCAO"));
      if (frame && Math.hypot(frame.b[0], frame.b[1]) > 0.9) {
        options.onTechnicalModule({ id: nextModule, front: [-frame.b[0], -frame.b[1]], cabinet: attr(e, "TYPE") === "WARDROBE", ...(attachedWall && { wallId: attachedWall }) });
      }
    }
    if (!hidden && options?.onTechnicalFloor && /^(PISOTETO|PISO)$/i.test(attr(e, "ID"))) {
      const frame = promobFrame(child(e, "POSICAOINSERCAO"));
      const top = child(child(e, "LIMITS"), "MAX");
      const thickness = num(child(e, "INSERTDIMENSION"), "HEIGHT");
      if (frame && top && frame.n[2] > 0.999 && thickness > 0 && thickness <= 50) {
        options.onTechnicalFloor(frame.world(0, 0, num(top, "Z"))[2], wallOutline(e) ?? undefined);
      }
    }
    if (!hidden && options?.onPreviewFeature) {
      const feature = readPromobPreviewFeature(e, parent, nextModule, `preview:${entityCount}`);
      if (feature) options.onPreviewFeature(feature, panelIndex);
    }
    currentModuleId = nextModule;
    currentModule = nextModule ? "Módulo " + nextModule : "Sem módulo";
    // Piso/teto nunca viram peça nem parede: só as paredes reais do modelo são exibidas.
    const floorOrCeiling = isFloorOrCeiling(attr(e, "ID"));
    const hasWallChild = (x: Element): boolean => children(child(x, "INFORMACOESCOLECAO"), "INFORMACOES").some((c) => /^PAREDE/i.test(attr(c, "ID")) || hasWallChild(c));
    if (!hidden && !floorOrCeiling && /^PAREDE/i.test(attr(e, "ID")) && !isPanel(e) && !hasWallChild(e)) {
      // Parede: só visual (kind "parede"), nunca vira peça de corte. Usa LIMITS reais; sem LIMITS não é inventada.
      const limits = child(e, "LIMITS");
      if (limits) {
        const lo = vec(child(limits, "MIN")), hi = vec(child(limits, "MAX"));
        const outline = wallOutline(e);
        // Desenha só o contorno real da planta; a caixa de LIMITS serve apenas para enquadrar.
        if (outline && hi[2] - lo[2] > 0.5) {
          const vertices: [number, number, number][] = [];
          for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]]) vertices.push([x, y, z]);
          parts.push({
            id: attr(child(e, "ASSOCIATIONREGISTRY"), "UNIQUEID", String(entityCount)), name: attr(e, "ID", "Parede"), description: "",
            dimensions: { WIDTH: attr(child(e, "INSERTDIMENSION"), "WIDTH", "0"), HEIGHT: attr(child(e, "INSERTDIMENSION"), "HEIGHT", "0"), DEPTH: attr(child(e, "INSERTDIMENSION"), "DEPTH", "0") },
            size: [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]], vertices,
            color: [232, 232, 230], edgeColor: [252, 252, 252], material: "parede", edgeMaterial: "parede", materialName: "",
            kind: "parede", appearanceSource: "missing", module: "Sem módulo", moduleId: "",
            prism: { outline, z0: lo[2], z1: hi[2] },
          });
        }
      }
    } else if (!hidden && !floorOrCeiling && isPanel(e) && !desc.some(isPanel)) {
      let mat: string | null = null, edge: string | null = null;
      for (const m of models(e)) {
        const type = attr(m, "IDMODELTYPE");
        if (type.includes("faces_") && !mat) mat = findMaterial(m);
        if (type.includes("bordas_") && !edge) edge = findMaterial(m);
      }
      mat = mat || "nao_identificado"; edge = edge || mat;
      const limits = child(e, "LIMITS");
      const index = parts.length;
      if (options?.readTechnicalFaces && (!child(limits, "MIN") || !child(limits, "MAX") || !child(e, "POSICAOINSERCAO"))) {
        throw new Error(`A peça ${ownId || attr(e, "ID")} está sem limites ou posicionamento no Promob.`);
      }
      if (limits) add(e, vec(child(limits, "MIN")), vec(child(limits, "MAX")), mat, edge, parent);
      panelIndex = parts.length > index ? index : undefined;
    }
    for (const c of desc) walk(c, hidden, level + 1, nextModule, e, panelIndex, attachedWall);
  }
  for (const e of children(root, "INFORMACOES")) walk(e);
  if (!parts.some((p) => p.kind !== "parede") && !(options?.allowWallOnly && parts.length))
    throw new Error(options?.allowWallOnly ? "Nenhuma parede compatível foi encontrada no arquivo." : "Nenhum painel compatível foi encontrado no arquivo.");
  unknown.delete("parede"); delete names.parede;
  return { parts, materialNames: names, unknownMaterials: [...unknown], entityCount, name: attr(root, "NAME", "Projeto").trim() };
}

export function parsePromobXml(xml: string, options?: PromobReadOptions): Promob3DScene {
  if (/<!DOCTYPE/i.test(xml)) throw new Error("Declarações externas não são suportadas.");
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.getElementsByTagName("parsererror").length || doc.documentElement?.localName !== "AMBIENT3D")
    throw new Error("A cena 3D não possui o XML suportado.");
  return parsePromobSceneRoot(doc.documentElement, options);
}

export async function readPromobFile(file: File, options?: PromobReadOptions): Promise<Promob3DScene> {
  if (!/\.promob$/i.test(file.name)) throw new Error("Selecione um arquivo no formato .promob.");
  if (file.size > 150 * 1024 * 1024) throw new Error("O limite de importação é 150 MB.");
  return parsePromobXml(await promobZipXml(await file.arrayBuffer()), options);
}

const r1 = (v: number) => Math.round(v * 10) / 10;

/** Piso/teto do ambiente: nunca viram peça nem parede — só as paredes reais do modelo são exibidas. */
export function isFloorOrCeiling(id: string): boolean {
  return /^(PISOTETO|PISO|TETO)/i.test(id);
}

/** Índices das paredes (arquitetura, só visual). */
export function wallIndices(parts: Promob3DPart[]): number[] {
  return parts.flatMap((p, i) => (p.kind === "parede" ? [i] : []));
}

/** Converte painéis da cena em peças de corte: menor dimensão = espessura. */
export function promobSceneToPieces(scene: Promob3DScene, fileName: string): Piece[] {
  return scene.parts
    .filter((p) => p.kind === "painel")
    .map((p, i) => {
      const [a, b, c] = [...p.size].sort((x, y) => x - y);
      const id = `promob-${p.id}-${i}`;
      return {
        id,
        code: p.id,
        name: p.description || p.name,
        material: p.materialName || p.material,
        thickness: a > 0 ? r1(a) : null,
        width: c > 0 ? r1(c) : null,
        height: b > 0 ? r1(b) : null,
        quantity: 1,
        grainDirection: "unknown",
        rotationLocked: false,
        edgeBanding: { top: false, bottom: false, left: false, right: false },
        edgeTapes: null,
        module: { number: p.moduleId || null, description: p.module || null },
        face: "unknown",
        operations: [],
        contour: null,
        origin: { file: fileName, line: i + 1, jsonPath: null },
      } satisfies Piece;
    });
}
