import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TapExportBlockers } from "@/components/cnc/TapExportBlockers";
import { exportSheetTap } from "./cnc/cnc-exporter";
import { defaultProject } from "./demo";
import { evaluateManufacturingGate } from "./manufacturing-gate";
import type { NestingResult, Piece } from "./types";

const make = () => {
  const settings = defaultProject().settings;
  settings.sheet = { ...settings.sheet, width: 500, height: 500, margin: 15, gap: 7, thickness: 18 };
  const piece: Piece = {
    id: "p1", code: "P1", name: "PECA", width: 100, height: 100,
    thickness: 18, material: "MDF", quantity: 1, grainDirection: "none",
    rotationLocked: false, edgeBanding: { top: false, bottom: false, left: false, right: false },
    face: "TOP", origin: { file: "test", line: 1, jsonPath: null }, operations: [],
  };
  const nesting: NestingResult = {
    sheets: [{ index: 1, width: 500, height: 500, thickness: 18, material: "MDF",
      items: [{ instanceId: "p1#1", pieceId: "p1", code: "P1", x: 15, y: 15, width: 100, height: 100, rotation: 0, copyIndex: 1 }],
      usedArea: 10000, usableArea: 220900, utilization: 4.53 }],
    unplaced: [], totalPieces: 1, averageUtilization: 4.53, createdAt: "",
  };
  return { pieces: [piece], settings, nesting };
};

describe("manufacturing gate", () => {
  it("permite uma chapa válida", () => {
    expect(evaluateManufacturingGate(make()).canExport).toBe(true);
  });
  it("localiza um RECESS fora da peça por ID, mesmo com código repetido em outra chapa", () => {
    const data = make();
    const piece = data.pieces[0]!;
    const first = data.nesting.sheets[0]!;
    const validTwin = { ...piece, id: "p2", operations: [] };
    data.pieces.push(validTwin);
    piece.operations.push({
      id: "recess", pieceId: piece.id, type: "RECESS", x: 110, y: 20,
      width: 15, height: 30, diameter: null, depth: 3, angle: null,
      face: "TOP", tool: null, metadata: {},
    });
    data.nesting.sheets.unshift({
      ...first, index: 8, materialIndex: 2,
      items: [{ ...first.items[0]!, instanceId: "p2#1", pieceId: validTwin.id }],
    });
    data.nesting.totalPieces++;
    const gate = evaluateManufacturingGate(data);
    const blockedSheet = exportSheetTap(first, data.pieces, data.settings);
    expect(gate.canExport).toBe(false);
    expect(blockedSheet.text).toBeNull();
    expect(gate.blockers).toEqual([
      expect.objectContaining({ code: "OP_OUTSIDE", pieceId: "p1", pieceCode: "P1", operationId: "recess" }),
    ]);
    const html = renderToStaticMarkup(createElement(TapExportBlockers, {
      blockers: gate.blockers,
      results: [{ sheet: data.nesting.sheets[0]!, issues: [] }, blockedSheet],
      pieces: data.pieces,
      onSelectSheet: () => {},
      onEditPiece: () => {},
    }));
    expect(html).toContain("Peça P1 — PECA");
    expect(html).toContain("Chapa MDF 18mm 01");
    expect(html).not.toContain("Chapa MDF 18mm 02");
    expect(html).toContain("X 110 mm");
    expect(html).toContain("Profundidade 3 mm");
    expect(html.match(/totalmente fora da peça/g)).toHaveLength(1);
    expect(html).toContain("Exportação bloqueada · 4 pendências");
    expect(html).toContain("Nenhuma geometria válida para usinar nesta chapa.");
  });

  it("apresenta bloqueios do pós-processador mesmo com o projeto aprovado", () => {
    const data = make();
    const result = exportSheetTap(data.nesting.sheets[0]!, data.pieces, {
      ...data.settings, cnc: { ...data.settings.cnc!, activePostId: "ausente" },
    });
    const gate = evaluateManufacturingGate(data);
    expect(gate.canExport).toBe(true);
    expect(result.text).toBeNull();
    const html = renderToStaticMarkup(createElement(TapExportBlockers, {
      blockers: gate.blockers,
      results: [result],
      pieces: data.pieces,
      onSelectSheet: () => {},
      onEditPiece: () => {},
    }));
    expect(html).toContain("Chapa MDF 18mm 01");
    expect(html).toContain("Pós-processador selecionado não encontrado");
  });
  it("bloqueia nesting desatualizado", () => {
    const v = evaluateManufacturingGate({ ...make(), nestingStale: true });
    expect(v.blockers.some((b) => b.code === "NESTING_STALE")).toBe(true);
  });
  it("bloqueia ausência de instâncias da peça", () => {
    const data = make();
    data.pieces[0]!.quantity = 2;
    expect(evaluateManufacturingGate(data).blockers.some((b) => b.code === "QUANTITY_MISMATCH")).toBe(true);
  });
  it("bloqueia cópias duplicadas em chapas", () => {
    const data = make();
    data.nesting.sheets[0]!.items.push({ ...data.nesting.sheets[0]!.items[0]!, x: 200 });
    data.nesting.totalPieces = 2;
    expect(evaluateManufacturingGate(data).blockers.some((b) => b.code === "INSTANCE_DUPLICATED")).toBe(true);
  });
  it("bloqueia furo Ø36 parcial que viraria recorte passante", () => {
    const data = make();
    data.pieces[0]!.operations.push({
      id: "f36", pieceId: "p1", type: "HOLE", x: 50, y: 50, width: null, height: null,
      diameter: 36, depth: 10, angle: null, face: "TOP", tool: null, metadata: {},
    });
    expect(evaluateManufacturingGate(data).blockers.some((b) => b.code === "PARTIAL_HOLE_AS_THROUGH_CUT")).toBe(true);
  });
  it("bloqueia peça não encontrada na folha", () => {
    const data = make();
    data.nesting.sheets[0]!.items[0]!.pieceId = "missing";
    expect(evaluateManufacturingGate(data).blockers.some((b) => b.code === "PIECE_NOT_FOUND")).toBe(true);
  });
  it("bloqueia operação sem profundidade definida no DXF", () => {
    const data = make();
    data.pieces[0]!.operations.push({
      id: "f5", pieceId: "p1", type: "HOLE", x: 50, y: 50,
      width: null, height: null, diameter: 5, depth: null,
      angle: null, face: "TOP", tool: null, metadata: {},
    });
    const result = evaluateManufacturingGate({ ...data, requireDxfDepths: true });
    expect(result.blockers.some((b) => b.code === "OP_DEPTH_MISSING")).toBe(true);
  });
});
