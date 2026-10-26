import { extractPdfLines, isPdfPieceList, parsePdfPieceList } from "./pdf-import";
import { validateOcrImport, type OcrValidationReport } from "./ocr-validation";
import { applyImportedSheet } from "./import-sheet";
import type { PromobResult } from "./promob";
import { NOT_INFORMED, type ProjectSettings } from "./types";

/** Read sequentially to bound PDF/OCR memory, then commit the whole batch once. */
export async function importPdfBatch(
  files: File[],
  settings: ProjectSettings,
  onProgress: (status: string) => void,
) {
  const imported: { file: File; result: PromobResult; report: OcrValidationReport }[] = [];
  const errors: string[] = [];
  for (const [index, file] of files.entries()) {
    const prefix = `${index + 1}/${files.length} · ${file.name}`;
    onProgress(`${prefix} · Lendo PDF…`);
    try {
      if (!/\.pdf$/i.test(file.name)) throw new Error("Selecione apenas arquivos PDF.");
      const extraction = await extractPdfLines(await file.arrayBuffer(), (status) => onProgress(`${prefix} · ${status}`));
      if (!isPdfPieceList(extraction.lines)) throw new Error("PDF sem tabela de peças reconhecível.");
      const result = parsePdfPieceList(extraction.lines, file.name);
      if (!result.pieces.length) throw new Error("Nenhuma peça reconhecida no PDF.");
      result.warnings.unshift(`Leitura por ${extraction.method} (${extraction.pages} página(s)). Confira as dimensões antes de gerar o DXF.`);
      const report = validateOcrImport(
        result.pieces,
        { material: result.pieces[0]?.material ?? NOT_INFORMED, thickness: result.sheet.thickness },
        applyImportedSheet(settings, result.sheet, result.pieces[0]?.material ?? null),
        { file: file.name, method: extraction.method },
      );
      imported.push({ file, result, report });
    } catch (error) {
      errors.push(`${file.name}: ${error instanceof Error ? error.message : "Falha ao ler PDF."}`);
    }
  }
  const first = imported[0];
  if (!first) return { imported, errors, result: null, report: null, name: "" };
  const name = imported.length === 1 ? first.file.name : `${imported.length} arquivos PDF (lote)`;
  const issues = imported.flatMap(({ file, report }) => report.issues.map((issue) => ({
    ...issue,
    message: imported.length === 1 ? issue.message : `${file.name}: ${issue.message}`,
  })));
  const counts: OcrValidationReport["counts"] = { CRITICAL: 0, WARNING: 0, INFO: 0 };
  for (const issue of issues) counts[issue.severity] += 1;
  const report: OcrValidationReport = {
    file: name,
    method: [...new Set(imported.map(({ report }) => report.method))].join(" / "),
    at: new Date().toISOString(),
    issues,
    counts,
    blocking: imported.some(({ report }) => report.blocking),
  };
  const result: PromobResult = {
    ...first.result,
    pieces: imported.flatMap(({ result }) => result.pieces),
    structure: imported.flatMap(({ file, result }) => result.structure.map((item) => `${file.name}: ${item}`)),
    warnings: [...imported.flatMap(({ file, result }) => result.warnings.map((warning) => `${file.name}: ${warning}`)), ...errors],
  };
  return { imported, errors, result, report, name };
}