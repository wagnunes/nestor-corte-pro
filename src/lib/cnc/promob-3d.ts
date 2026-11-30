// @ts-nocheck -- geometria portada do Sofistkato 3D com índices fixos (vértices 0..7, eixos 0..2)
/**
 * Leitor de arquivos nativos .promob (ZIP com cena .ambient3d em XML).
 * Portado do Sofistkato 3D: reconstrói cada painel como caixa orientada em mm,
 * com material, fita, módulo e ID único. Também converte painéis em peças de corte.
 */
import type { Piece } from "./types";
import { classifyShape, needsShape, ringFromVertices, validatePanelShape, type PanelShapeKind } from "./panel-shape";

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

const MAX_XML = 80 * 1024 * 1024;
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
    const base = vec(child(child(r, "POSITION"), "PONTOBASE"));
    const vs = children(child(r, "POINTS"), "POINT").map((pt) => {
      const bulge = pt.getAttribute("BULGE");
      const x = num(pt, "X"), y = num(pt, "Y");
      return { x: base[0] + (mirror ? -x : x), y: base[1] + y, ...(bulge != null && Number.isFinite(Number(bulge)) ? { bulge: (mirror ? -1 : 1) * Number(bulge) } : {}) };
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
  if (!needsShape(outer, holes)) return {};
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

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream("deflate-raw");
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(ds);
  const buf = await new Response(stream).arrayBuffer();
  if (buf.byteLength > MAX_XML) throw new Error("Cena maior que o limite de 80 MB.");
  return new Uint8Array(buf);
}

export async function promobZipXml(buffer: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(buffer);
  const d = new DataView(buffer);
  const decoder = new TextDecoder("utf-8");
  if (bytes.length < 22) throw new Error("Arquivo .promob incompleto.");
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (d.getUint32(i, true) === 0x06054b50 && i + 22 + d.getUint16(i + 20, true) === bytes.length) { end = i; break; }
  }
  if (end < 0) throw new Error("Este arquivo .promob não possui a estrutura ZIP suportada.");
  let pos = d.getUint32(end + 16, true);
  const count = d.getUint16(end + 10, true);
  if (count === 65535 || pos === 0xffffffff) throw new Error("Esta versão ZIP64 não é suportada.");
  const matches: { flags: number; method: number; size: number; uncompressed: number; offset: number }[] = [];
  for (let i = 0; i < count; i++) {
    if (pos + 46 > bytes.length || d.getUint32(pos, true) !== 0x02014b50) throw new Error("Estrutura interna do arquivo inválida.");
    const nl = d.getUint16(pos + 28, true), extra = d.getUint16(pos + 30, true), comment = d.getUint16(pos + 32, true);
    const name = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nl));
    if (/\.ambient3d$/i.test(name)) matches.push({
      flags: d.getUint16(pos + 8, true), method: d.getUint16(pos + 10, true),
      size: d.getUint32(pos + 20, true), uncompressed: d.getUint32(pos + 24, true), offset: d.getUint32(pos + 42, true),
    });
    pos += 46 + nl + extra + comment;
  }
  if (!matches.length) throw new Error("Nenhuma cena ambient3d foi encontrada no arquivo.");
  if (matches.length > 1) throw new Error("O arquivo contém várias cenas 3D. Exporte um projeto com uma única cena.");
  const e = matches[0];
  if (e.flags & 1) throw new Error("Arquivos protegidos por senha não são suportados.");
  if (e.uncompressed > MAX_XML) throw new Error("Cena maior que o limite de 80 MB.");
  if (d.getUint32(e.offset, true) !== 0x04034b50) throw new Error("Cena compactada inválida.");
  const start = e.offset + 30 + d.getUint16(e.offset + 26, true) + d.getUint16(e.offset + 28, true);
  if (start + e.size > bytes.length) throw new Error("Arquivo incompleto.");
  const compressed = bytes.subarray(start, start + e.size);
  let out: Uint8Array;
  if (e.method === 0) out = compressed;
  else if (e.method === 8) out = await inflateRaw(compressed);
  else throw new Error("Método de compactação não suportado.");
  return decoder.decode(out).replace(/^\uFEFF/, "");
}

const MATERIAL_NAMES: Record<string, string> = {
  cru_mdf: "MDF cru",
  branco_tx_mdf: "Branco TX MDF",
  guararapes_savana: "Guararapes Savana",
  berneck_opera: "Berneck Ópera",
  esquadria: "Esquadria",
};

export function parsePromobSceneRoot(root: Element, options?: { allowWallOnly?: boolean }): Promob3DScene {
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
  function add(e: Element, lo: number[], hi: number[], material: string, edgeMaterial: string, kind = "painel") {
    if (parts.length >= MAX_PARTS) throw new Error("O projeto excede o limite de 15.000 peças.");
    const p = child(e, "POSICAOINSERCAO");
    if (!p) return;
    let n = vec(child(p, "NORMAL"), "ABC", child(p, "NORMAL") ? [0, 0, 0] : [0, 0, 1]) as number[];
    const len = Math.hypot(...n);
    if (len < 1e-9) throw new Error("Orientação de peça inválida.");
    n = n.map((x) => x / len);
    const rho = Math.hypot(n[0], n[1]);
    const u = rho > 1e-7 ? [n[2] * n[0] / rho, n[2] * n[1] / rho, -rho] : [n[2], 0, 0];
    const v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
    const t = Number(child(p, "ROTATION")?.textContent || 0) * Math.PI / 180, cs = Math.cos(t), sn = Math.sin(t);
    const a = u.map((x, i) => x * cs + v[i] * sn), b = u.map((x, i) => -x * sn + v[i] * cs);
    const origin = vec(child(p, "PONTOBASE"));
    const vertices: [number, number, number][] = [];
    for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]])
      vertices.push(origin.map((o, i) => Math.round((o + a[i] * x + b[i] * y + n[i] * z) * 10000) / 10000) as [number, number, number]);
    if (vertices.some((vv) => vv.some((x) => !Number.isFinite(x) || Math.abs(x) > 1e8))) throw new Error("Coordenadas inválidas no projeto.");
    // Só usa o contorno real quando a menor dimensão é a espessura (eixo Z local) — evita desenhar errado.
    // Só usa o contorno real quando a menor dimensão é a espessura (eixo Z local) — evita desenhar errado.
    const flat = hi[2] - lo[2] > 0 && hi[2] - lo[2] <= Math.min(hi[0] - lo[0], hi[1] - lo[1]);
    const read = flat ? panelShapeFromXml(e, lo, hi) : {};
    const world = (x: number, y: number, z: number) =>
      origin.map((o, i) => Math.round((o + a[i] * x + b[i] * y + n[i] * z) * 10000) / 10000) as [number, number, number];
    const ringW = (r: [number, number][]) => ({ outline: r, bottom: r.map(([x, y]) => world(x, y, lo[2])), top: r.map(([x, y]) => world(x, y, hi[2])) });
    const shape = read.shape ? { ...ringW(read.shape.outline), holes: read.shape.holes.map(ringW), kind: read.shape.kind, frame: { o: origin, a, b, n, z0: lo[2], z1: hi[2] } } : undefined;
    const dims = child(e, "INSERTDIMENSION");
    const attributes = children(child(e, "ATTRIBUTES"), "ATTRIBUTE");
    const col = color(material), ecol = color(edgeMaterial);
    parts.push({
      id: attr(child(e, "ASSOCIATIONREGISTRY"), "UNIQUEID", String(entityCount)),
      name: attr(e, "ID", "Peça"),
      description: cleanDescription(attr(attributes.find((x) => attr(x, "ID") === "DESCRIPTION"), "VALUE")),
      dimensions: { WIDTH: attr(dims, "WIDTH", "0"), HEIGHT: attr(dims, "HEIGHT", "0"), DEPTH: attr(dims, "DEPTH", "0") },
      size: [Math.abs(hi[0] - lo[0]), Math.abs(hi[1] - lo[1]), Math.abs(hi[2] - lo[2])],
      vertices, color: col, edgeColor: ecol, material, edgeMaterial, materialName: names[material], kind, appearanceSource: "missing",
      module: currentModule, moduleId: currentModuleId,
      ...(shape ? { shape } : {}),
      ...(read.issue ? { shapeIssue: read.issue } : {}),
    });
  }
  function walk(e: Element, hidden = false, level = 0, moduleId = "") {
    if (level > 100) throw new Error("Hierarquia do projeto muito profunda.");
    entityCount++;
    hidden = hidden || attr(e, "VISIBLE") === "N";
    const desc = children(child(e, "INFORMACOESCOLECAO"), "INFORMACOES");
    const ownId = attr(child(e, "ASSOCIATIONREGISTRY"), "UNIQUEID");
    const environment = /^(PISOTETO|PAREDE|PISO|TETO|AMBIENTE)$/i.test(attr(e, "ID"));
    const nextModule = moduleId || (!environment ? ownId : "");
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
      if (limits) add(e, vec(child(limits, "MIN")), vec(child(limits, "MAX")), mat, edge);
    }
    for (const c of desc) walk(c, hidden, level + 1, nextModule);
  }
  for (const e of children(root, "INFORMACOES")) walk(e);
  if (!parts.some((p) => p.kind !== "parede") && !(options?.allowWallOnly && parts.length))
    throw new Error(options?.allowWallOnly ? "Nenhuma parede compatível foi encontrada no arquivo." : "Nenhum painel compatível foi encontrado no arquivo.");
  unknown.delete("parede"); delete names.parede;
  return { parts, materialNames: names, unknownMaterials: [...unknown], entityCount, name: attr(root, "NAME", "Projeto").trim() };
}

export function parsePromobXml(xml: string, options?: { allowWallOnly?: boolean }): Promob3DScene {
  if (/<!DOCTYPE/i.test(xml)) throw new Error("Declarações externas não são suportadas.");
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.getElementsByTagName("parsererror").length || doc.documentElement?.localName !== "AMBIENT3D")
    throw new Error("A cena 3D não possui o XML suportado.");
  return parsePromobSceneRoot(doc.documentElement, options);
}

export async function readPromobFile(file: File, options?: { allowWallOnly?: boolean }): Promise<Promob3DScene> {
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
