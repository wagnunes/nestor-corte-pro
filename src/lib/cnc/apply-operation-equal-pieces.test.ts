import { describe, expect, it } from "vitest";
import {
  applyOperationToPieces, applyOperationsToPieces, matchingPieces, previewOperationApplication, sameMachining,
} from "./apply-operation-equal-pieces";
import type { CNCOperation, Piece } from "./types";

function piece(id: string, overrides: Partial<Piece> = {}): Piece {
  return {
    id, code: `COD-${id}`, name: `Peça ${id}`,
    width: 100, height: 20, thickness: 18, material: "MDF Branco",
    quantity: 1, grainDirection: "none", rotationLocked: false,
    edgeBanding: { top: false, bottom: false, left: false, right: false },
    face: "TOP", operations: [],
    origin: { file: "teste", line: null, jsonPath: null },
    ...overrides,
  };
}
function channel(overrides: Partial<CNCOperation> = {}): CNCOperation {
  return {
    id: "canal-origem", pieceId: "a", type: "CHANNEL", x: 10, y: 3,
    width: 80, height: 5, depth: 4, diameter: null, angle: null,
    face: "TOP", tool: null, metadata: { origem: "entrada manual" },
    ...overrides,
  };
}
function ids() {
  let value = 0;
  return () => `new-op-${++value}`;
}

describe("aplicar operação em todas as peças iguais", () => {
  it("agrupa mesmo comprimento, largura, espessura e material, mesmo com códigos diferentes", () => {
    const pieces = [
      piece("a"), piece("b", { code: "999", quantity: 6 }),
      piece("c", { material: "  mdf branco  " }),
      piece("rot", { width: 20, height: 100 }),
      piece("thick", { thickness: 25 }),
      piece("other", { material: "MDF Preto" }),
      piece("long", { width: 100.001 }),
    ];
    expect(matchingPieces(pieces, "a").map((p) => p.id)).toEqual(["a", "b", "c"]);
  });

  it("não considera dimensões ausentes ou materiais vazios iguais", () => {
    const items = [piece("a", { width: null }), piece("b", { width: null })];
    expect(matchingPieces(items, "a")).toEqual([]);
    expect(matchingPieces([piece("a", { material: " " }), piece("b", { material: " " })], "a")).toEqual([]);
  });

  it("copia um canal em todas as peças com ID de operação e pieceId exclusivos", () => {
    const pieces = [piece("a"), piece("b"), piece("c", { width: 20, height: 100 })];
    const operation = channel();
    const applied = applyOperationToPieces(pieces, "a", operation, "equal", ids());
    expect(applied.added).toBe(2);
    expect(applied.skipped).toBe(0);
    expect(applied.affectedCodes).toEqual(["COD-a", "COD-b"]);
    expect(applied.pieces[0]?.operations).toHaveLength(1);
    expect(applied.pieces[1]?.operations).toHaveLength(1);
    expect(applied.pieces[2]?.operations).toHaveLength(0);
    expect(applied.pieces[0]?.operations[0]).toMatchObject({ id: "new-op-1", pieceId: "a", type: "CHANNEL", x: 10, y: 3, width: 80, height: 5, depth: 4 });
    expect(applied.pieces[1]?.operations[0]).toMatchObject({ id: "new-op-2", pieceId: "b" });
    expect(applied.pieces[0]?.operations[0]?.metadata).not.toBe(applied.pieces[1]?.operations[0]?.metadata);
    expect(pieces[0]?.operations).toHaveLength(0); // imutável
  });

  it("opção padrão altera apenas a peça selecionada", () => {
    const res = applyOperationToPieces([piece("a"), piece("b")], "a", channel(), "selected", ids());
    expect(res.added).toBe(2);
    expect(res.pieces[0]?.operations).toHaveLength(1);
    expect(res.pieces[1]?.operations).toHaveLength(1);
  });

  it("não duplica operação já existente, mesmo se veio de outra fonte", () => {
    const existing = channel({ id: "importada", pieceId: "b", tool: "Ø6", metadata: { source: "rhex" } });
    expect(sameMachining(channel(), existing)).toBe(true);
    const pieces = [piece("a"), piece("b", { operations: [existing] })];
    const preview = previewOperationApplication(pieces, "a", channel(), "equal");
    expect(preview.pending.map((p) => p.id)).toEqual(["a"]);
    expect(preview.skipped.map((p) => p.id)).toEqual(["b"]);
    const once = applyOperationToPieces(pieces, "a", channel(), "equal", ids());
    expect(once.added).toBe(1);
    expect(once.skipped).toBe(1);
    const twice = applyOperationToPieces(once.pieces, "a", channel(), "equal", ids());
    expect(twice.added).toBe(0);
    expect(twice.skipped).toBe(2);
    expect(twice.pieces).toBe(once.pieces); // sem modificação e sem novo Desfazer
  });

  it("profundidades e faces diferentes são operações diferentes", () => {
    expect(sameMachining(channel({ depth: 4 }), channel({ depth: 5 }))).toBe(false);
    expect(sameMachining(channel({ face: "TOP" }), channel({ face: "BOTTOM" }))).toBe(false);
    expect(sameMachining(channel({ x: 10 }), channel({ x: 11 }))).toBe(false);
  });

  it("Face B pode ser replicada, mantendo exportação CNC condicionada ao giro da chapa", () => {
    const p = [piece("a"), piece("b")];
    const res = applyOperationToPieces(p, "a", channel({ face: "BOTTOM" }), "equal", ids());
    expect(res.added).toBe(1);
    expect(res.pieces[0]?.operations).toHaveLength(1);
    expect(res.pieces[1]?.operations).toHaveLength(0);
  });

  it("não copia operações quando a peça de origem não existe", () => {
    const p = [piece("a")];
    const res = applyOperationToPieces(p, "inexistente", channel(), "equal", ids());
    expect(res.added).toBe(0);
    expect(res.pieces).toBe(p);
  });
});

describe("gabarito e operações de qualquer face em peças semelhantes", () => {
  it("copia operações da Face B sem alterar a regra de exportação", () => {
    const op = channel({ face: "BOTTOM" });
    const result = applyOperationToPieces([piece("a"), piece("b")], "a", op, "equal", ids());
    expect(result.added).toBe(2);
    expect(result.pieces.map(p => p.operations[0]?.face)).toEqual(["BOTTOM", "BOTTOM"]);
  });
  it("aplica várias furações do gabarito sem duplicar as existentes", () => {
    const first = channel({ type: "BLIND_HOLE", x: 10, width: null, height: null, diameter: 35 });
    const second = channel({ type: "BLIND_HOLE", x: 90, width: null, height: null, diameter: 35 });
    const a = piece("a");
    const b = piece("b", { operations: [{ ...first, id: "original", pieceId: "b" }] });
    const result = applyOperationsToPieces([a, b], "a", [first, second], "equal", ids());
    expect(result.added).toBe(3);
    expect(result.skipped).toBe(1);
    expect(result.pieces[0]?.operations).toHaveLength(2);
    expect(result.pieces[1]?.operations).toHaveLength(2);
    expect(result.affectedCodes).toEqual(["COD-a", "COD-b"]);
  });
});
