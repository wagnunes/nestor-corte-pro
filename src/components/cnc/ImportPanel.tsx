import { useRef, useState } from "react";
import { toast } from "sonner";

import { useCnc } from "@/lib/cnc/store";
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
import { importPdfBatch } from "@/lib/cnc/pdf-batch";
import { isBoardPartData, parseBoardPart } from "@/lib/cnc/board-part";
import { detectRhexScale, isRhexData, parseRhex, parseRhexBatch } from "@/lib/cnc/rhex";
import { type OcrValidationReport } from "@/lib/cnc/ocr-validation";
import { NOT_INFORMED } from "@/lib/cnc/types";
import { applyImportedSheet } from "@/lib/cnc/import-sheet";
import { parseF4g } from "@/lib/cnc/f4g-import";
import { auditF4NestResult, type F4NestAudit } from "@/lib/cnc/format4-f4nest-audit";
import { parseFormat4ToolboxJson, format4ToolboxAuditCsv, type Format4ToolboxAudit } from "@/lib/cnc/format4-toolbox";
import {proposeFormat4ThreeMmFromFourMm,format4ThreeMmProposalCsv,type Format4ThreeMmProposal} from "@/lib/cnc/format4-3mm-profile";
import {parseFormat4OutfitAuditJson,type Format4OutfitSnapshot} from "@/lib/cnc/format4-toolchain";
import { DEFAULT_DXF_IMPORT, parseDxfPieces } from "@/lib/cnc/dxf-import";
import { addF4gSheetRow, isBinaryExcel, mergeF4gWithSheet, normProgram, parseF4gSheet, parseF4gSheetWorkbook, type F4gSheetRow } from "@/lib/cnc/f4g-sheet";
import { Button } from "@/components/ui/button";
import csvLogo from "@/assets/csv-logo.png.asset.json";
import pdfLogo from "@/assets/pdf-logo.png.asset.json";

/**
 * Paleta discreta da tela Início: o fundo e as ações continuam usando
 * as cores do tema Nestor, com um acento diferente em cada importador.
 */
type ImporterAccent = "blue" | "green" | "cyan" | "amber" | "violet" | "rose";

const IMPORTER_COLORS: Record<ImporterAccent, string> = {
  blue: "#7CC7FF",
  green: "#7EE0B5",
  cyan: "#74D8FF",
  amber: "#F3C97A",
  violet: "#B9A0FF",
  rose: "#F2A8C5",
};

/** Ícone inspirado no arquivo de referência: arco de entrada e seta para baixo. */
function ImportArrowIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 32 32"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 12V8.5A3.5 3.5 0 0 1 8.5 5h15A3.5 3.5 0 0 1 27 8.5V12" />
      <path d="M16 12v14" />
      <path d="m10.5 20.5 5.5 5.5 5.5-5.5" />
    </svg>
  );
}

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
  const pdfImporting = useRef(false);
  const [pdfStatus, setPdfStatus] = useState<string | null>(null);
  const [dxfLayers] = useState(DEFAULT_DXF_IMPORT.contourLayers.join(", "));
  const [felderWarnings, setFelderWarnings] = useState<string[]>([]);
  const [f4NestAudit, setF4NestAudit] = useState<{filename:string;result:F4NestAudit} | null>(null);
  const [toolboxAudit, setToolboxAudit] = useState<{filename:string;result:Format4ToolboxAudit} | null>(null);
  const [threeMmProposal,setThreeMmProposal]=useState<Format4ThreeMmProposal|null>(null);
  const [outfitAudit, setOutfitAudit] = useState<{filename:string;result:Format4OutfitSnapshot} | null>(null);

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
    setFelderWarnings([]);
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
        // Arquivos XLSX são sempre interpretados como workbook, nunca como texto TSV.
        const r = /\.xlsx$/i.test(f.name) || isBinaryExcel(bytes)
          ? await parseF4gSheetWorkbook(bytes)
          : parseF4gSheet(new TextDecoder("utf-8").decode(bytes));
        const combined: Map<string, F4gSheetRow> = new Map<string, F4gSheetRow>(rows ?? []);
        for (const [key, row] of r) addF4gSheetRow(combined, key, row);
        rows = combined;
        size += bytes.length;
      } catch (e) {
        toast.error(`${f.name}: ${(e as Error).message}`);
        // A failed sheet must not silently turn into a metadata-free import.
        return;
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
        pieces.push(row ? mergeF4gWithSheet(r.piece, row, warnings, project.settings.grainMaterials ? { grainMaterials: project.settings.grainMaterials } : {}) : r.piece);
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
    // Valores de LabelInfo1/LabelInfo2 da planilha têm prioridade sobre
    // os campos anteriores do projeto para este novo lote F4G.
    const first = rows ? [...rows.values()].find((row) => used.has(normProgram(row.program)) && (row.labels["projeto"] || row.labels["cliente"])) ??
      [...rows.values()].find((row) => row.labels["projeto"] || row.labels["cliente"]) : undefined;
    let projectInfo = "";
    if (first) {
      const client = first.labels["cliente"] || project.client;
      const name = first.labels["projeto"] || project.name;
      if (client !== project.client || name !== project.name) setProject({ ...project, client, name });
      const got = [name, client].filter(Boolean);
      if (got.length) projectInfo = ` Projeto / cliente: ${got.join(" — ")}.`;
    }
    setPieces(pieces, "json");
    setFelderWarnings(warnings);
    registerFile({ name: pieces.length === 1 ? progFiles[0]!.name : `${pieces.length} programas .f4g (lote)`, kind: "JSON", size });
    toast.success(`${pieces.length} peça(s) importada(s) de programas Felder (.f4g)${rows ? " com dados da planilha do lote" : ""}.${projectInfo}`);
    if (warnings.length) toast.warning(`${warnings.length} aviso(s): ${warnings.slice(0, 3).join(" · ")}${warnings.length > 3 ? " …" : ""}`, { duration: 10000 });
  };

  // Relatório F4Nest: leitura somente, sem sobrepor peças ou planos CNC.
  const handleF4NestResultFile = async (file: File) => {
    try {
      const result = auditF4NestResult(await file.text());
      setF4NestAudit({filename:file.name,result});
      toast.success(`Resultado F4Nest: ${result.placementCount} peças, ${result.sheetCount} chapas e ${result.restCount} sobras analisadas.`);
      registerFile({name:file.name,kind:"JSON",size:file.size});
    } catch (e) {
      setF4NestAudit(null);
      toast.error(`${file.name}: ${(e as Error).message}`);
    }
  };

  // O toolbox.json é um cadastro documental. Não substitui o Outfit da máquina.
  const handleFormat4ToolboxFile = async (file: File) => {
    try {
      const source=await file.text();
      const result = parseFormat4ToolboxJson(source);
      setToolboxAudit({filename:file.name,result});
      // Perfil derivado de TD_4/BD_4: documentação sem alterar catálogo ativo.
      try{setThreeMmProposal(proposeFormat4ThreeMmFromFourMm(source,file.name));}
      catch{setThreeMmProposal(null);}
      setProject({...project,felderToolchain:{...project.felderToolchain,
        toolbox:result,toolboxFilename:file.name}});
      registerFile({name:file.name,kind:"JSON",size:file.size});
      toast.success(`F4Toolbox: ${result.toolCount} ferramenta(s) analisada(s). ${result.v104.candidateToolIds.length} candidata(s) Ø3 mm.`);
      if(result.v104.status==="NO_3MM_DRILL_IN_TOOLBOX")
        toast.warning("O arquivo não contém cadastro Ø3 mm validável para V104. Não libera furação passante.");
    } catch(e){
      setToolboxAudit(null);
      setThreeMmProposal(null);
      toast.error(`${file.name}: ${(e as Error).message}`);
    }
  };

  const handleFormat4OutfitFile = async (file: File) => {
    try {
      const result=parseFormat4OutfitAuditJson(await file.text());
      setOutfitAudit({filename:file.name,result});
      setProject({...project,felderToolchain:{...project.felderToolchain,
        outfit:result,outfitFilename:file.name}});
      registerFile({name:file.name,kind:"JSON",size:file.size});
      toast.success("Outfit documental: "+result.drillSlots.length+" posições verificadas. Não comprova instalação física.");
      if(!result.v104Replacement3mmRegisteredInSnapshot)
        toast.warning("A broca Ø3 mm ainda NÃO consta na V104 deste Outfit. Troca física pendente de atualização do cadastro.");
    }catch(e){
      setOutfitAudit(null);
      toast.error(file.name+": "+(e as Error).message);
    }
  };

  const downloadToolboxAudit = () => {
    if(!toolboxAudit)return;
    const blob=new Blob([format4ToolboxAuditCsv(toolboxAudit.result)],
      {type:"text/csv;charset=utf-8"});
    const url=URL.createObjectURL(blob);
    const a=document.createElement("a");
    a.href=url;
    a.download="F4G_AUDITORIA_TOOLBOX.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadThreeMmProposal=(format:"json"|"csv")=>{
    if(!threeMmProposal)return;
    const content=format==="json"?JSON.stringify(threeMmProposal,null,2):
      format4ThreeMmProposalCsv(threeMmProposal);
    const blob=new Blob([content],{type:format==="json"?"application/json":"text/csv;charset=utf-8"});
    const url=URL.createObjectURL(blob);
    const link=document.createElement("a");
    link.href=url;
    link.download="F4TOOLBOX_BROCAS_3MM_RASCUNHO_NAO_IMPORTAR_MAQUINA."+format;
    link.click();
    URL.revokeObjectURL(url);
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

  const handlePdfFiles = async (files: File[]) => {
    if (!files.length || pdfImporting.current) return;
    pdfImporting.current = true;
    setPdfStatus("Lendo PDFs…");
    try {
      const batch = await importPdfBatch(files, project.settings, setPdfStatus);
      for (const error of batch.errors) toast.error(error);
      if (!batch.result || !batch.report) return;
      setOcrReport(batch.report);
      setPieces(batch.result.pieces, "csv");
      setPromob({ name: batch.name, kind: "PDF", res: batch.result });
      setTable(null);
      // Each piece keeps its own PDF material/thickness; the first valid PDF
      // supplies only the project's default sheet settings.
      applySheet({ ...batch.result, environment: "" });
      for (const { file } of batch.imported) registerFile({ name: file.name, kind: "CSV", size: file.size });
      if (batch.report.blocking) {
        toast.error(`${batch.result.pieces.length} peças importadas · ${batch.report.counts.CRITICAL} inconformidade(s) crítica(s). Exportação bloqueada.`);
      } else {
        toast.success(`${batch.imported.length} PDF(s) importado(s): ${batch.result.pieces.length} peças · validação pós-OCR aprovada` +
          (batch.report.counts.WARNING ? ` com ${batch.report.counts.WARNING} alerta(s).` : "."));
      }
    } catch (error) {
      toast.error(`Falha ao importar PDFs: ${error instanceof Error ? error.message : "Erro de leitura."}`);
    } finally {
      pdfImporting.current = false;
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
          accent="blue"
          accept=".csv,.txt"
          backgroundLogo={csvLogo.url}
          onText={handleCsvText}
        />
        <DropZone
          title="Arquivo JSON (operações CNC)"
          accent="green"
          accept=".json"
          hint="Vários arquivos de uma vez — peças consolidadas em lote"
          multiple
          onFiles={handleJsonFiles}
        />
        <DropZone
          title="Arquivos RHEX (SMART / Gabster)"
          accent="cyan"
          accept=".rhex,.json"
          hint="Vários arquivos de uma vez — materiais e peças consolidados · unidade detectada e corrigida"
          multiple
          onFiles={handleRhexFiles}
        />
        <DropZone
          title="Programas Felder (.f4g)"
          accent="amber"
          accept=".f4g,.xls,.xlsx,.tsv,.txt"
          hint="Um programa por peça · vários arquivos de uma vez"
          multiple
          onFiles={handleF4gFiles}
        />
        <DropZone
          title="Ferramentas Felder (toolbox.json / catálogo Tools.sqlite convertido)"
          accent="amber"
          accept=".json"
          hint="Cadastro de brocas, fresas e serras; confere RPM/avanço e habilita quarentena documental de divergências F4G"
          onFile={handleFormat4ToolboxFile}
        />
        <DropZone
          title="Outfit Felder (auditoria JSON)"
          accent="amber"
          accept=".json"
          hint="Importe F4Toolbox_Tools_Outfit_auditoria.json · compara posições reais do arquivo com a biblioteca, sem afirmar montagem na máquina"
          onFile={handleFormat4OutfitFile}
        />
        <DropZone
          title="Resultado F4Nest (.F4NPres)"
          accent="amber"
          accept=".f4npres"
          hint="Somente auditoria: orientações, chapas, sobras e referências F4G · não importa usinagens"
          onFile={handleF4NestResultFile}
        />
        <DropZone
          title="DXF de peças"
          accent="violet"
          accept=".dxf"
          hint={`Contorno com arcos · camadas: ${dxfLayers} · material/espessura pelo nome`}
          multiple
          onFiles={handleDxfFiles}
        />



        <DropZone
          title="Arquivos PDF (listas de corte)"
          accent="rose"
          accept=".pdf"
          multiple
          disabled={pdfStatus !== null}
          backgroundLogo={pdfLogo.url}
          onFiles={handlePdfFiles}
        />
      </div>

      {(outfitAudit||project.felderToolchain?.outfit) && (
        <section className="panel mt-4 p-4" data-testid="felder-outfit-audit">
          <h2 className="tech-label mb-3">
            Outfit Felder — {outfitAudit?.filename??project.felderToolchain?.outfitFilename??"catálogo do projeto"}
          </h2>
          <p className="text-sm text-muted-foreground">
            Referência documental: não libera ferramenta fisicamente na H100.
            {((outfitAudit?.result??project.felderToolchain?.outfit)?.v104Replacement3mmRegisteredInSnapshot)
              ?" V104 registra Ø3, mas montagem e Z0 seguem não comprovados."
              :" V104 não comprova a substituição da Ø4 por Ø3."}
          </p>
          <div className="mt-3 max-h-56 overflow-auto">
            <table className="w-full min-w-[480px] text-left text-xs">
              <thead><tr className="border-b border-border">
                <th className="p-2">Posição</th><th className="p-2">Ferramenta</th>
                <th className="p-2">Ø mm</th><th className="p-2">Tipo</th>
              </tr></thead>
              <tbody>
                {(outfitAudit?.result??project.felderToolchain?.outfit)?.drillSlots.map(slot=>(
                  <tr key={slot.slot} className="border-b border-border/60">
                    <td className="p-2">{slot.slot}</td>
                    <td className="p-2">{slot.outfitEquipped} / {slot.toolId}</td>
                    <td className="p-2">{slot.diameterMm??"—"}</td>
                    <td className="p-2">{slot.type||"—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {toolboxAudit && (
        <section className="panel mt-4 p-4" data-testid="felder-toolbox-audit">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="tech-label">Auditoria F4Toolbox — {toolboxAudit.filename}</h2>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={downloadToolboxAudit}>
                Baixar auditoria CSV
              </Button>
              {threeMmProposal && <Button size="sm" variant="outline"
                data-testid="baixar-perfil-broca-3mm"
                onClick={()=>downloadThreeMmProposal("json")}>
                Criar perfil Ø3 a partir da Ø4 (JSON)
              </Button>}
              {threeMmProposal && <Button size="sm" variant="outline"
                onClick={()=>downloadThreeMmProposal("csv")}>
                Comparar Ø4 → Ø3 (CSV)
              </Button>}
            </div>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">
            Cadastro analisado e vinculado ao projeto para pré-validação da exportação F4G.
            Divergências passam à quarentena, sem modificar S/F nem qualquer ferramenta.
            A imagem interna da ferramenta não é importada. Posição V104: substituição informada de
            Ø4 para Ø3, pendente de confirmação no Outfit/F4Toolbox.
          </p>
          {threeMmProposal && <div className="mt-3 rounded border border-amber-500/30 p-3 text-xs"
            data-testid="proposta-broca-3mm">
            <p className="font-semibold">Proposta documental de brocas Ø3 — NÃO importar diretamente na máquina</p>
            <p className="mt-1 text-muted-foreground">
              {threeMmProposal.draftTools.map(t=>t.proposedToolId+" ← "+t.sourceToolId).join(" · ")}.
              Diâmetro/segmentos de corte ajustados para 3 mm; UL, LL, haste, RPM e avanços
              permanecem valores copiados da Ø4, a confirmar na ferramenta física.
              A V104 é referência histórica, não novo Outfit ativo.
            </p>
            <p className="mt-1 text-warning">
              Os perfis baixados estão bloqueados para seleção automática F4G;
              furação passante Ø3 ainda exige ciclo G81 e Z0 comprovados.
            </p>
          </div>}
          <div className="mt-3 grid grid-cols-2 gap-2 text-sm md:grid-cols-4">
            <Info label="Ferramentas cadastradas" value={String(toolboxAudit.result.toolCount)} />
            <Info label="Candidatas Ø3" value={String(toolboxAudit.result.v104.candidateToolIds.length)} />
            <Info label="Cegas Ø3" value={String(toolboxAudit.result.v104.blindCandidateIds.length)} />
            <Info label="Passantes Ø3" value={String(toolboxAudit.result.v104.throughCandidateIds.length)} />
          </div>
          <p className="mt-3 text-sm font-medium text-warning">
            {toolboxAudit.result.v104.status==="NO_3MM_DRILL_IN_TOOLBOX"
              ? "Nenhuma broca Ø3 mm reconhecida neste arquivo. V104, UL/LL, Z0 e comandos passantes seguem não homologados."
              : "Há cadastro Ø3 mm compatível com o diâmetro, mas o arquivo não comprova montagem V104, Z0 ou sintaxe passante."}
          </p>
          <div className="mt-3 max-h-60 overflow-auto">
            <table className="w-full min-w-[650px] text-left text-xs">
              <thead><tr className="border-b border-border">
                <th className="p-2">Ferramenta</th><th className="p-2">Tipo</th>
                <th className="p-2">Ø (mm)</th><th className="p-2">UL / LL (mm)</th>
                <th className="p-2">RPM trabalho</th><th className="p-2">Avanço</th>
                <th className="p-2">Situação</th>
              </tr></thead>
              <tbody>
                {toolboxAudit.result.tools.map((tool,i)=>(
                  <tr key={`${tool.id}-${i}`} className="border-b border-border/60">
                    <td className="p-2">{tool.id}</td>
                    <td className="p-2">{tool.rawType || "Não identificado"}</td>
                    <td className="p-2">{tool.diameterMm ?? "—"}</td>
                    <td className="p-2">{tool.usableLengthMm ?? "—"} / {tool.lanceLengthMm ?? "—"}</td>
                    <td className="p-2">{tool.workingRpm ?? "—"}</td>
                    <td className="p-2">{tool.workingFeed ?? "—"}</td>
                    <td className="p-2">{tool.findings.length
                      ? tool.findings.map(f=>f.code).join(", ") : "Cadastro legível; máquina não homologada"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {toolboxAudit.result.findings.length>0 && (
            <ul className="mt-3 max-h-40 overflow-y-auto text-xs text-warning">
              {toolboxAudit.result.findings.map((f,i)=>
                <li key={i}>{f.severity}: {f.code} — {f.message}</li>)}
            </ul>
          )}
        </section>
      )}

      {f4NestAudit && (
        <section className="panel mt-4 p-4" data-testid="f4nest-audit">
          <h2 className="tech-label mb-3">Auditoria F4Nest — {f4NestAudit.filename}</h2>
          <p className="text-sm text-muted-foreground">
            Apenas leitura de resultados: não altera as peças, a orientação do nesting ou os arquivos CNC.
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2 text-sm md:grid-cols-4">
            <Info label="Materiais" value={String(f4NestAudit.result.projectCount)} />
            <Info label="Chapas" value={String(f4NestAudit.result.sheetCount)} />
            <Info label="Peças posicionadas" value={String(f4NestAudit.result.placementCount)} />
            <Info label="Sobras" value={String(f4NestAudit.result.restCount)} />
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            Programas F4G referenciados: {f4NestAudit.result.referencedPrograms.length}.
            Diâmetros de nesting: {f4NestAudit.result.toolDiametersMm.join(", ") || "não informados"} mm
            (não correspondem ao cadastro de brocas).
            Outfit: {f4NestAudit.result.outfits.join(", ") || "não informado"}.
          </p>
          <div className="mt-3 flex flex-wrap gap-2 text-xs">
            {f4NestAudit.result.rotationPairs.map((pair) => (
              <span key={`${pair.fileConfiguredRotation}-${pair.pieceRotation}`} className="rounded border border-border px-2 py-1">
                Rotation {pair.fileConfiguredRotation} / {pair.pieceRotation}: {pair.count}
              </span>
            ))}
          </div>
          {f4NestAudit.result.warnings.length>0 && (
            <ul className="mt-3 max-h-40 overflow-y-auto text-xs text-warning">
              {f4NestAudit.result.warnings.map((w,i)=><li key={i}>{w}</li>)}
            </ul>
          )}
        </section>
      )}

      {pdfStatus && (
        <p className="panel mt-4 animate-pulse p-3 text-sm text-primary">{pdfStatus}</p>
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
      {felderWarnings.length > 0 && (
        <section className="panel mt-4 p-4">
          <h2 className="tech-label mb-3">Conferência Felder — {felderWarnings.length} aviso(s)</h2>
          <ul className="max-h-72 space-y-2 overflow-y-auto text-xs text-warning">
            {felderWarnings.map((warning, index) => <li key={index}>{warning}</li>)}
          </ul>
        </section>
      )}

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
  accent,
  multiple,
  disabled,
  backgroundLogo,
  onText,
  onFile,
  onFiles,
}: {
  title: string;
  accept: string;
  hint?: string;
  accent: ImporterAccent;
  multiple?: boolean;
  disabled?: boolean;
  backgroundLogo?: string;
  onText?: (text: string, name: string) => void;
  onFile?: (file: File) => void;
  onFiles?: (files: File[]) => void;
}) {
  const [over, setOver] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const color = IMPORTER_COLORS[accent];
  const highlighted = !disabled && (over || hovered || focused);
  const read = (files: File[]) => {
    if (disabled || files.length === 0) return;
    if (onFiles) {
      onFiles(files);
      return;
    }
    const file = files[0];
    if (!file) return;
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
      data-import-accent={accent}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
      }}
      onDragOver={(event) => {
        event.preventDefault();
        if (!disabled) setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        read(Array.from(event.dataTransfer.files));
      }}
      className={`panel import-dropzone relative isolate flex min-h-32 flex-col items-center justify-center gap-1.5 overflow-hidden p-3 text-center transition-[background-color,border-color,box-shadow] duration-200 ${disabled ? "opacity-60" : ""}`}
      style={{
        borderColor: `color-mix(in oklab, var(--color-border) ${highlighted ? "50%" : "77%"}, ${color})`,
        background: `color-mix(in oklab, var(--color-card) ${highlighted ? "89%" : "96%"}, ${color})`,
        boxShadow: highlighted
          ? `0 0 0 1px color-mix(in oklab, ${color} 14%, transparent), 0 6px 24px -18px color-mix(in oklab, ${color} 55%, transparent)`
          : undefined,
      }}
    >
      <span
        className="pointer-events-none absolute inset-x-4 top-0 h-px opacity-75"
        style={{ background: `linear-gradient(90deg, transparent, ${color}, transparent)` }}
        aria-hidden="true"
      />
      {backgroundLogo && (
        <img
          src={backgroundLogo}
          alt=""
          aria-hidden="true"
          className="import-dropzone__logo pointer-events-none absolute"
        />
      )}
      <span
        className="relative z-10 flex size-9 items-center justify-center rounded-lg border"
        style={{
          color: `color-mix(in oklab, var(--color-foreground) 26%, ${color})`,
          borderColor: `color-mix(in oklab, var(--color-border) 78%, ${color})`,
          background: `color-mix(in oklab, var(--color-card) 92%, ${color})`,
        }}
      >
        <ImportArrowIcon className="size-7" />
      </span>
      <p className="relative z-10 text-sm font-medium text-foreground">{title}</p>
      <p className="relative z-10 text-xs leading-relaxed text-muted-foreground">
        {hint ?? (multiple ? "Arraste os arquivos aqui ou selecione" : "Arraste o arquivo aqui ou selecione")}
      </p>
      <div className="relative z-10 mt-1 flex flex-wrap items-center justify-center gap-2">
        <label
          className={`inline-flex items-center justify-center rounded border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring ${disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}
        >
          {multiple ? "Selecionar arquivos" : "Selecionar arquivo"}
          <input
            type="file"
            aria-label={`Selecionar ${multiple ? "arquivos" : "arquivo"}: ${title}`}
            accept={accept}
            multiple={multiple}
            disabled={disabled}
            className="sr-only"
            onChange={(event) => {
              read(Array.from(event.target.files ?? []));
              event.target.value = "";
            }}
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
