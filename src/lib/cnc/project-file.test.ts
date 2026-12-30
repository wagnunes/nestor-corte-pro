import { expect, it } from "vitest";
import { defaultProject, DEFAULT_TOOLS, DEMO_CSV, DEMO_JSON } from "./demo";
import { runNesting } from "./nesting";
import { autoMapHeaders, csvToPieces, parseCsv, parseProjectJson } from "./parser";
import { DEFAULT_COLORS, mergeSources, type ProjectFileData } from "./store";
import { decodeProject, encodeProject } from "./project-file";

function example(): ProjectFileData {
  const project = defaultProject();
  const table = parseCsv(DEMO_CSV);
  const csvPieces = csvToPieces(table, autoMapHeaders(table.headers), "demo.csv");
  const jsonPieces = parseProjectJson(DEMO_JSON, "demo.json").pieces;
  const pieces = mergeSources(csvPieces, jsonPieces);
  return {
    project, pieces, csvPieces, jsonPieces, tools: DEFAULT_TOOLS, colors: DEFAULT_COLORS,
    nesting: runNesting(pieces, project.settings), nestingStale: false, grainYAxisVersion: 2,
    files: [], versions: [], ocrReport: null,
  };
}

it("reabre o plano e suas fontes sem vínculo na nuvem nem liberação de exportação", () => {
  const data = example();
  const state = { ...data, currentProjectId: "cloud", exportUnlocked: true, exportUnlockReason: "x" };
  const raw = encodeProject(state);
  expect(raw).not.toMatch(/currentProjectId|exportUnlock/);
  const copy = decodeProject(raw);
  expect(copy.project.id).not.toBe(data.project.id);
  expect(copy).toEqual({ ...data, project: { ...data.project, id: copy.project.id } });
});

it("exige reprocessamento quando o plano usava sobras reservadas", () => {
  const data = example();
  data.nesting!.sheets[0]!.offcutId = "reserva";
  const copy = decodeProject(encodeProject(data));
  expect(copy.nestingStale).toBe(true);
  expect(copy.nesting!.sheets[0]!.offcutId).toBeUndefined();
});

it("recusa projetos incompletos e versões desconhecidas", () => {
  const file = JSON.parse(encodeProject(example()));
  expect(() => decodeProject("{")).toThrow();
  expect(() => decodeProject("{}")).toThrow();
  expect(() => decodeProject(JSON.stringify({ ...file, version: 2 }))).toThrow(/incompatível/);
  file.data.pieces[0].operations = "erro";
  expect(() => decodeProject(JSON.stringify(file))).toThrow(/operations/);
});
