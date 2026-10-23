import { describe, expect, it } from "vitest";
import { parseF4g } from "./f4g-import";
import { mergeF4gWithSheet, parseF4gSheet } from "./f4g-sheet";
import { buildLabels } from "./labels";
import type { NestingResult, Piece, Project } from "./types";

const project = {
  name: "Lote Gael e Laura", client: "Cliente",
  settings: { sheet: { width: 1840, height: 2740, gap: 7, margin: 0 } },
} as Project;

function importedPieces(): Piece[] {
  const rows = parseF4gSheet('ProgramName\tLabelInfo1\n210420.f4g\tprojeto="572933-Suíte Gael"\n211356.f4g\tprojeto="572934-Suíte Laura"');
  return [...rows.values()].map((row) => mergeF4gWithSheet(
    parseF4g("[header]\nl=400\nh=300\nt=18\n[/header]", row.program).piece,
    row, [],
  ));
}

describe("projeto individual nas etiquetas Felder F4G", () => {
  it("associa 210420 a Gael e 211356 a Laura sem depender de usinagens", () => {
    const pieces = importedPieces();
    expect(pieces.every((p) => p.operations.length === 0)).toBe(true);
    const restored: Piece[] = JSON.parse(JSON.stringify(pieces));
    expect(buildLabels(project, restored, null).map((l) => [l.code, l.project])).toEqual([
      ["210420", "572933-Suíte Gael"], ["211356", "572934-Suíte Laura"],
    ]);
    expect(project.name).toBe("Lote Gael e Laura");
  });

  it("mantém o projeto individual quando as peças estão no nesting", () => {
    const pieces = importedPieces();
    const nesting = { sheets: [{ index: 1, width: 1840, height: 2740, material: "MDF", thickness: 18,
      items: pieces.map((p, i) => ({ pieceId: p.id, instanceId: String(i), copyIndex: 1, x: i * 500, y: 0, width: 400, height: 300, rotation: 0 })),
    }] } as NestingResult;
    const labels = buildLabels(project, pieces, nesting).filter((l) => l.module !== "SOBRA");
    expect(labels.map((l) => l.project)).toEqual(["572933-Suíte Gael", "572934-Suíte Laura"]);
  });

  it("preserva o projeto geral para outros importadores e F4G sem projeto individual", () => {
    const pieces = importedPieces();
    const first = pieces[0];
    if (!first) throw new Error("Peça de teste ausente");
    const other = { ...first, origin: { ...first.origin, file: "pecas.json" } };
    const absent = { ...first, felderLabelProject: null };
    expect(buildLabels(project, [other, absent], null).map((l) => l.project)).toEqual([
      "Lote Gael e Laura", "Lote Gael e Laura",
    ]);
  });
});