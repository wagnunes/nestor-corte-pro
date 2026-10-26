import { beforeEach, describe, expect, it, vi } from "vitest";
import { extractPdfLines } from "./pdf-import";
import { importPdfBatch } from "./pdf-batch";
import { defaultProject } from "./demo";

vi.mock("./pdf-import", async (importOriginal) => ({
  ...await importOriginal<typeof import("./pdf-import")>(),
  extractPdfLines: vi.fn(),
}));

const extraction = (material: string, thickness: number | null) => ({
  lines: [
    `Material: ${material}${thickness === null ? "" : ` Espessura: ${thickness} mm`}`,
    "Item Compr. Largura Qtde Rotação Descrição",
    "1. 800 500 2 Sim Prateleira @FB=1,0",
  ],
  method: "TEXTO" as const,
  pages: 1,
});
const files = () => [new File(["first"], "branco.pdf"), new File(["second"], "carvalho.pdf")];

describe("importação múltipla de PDF", () => {
  beforeEach(() => vi.mocked(extractPdfLines).mockReset());

  it("consolida dois PDFs preservando dimensões, quantidade, fita e arquivo de origem", async () => {
    vi.mocked(extractPdfLines).mockResolvedValueOnce(extraction("MDF Branco", 15)).mockResolvedValueOnce(extraction("MDP Carvalho", 18));
    const batch = await importPdfBatch(files(), defaultProject().settings, vi.fn());
    expect(batch.result?.pieces).toHaveLength(2);
    expect(batch.result?.pieces.map((p) => [p.width, p.height, p.quantity, p.origin.file])).toEqual([
      [800, 500, 2, "branco.pdf"], [800, 500, 2, "carvalho.pdf"],
    ]);
    expect(new Set(batch.result?.pieces.map((p) => p.id)).size).toBe(2);
    expect(batch.result?.pieces.every((p) => p.edgeBanding.top && !p.edgeBanding.bottom)).toBe(true);
  });

  it("confere cada PDF contra seu próprio material e espessura", async () => {
    vi.mocked(extractPdfLines).mockResolvedValueOnce(extraction("MDF Branco", 15)).mockResolvedValueOnce(extraction("MDP Carvalho", 18));
    const batch = await importPdfBatch(files(), defaultProject().settings, vi.fn());
    expect(batch.result?.pieces.map((p) => [p.material, p.thickness])).toEqual([["MDF Branco", 15], ["MDP Carvalho", 18]]);
    expect(batch.report?.issues.filter((i) => /MISMATCH|CODE_DUPLICATE/.test(i.code))).toEqual([]);
    expect(batch.report?.blocking).toBe(false);
  });

  it("mantém o bloqueio de um PDF inválido mesmo quando o último PDF é válido", async () => {
    vi.mocked(extractPdfLines).mockResolvedValueOnce(extraction("MDF Branco", null)).mockResolvedValueOnce(extraction("MDP Carvalho", 18));
    const batch = await importPdfBatch(files(), defaultProject().settings, vi.fn());
    expect(batch.report?.blocking).toBe(true);
    expect(batch.report?.counts.CRITICAL).toBeGreaterThan(0);
    expect(batch.report?.issues.find((i) => i.code === "HEADER_THICKNESS_MISSING")?.message).toContain("branco.pdf");
  });

  it("continua após falha em um arquivo, sem perder o PDF válido", async () => {
    vi.mocked(extractPdfLines).mockRejectedValueOnce(new Error("PDF corrompido")).mockResolvedValueOnce(extraction("MDP Carvalho", 18));
    const batch = await importPdfBatch(files(), defaultProject().settings, vi.fn());
    expect(batch.imported.map(({ file }) => file.name)).toEqual(["carvalho.pdf"]);
    expect(batch.result?.pieces).toHaveLength(1);
    expect(batch.errors).toEqual(["branco.pdf: PDF corrompido"]);
  });
});