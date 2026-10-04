/** Importa ferramentas de um banco .vtdb (Vectric) lido direto do computador do usuário. */
import initSqlJs from "sql.js";
import type { CncTool } from "./types";

/** WASM servido como asset público — nunca importar .wasm de src/ (quebra o bundle do servidor). */
const WASM_URL = "/wasm/sql-wasm.wasm";

export interface VtdbToolRow {
  name: string;
  diameter: number;
  numFlutes: number | null;
  toolType: number;
}

/** Extrai código numérico embutido no nome (ex.: "BROCA 5MM 202" → 202, "BROCA 5MM T23" → 23). */
function toolNumberOf(name: string, used: Set<number>): number {
  const m = name.match(/(?:^|[^\d])(\d{1,4})\s*$/);
  let n = m ? Number(m[1]) : 0;
  if (n <= 0 || used.has(n)) {
    n = Math.max(0, ...used) + 1;
    while (used.has(n)) n++;
  }
  return n;
}

/** Defaults de avanço/rotação por tipo (o .vtdb não armazena esses valores). */
function defaultsFor(row: VtdbToolRow): Pick<CncTool, "spindle" | "feed" | "plungeFeed"> {
  const d = row.diameter;
  const isDrill = /broca|drill/i.test(row.name);
  if (isDrill) {
    if (d >= 30) return { spindle: 6000, feed: 400, plungeFeed: 400 };
    if (d >= 12) return { spindle: 12000, feed: 500, plungeFeed: 500 };
    return { spindle: 16000, feed: 600, plungeFeed: 600 };
  }
  if (d >= 30) return { spindle: 12000, feed: 3000, plungeFeed: 400 };
  if (d >= 8) return { spindle: 16000, feed: 4000, plungeFeed: 500 };
  return { spindle: 18000, feed: 3000, plungeFeed: 500 };
}

/** Converte linhas do banco .vtdb em ferramentas CNC (função pura, testável). */
export function toolsFromRows(rows: VtdbToolRow[]): CncTool[] {
  const used = new Set<number>();
  const tools: CncTool[] = [];
  for (const row of rows) {
    if (!row.name || !Number.isFinite(row.diameter) || row.diameter <= 0) continue;
    const number = toolNumberOf(row.name.toUpperCase(), used);
    used.add(number);
    tools.push({ number, description: row.name.toUpperCase(), diameter: row.diameter, passDepth: 0, ...defaultsFor(row) });
  }
  if (!tools.length) throw new Error("Nenhuma ferramenta válida encontrada no arquivo.");
  return tools.sort((a, b) => a.number - b.number);
}

/** Mescla ferramentas importadas com as existentes, resolvendo números repetidos. */
export function mergeTools(existing: CncTool[], imported: CncTool[]): CncTool[] {
  const used = new Set(existing.map((t) => t.number));
  const merged = [...existing];
  for (const tool of imported) {
    let number = tool.number;
    if (used.has(number)) {
      number = Math.max(0, ...used) + 1;
      while (used.has(number)) number++;
    }
    used.add(number);
    merged.push({ ...tool, number });
  }
  return merged.sort((a, b) => a.number - b.number);
}

export async function parseVtdb(file: File): Promise<CncTool[]> {
  const SQL = await initSqlJs({ locateFile: () => WASM_URL });
  const buf = new Uint8Array(await file.arrayBuffer());
  const db = new SQL.Database(buf);
  try {
    const res = db.exec(
      `SELECT name_format, diameter, num_flutes, tool_type FROM tool_geometry WHERE diameter IS NOT NULL AND diameter > 0 ORDER BY name_format`,
    );
    const table = res[0];
    if (!table) throw new Error("Nenhuma ferramenta encontrada no arquivo (tabela tool_geometry vazia).");
    const rows: VtdbToolRow[] = table.values.map(([nameRaw, diaRaw, flutesRaw, typeRaw]) => ({
      name: String(nameRaw).trim(),
      diameter: Number(diaRaw),
      numFlutes: flutesRaw == null ? null : Number(flutesRaw),
      toolType: Number(typeRaw),
    }));
    return toolsFromRows(rows);
  } finally {
    db.close();
  }
}
