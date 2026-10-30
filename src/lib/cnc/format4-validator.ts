import type { F4gExport, F4gProgram } from "./format4-f4g";
import { FORMAT4_H100_PROFILE } from "./format4-machine-profile";

export type Format4ValidationSeverity = "ERROR" | "WARNING" | "INFO";
export interface Format4ValidationIssue {
  severity: Format4ValidationSeverity;
  code: string;
  filename: string;
  message: string;
}
export interface Format4ValidationReport {
  profileId: string;
  programs: number;
  rejectedPieces: number;
  issues: Format4ValidationIssue[];
  hasBlockingErrors: boolean;
  /** Validação de estrutura NÃO equivale a homologação de usinagem. */
  machiningApproved: false;
}

const labels = ["projeto","cliente","id","peca","dimensao","chapa",
  "obs","mod","programaa","programab","imagema"] as const;
const numHeader = (source: string, key: string): number | null => {
  const m = source.match(new RegExp(`^${key}=([-+]?\\d+(?:\\.\\d+)?)\\r?import type { F4gExport, F4gProgram } from "./format4-f4g";
import { FORMAT4_H100_PROFILE } from "./format4-machine-profile";

export type Format4ValidationSeverity = "ERROR" | "WARNING" | "INFO";
export interface Format4ValidationIssue {
  severity: Format4ValidationSeverity;
  code: string;
  filename: string;
  message: string;
}
export interface Format4ValidationReport {
  profileId: string;
  programs: number;
  rejectedPieces: number;
  issues: Format4ValidationIssue[];
  hasBlockingErrors: boolean;
  /** Validação de estrutura NÃO equivale a homologação de usinagem. */
  machiningApproved: false;
}

const labels = ["projeto","cliente","id","peca","dimensao","chapa",
  "obs","mod","programaa","programab","imagema"] as const;
const numHeader = (source: string, key: string): number | null => {
  const m = source.match(, "m"));
  return m && Number.isFinite(Number(m[1])) ? Number(m[1]) : null;
};
const variable = (source: string, key: string): string | null => {
  const regex = new RegExp(`\\{${key}\\}=\\("([^"]*)"\\)`);
  return source.match(regex)?.[1] ?? null;
};
const labelValue = (value: unknown, key: string): string | null => {
  if (typeof value !== "string") return null;
  const prefix = `${key}="`;
  return value.startsWith(prefix) && value.endsWith('"')
    ? value.slice(prefix.length, -1) : null;
};
const close = (a: number, b: number) => Math.abs(a-b) <= 0.001;

function validateProgram(program: F4gProgram, issues: Format4ValidationIssue[]) {
  const file = program.filename;
  const error = (code: string, message: string) =>
    issues.push({severity:"ERROR",code,filename:file,message});
  const text = program.text;
  const row = program.sheetRow;
  if (!/^[^/\\]+\.f4g$/i.test(file)) error("FILENAME", "Nome de F4G inválido");
  if (!text.includes("[version]") || !text.includes("[header]") ||
      !text.includes("[/header]") || !text.includes('G107P"TemplateDivinize"'))
    error("F4G_STRUCTURE", "Cabeçalho ou template G107 ausente");
  if (row.length !== 19) error("XLSX_COLUMNS", `Esperadas 19 colunas; recebidas ${row.length}`);
  if (row[1] !== file) error("PROGRAM_NAME", "ProgramName não corresponde exatamente ao arquivo F4G");
  if (typeof row[3] !== "number" || !Number.isInteger(row[3]) || row[3] <= 0)
    error("QUANTITY", "Quantidade na XLSX inválida");
  if (![1,2].includes(Number(row[5]))) error("ANGLE", "Código Angle diferente dos valores observados (1/2)");
  const l = numHeader(text,"l"), h = numHeader(text,"h"), t = numHeader(text,"t");
  if (l === null || h === null || t === null || l <= 0 || h <= 0 || t <= 0) {
    error("F4G_DIMENSIONS", "Dimensões físicas F4G ausentes ou inválidas");
    return;
  }
  if (row[6] !== Math.trunc(l) || row[7] !== Math.trunc(h))
    error("XLSX_DIMENSIONS", "Length/Width não correspondem às medidas F4G segundo a convenção da referência");
  const stem = file.replace(/\.f4g$/i,"");
  for (let i=0; i<labels.length; i++) {
    const key=labels[i]!;
    const expected=labelValue(row[i+8],key);
    const actual=variable(text,key);
    if (expected === null || actual === null)
      error("LABEL_MISSING", `Campo ${key} ausente na XLSX ou no F4G`);
    else if (expected !== actual)
      error("LABEL_MISMATCH", `Campo ${key} diverge entre F4G e XLSX`);
  }
  for (const key of ["id","programaa"] as const) {
    if (variable(text,key) !== stem)
      error("PROGRAM_ID", `Campo ${key} não corresponde ao nome do programa`);
  }
  const dimensionLabel=variable(text,"dimensao");
  const d=dimensionLabel?.match(/^\s*(\d+(?:[.,]\d+)?)\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*$/i);
  if (!d || !close(Number(d[1]?.replace(",",".")),l) ||
      !close(Number(d[2]?.replace(",",".")),h) ||
      !close(Number(d[3]?.replace(",",".")),t)) {
    error("DIMENSION_LABEL", "Campo dimensao perde precisão ou difere de l/h/t do F4G");
  }
  if (!text.includes("isinch=0")) error("UNITS", "Não foi confirmada unidade métrica");
}

export function validateFormat4Export(result: F4gExport): Format4ValidationReport {
  const issues: Format4ValidationIssue[] = [];
  const seen = new Set<string>();
  for (const p of result.programs) {
    const k=p.filename.toLocaleLowerCase("en");
    if (seen.has(k)) issues.push({
      severity:"ERROR",code:"DUPLICATE_FILENAME",filename:p.filename,
      message:"Dois programas com o mesmo nome de arquivo"});
    seen.add(k);
    validateProgram(p,issues);
  }
  if (!result.programs.length) issues.push({
    severity:"WARNING",code:"EMPTY_PACKAGE",filename:"",
    message:"Nenhum programa apto: o pacote conterá apenas diagnóstico e XLSX sem peças"});
  if (result.blocked.length) issues.push({
    severity:"WARNING",code:"PARTIAL_BATCH",filename:"",
    message:`${result.blocked.length} peça(s) não convertida(s); consultar manifesto de bloqueios`});
  if (result.programs.length) issues.push({
    severity:"WARNING",code:"TOOL_MAPPING_UNCONFIRMED",filename:"",
    message:"Código T1004 e parâmetros do F4Toolbox não foram homologados; não executar na máquina"});
  issues.push({
    severity:"INFO",code:"REFERENCE_ONLY",filename:"",
    message:"O perfil H100 é referencial e não comprova compatibilidade operacional nem segurança"});
  return {
    profileId: FORMAT4_H100_PROFILE.id,
    programs:result.programs.length,rejectedPieces:result.blocked.length,
    issues,
    hasBlockingErrors:issues.some(x=>x.severity==="ERROR"),
    machiningApproved:false,
  };
}
