/**
 * Leitor de INVENTÁRIO de projetos iCut (.cutplanning), sem executar a máquina.
 * Reconhece 18 marcadores observados em 9 arquivos reais, inclusive P/RP,
 * variantes * e .cut.data (informações de etiqueta). Apenas inspeciona:
 * NÃO converte os comandos em movimento nem homologa o controlador.
 */
const ROOT = "com.geeksystem.cutplanning.cutplan";
const MATERIAL = ROOT + ".material";
const PROGRAM = MATERIAL + ".program";
const CUT = PROGRAM + ".cut";
const DATA = CUT + ".data";
const KNOWN = new Set(["RY","RX","RP","RU","RV","RS","X","Y","P","U","V","S","X*","Y*","P*","U*","V*","S*"]);

export type IcutCodeSummary = Record<string, number>;
export interface IcutMaterialSummary {
  code: string; description: string; type: string;
  thickness: number; width: number; length: number;
  programCount: number; programCopies: number; cutCount: number; cutDataCount: number;
  commands: IcutCodeSummary;
  refilosX: number[]; refilosY: number[]; kerfMarkers: number[];
}
export interface IcutCatalog {
  projectCode: string; version: string;
  materialCount: number; programCount: number; programCopies: number;
  cutCount: number; cutDataCount: number;
  commands: IcutCodeSummary; materials: IcutMaterialSummary[];
  unknownCommands: string[];
}

const escaped = (x: string) => x.replace(/[^A-Za-z0-9_]/g, "\\$&");
function attributes(text: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const m of text.matchAll(/([A-Za-z][\w.-]*)\s*=\s*"([^"]*)"/g)) {
    if (m[1] !== undefined && m[2] !== undefined) result[m[1]] = m[2];
  }
  return result;
}
function num(a: Record<string, string>, key: string): number {
  const raw = a[key], n = Number(raw);
  if (raw === undefined || raw.trim() === "" || !Number.isFinite(n))
    throw new Error("XML iCut: valor ausente/inválido em " + key);
  return n;
}
type Block = { attrs: Record<string, string>; body: string };
function blocks(xml: string, tag: string): Block[] {
  const name = escaped(tag);
  const rx = new RegExp("<" + name + "\\s+([^>]*?)>([\\s\\S]*?)<\\/" + name + "\\s*>", "g");
  const result = [...xml.matchAll(rx)].map((m) => ({ attrs: attributes(m[1] ?? ""), body: m[2] ?? "" }));
  const opens = [...xml.matchAll(new RegExp("<" + name + "(?=\\s)", "g"))].length;
  if (result.length !== opens) throw new Error("XML iCut: estrutura incompleta em " + tag);
  return result;
}
type CutInfo = { command: string; hasData: boolean };
function cuts(xml: string): CutInfo[] {
  const name = escaped(CUT);
  const rx = new RegExp("<" + name + "\\s+([^>]*?)(?:\\/\\s*>|>([\\s\\S]*?)<\\/" + name + "\\s*>)", "g");
  const found = [...xml.matchAll(rx)];
  const opens = [...xml.matchAll(new RegExp("<" + name + "(?=\\s)", "g"))].length;
  if (found.length !== opens) throw new Error("XML iCut: registros cut incompletos.");
  return found.map((m) => {
    const a = attributes(m[1] ?? "");
    const type = a["type"]?.trim();
    if (!type) throw new Error("XML iCut: corte sem tipo.");
    num(a, "value");
    num(a, "quantity");
    const inner = m[2] ?? "";
    const drx = new RegExp("<" + escaped(DATA) + "\\s+[^>]*\\/\\s*>", "g");
    const data = [...inner.matchAll(drx)];
    if (inner.replace(drx, "").trim()) throw new Error("XML iCut: dados de corte não reconhecidos.");
    for (const d of data) {
      const fields = attributes(d[0]!);
      num(fields, "quantity");
      num(fields, "template");
    }
    return { command: type, hasData: data.length > 0 };
  });
}
function count(values: CutInfo[]): IcutCodeSummary {
  const result: IcutCodeSummary = {};
  for (const item of values) result[item.command] = (result[item.command] ?? 0) + 1;
  return result;
}
const distinct = (items: number[]) => [...new Set(items.map((v) => Number(v.toFixed(3))))].sort((a,b) => a-b);

/** Os números RY/RX/RU/... são RELATADOS, não interpretados como geometria homologada. */
export function inspectScmIcutCatalog(xml: string): IcutCatalog {
  if (xml.length < 150 || xml.length > 3_000_000)
    throw new Error("Arquivo .cutplanning ausente ou excessivo (limite de 3 MB).");
  if (/<!DOCTYPE|<!ENTITY|<script\b/i.test(xml))
    throw new Error("XML com DTD/entidades/script não permitido.");
  const rootTag = escaped(ROOT);
  const root = xml.trim().match(new RegExp("^(?:<\\?xml[^>]*>\\s*)?<" + rootTag + "\\s+([^>]*?)>([\\s\\S]*)<\\/" + rootTag + "\\s*>$"));
  if (!root) throw new Error("Raiz CutPlanning/iCut não reconhecida.");
  const head = attributes(root[1] ?? "");
  const sections = blocks(root[2] ?? "", MATERIAL);
  if (!sections.length) throw new Error("XML iCut sem material.");
  const materials: IcutMaterialSummary[] = [];
  const unknown = new Set<string>();
  let totalPrograms = 0, totalCuts = 0, totalData = 0, totalCopies = 0;
  const allCuts: CutInfo[] = [];
  for (const section of sections) {
    const a = section.attrs;
    const width = num(a, "width"), length = num(a, "lenght"), thickness = num(a, "thickness");
    if (![width,length,thickness].every(v => v > 0))
      throw new Error("XML iCut: dimensões de material inválidas.");
    const programs = blocks(section.body, PROGRAM);
    let copiesCount = 0, dataCount = 0;
    const commands: CutInfo[] = [], ry: number[] = [], rx: number[] = [], ruvs: number[] = [];
    for (const program of programs) {
      if (Math.abs(num(program.attrs,"width")-width)>0.011 ||
          Math.abs(num(program.attrs,"lenght")-length)>0.011 ||
          Math.abs(num(program.attrs,"thickness")-thickness)>0.011)
        throw new Error("Dimensões diferentes entre programa e material iCut.");
      const copies = num(program.attrs, "quantity");
      if (!Number.isInteger(copies) || copies < 0 || copies > 10000)
        throw new Error("XML iCut: quantidade inválida de programas.");
      copiesCount += copies;
      const parsed = cuts(program.body);
      for (const item of parsed) {
        if (!KNOWN.has(item.command)) unknown.add(item.command);
        commands.push(item);
        if (item.hasData) dataCount++;
      }
      // Não confundir comandos de refilo em fases distintas com medidas fixas.
      const marker = new RegExp("<" + escaped(CUT) + "\\s+([^>]*?)(?:\\/\\s*>|>)", "g");
      for (const node of program.body.matchAll(marker)) {
        const fields = attributes(node[1] ?? "");
        const type = fields["type"], value = num(fields, "value");
        if (type === "RY") ry.push(value);
        else if (type === "RX") rx.push(value);
        else if (type === "RU" || type === "RV" || type === "RS") ruvs.push(value);
      }
    }
    materials.push({
      code: a["code"] ?? "", description: a["description"] ?? "", type: a["type"] ?? "",
      thickness, width, length, programCount: programs.length,
      programCopies: copiesCount, cutCount: commands.length, cutDataCount: dataCount,
      commands: count(commands), refilosX: distinct(ry), refilosY: distinct(rx),
      kerfMarkers: distinct(ruvs),
    });
    totalPrograms += programs.length; totalCuts += commands.length;
    totalCopies += copiesCount; totalData += dataCount; allCuts.push(...commands);
  }
  if (!totalPrograms || !totalCuts) throw new Error("XML iCut sem programas/cortes.");
  return {
    projectCode: head["code"] ?? "", version: head["version"] ?? "",
    materialCount: materials.length, programCount: totalPrograms,
    programCopies: totalCopies, cutCount: totalCuts, cutDataCount: totalData,
    commands: count(allCuts), materials, unknownCommands: [...unknown].sort(),
  };
}