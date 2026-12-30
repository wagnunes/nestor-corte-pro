import { exportPieceFile, importPieceFile, importPieceFiles } from "./piece-file";
import { describe, expect, it } from "vitest";
import { duplicatePiece, nextDuplicatedPieceCode } from "./duplicate-piece";
import type { Piece } from "./types";

const original: Piece = {
  id: "original-id", code: "ARM-01", name: "Lateral",
  material: "Carvalho", thickness: 18, width: 700, height: 400,
  quantity: 2, grainDirection: "vertical", rotationLocked: true,
  edgeBanding: { top: true, bottom: false, left: true, right: false },
  edgeTapes: { top: "Carvalho", bottom: null, left: "Carvalho", right: null },
  module: { number: "M-7", description: "Armário" },
  face: "TOP",
  contour: [{ x: 0, y: 0 }, { x: 700, y: 0 }, { x: 700, y: 400 }],
  operations: [{
    id: "drill-1", pieceId: "original-id", type: "HOLE",
    x: 42, y: 18, width: null, height: null, diameter: 5, depth: 12,
    angle: 0, face: "TOP", tool: "T5",
    metadata: { reference: "G81", measured: 12 },
  }],
  f4gManualResolutionHistory: [{
    at: "2026-11-01T09:00:00.000Z", action: "CONVERTED",
    operationId: "drill-1", originalType: "CUSTOM",
    originalCommandType: "G81", originalCommand: "G81 X42 Y18",
    sourceFile: "lote.f4g", sourceLine: 10, convertedType: "HOLE",
  }],
  origin: { file: "lote.f4g", line: 20, jsonPath: "$.pieces[0]" },
};

const idFactory = () => {
  let i = 0;
  return () => String(++i);
};

describe("duplicar peça no editor", () => {
  it("gera código exclusivo, sem distinguir maiúsculas/minúsculas", () => {
    expect(nextDuplicatedPieceCode("ARM-01", [original])).toBe("ARM-01-COPIA");
    expect(nextDuplicatedPieceCode("ARM-01", [
      original, { ...original, code: "arm-01-copia" },
      { ...original, code: "ARM-01-COPIA-2" },
    ])).toBe("ARM-01-COPIA-3");
  });

  it("copia dimensões, material, veio, fitas, quantidade, módulo e contorno", () => {
    const copy = duplicatePiece(original, [original], idFactory());
    expect(copy.id).not.toBe(original.id);
    expect(copy.code).toBe("ARM-01-COPIA");
    expect(copy.name).toBe(original.name);
    expect(copy.material).toBe(original.material);
    expect(copy.width).toBe(original.width);
    expect(copy.height).toBe(original.height);
    expect(copy.quantity).toBe(2);
    expect(copy.grainDirection).toBe("vertical");
    expect(copy.rotationLocked).toBe(true);
    expect(copy.edgeBanding).toEqual(original.edgeBanding);
    expect(copy.edgeTapes).toEqual(original.edgeTapes);
    expect(copy.module).toEqual(original.module);
    expect(copy.contour).toEqual(original.contour);
    expect(copy.origin.line).toBeNull();
    expect(copy.origin.jsonPath).toBeNull();
  });

  it("duplica operações com ID e pieceId novos mantendo coordenadas e parâmetros CNC", () => {
    const copy = duplicatePiece(original, [original], idFactory());
    expect(copy.operations).toHaveLength(1);
    expect(copy.operations[0]!.id).not.toBe(original.operations[0]!.id);
    expect(copy.operations[0]!.pieceId).toBe(copy.id);
    expect(copy.operations[0]).toMatchObject({
      x: 42, y: 18, diameter: 5, depth: 12, face: "TOP", type: "HOLE", tool: "T5",
      metadata: { reference: "G81", measured: 12 },
    });
    expect(copy.f4gManualResolutionHistory?.[0]?.operationId).toBe(copy.operations[0]!.id);
  });

  it("edições na cópia não modificam a peça original, suas fitas ou usinagens", () => {
    const copy = duplicatePiece(original, [original], idFactory());
    copy.edgeBanding.top = false;
    copy.edgeTapes!.left = "Nova fita";
    copy.module!.description = "Outro módulo";
    copy.contour![0]!.x = 25;
    copy.operations[0]!.metadata["reference"] = "alterado";
    copy.f4gManualResolutionHistory![0]!.sourceLine = 50;
    expect(original.edgeBanding.top).toBe(true);
    expect(original.edgeTapes?.left).toBe("Carvalho");
    expect(original.module?.description).toBe("Armário");
    expect(original.contour?.[0]?.x).toBe(0);
    expect(original.operations[0]!.metadata["reference"]).toBe("G81");
    expect(original.f4gManualResolutionHistory?.[0]?.sourceLine).toBe(10);
  });

  it("duas duplicações seguidas geram códigos e IDs distintos", () => {
    const makeId = idFactory();
    const first = duplicatePiece(original, [original], makeId);
    const second = duplicatePiece(original, [original, first], makeId);
    expect(first.code).toBe("ARM-01-COPIA");
    expect(second.code).toBe("ARM-01-COPIA-2");
    expect(first.id).not.toBe(second.id);
    expect(first.operations[0]!.id).not.toBe(second.operations[0]!.id);
  });
});

describe("Transferência de peças Nestor entre projetos", () => {
  it("preserva a geometria, as fitas e o histórico com novos identificadores", () => {
    const file = exportPieceFile({ ...original, grainGroup: { id: "grupo", order: 1 } });
    const imported = importPieceFile(file, []);
    expect(imported.id).not.toBe(original.id);
    expect(imported.grainGroup).toBeUndefined();
    const opId = imported.operations[0]!.id;
    expect(opId).not.toBe(original.operations[0]!.id);
    expect(imported).toEqual({
      ...original, id: imported.id,
      operations: [{ ...original.operations[0], id: opId, pieceId: imported.id }],
      f4gManualResolutionHistory: [{ ...original.f4gManualResolutionHistory![0], operationId: opId }],
    });
  });

  it("não substitui códigos existentes ao importar novamente", () => {
    const file = exportPieceFile(original);
    const first = importPieceFile(file, [{ ...original, code: "arm-01" }]);
    expect(first.code).toBe("ARM-01-COPIA");
    expect(importPieceFile(file, [first, original]).code).toBe("ARM-01-COPIA-2");
  });

  it("rejeita arquivos incompletos, formatos desconhecidos e operações inválidas", () => {
    const data = JSON.parse(exportPieceFile(original));
    for (const file of ["{", "{}", JSON.stringify({ ...data, version: 2 })])
      expect(() => importPieceFile(file, [])).toThrow();
    data.piece.operations[0].x = "abc";
    expect(() => importPieceFile(JSON.stringify(data), [])).toThrow(/operations.0.x/);
  });
});

it("reserva códigos no projeto e no lote na ordem dos arquivos", async () => {
  const file = new File([exportPieceFile(original)], "lateral.ncppeca");
  const other = new File([exportPieceFile({ ...original, code: "B" })], "B.ncppeca");
  const batch = await importPieceFiles([file, other, file], [original]);
  expect(batch.map(p => p.code)).toEqual(["ARM-01-COPIA", "B", "ARM-01-COPIA-2"]);
  expect(new Set(batch.map(p => p.id)).size).toBe(3);
  expect(new Set(batch.map(p => p.operations[0]!.id)).size).toBe(3);
});

it("rejeita o lote inteiro e identifica os arquivos inválidos", async () => {
  const project = [original];
  const files = [new File([exportPieceFile(original)], "ok.ncppeca"),
    new File(["{"], "a.ncppeca"), new File(["{}"], "b.ncppeca")];
  await expect(importPieceFiles(files, project)).rejects.toThrow(/a.ncppeca.*\nb.ncppeca/);
  expect(project).toEqual([original]);
});
