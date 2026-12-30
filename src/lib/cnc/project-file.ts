import { z } from "zod";
import { pieceSchema } from "./piece-file";
import type { ProjectFileData } from "./store";

const format = "nestor-corte-pro.project";
const n = z.number().finite();
const s = z.string();
const b = z.boolean();
const piece = pieceSchema.extend({
  code: s, width: n.nullable(), height: n.nullable(), thickness: n.nullable(),
  grainGroup: z.object({ id: s, order: n }).optional(),
}).passthrough();
const sheet = z.object({
  index: n, width: n.positive(), height: n.positive(), material: s.nullable(),
  thickness: n.nullable(), usedArea: n, usableArea: n, utilization: n, offcutId: s.optional(),
  items: z.array(z.object({
    instanceId: s, pieceId: s, code: s, x: n, y: n, width: n, height: n,
    rotation: n.refine(v => [0, 90, 180, 270].includes(v)), copyIndex: n,
  }).passthrough()),
}).passthrough();
const snapshot = z.object({
  project: z.object({
    id: s, name: s, client: s, projectRef: s, responsible: s, date: s, notes: s, version: n,
    replacementOf: z.object({ name: s, projectId: s.nullable() }).optional(),
    settings: z.object({
      sheet: z.object({ width: n, height: n, gap: n, margin: n, material: s, thickness: n.nullable() }).passthrough(),
      unit: z.literal("mm"), origin: z.literal("bottom-left"), scale: z.literal("1:1"),
      precision: n, allowRotation: b, grainMandatory: b, defaultToolDiameter: n,
      dogbone: z.enum(["OFF", "AUTO", "MANUAL"]),
    }).passthrough(),
  }).passthrough(),
  pieces: z.array(piece), csvPieces: z.array(piece), jsonPieces: z.array(piece),
  tools: z.array(z.object({ id: s, name: s, type: s, diameter: n, length: n, radius: n, application: s }).passthrough()),
  colors: z.object({ CORTE: s, FURO: s, RASGO: s, POCKET: s, MARCACAO: s, VEIO: s }),
  nesting: z.object({
    sheets: z.array(sheet), totalPieces: n, averageUtilization: n, createdAt: s,
    unplaced: z.array(z.object({ pieceId: s, code: s, reason: s })),
  }).passthrough().nullable(),
  nestingStale: b, grainYAxisVersion: z.literal(2),
  versions: z.array(z.object({ version: n, createdAt: s, author: s, changes: s, pieceCount: n, sheetCount: n, utilization: n })),
  files: z.array(z.object({ name: s, kind: z.enum(["CSV", "JSON"]), size: n, at: s })),
  ocrReport: z.object({ file: s, method: s, at: s, issues: z.array(z.object({}).passthrough()), counts: z.record(n), blocking: b }).nullable(),
});

function validated(input: unknown): ProjectFileData {
  const result = snapshot.safeParse(input);
  if (!result.success) throw new Error("Dados de projeto inválidos em " + result.error.issues[0]?.path.join("."));
  // Mantém apenas os campos do projeto. Credenciais, vínculo na nuvem e liberações ficam fora.
  return result.data as ProjectFileData;
}

export function encodeProject(data: ProjectFileData): string {
  return JSON.stringify({ format, version: 1, data: validated(data) });
}

export function decodeProject(content: string): ProjectFileData {
  let file;
  try { file = JSON.parse(content); }
  catch { throw new Error("Arquivo de projeto incompleto ou corrompido."); }
  if (file?.format !== format) throw new Error("Selecione um projeto Nestor (.ncpprojeto).");
  if (file.version !== 1) throw new Error("Versão de projeto incompatível.");
  const data = validated(file.data);
  data.project.id = "local_" + crypto.randomUUID();
  if (data.project.replacementOf) data.project.replacementOf.projectId = null;
  // Reservas de estoque pertencem ao projeto de origem.
  for (const sheet of data.nesting?.sheets ?? []) {
    if (sheet.offcutId) {
      delete sheet.offcutId;
      data.nestingStale = true;
    }
  }
  return data;
}
