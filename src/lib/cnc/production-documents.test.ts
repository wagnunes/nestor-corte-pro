import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import { defaultProject } from "./demo";
import { buildProjectZip } from "./exporters";
import { labelSvg, type LabelData } from "./labels";
import { sheetPlanSvg } from "./plan-sheet";
import {
  buildCutPlanPdf,
  buildLabelsPdf,
  LABEL_CONFIG_STORAGE_KEY,
  readPackageLabelOptions,
} from "./production-documents";
import type { AuditReport, NestedSheet, NestingResult, Piece } from "./types";

const PNG_1X1 = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="),
  (character) => character.charCodeAt(0),
);
const rasterize = async () => PNG_1X1;

const label: LabelData = {
  key: "P1#1",
  client: "CLIENTE TESTE",
  project: "PROJETO TESTE",
  module: "01 - Módulo",
  piece: "P1 - Base",
  code: "P1",
  length: 600,
  width: 400,
  thickness: 18,
  material: "MDF",
  sheetLabel: "MDF 01",
  instanceLabel: "1.A",
  banding: { top: true, bottom: false, left: true, right: false },
  grain: "none",
  operations: [],
};

const piece: Piece = {
  id: "P1",
  code: "P1",
  name: "Base",
  material: "MDF",
  thickness: 18,
  width: 600,
  height: 400,
  quantity: 1,
  grainDirection: "none",
  rotationLocked: false,
  edgeBanding: { top: true, bottom: false, left: true, right: false },
  edgeTapes: { top: "Branco TX 0.45mm", bottom: null, left: "Branco TX 0.45mm", right: null },
  face: "TOP",
  contour: null,
  operations: [{
    id: "H1",
    pieceId: "P1",
    type: "HOLE",
    x: 50,
    y: 50,
    width: null,
    height: null,
    diameter: 8,
    depth: 10,
    angle: null,
    face: "TOP",
    tool: null,
    metadata: {},
  }],
  origin: { file: "test.json", line: 1, jsonPath: null },
};

const sheet: NestedSheet = {
  index: 1,
  materialIndex: 1,
  width: 2740,
  height: 1840,
  material: "MDF",
  thickness: 18,
  items: [{
    instanceId: "P1#1",
    pieceId: "P1",
    code: "P1",
    x: 15,
    y: 15,
    width: 600,
    height: 400,
    rotation: 0,
    copyIndex: 1,
  }],
  usedArea: 240000,
  usableArea: 5000000,
  utilization: 4.8,
};

const nesting: NestingResult = {
  sheets: [sheet],
  unplaced: [],
  totalPieces: 1,
  averageUtilization: 4.8,
  createdAt: "2026-12-16",
};

const audit: AuditReport = {
  piecesReceived: 1,
  piecesProcessed: 1,
  operationsReceived: 1,
  operationsProcessed: 1,
  lossPieces: 0,
  lossOperations: 0,
  critical: false,
  notes: [],
};

function projectFixture() {
  const project = defaultProject();
  project.settings.sheet = { ...project.settings.sheet, width: 2740, height: 1840 };
  return project;
}

describe("PDF de etiquetas do pacote completo", () => {
  it("gera uma página com o tamanho físico de cada etiqueta na bobina", async () => {
    const second = { ...label, key: "P1#2", instanceLabel: "2.A" };
    const bytes = await buildLabelsPdf([label, second], {}, rasterize);
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(2);
    expect(pdf.getPage(0).getWidth()).toBeCloseTo(100 * 72 / 25.4, 3);
    expect(pdf.getPage(0).getHeight()).toBeCloseTo(70 * 72 / 25.4, 3);
    expect(new TextDecoder().decode(bytes.slice(0, 4))).toBe("%PDF");
  });

  it("pagina a grade A4 sem cortar etiquetas entre folhas", async () => {
    const labels = Array.from({ length: 9 }, (_, index) => ({
      ...label,
      key: `P1#${index + 1}`,
      instanceLabel: `${index + 1}.A`,
    }));
    const bytes = await buildLabelsPdf(labels, {
      layout: "a4",
      widthMm: 90,
      heightMm: 60,
      gapMm: 10,
      pageMarginMm: 6,
    }, rasterize);
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(2);
    expect(pdf.getPage(0).getWidth()).toBeCloseTo(210 * 72 / 25.4, 3);
    expect(pdf.getPage(0).getHeight()).toBeCloseTo(297 * 72 / 25.4, 3);
  });

  it("reutiliza a configuração salva e usa o padrão quando ela é inválida", () => {
    const storage = {
      getItem: (key: string) => key === LABEL_CONFIG_STORAGE_KEY
        ? JSON.stringify({ widthMm: 80, heightMm: 50, layout: "a4", sizes: { qrcode: 25 } })
        : null,
    };
    const options = readPackageLabelOptions(storage);
    expect(options.widthMm).toBe(80);
    expect(options.heightMm).toBe(50);
    expect(options.layout).toBe("a4");
    expect(options.sizes?.qrcode).toBe(25);
    expect(labelSvg(label, options)).toContain('viewBox="0 0 1000 625"');

    const invalid = readPackageLabelOptions({ getItem: () => "{" });
    expect(invalid.widthMm).toBe(100);
    expect(invalid.heightMm).toBe(70);
    expect(invalid.layout).toBe("roll");
  });
});

describe("PDF do plano no pacote completo", () => {
  it("mantém as usinagens e nunca desenha fitas de borda", async () => {
    const project = projectFixture();
    const withBanding = sheetPlanSvg(project, [piece], sheet, 1, { showBanding: true });
    expect(withBanding).toContain('stroke-dasharray="26 14"');

    const captured: string[] = [];
    const bytes = await buildCutPlanPdf(project, [piece], nesting, async (svg) => {
      captured.push(svg);
      return PNG_1X1;
    });
    expect(captured).toHaveLength(1);
    expect(captured[0]).toContain("<circle");
    expect(captured[0]).not.toContain('stroke-dasharray="26 14"');
    expect(captured[0]).not.toContain("Branco TX 0.45mm");

    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(1);
    expect(pdf.getPage(0).getWidth()).toBeCloseTo(210 * 72 / 25.4, 3);
  });
});

describe("ZIP completo de produção", () => {
  it("inclui TAP por chapa, etiquetas PDF e plano PDF, além dos arquivos anteriores", async () => {
    const labelsPdf = await buildLabelsPdf([label], {}, rasterize);
    const cutPlanPdf = await buildCutPlanPdf(projectFixture(), [piece], nesting, rasterize);
    const blob = await buildProjectZip(projectFixture(), [piece], nesting, [], audit, {
      tapFiles: [{ filename: "MDF_01.tap", text: "G90\nG1 X0 Y0\nM30" }],
      labelsPdf,
      cutPlanPdf,
    });
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    expect(Object.keys(zip.files)).toEqual(expect.arrayContaining([
      "CHAPAS_TAP/MDF_01.tap",
      "ETIQUETAS_PDF/ETIQUETAS.pdf",
      "PLANO_DE_CORTE_PDF/PLANO_DE_CORTE.pdf",
      "DXF/PLANO_CORTE_COMPLETO.dxf",
      "CSV/LISTA_PECAS.csv",
    ]));
    expect(await zip.file("CHAPAS_TAP/MDF_01.tap")!.async("string")).toContain("M30");
    for (const path of ["ETIQUETAS_PDF/ETIQUETAS.pdf", "PLANO_DE_CORTE_PDF/PLANO_DE_CORTE.pdf"]) {
      const bytes = await zip.file(path)!.async("uint8array");
      expect(new TextDecoder().decode(bytes.slice(0, 4))).toBe("%PDF");
      expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
    }
  });

  it("recusa o pacote quando qualquer TAP está bloqueado", async () => {
    await expect(buildProjectZip(projectFixture(), [piece], nesting, [], audit, {
      tapFiles: [{ filename: "MDF_01.tap", text: null }],
      labelsPdf: PNG_1X1,
      cutPlanPdf: PNG_1X1,
    })).rejects.toThrow("TAP bloqueado");
  });
});
