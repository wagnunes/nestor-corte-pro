import { openPromobArchive, readPromobSceneXml, type PromobArchive } from "./promob-archive";
import { parsePromobXml, type Promob3DPart } from "./promob-3d";
import type { PreviewVector } from "./promob-preview-features";
import { buildTechnicalBook } from "./technical-detailing";

export type PrintPoint = [number, number];
export type PrintBox = { x: number; y: number; width: number; height: number };
export type PrintFields = Partial<Record<"client" | "environment" | "notes" | "responsible" | "projectDate" | "approvalDate", string>>;
export type PrintCamera = {
  target: PreviewVector; eye: PreviewVector; up: PreviewVector;
  left: number; right: number; bottom: number; top: number;
  perspective: boolean; fov: number;
};
export type PrintDimension = {
  start: PrintPoint; end: PrintPoint; label: string; angle: number;
  textAngle: number | null; offset: number; tick: number; extensions: boolean;
};
export type PrintLabel = { text: string; position: PreviewVector; height: number; ids: readonly string[]; layer: string };
export type PrintView = { box: PrintBox; camera: PrintCamera; hidden: Set<string>; hiddenLayers: Set<string> };
export type PromobPrintPage = {
  id: string; name: string; fields: PrintFields; logo?: string;
  views: PrintView[]; dimensions: PrintDimension[];
};
export type TechnicalPrintScene = {
  parts: Promob3DPart[]; partRefs: readonly { ids: readonly string[]; layer: string }[]; labels: PrintLabel[];
};

const MAX_PRINT_BYTES = 4 * 1024 * 1024;

function xmlRoot(xml: string, tag: string) {
  if (/<!DOCTYPE/i.test(xml)) throw new Error("Declarações externas não são suportadas.");
  // Promob puts XML-1.0-incompatible NUL references at the end of some RTF records.
  const document = new DOMParser().parseFromString(xml.replace(/&#(?:0+|x0+);/gi, ""), "application/xml");
  if (document.documentElement.localName !== tag || document.getElementsByTagName("parsererror").length) {
    throw new Error(`Estrutura ${tag} inválida no arquivo .promob.`);
  }
  return document.documentElement;
}

const child = (element: Element | null, tag: string) =>
  Array.from(element?.children ?? []).find((node) => node.localName === tag) ?? null;
const numeric = (text: string | null | undefined, fallback = NaN) =>
  text?.trim() ? Number(text.replace(",", ".")) : fallback;
const text = (element: Element, tag: string) => child(element, tag)?.textContent?.trim() ?? "";

function point(node: Element | null, defaults = false): PrintPoint | null {
  if (!node) return null;
  const x = numeric(node.getAttribute("X"), defaults ? 0 : NaN);
  const y = numeric(node.getAttribute("Y"), defaults ? 0 : NaN);
  return [x, y].every(Number.isFinite) ? [x, y] : null;
}

function vector(node: Element | null): PreviewVector | null {
  const xy = point(node, true);
  const z = numeric(node?.getAttribute("Z"), 0);
  return xy && Number.isFinite(z) ? [...xy, z] : null;
}

function box(node: Element): PrintBox | null {
  const bounds = child(node, "CAIXADELIMITES");
  const xy = point(bounds);
  const width = numeric(bounds?.getAttribute("LARGURA"));
  const height = numeric(bounds?.getAttribute("ALTURA"));
  if (!xy || !(width > 0 && height > 0 && width <= 297 && height <= 210)) return null;
  return { x: xy[0], y: xy[1], width, height };
}

function readView(node: Element): PrintView | null {
  const bounds = box(node);
  const source = child(node, "VIEWPOINT");
  const target = vector(child(source, "PTTARGET"));
  const eye = vector(child(source, "PTOBSERVER"));
  const up = vector(child(source, "PTUP"));
  if (!bounds || !source || !target || !eye || !up) return null;
  const left = numeric(source.getAttribute("ORTHOL"));
  const right = numeric(source.getAttribute("ORTHOR"));
  const bottom = numeric(source.getAttribute("ORTHOB"));
  const top = numeric(source.getAttribute("ORTHOT"));
  const perspective = source.getAttribute("PERSPECTIVA") === "S";
  const fov = numeric(text(source, "FOV"), 45);
  if (perspective ? !(fov > 0 && fov < 180) : !(right > left && top > bottom)) return null;

  const visibility = new Map<string, boolean>();
  for (const key of ["ENTIDADESOCULTASAMBIENTE", "ENTIDADESOCULTASVIEW"]) {
    for (const entry of Array.from(child(node, key)?.children ?? [])) {
      const id = entry.getAttribute("ID");
      if (id) visibility.set(id, entry.getAttribute("VISIVEL") === "N");
    }
  }
  const hidden = new Set([...visibility].filter(([, invisible]) => invisible).map(([id]) => id));
  const statuses = child(child(node, "LAYERSTATUSMANAGER"), "LAYERSTATUSCOLLECTION");
  const hiddenLayers = new Set(Array.from(statuses?.children ?? []).flatMap((status) => {
    const layer = status.getAttribute("LAYER");
    return layer?.endsWith("_Visual") && status.getAttribute("ON") === "N" ? [layer.slice(0, -7)] : [];
  }));
  return { box: bounds, camera: { target, eye, up, left, right, bottom, top, perspective, fov }, hidden, hiddenLayers };
}

function readDimension(node: Element): PrintDimension | null {
  const a = point(child(child(node, "PONTO1"), "PONTO2D"));
  const b = point(child(child(node, "PONTO2"), "PONTO2D"));
  const offset = numeric(text(node, "DESLOCAMENTO"), 0);
  const angle = numeric(text(node, "ANGULO"), 0);
  const textAngle = numeric(text(node, "ANGULOLINHATEXTO"));
  const label = text(node, "TEXTO") || child(node, "TEXTOALTERNATIVO")?.getAttribute("VALUE");
  if (!a || !b || !label || ![offset, angle].every(Number.isFinite)) return null;
  return {
    start: a, end: b, label: label.slice(0, 80), angle, offset, textAngle: Number.isFinite(textAngle) ? textAngle : null,
    tick: Math.max(0, Math.min(10, numeric(text(node, "TAMANHODASETA"), 2) || 0)),
    extensions: text(node, "EXIBIRLINHAS") !== "N",
  };
}

const western = new TextDecoder("windows-1252");

export function promobRtfText(rtf: string) {
  const body = rtf.match(/\\pard\b([\s\S]*)/)?.[1];
  if (!body) return "";
  return body
    .replace(/\\u(-?\d+)\??/g, (_, code: string) => String.fromCharCode(Number(code) & 0xffff))
    .replace(/\\'([0-9a-f]{2})/gi, (_, hex: string) => western.decode(Uint8Array.of(parseInt(hex, 16))))
    .replace(/\\(?:par|line|tab)\b ?/g, " ")
    .replace(/\\[a-z]+-?\d* ?/gi, "")
    .replace(/[{}\r\n]/g, "")
    .trim();
}

function printFields(nodes: Element[], client: Map<string, string>): PrintFields {
  const labels: [PrintBox, string][] = [];
  for (const node of nodes) {
    if (node.localName !== "TEXTORTF") continue;
    const bounds = box(node);
    if (!bounds || bounds.y < 160) continue;
    const value = promobRtfText(text(node, "RTF")).replace(/#1\.([a-z0-9_]+)#/gi, (_, key: string) => client.get(key) ?? "");
    if (value) labels.push([bounds, value]);
  }
  const fields: PrintFields = {};
  for (const [bounds, value] of labels) {
    if (/[:_]$/.test(value)) continue;
    if (bounds.y >= 174 && bounds.y < 184) {
      if (bounds.x >= 45 && bounds.x < 165) fields.client = value;
      if (bounds.x >= 165 && bounds.x < 222 && labels.some(([candidate, label]) =>
        /^ambiente\b/i.test(label) && candidate.x >= 165 && candidate.x < 222)) fields.environment = value;
      const date = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
      if (date && bounds.x >= 222) {
        fields[bounds.x < 254 ? "projectDate" : "approvalDate"] = `${date[3]}-${date[2]}-${date[1]}`;
      }
    } else if (bounds.y >= 189) {
      if (bounds.x >= 45 && bounds.x < 165) fields.notes = value;
      if (bounds.x >= 215 && bounds.x < 255) fields.responsible = value;
    }
  }
  return fields;
}

function printObjects(node: Element): Element[] {
  return Array.from(child(node, "OBJECTCOLLECTION")?.children ?? []).flatMap((item) =>
    item.localName === "GRUPO" ? printObjects(item) : [item],
  );
}

async function readLogo(nodes: Element[], archive: PromobArchive, path: string) {
  const folder = path.slice(0, path.lastIndexOf("/") + 1);
  for (const node of nodes) {
    const bounds = box(node);
    if (node.localName !== "FIGURA" || !bounds || bounds.y < 160 || bounds.x >= 56) continue;
    const name = child(node, "NOMEDOARQUIVO")?.getAttribute("ARQUIVO")?.split(/[\\/]/).pop();
    const logo = archive.names.find((entry) => entry === folder + name);
    if (!logo) continue;
    const bytes = await archive.read(logo, 2 * 1024 * 1024);
    const mime = bytes[0] === 255 && bytes[1] === 216 ? "image/jpeg" :
      [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => value === bytes[index]) ? "image/png" : null;
    if (!mime) continue;
    let raw = "";
    for (let offset = 0; offset < bytes.length; offset += 0x4000) {
      raw += String.fromCharCode(...bytes.subarray(offset, offset + 0x4000));
    }
    return `data:${mime};base64,${btoa(raw)}`;
  }
  return undefined;
}

export async function readTechnicalPromob(file: File) {
  if (!/\.promob$/i.test(file.name)) throw new Error("Selecione um arquivo no formato .promob.");
  if (file.size > 150 * 1024 * 1024) throw new Error("O limite de importação é 150 MB.");
  const archive = openPromobArchive(await file.arrayBuffer());
  const features: Parameters<typeof buildTechnicalBook>[2][number][] = [];
  const partRefs: { ids: readonly string[]; layer: string }[] = [];
  const labels: PrintLabel[] = [];
  const scene = parsePromobXml(await readPromobSceneXml(archive), {
    onPartHierarchy: (index, ids, layer) => { partRefs[index] = { ids, layer }; },
    onPreviewFeature: (feature, panelIndex) => features.push({ feature, panelIndex }),
    onTechnicalLabel: (label) => labels.push(label),
  });

  const pages: PromobPrintPage[] = [];
  const issues: string[] = [];
  const client = new Map<string, string>();
  const clientPath = archive.names.find((name) => /\.dataclient$/i.test(name));
  if (clientPath) {
    try {
      const data = xmlRoot(await archive.readText(clientPath, 256 * 1024), "DATACLIENT");
      for (const field of Array.from(child(data, "FIELDS")?.children ?? [])) {
        const key = field.getAttribute("NAME");
        if (key && ["nomecliente", "observacoes", "rep_contatoempresa"].includes(key)) client.set(key, field.getAttribute("VALUE") ?? "");
      }
    } catch {
      issues.push("Os dados do cliente gravados no Promob não puderam ser lidos.");
    }
  }
  const paths = archive.names.filter((name) => /\.print$/i.test(name)).sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true }));
  for (const path of paths) {
    try {
      const root = xmlRoot(await archive.readText(path, MAX_PRINT_BYTES), "PRINT");
      if (root.getAttribute("ORIENTATION") !== "Paisagem" || root.getAttribute("PAGENAME") !== "A4") {
        throw new Error("Formato de impressão diferente de A4 paisagem.");
      }
      const nodes = printObjects(root);
      const views = nodes.flatMap((node) => {
        const view = node.localName === "VIEWPORT" ? readView(node) : null;
        return view ? [view] : [];
      });
      if (!views.length) throw new Error("Vista de impressão ausente ou incompatível.");
      const dimensions = nodes.flatMap((node) => {
        const dimension = node.localName === "COTA" ? readDimension(node) : null;
        return dimension ? [dimension] : [];
      });
      const fields = printFields(nodes, client);
      let logo: string | undefined;
      try { logo = await readLogo(nodes, archive, path); }
      catch { issues.push(`Marca indisponível na prancha ${root.getAttribute("ID") || pages.length + 1}.`); }
      pages.push({
        id: path, name: fields.environment || root.getAttribute("NAME") || "Prancha Promob",
        fields, views, dimensions, ...(logo && { logo }),
      });
    } catch (cause) {
      issues.push(`${path.split("/").at(-1)} · ${cause instanceof Error ? cause.message : "Não foi possível ler a prancha."}`);
    }
  }
  return {
    book: buildTechnicalBook(scene, file.name, features), pages, scene: { parts: scene.parts, partRefs, labels },
    clientName: client.get("nomecliente"), issues,
  };
}
