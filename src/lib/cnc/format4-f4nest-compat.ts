/**
 * Auditoria estática de integração Nestor F4G / F4Nest.
 *
 * Evidência: F4Nest.rar contém F4Nest.exe.config com rbImport apontando para
 * uma pasta F4G extraída e strings ReadExcelImport, HSSFWorkbook e F4GCode.Parser.
 * A presença de HSSFWorkbook NÃO prova incompatibilidade com .xlsx.
 * Não abre o executável Windows nem certifica aceitação no F4Nest real.
 */
import type {F4gProgram} from "./format4-f4g";

export type Format4F4NestStatus =
  "APTO_A_TESTE_DE_IMPORTACAO"|"REVISAR_PRECISAO_LEGADA"|"CORRIGIR_ESTRUTURA";
export interface Format4F4NestFinding {
  filename:string;
  programName:string;
  lengthF4gMm:number|null;
  widthF4gMm:number|null;
  thicknessF4gMm:number|null;
  lengthXlsxMm:number|null;
  widthXlsxMm:number|null;
  angle:number|null;
  quantity:number|null;
  labelMismatches:number;
  g81Commands:number;
  g241Commands:number;
  xlsxMode:string;
  status:Format4F4NestStatus;
  issues:string[];
}
const labels=["projeto","cliente","id","peca","dimensao","chapa",
  "obs","mod","programaa","programab","imagema"] as const;
const header=(body:string,key:"l"|"h"|"t"):number|null=>{
  const m=body.match(new RegExp("^"+key+"=([-+]?\\d+(?:\\.\\d+)?)\\r?$","m"));
  return m&&Number.isFinite(Number(m[1]))?Number(m[1]):null;
};
const variable=(body:string,key:string):string|null=>
  body.match(new RegExp("\\{"+key+"\\}=\\(\"([^\"]*)\"\\)"))?.[1]??null;
const numeric=(v:unknown):number|null=>typeof v==="number"&&Number.isFinite(v)?v:null;
const same=(a:number|null,b:number|null)=>
  a!==null&&b!==null&&Math.abs(a-b)<=0.001;
const csv=(v:unknown)=>'"'+String(v??"").replace(/"/g,'""')+'"';

/** Pré-validação documental do pacote, independente de homologação CNC. */
export function auditFormat4F4NestImport(
  programs:readonly F4gProgram[],
):Format4F4NestFinding[]{
  return programs.map(program=>{
    const body=program.text;
    const r=program.sheetRow;
    const filename=program.filename;
    const programName=String(r[1]??"");
    const l=header(body,"l"),h=header(body,"h"),t=header(body,"t");
    const xl=numeric(r[6]),xw=numeric(r[7]);
    const angle=numeric(r[5]),quantity=numeric(r[3]);
    const mode=program.xlsxDimensionMode??"EXACT_MM";
    const issues:string[]=[];
    if(r.length!==19)issues.push("XLSX_COLUNAS_DIFERENTES_DE_19");
    if(programName!==filename)issues.push("PROGRAMNAME_NAO_COINCIDE_F4G");
    if(!/^[^/\\]+\.f4g$/i.test(filename))issues.push("NOME_F4G_INVALIDO");
    if([l,h,t].some(n=>n===null||n<=0))issues.push("CABECALHO_F4G_DIMENSOES_INVALIDAS");
    if(![1,2].includes(angle??-1))issues.push("ANGLE_FORA_DOS_EXEMPLOS_1_2");
    if(quantity===null||!Number.isInteger(quantity)||quantity<=0)
      issues.push("QUANTIDADE_INVALIDA");
    if(!body.includes("isinch=0"))issues.push("UNIDADE_METRICA_NAO_CONFIRMADA");
    if(!body.includes('G107P"TemplateDivinize"'))
      issues.push("TEMPLATE_DA_AMOSTRA_NAO_PRESENTE");
    let labelMismatches=0;
    for(const [i,key] of labels.entries()){
      const expected=r[i+8];
      const actual=variable(body,key);
      if(expected!==key+'="'+(actual??"")+'"'||actual===null){
        labelMismatches++;
        issues.push("ROTULO_F4G_XLSX_DIVERGENTE_"+key.toUpperCase());
      }
    }
    const stem=filename.replace(/\.f4g$/i,"");
    if(variable(body,"id")!==stem||variable(body,"programaa")!==stem)
      issues.push("IDENTIFICADOR_NAO_COINCIDE_COM_PROGRAMA");
    const dimensionsExact=same(l,xl)&&same(h,xw);
    const dimensionsLegacy=l!==null&&h!==null&&xl===Math.trunc(l)&&xw===Math.trunc(h);
    if(!dimensionsExact&&!(mode==="LEGACY_INTEGER"&&dimensionsLegacy))
      issues.push("DIMENSAO_XLSX_DIFERE_DO_F4G");
    if(!dimensionsExact&&mode==="LEGACY_INTEGER"&&dimensionsLegacy)
      issues.push("PRECISAO_TRUNCADA_MODO_LEGADO");
    const structureBad=issues.some(s=>s!=="PRECISAO_TRUNCADA_MODO_LEGADO");
    const status:Format4F4NestStatus=structureBad?"CORRIGIR_ESTRUTURA":
      !dimensionsExact?"REVISAR_PRECISAO_LEGADA":"APTO_A_TESTE_DE_IMPORTACAO";
    return {filename,programName,lengthF4gMm:l,widthF4gMm:h,
      thicknessF4gMm:t,lengthXlsxMm:xl,widthXlsxMm:xw,
      angle,quantity,labelMismatches,
      g81Commands:(body.match(/(?:^|\r?\n)\s*G90G81D/g)??[]).length,
      g241Commands:(body.match(/G241T/g)??[]).length,
      xlsxMode:mode,status,issues};
  });
}
export function format4F4NestImportCsv(findings:readonly Format4F4NestFinding[]):string{
  const head=["arquivo_f4g","programname_xlsx","comprimento_f4g_mm","largura_f4g_mm",
    "espessura_f4g_mm","length_xlsx_mm","width_xlsx_mm","angle","quantity",
    "divergencias_rotulos","g81_ativos","g241_ativos","modo_dimensoes",
    "status_importacao_documental","pendencias"];
  return [head.map(csv).join(";"),...findings.map(f=>[
    f.filename,f.programName,f.lengthF4gMm,f.widthF4gMm,f.thicknessF4gMm,
    f.lengthXlsxMm,f.widthXlsxMm,f.angle,f.quantity,f.labelMismatches,
    f.g81Commands,f.g241Commands,f.xlsxMode,f.status,f.issues.join("|"),
  ].map(csv).join(";"))].join("\r\n");
}
export function format4F4NestImportReadme(
  findings:readonly Format4F4NestFinding[],blockedPieceCount:number,
):string{
  const count=(s:Format4F4NestStatus)=>findings.filter(f=>f.status===s).length;
  return [
    "AUDITORIA ESTATICA F4NEST / NESTOR CORTE PRO — F4G E EXCEL",
    "FONTE: pacote F4Nest.rar do operador (F4Nest.exe.config e strings do executavel).",
    "O arquivo config usa rbImport como caminho de pasta F4G EXTRAIDA; o programa nao le diretamente o ZIP por esta evidencia.",
    "O caminho rbImport e especifico de outro computador/pasta; configure o caminho local ao extrair.",
    "O EXE cita ReadExcelImport, HSSFWorkbook, F4GCode.Parser e ProgramName.",
    "HSSFWorkbook sugere suporte legado Excel .xls, mas NAO prova que .xlsx seja rejeitado.",
    "O Nestor fornece Lista de pecas Felder.xlsx na mesma pasta F4G/ dos programas.",
    "NENHUM teste de importacao real foi executado no F4Nest Windows.",
    "Programas avaliados: "+findings.length,
    "Aptos a TESTE documental de importacao: "+count("APTO_A_TESTE_DE_IMPORTACAO"),
    "Com perda de precisao do modo legado: "+count("REVISAR_PRECISAO_LEGADA"),
    "Erros estruturais: "+count("CORRIGIR_ESTRUTURA"),
    "Pecas sem F4G operacional completo (revisao separada): "+blockedPieceCount,
    "RECOMENDACAO: usar EXACT_MM na exportacao; nao arredondar ou truncar dimensoes do nesting silenciosamente.",
    "Conferir no F4Nest: tipo de planilha aceito (.xlsx/.xls), ProgramName, Angle, comprimento/largura, veio, materiais e quantidade.",
    "Conferir separadamente simulacao no F4Integrate: G81, G241, ferramenta, Z0, UL/LL, referencia de mesa e orientacao.",
    "Os arquivos F4G_REVISAO e PASSANTES_TODOS_EDICAO nao fazem parte do lote CNC principal.",
    "ESTE RELATORIO NAO HOMOLOGA A MAQUINA, NEM HABILITA FUROS PASSANTES OU USINAGEM.",
  ].join("\r\n")+"\r\n";
}
