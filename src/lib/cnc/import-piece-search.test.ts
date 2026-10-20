import { describe, expect, it } from "vitest";
import { searchImportedPiecesByCode } from "./import-piece-search";
import { parseCorteCloud } from "./cortecloud";

describe("busca por código no JSON CorteCloud", () => {
  const pieces = parseCorteCloud({ parts: [
    { c: 600, l: 400, complement: 6245, function: "!PTA_NORMAL", material: "MDF 18mm" },
    { c: 500, l: 300, complement: "9457", function: "!FRT_GAV_NORMAL", material: "MDF 18mm" },
  ] }, "teste.json").pieces;
  it("interpreta complement numérico 6245 como código", () => {
    expect(pieces[0]!.code).toBe("6245");
    expect(searchImportedPiecesByCode(pieces, "6245")).toHaveLength(1);
  });
  it("aceita código textual e pesquisa parcial", () => {
    expect(searchImportedPiecesByCode(pieces, "  945  ").map(p => p.code)).toEqual(["9457"]);
  });
  it("busca vazia retorna todas as peças", () => {
    expect(searchImportedPiecesByCode(pieces, "")).toHaveLength(2);
  });
  it("código inexistente não retorna peças", () => {
    expect(searchImportedPiecesByCode(pieces, "999999")).toEqual([]);
  });
});
