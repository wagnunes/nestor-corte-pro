import { useState } from "react";
import { toast } from "sonner";
import { Upload } from "lucide-react";
import { openPieceEditor, useCnc } from "@/lib/cnc/store";
import { searchImportedPiecesByCode } from "@/lib/cnc/import-piece-search";
import type { Piece } from "@/lib/cnc/types";
import {
  autoMapHeaders,
  csvToPieces,
  parseCsv,
  parseProjectJson,
  PIECE_FIELD_LABELS,
  type CsvTable,
  type PieceField,
} from "@/lib/cnc/parser";
import {
  isPromobCsv,
  isPromobJson,
} from "@/lib/cnc/promob";
import { isCorteCloudData, parseCorteCloud } from "@/lib/cnc/cortecloud";
import {
  parsePromobCsv,
  parsePromobJson,
  type PromobResult,
} from "@/lib/cnc/promob";
import { extractPdfLines, isPdfPieceList, parsePdfPieceList } from "@/lib/cnc/pdf-import";
import { isBoardPartData, parseBoardPart } from "@/lib/cnc/board-part";
import { detectRhexScale, isRhexData, parseRhex, parseRhexBatch } from "@/lib/cnc/rhex";
import { validateOcrImport, type OcrValidationReport } from "@/lib/cnc/ocr-validation";
import { NOT_INFORMED } from "@/lib/cnc/types";
import { applyImportedSheet } from "@/lib/cnc/import-sheet";
import { parseF4g } from "@/lib/cnc/f4g-import";
import { DEFAULT_DXF_IMPORT, parseDxfPieces } from "@/lib/cnc/dxf-import";
import { isBinaryExcel, mergeF4gWithSheet, normProgram, parseF4gSheet, parseF4gSheetWorkbook, type F4gSheetRow } from "@/lib/cnc/f4g-sheet";
import { Button } from "@/components/ui/button";
import csvLogo from "@/assets/csv-logo.png.asset.json";
import pdfLogo from "@/assets/pdf-logo.png.asset.json";

export function ImportPanel() {
  const { project, setProject, setPieces, registerFile, setOcrReport, ocrReport, reset } = useCnc();
  const [table, setTable] = useState<CsvTable | null>(null);
  const [mapping, setMapping] = useState<PieceField[]>([]);
  const [csvName, setCsvName] = useState("");
  const [, setJsonInfo] = useState<{ name: string; structure: string[]; warnings: string[] } | null>(null);
  const [promob, setPromob] = useState<{
    name: string;
    kind: "CSV" | "JSON" | "PDF" | "RHEX";
    res: PromobResult;
  } | null>(null);
  const [pdfStatus, setPdfStatus] = useState<string | null>(null);
  const [jsonPieces, setJsonPieces] = useState<Piece[]>([]);
  const [jsonPieceSearch, setJsonPieceSearch] = useState("");
  const [dxfLayers] = useState(DEFAULT_DXF_IMPORT.contourLayers.join(", "));

  const applySheet = (res: PromobResult) => {
    // Convenção da casa: X (largura) = lado menor, Y (altura) = lado maior da chapa.
    // Espessura e material do cabeçalho valem mesmo sem tamanho de chapa (listas em PDF).
    // Nome do projeto e cliente são preenchidos automaticamente com os dados do arquivo
    // importado (RHEX: Part.Client / Part.Project; Promob: cabeçalho), sem inventar valores.
    const client = res.client && res.client !== NOT_INFORMED ? res.client : project.client;
    const name = res.environment && res.environment !== NOT_INFORMED ? res.environment : project.name;
    setProject({
      ...project,
      name,
      client,
      settings: applyImportedSheet(project.settings, res.sheet, res.pieces[0]?.material ?? null),
    });
  };

  const handleCsvText = (text: string, name: string) => {
    const t = parseCsv(text);
    if (isPromobCsv(t.headers)) {
      const res = parsePromobCsv(t, name);
      setPieces(res.pieces, "csv");
      setPromob({ name, kind: "CSV", res });
      setTable(null);
      applySheet(res);
      registerFile({ name, kind: "CSV", size: text.length });
      toast.success(`Formato Promob/Corte Certo detectado: ${res.pieces.length} peças importadas do CSV.`);
      return;
    }
    setTable(t);
    setMapping(autoMapHeaders(t.headers));
    setCsvName(name);
    registerFile({ name, kind: "CSV", size: text.length });
    toast.success(`CSV lido: ${t.rows.length} linhas, delimitador "${t.delimiter}"`);
  };

  const applyRhexResult = (res: PromobResult, label: string, size: number) => {
    setPieces(res.pieces, "json");
    setPromob({ name: label, kind: "RHEX", res });
    setJsonInfo({ name: label, structure: res.structure, warnings: res.warnings });
    applySheet(res);
    registerFile({ name: label, kind: "JSON", size });
  };

  const handleRhexFiles = async (files: File[]) => {
    const parsed: { data: unknown; name: string }[] = [];
    let size = 0;
    for (const f of files) {
      const text = await f.text();
      size += text.length;
      try {
        const data: unknown = JSON.parse(text);
        if (!isRhexData(data)) {
          toast.error(`${f.name}: não é um arquivo .rhex válido (sem "Parts").`);
          continue;
        }
        parsed.push({ data, name: f.name });
      } catch (e) {
        toast.error(`${f.name}: JSON inválido — ${(e as Error).message}`);
      }
    }
    if (parsed.length === 0) return;

    const res = parsed.length === 1 ? parseRhex(parsed[0]!.data, parsed[0]!.name, { grainMaterials: project.settings.grainMaterials }) : parseRhexBatch(parsed, { grainMaterials: project.settings.grainMaterials });
    if (res.pieces.length === 0) {
      toast.error("Nenhuma peça encontrada nos arquivos .rhex.");
      return;
    }
    const label = parsed.length === 1 ? parsed[0]!.name : `${parsed.length} arquivos .rhex (lote)`;
    applyRhexResult(res, label, size);

    const ops = res.pieces.reduce((n, p) => n + p.operations.length, 0);
    const units = [...new Set(parsed.map((p) => detectRhexScale(p.data).unit))];
    const unitNote = units.some((u) => u !== "mm") ? ` · unidade corrigida (${units.join(", ")} → mm)` : "";
    toast.success(
      parsed.length === 1
        ? `Arquivo SMART (.rhex) importado: ${res.pieces.length} peças e ${ops} operações CNC${unitNote}.`
        : `Lote de ${parsed.length} arquivos .rhex consolidado: ${res.pieces.length} peças e ${ops} operações CNC${unitNote}.`,
    );
  };

  /** Importação de JSON em lote: cada arquivo é detectado (RHEX / Promob / genérico)
   *  e as peças de todos os arquivos são consolidadas em uma única importação. */
  const handleF4gFiles = async (files: File[]) => {
    const pieces: PromobResult["pieces"] = [];
    const warnings: string[] = [];
    let size = 0;
    // Planilha do lote primeiro (qualquer arquivo que não seja .f4g).
    const sheetFiles = files.filter((f) => !/\.f4g$/i.test(f.name));
    const progFiles = files.filter((f) => /\.f4g$/i.test(f.name));
    let rows: Map<string, F4gSheetRow> | null = null;
    for (const f of sheetFiles) {
      const bytes = new Uint8Array(await f.arrayBuffer());
      try {
        const r = isBinaryExcel(bytes)
          ? await parseF4gSheetWorkbook(bytes)
          : parseF4gSheet(new TextDecoder("utf-8").decode(bytes));
        rows = new Map([...(rows ?? []), ...r]);
        size += bytes.length;
      } catch (e) {
        toast.error(`${f.name}: ${(e as Error).message}`);
      }
    }
    const used = new Set<string>();
    for (const f of progFiles) {
      const text = await f.text();
      size += text.length;
      try {
        const r = parseF4g(text, f.name);
        const key = normProgram(f.name);
        const row = rows?.get(key);
        if (row) used.add(key);
        else if (rows) warnings.push(`${f.name}: não consta na planilha do lote — importado só com os dados do .f4g.`);
        pieces.push(row ? mergeF4gWithSheet(r.piece, row, warnings) : r.piece);
        warnings.push(...r.warnings);
      } catch (e) {
        toast.error((e as Error).message);
      }
    }
    if (rows) for (const [k, row] of rows) if (!used.has(k)) warnings.push(`${row.program}: está na planilha, mas o arquivo .f4g não foi selecionado.`);
    if (!pieces.length) {
      if (rows) toast.error("Selecione os arquivos .f4g junto com a planilha do lote.");
      return;
    }
    const first = rows ? [...rows.values()][0] : undefined;
    let projectInfo = "";
    if (first && (!project.client || !project.name)) {
      const client = project.client || first.labels["cliente"] || project.client;
      const name = project.name || first.labels["projeto"] || project.name;
      setProject({ ...project, client, name });
      const got = [name, client].filter(Boolean);
      if (got.length) projectInfo = ` Projeto: ${got.join(" — ")}.`;
    }
    setPieces(pieces, "json");
    registerFile({ name: pieces.length === 1 ? progFiles[0]!.name : `${pieces.length} programas .f4g (lote)`, kind: "JSON", size });
    toast.success(`${pieces.length} peça(s) importada(s) de programas Felder (.f4g)${rows ? " com dados da planilha do lote" : ""}.${projectInfo}`);
    if (warnings.length) toast.warning(`${warnings.length} aviso(s): ${warnings.slice(0, 3).join(" · ")}${warnings.length > 3 ? " …" : ""}`, { duration: 10000 });
  };

  const handleDxfFiles = async (files: File[]) => {
    const pieces: PromobResult["pieces"] = [];
    const warnings: string[] = [];
    let size = 0;
    const opts = { ...DEFAULT_DXF_IMPORT, contourLayers: dxfLayers.split(",") };
    for (const f of files) {
      const text = await f.text();
      size += text.length;
      try {
        const r = parseDxfPieces(text, f.name, opts);
        pieces.push(...r.pieces);
        warnings.push(...r.warnings);
      } catch (e) {
        toast.error((e as Error).message);
      }
    }
    if (!pieces.length) return;
    setPieces(pieces, "json");
    registerFile({ name: files.length === 1 ? files[0]!.name : `${files.length} arquivos DXF`, kind: "JSON", size });
    toast.success(`${pieces.length} peça(s) importada(s) de DXF com o contorno real.`);
    if (warnings.length) toast.warning(`${warnings.length} aviso(s): ${warnings.slice(0, 3).join(" · ")}`, { duration: 10000 });
  };

  const handleJsonFiles = async (files: File[]) => {
    const allPieces: PromobResult["pieces"] = [];
    const structure: string[] = [];
    const warnings: string[] = [];
    let firstSheet: PromobResult | null = null;
    let ok = 0;
    for (const f of files) {
      const text = await f.text();
      try {
        const data: unknown = JSON.parse(text);
        let res: { pieces: PromobResult["pieces"]; structure: string[]; warnings: string[] };
        if (isCorteCloudData(data)) res = parseCorteCloud(data, f.name);
        else if (isBoardPartData(data)) res = parseBoardPart(data, f.name);
        else if (isRhexData(data)) res = parseRhex(data, f.name, { grainMaterials: project.settings.grainMaterials });
        else if (isPromobJson(data)) res = parsePromobJson(data, f.name);
        else res = parseProjectJson(text, f.name);
        if (res.pieces.length === 0) {
          warnings.push(`${f.name}: nenhuma peça encontrada.`);
          continue;
        }
        allPieces.push(...res.pieces);
        structure.push(`${f.name}: ${res.structure.join(", ")}`);
        warnings.push(...res.warnings);
        if (!firstSheet && (isBoardPartData(data) || isRhexData(data) || isPromobJson(data))) firstSheet = res as PromobResult;
        registerFile({ name: f.name, kind: "JSON", size: text.length });
        ok += 1;
      } catch (e) {
        toast.error(`${f.name}: JSON inválido — ${(e as Error).message}`);
      }
    }
    if (allPieces.length === 0) {
      toast.error("Nenhuma peça encontrada nos arquivos JSON.");
      return;
    }
    const label = ok === 1 ? files[0]!.name : `${ok} arquivos JSON (lote)`;
    setPieces(allPieces, "json");
    setJsonPieces(allPieces);
    setJsonPieceSearch("");
    setJsonInfo({ name: label, structure, warnings });
    if (firstSheet) {
      const combined: PromobResult = { ...firstSheet, pieces: allPieces, structure, warnings };
      setPromob({ name: label, kind: "JSON", res: combined });
      applySheet(combined);
    }
    toast.success(
      ok === 1
        ? `JSON válido: ${allPieces.length} peças`
        : `Lote de ${ok} arquivos JSON consolidado: ${allPieces.length} peças.`,
    );
  };

  const handlePdfFile = async (file: File) => {
    setPdfStatus("Lendo PDF…");
    try {
      const buf = await file.arrayBuffer();
      const extraction = await extractPdfLines(buf, setPdfStatus);
      if (!isPdfPieceList(extraction.lines)) {
        toast.error("PDF sem tabela de peças reconhecível (esperado: # / Compr. / Largura / Quant.).");
        return;
      }
      const res = parsePdfPieceList(extraction.lines, file.name);
      if (res.pieces.length === 0) {
        toast.error("Nenhuma peça reconhecida no PDF.");
        return;
      }
      res.warnings.unshift(
        `Leitura por ${extraction.method} (${extraction.pages} página(s)). Confira as dimensões antes de gerar o DXF.`,
      );
      const report = validateOcrImport(
        res.pieces,
        { material: res.environment || NOT_INFORMED, thickness: res.sheet.thickness },
        project.settings,
        { file: file.name, method: extraction.method },
      );
      setOcrReport(report);
      setPieces(res.pieces, "csv");
      setPromob({ name: file.name, kind: "PDF", res });
      setTable(null);
      // Material e espessura do cabeçalho do PDF passam para a chapa do projeto.
      applySheet({ ...res, environment: "" });
      registerFile({ name: file.name, kind: "CSV", size: file.size });
      const mat = res.pieces[0]?.material;
      toast.info(`Cabeçalho do PDF: material ${mat && mat !== NOT_INFORMED ? mat : NOT_INFORMED} · espessura ${res.sheet.thickness !== null ? `${res.sheet.thickness} mm` : NOT_INFORMED}.`);
      if (report.blocking) {
        toast.error(
          `Validação pós-OCR reprovada: ${report.counts.CRITICAL} inconformidade(s) crítica(s). Exportação bloqueada.`,
        );
      } else {
        toast.success(
          `PDF interpretado: ${res.pieces.length} peças · validação pós-OCR aprovada` +
            (report.counts.WARNING ? ` com ${report.counts.WARNING} alerta(s).` : "."),
        );
      }
    } catch (e) {
      toast.error(`Falha ao ler PDF: ${(e as Error).message}`);
    } finally {
      setPdfStatus(null);
    }
  };

  const confirmCsv = () => {
    if (!table) return;
    if (!mapping.includes("width") || !mapping.includes("height")) {
      toast.error("Mapeie ao menos comprimento (X) e largura (Y).");
      return;
    }
    const pieces = csvToPieces(table, mapping, csvName || "arquivo.csv");
    setPieces(pieces, "csv");
    toast.success(`${pieces.length} peças importadas do CSV.`);
  };


  return (
    <div>
      <h2 className="tech-label mb-2 mt-3">Importar arquivos</h2>

      <div className="grid gap-2 xl:grid-cols-6">
        <DropZone
          title="Arquivo CSV (peças)"
          accept=".csv,.txt"
          backgroundLogo={csvLogo.url}
          onText={handleCsvText}
        />
        <DropZone
          title="Arquivo JSON (operações CNC)"
          accept=".json"
          hint="Vários arquivos de uma vez — peças consolidadas em lote"
          multiple
          onFiles={handleJsonFiles}
        />
        <DropZone
          title="Arquivos RHEX (SMART / Gabster)"
          accept=".rhex,.json"
          hint="Vários arquivos de uma vez — materiais e peças consolidados · unidade detectada e corrigida"
          multiple
          onFiles={handleRhexFiles}
        />
        <DropZone
          title="Programas Felder (.f4g)"
          accept=".f4g,.xls,.xlsx,.tsv,.txt"
          hint="Um programa por peça · vários arquivos de uma vez"
          multiple
          onFiles={handleF4gFiles}
        />
        <DropZone
          title="DXF de peças"
          accept=".dxf"
          hint={`Contorno com arcos · camadas: ${dxfLayers} · material/espessura pelo nome`}
          multiple
          onFiles={handleDxfFiles}
        />



        <DropZone
          title="Arquivo PDF (lista de corte)"
          accept=".pdf"
          hint="Tabela # / Compr. / Largura / Quant. / Rotação / Nome"
          backgroundLogo={pdfLogo.url}
          onFile={handlePdfFile}
        />
      </div>

      {pdfStatus && (
        <p className="panel mt-4 animate-pulse p-3 text-sm text-primary">{pdfStatus}</p>
      )}

      {jsonPieces.length > 0 && (
        <section className="panel mt-4 p-4" aria-label="Busca de peças importadas do JSON">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="tech-label">Peças importadas — CorteCloud / JSON</h2>
            <span className="num text-xs text-muted-foreground">{searchImportedPiecesByCode(jsonPieces, jsonPieceSearch).length} de {jsonPieces.length} peças</span>
          </div>
          <label className="block text-xs">
            Buscar pelo código da peça
            <input
              type="search"
              value={jsonPieceSearch}
              onChange={(e) => setJsonPieceSearch(e.target.value)}
              placeholder="Digite o código da peça (ex.: 10433)"
              aria-label="Buscar código da peça no JSON importado"
              className="mt-1 w-full rounded border border-input bg-card px-3 py-2 text-sm outline-none focus:border-ring"
            />
          </label>
          {searchImportedPiecesByCode(jsonPieces, jsonPieceSearch).length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">Nenhuma peça encontrada para esse código.</p>
          ) : (
            <div className="mt-3 max-h-72 overflow-auto">
              <table className="w-full border-collapse text-xs">
                <thead className="sticky top-0 bg-secondary">
                  <tr>{["Código", "Peça", "Dimensões (mm)", "Material", "Operações", ""].map((label) =>
                    <th key={label} className="border-b border-border p-2 text-left">{label}</th>)}</tr>
                </thead>
                <tbody>
                  {searchImportedPiecesByCode(jsonPieces, jsonPieceSearch).slice(0, 100).map((piece) => (
                    <tr key={piece.id} className="border-b border-border">
                      <td className="p-2 font-medium">{piece.code}</td>
                      <td className="p-2">{piece.name}</td>
                      <td className="p-2">{piece.width ?? "—"} × {piece.height ?? "—"}</td>
                      <td className="p-2">{piece.material}</td>
                      <td className="p-2">{piece.operations.length}</td>
                      <td className="p-2">
                        <button type="button" onClick={() => openPieceEditor(piece.id)} className="rounded border border-accent px-2 py-1 text-accent hover:bg-accent/10">Editar ↗</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {searchImportedPiecesByCode(jsonPieces, jsonPieceSearch).length > 100 && (
                <p className="p-2 text-xs text-muted-foreground">Exibindo os primeiros 100 resultados. Refine o código para localizar a peça.</p>
              )}
            </div>
          )}
        </section>
      )}

      {promob && (
        <section className="panel mt-4 p-4">
          <h2 className="tech-label mb-3">
            Modelo detectado:{" "}
            {promob.kind === "PDF"
              ? "Lista de corte em PDF"
              : promob.kind === "RHEX"
                ? "SMART / Gabster (.rhex)"
                : "Promob / Corte Certo"}{" "}
            ({promob.kind}) — {promob.name}
          </h2>
          <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <Info label="Cliente" value={promob.res.client || "—"} />
            <Info label="Ambiente" value={promob.res.environment || "—"} />
            <Info label="Peças" value={String(promob.res.pieces.length)} />
            <Info
              label="Chapa"
              value={
                promob.res.sheet.width && promob.res.sheet.height
                  ? `${promob.res.sheet.width} × ${promob.res.sheet.height} × ${promob.res.sheet.thickness ?? "?"} mm`
                  : "—"
              }
            />
          </div>
          <ul className="num mt-3 flex flex-wrap gap-2 text-xs text-muted-foreground">
            {promob.res.structure.map((s, i) => (
              <li key={i} className="rounded border border-border bg-card px-2 py-1">
                {s}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="panel mt-4 p-4">
        <Button
          variant="destructive"
          size="sm"
          onClick={() => (reset(), toast.success("Projeto reiniciado."))}
          className="mt-3"
        >
          Reiniciar projeto (apagar dados locais)
        </Button>
      </section>

      {ocrReport && <OcrReportPanel report={ocrReport} />}

      {table && (
        <section className="panel mt-4 p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="tech-label">
              Prévia CSV — {csvName} · delimitador "{table.delimiter}" · {table.encoding} · {table.rows.length} linhas
            </h2>
            <Button
              size="sm"
              onClick={confirmCsv}
            >
              Confirmar mapeamento e importar
            </Button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr>
                  {table.headers.map((h, i) => (
                    <th key={i} className="border border-border bg-secondary p-1.5 text-left align-top">
                      <span className="block font-medium">{h}</span>
                      <select
                        value={mapping[i] ?? "ignore"}
                        onChange={(e) => {
                          const next = [...mapping];
                          next[i] = e.target.value as PieceField;
                          setMapping(next);
                        }}
                        className="mt-1 w-full rounded border border-input bg-card px-1 py-0.5 text-xs"
                      >
                        {(Object.keys(PIECE_FIELD_LABELS) as PieceField[]).map((f) => (
                          <option key={f} value={f}>
                            {PIECE_FIELD_LABELS[f]}
                          </option>
                        ))}
                      </select>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="num">
                {table.rows.slice(0, 25).map((r, i) => (
                  <tr key={i} className="odd:bg-card">
                    {table.headers.map((_, c) => (
                      <td key={c} className="border border-border p-1.5">
                        {r[c] ?? ""}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

    </div>
  );
}

function DropZone({
  title,
  accept,
  hint,
  multiple,
  backgroundLogo,
  onText,
  onFile,
  onFiles,
}: {
  title: string;
  accept: string;
  hint?: string;
  multiple?: boolean;
  backgroundLogo?: string;
  onText?: (text: string, name: string) => void;
  onFile?: (file: File) => void;
  onFiles?: (files: File[]) => void;
}) {
  const [over, setOver] = useState(false);
  const read = (files: File[]) => {
    if (files.length === 0) return;
    if (onFiles) {
      onFiles(files);
      return;
    }
    const file = files[0]!;
    if (onFile) {
      onFile(file);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => onText?.(String(reader.result ?? ""), file.name);
    reader.readAsText(file, "utf-8");
  };
  return (
    <div
      onDragOver={(e) => (e.preventDefault(), setOver(true))}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        read(Array.from(e.dataTransfer.files));
      }}
      className={`panel import-dropzone relative isolate flex min-h-32 flex-col items-center justify-center gap-1.5 overflow-hidden p-3 text-center transition-colors ${
        over ? "border-primary bg-primary/5" : ""
      }`}
    >
      {backgroundLogo && <img src={backgroundLogo} alt="" aria-hidden="true" className="import-dropzone__logo pointer-events-none absolute" />}
      <Upload className="relative z-10 size-5 text-primary" />
      <p className="relative z-10 text-sm font-medium">{title}</p>
      <p className="relative z-10 text-xs text-muted-foreground">
        {hint ?? (multiple ? "Arraste os arquivos aqui ou selecione" : "Arraste o arquivo aqui ou selecione")}
      </p>
      <div className="relative z-10 mt-1 flex flex-wrap items-center justify-center gap-2">
        <label className="cursor-pointer rounded border border-border bg-card px-3 py-1.5 text-xs hover:bg-secondary">
          {multiple ? "Selecionar arquivos" : "Selecionar arquivo"}
          <input
            type="file"
            accept={accept}
            multiple={multiple}
            className="hidden"
            onChange={(e) => read(Array.from(e.target.files ?? []))}
          />
        </label>
      </div>
    </div>
  );
}


function OcrReportPanel({ report }: { report: OcrValidationReport }) {
  const tone = report.blocking
    ? "border-critical/40 bg-critical/5"
    : report.counts.WARNING
      ? "border-warning/40 bg-warning/5"
      : "border-success/40 bg-success/5";
  return (
    <section className={`panel mt-4 p-4 ${tone}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="tech-label">
          Validação automática pós-OCR — {report.file} (leitura {report.method})
        </h2>
        <span
          className={`num rounded px-2 py-1 text-xs ${
            report.blocking ? "bg-critical/15 text-critical" : "bg-success/15 text-success"
          }`}
        >
          {report.blocking ? "REPROVADO — EXPORTAÇÃO BLOQUEADA" : "APROVADO PARA EXPORTAÇÃO"}
        </span>
      </div>
      <div className="num mt-3 flex flex-wrap gap-2 text-xs">
        <span className="rounded border border-critical/40 px-2 py-1 text-critical">
          Críticos: {report.counts.CRITICAL}
        </span>
        <span className="rounded border border-warning/40 px-2 py-1 text-warning">
          Alertas: {report.counts.WARNING}
        </span>
        <span className="rounded border border-border px-2 py-1 text-muted-foreground">Info: {report.counts.INFO}</span>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        Checagens: unidade em mm, faixa dimensional plausível, dimensões contra a área útil da chapa, quantidades,
        espessura nominal e compatibilidade de espessura/material com o cabeçalho do PDF.
      </p>
      <ul className="mt-3 space-y-1 text-xs">
        {report.issues.map((i, idx) => (
          <li
            key={idx}
            className={
              i.severity === "CRITICAL"
                ? "text-critical"
                : i.severity === "WARNING"
                  ? "text-warning"
                  : "text-muted-foreground"
            }
          >
            <span className="num mr-1">[{i.severity}]</span>
            <span className="num mr-1">{i.code}</span>
            {i.message}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded border border-border bg-card px-3 py-2">
      <p className="tech-label">{label}</p>
      <p className="num text-sm">{value}</p>
    </div>
  );
}
