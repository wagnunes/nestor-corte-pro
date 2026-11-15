/** Exportador piloto F4G — FORMAT-4 profit H100.
 * Estrutura reproduzida de programas originais enviados pelo usuário.
 * Programas devem ser simulados/verificados no ambiente Format4 ANTES da máquina.
 * Fail closed: operações sem mapeamento validado nunca são descartadas.
 */
import JSZip from "jszip";
import { validateFormat4Export } from "./format4-validator";
import { explainF4gOperation, validatedOriginalG231 } from "./format4-operation-proof";
import { reviewFormat4Drilling, type Format4DrillFinding } from "./format4-drill-validator";
import { auditFormat4Blocked } from "./format4-blocked-audit";
import { reviewFormat4Through3mm } from "./format4-through-3mm-audit";
import {reviewFormat4FaceAThrough3mm, compareFormat4Through3mmSample, type Format4Through3mmEvidenceRow, type Format4Through3mmSample} from "./format4-through-3mm-evidence";
import { auditFormat4UnconfirmedFaces, type Format4FaceReview } from "./format4-face-audit";
import { auditFormat4HorizontalDrilling, type Format4HorizontalFinding } from "./format4-horizontal-preflight";
import { selectFormat4FaceAHoles, type Format4IgnoredHole } from "./format4-face-a-holes";
import { convertFormat4Drills3To4, type Format4DiameterConversion } from "./format4-diameter-conversion";
import type { Format4RhexCrosscheckFinding, Format4RhexCrosscheckResult } from "./format4-rhex-crosscheck";
import type { Piece, Project } from "./types";

const number = (n: number) => Number(n.toFixed(3)).toString();
const safe = (s: string) => s.replace(/[\r\n"();{}]/g, " ").trim().slice(0, 120);
/** Perfil observado nos 376 F4G originais: o parâmetro W só aparece
 * em peças com lado menor <= 70 mm. Não inferir W para outras espessuras. */
export function format4ContourW(length: number, width: number, thickness: number): string | null {
  if (![length, width, thickness].every(n => Number.isFinite(n) && n > 0)) return null;
  if (Math.min(length, width) > 70.0001) return "";
  if (thickness === 15) return "W13";
  if (thickness === 18) return "W16";
  return null;
}

/** G241 deste perfil serve somente para contorno retangular. */
function isRectangularContour(contour: Piece["contour"], length: number, width: number): boolean {
  if (!contour?.length) return true;
  const points = [...contour];
  if (points.length === 5 && Math.hypot(points[0]!.x - points[4]!.x, points[0]!.y - points[4]!.y) < 0.01) points.pop();
  if (points.length !== 4) return false;
  const eps = 0.05;
  const corners: [number,number][] = [[0,0],[length,0],[length,width],[0,width]];
  const seen = new Set<number>();
  for (const pt of points) {
    if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return false;
    const corner = corners.findIndex(([x,y])=>Math.abs(pt.x-x)<eps && Math.abs(pt.y-y)<eps);
    if (corner < 0 || seen.has(corner)) return false;
    seen.add(corner);
  }
  return seen.size===4;
}

export const FORMAT4_XLSX_HEADERS = [
  "Material", "ProgramName", "Mirror", "Quantity", "OptQuantity",
  "Angle", "Length", "Width",
  ...Array.from({length:11},(_,i)=>`LabelInfo${i+1}`),
] as const;
export type F4gSheetRecord = (string | number)[];
export type Format4AngleOrigin = "FELDER_XLSX" | "GRAIN_RULE" | "PROVISIONAL";
export interface F4gProgram { filename: string; text: string; warnings: string[]; sheetRow: F4gSheetRecord; angleOrigin: Format4AngleOrigin }
/** Registro documental do arquivo de referência usado na exportação, sem homologação CNC. */
export type Format4RhexReferenceReceipt = Pick<Format4RhexCrosscheckResult,
  "filename" | "referencePartCount" | "referenceJobCount" | "referenceLateralJobCount"
  | "matchedOperations" | "indexedMatchedOperations" | "invalidIndexOperations"
  | "unmatchedOperations" | "ambiguousOperations">;
export interface F4gExport { diameterConversions?: Format4DiameterConversion[]; through3mmEvidence?: Format4Through3mmEvidenceRow[]; through3mmSample?: Format4Through3mmSample; ignoredFaceAHoles?: Format4IgnoredHole[]; selectedFaceADrillCount?:number; rhexReferenceReceipt?: Format4RhexReferenceReceipt; programs: F4gProgram[]; blocked: { code: string; reason: string }[]; drillFindings?: Format4DrillFinding[]; faceReview?: Format4FaceReview[]; horizontalReview?: Format4HorizontalFinding[]; rhexCrosscheckFindings?: Format4RhexCrosscheckFinding[]; rhexIndexedProofs?: {pieceCode:string;operationId:string;originalJobIndex:number;lateralFace:string;status:string}[]; contourWFindings?: {code:string;lengthMm:number;widthMm:number;thicknessMm:number;minSideMm:number}[] }

/** Apenas furos verticais com centro, diâmetro e profundidade conhecidos.
 * G90G81, D e Z reproduzem a família de comandos do pacote de referência.
 */
export function buildFormat4ProfitH100(project: Project, pieces: Piece[]): F4gExport {
  const programs: F4gProgram[] = [];
  const blocked: F4gExport["blocked"] = [];
  const names = new Set<string>();
  const faceASelection=selectFormat4FaceAHoles(pieces);
  // Todas as validações operacionais F4G usam SOMENTE as operações da face A.
  // Os demais furos são excluídos do pós, mas auditados separadamente.
  const originalFaceAPieces=faceASelection.pieces;
  // Somente este pós-processador recebe a cópia com os furos TOP Ø3 -> Ø4.
  const {pieces:selectedPieces,conversions:diameterConversions} =
    convertFormat4Drills3To4(originalFaceAPieces);
  // Validações de saída em Ø4; auditorias de origem preservam Ø3.
  const drillFindings = reviewFormat4Drilling(selectedPieces);
  const faceReview = auditFormat4UnconfirmedFaces(originalFaceAPieces);
  const horizontalReview = auditFormat4HorizontalDrilling(originalFaceAPieces).rows;
  const through3mmEvidence=reviewFormat4FaceAThrough3mm(originalFaceAPieces);
  const contourWFindings: NonNullable<F4gExport["contourWFindings"]> = [];
  for (const p of selectedPieces) {
    // Face A: furos fora do escopo já foram retirados da cópia F4Integrate.
    // Canais, contornos e demais operações mantêm as validações anteriores.
    const length = p.width, width = p.height, t = p.thickness;
    if (length === null || width === null || t === null ||
        ![length, width, t].every(n => Number.isFinite(n) && n > 0)) {
      blocked.push({ code: p.code, reason: "Dimensões ou espessura inválidas" }); continue;
    }
    if (!isRectangularContour(p.contour, length, width)) {
      blocked.push({code:p.code,reason:"Contorno irregular sem mapeamento F4G seguro (G241 só para retângulos)"}); continue;
    }
    if (p.felderSheetAngle != null && p.felderSheetAngle !== 1 && p.felderSheetAngle !== 2) {
      blocked.push({code:p.code,reason:`Angle original não reconhecido (${p.felderSheetAngle}); exigida confirmação no F4Integrate`});
      continue;
    }
    const contourW = format4ContourW(length!, width!, t!);
    if (contourW === null) {
      contourWFindings.push({code:p.code,lengthMm:length,widthMm:width,thicknessMm:t,minSideMm:Math.min(length,width)});
      blocked.push({code:p.code,reason:"Parâmetro de contorno W não mapeado para peça estreita nesta espessura"}); continue;
    }
    // Bloqueio conservador: se a profundidade excede TODO UL compatível
    // cadastrado, não gerar F4G piloto silenciosamente para essa furação.
    const pieceDrillFindings=reviewFormat4Drilling([p]);
    const unsupportedDrill=pieceDrillFindings.find(issue=>
      issue.severity==="BLOCK" && [
        "DEPTH_EXCEEDS_REFERENCE_UL", "NO_LIBRARY_DRILL", "NO_OUTFIT_SLOT",
      ].includes(issue.code));
    if(unsupportedDrill){
      const converted=diameterConversions.some(row=>
        row.pieceId===p.id&&row.operationId===unsupportedDrill.operationId);
      const prefix=converted ? "Conversão F4Integrate Ø3→Ø4 aplicada, porém sem liberação para a H100. " : "";
      blocked.push({code:p.code,reason:`${prefix}Operação ${unsupportedDrill.operationId} [${unsupportedDrill.code}]: ${unsupportedDrill.message}`});
      continue;
    }
    // Não interromper uma peça por um motivo genérico: informar qual operação
    // e por que ela não pode ser convertida para este perfil F4Integrate.
    const invalid = p.operations.map(op => ({op,reason:explainF4gOperation(op,length,width,t)}))
      .find(entry=>entry.reason!==null);
    if (invalid) {
      blocked.push({
        code:p.code,
        reason:`Operação ${invalid.op.type} (${invalid.op.id}): ${invalid.reason}`,
      });
      continue;
    }
    const name = p.code.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 48) || "PECA";
    const lines = [
      "[version]", 'versioninfo="1.7.5.185"', "[/version]", "[header]",
      `l=${number(length)}`, `h=${number(width)}`, `t=${number(t)}`,
      "isinch=0", 'area="AD1"', "offsetx=0", "offsety=0", "offsetz=0",
      "rawxm=0", "rawym=0", "rawzm=0", "rawxp=0", "rawyp=0", "rawzp=0",
      'outfit="Default"', "microlinearfilter=0", 'comment=""',
      'sequenceorder="ProgramSequences"', "[/header]", "",
      `G107P"TemplateDivinize"X(${number(length)}/2)Y(${number(width)}/2)V1W0S0Q0:`,
      '{Material}=(" ");', '{ProgramName}=(" ");', '{Mirror}=(" ");',
      '{Quantity}=(" ");', '{OptQuantity}=(" ");', '{Angle}=(" ");',
      '{Length}=(" ");', '{Width}=(" ");',
      `{projeto}=("${safe(project.name)}");`,
      `{cliente}=("${safe(project.client)}");`,
      `{id}=("${safe(p.id)}");`,
      `{peca}=("${safe(p.code)}");`,
      `{dimensao}=("${number(length)} x ${number(width)} x ${number(t)}");`,
      '{chapa}=(" ");', '{obs}=(" ");',
      `{mod}=("${safe([p.module?.number, p.module?.description].filter(Boolean).join(" - "))}");`,
      '{programaa}=(" ");', '{programab}=(" ");', '{imagema}=(" ")', "",
      // Contorno de referência: conferir T1004 e W na simulação F4Integrate.
      `M21G241T1004Z(-t-0,2);(-t-0,2)D0I10J0K1V1${contourW}S0B1`,
      ...p.operations.map(op => op.type==="CHANNEL"
        ? validatedOriginalG231(op)!
        : `G90G81D${number(op.diameter!)};0X${number(op.x!)}Y${number(op.y!)}Z-${number(op.depth!)}F2000U0S6000`),
    ];
    let filename = `${name}.f4g`;
    if (names.has(filename.toLowerCase())) filename = `${name}_${p.id.replace(/[^a-zA-Z0-9]/g,"").slice(0,12)}.f4g`;
    if (names.has(filename.toLowerCase())) { blocked.push({code:p.code,reason:"Nome de programa F4G duplicado"});continue; }
    names.add(filename.toLowerCase());
    const programId = filename.replace(/\.f4g$/i, "");
    const label = (key: string, value: string) => `${key}="${value.replace(/[\r\n"]/g," ").trim()}"`;
    const material = (p.material || project.settings.sheet.material || "").trim();
    const l = Math.trunc(length), w = Math.trunc(width), thickness = number(t);
    // Exemplo de referência: 362 linhas principais, 14 programas B complementares.
    // Não criar referência programab a arquivo B que não tenha sido exportado.
    // A planilha Felder e as variáveis visíveis no F4Integrate usam uma única
    // fonte por peça. Lotes importados podem reunir projetos diferentes.
    const metadata = {
      projeto: safe(p.felderSheetLabels?.["projeto"] || p.felderLabelProject?.trim() || project.name),
      cliente: safe(p.felderSheetLabels?.["cliente"] || project.client),
      id: safe(programId),
      peca: safe(p.felderSheetLabels?.["peca"] || p.name || p.code),
      // LabelInfo5 é exibido pelo F4Integrate: não truncar medidas decimais.
      // Length/Width numéricos da XLSX permanecem inteiros pelo padrão do lote Felder.
      dimensao: `${number(length)}x${number(width)}x${thickness}`,
      chapa: safe(p.felderSheetLabels?.["chapa"] || material),
      obs: safe(p.felderSheetLabels?.["obs"] || ""),
      mod: safe(p.felderSheetLabels?.["mod"] ||
        [p.module?.number, p.module?.description].filter(Boolean).join(" - ")),
      programaa: safe(programId),
      programab: "",
      imagema: safe(p.felderSheetLabels?.["imagema"] || ""),
    };
    const labelFields = ["projeto", "cliente", "id", "peca", "dimensao", "chapa",
      "obs", "mod", "programaa", "programab", "imagema"] as const;
    const angleOrigin: Format4AngleOrigin = p.felderSheetAngle === 1 || p.felderSheetAngle === 2
      ? "FELDER_XLSX" : (p.grainDirection === "horizontal" || p.grainDirection === "vertical" ? "GRAIN_RULE" : "PROVISIONAL");
    const angle = p.felderSheetAngle === 1 || p.felderSheetAngle === 2
      ? p.felderSheetAngle : (p.grainDirection === "horizontal" ? 1 : 2);
    const sheetRow: F4gSheetRecord = [
      material, filename, 0, Math.max(1,Math.trunc(p.quantity)), 0,
      angle, l, w, ...labelFields.map(field => label(field, metadata[field])),
    ];
    for (const field of labelFields) {
      const index = lines.findIndex(line => line.startsWith(`{${field}}=`));
      if (index < 0) continue;
      // Um único valor de etiqueta, com precisão física, em F4G e XLSX.
      // Os campos de comprimento/largura numéricos da XLSX seguem a amostra.
      const value = metadata[field];
      lines[index] = `{${field}}=("${safe(value)}")${field === "imagema" ? "" : ";"}`;
    }
    programs.push({ filename, sheetRow, angleOrigin, text: lines.join("\r\n") + "\r\n", warnings: [
      "PILOTO: exige importação e simulação no F4Integrate antes da execução.",
      "Validar no F4Integrate: TemplateDivinize, G241, W, ferramenta T1004, G81, origem, profundidades e parâmetros de avanço.",
      "Furação piloto G90G81D...;0 somente para furos TOP não passantes. Sem calibração automática do F4Toolbox.",
      ...(faceASelection.ignoredHoles.some(f=>f.pieceId===p.id) ?
        [`FILTRO FACE A: ${faceASelection.ignoredHoles.filter(f=>f.pieceId===p.id).length} furo(s) de outras faces ou sem comprovação omitidos deste programa. Ver F4G_FUROS_IGNORADOS_FACE_A.csv.`] : []),
      ...(diameterConversions.some(row=>row.pieceId===p.id)
        ? ["CONVERSÃO EXCLUSIVA F4INTEGRATE: furos Ø3 de face A ajustados para Ø4 neste F4G; projeto e outros pós-processadores inalterados. Conferir Ø4, Outfit, Z0 e simulação antes de produzir."]
        : []),
      ...[...new Set(pieceDrillFindings.filter(issue=>issue.severity==="REVIEW")
        .map(issue=>`${issue.code}: ${issue.message}`))],
      ...p.operations.filter(op=>op.metadata["f4gFaceReviewed"]===true).map(op=>
        `Face ${op.face} da operação ${op.id} confirmada manualmente apenas nesta exportação; validar novamente no F4Integrate.`),
      ...(p.operations.some(op=>op.type==="CHANNEL")
        ? ["Canais G231 ativos e inalterados preservados do F4G de origem; confirmar ferramenta T1004, face e trajetória no F4Integrate."]
        : []),
      ...p.operations.filter(op => ![4,5,8,15].includes(op.diameter ?? -1))
        .map(op => `Diâmetro ${op.diameter} mm não consta das amostras G81; conferir ferramenta no F4Toolbox.`),
      ...(angleOrigin === "FELDER_XLSX" ? [] : [
        `ANGLE_${angleOrigin}: código ${angle} inferido sem informação de orientação Felder; conferir antes de fabricar.`,
      ]),
      "Comprimento/largura na XLSX são valores inteiros, como na amostra Felder; dimensões precisas permanecem no F4G.",
      ...(p.quantity > 1 ? [`Programa reutilizado para ${p.quantity} unidades; configurar quantidade na máquina.`] : []),
    ]});
  }
  return { programs, blocked, drillFindings, contourWFindings, faceReview, horizontalReview,
    ignoredFaceAHoles:faceASelection.ignoredHoles,selectedFaceADrillCount:faceASelection.selectedDrillCount,
    through3mmEvidence,diameterConversions };
}

export async function format4ProfitH100Zip(result: F4gExport): Promise<Blob> {
  // Confere nomes, dimensões e etiquetas antes de permitir um pacote
  // inconsistente. Não muda nem reinterpreta os comandos F4G.
  const integrity = validateFormat4Export(result);
  if (integrity.hasBlockingErrors) {
    const first = integrity.issues.find(issue => issue.severity === "ERROR");
    throw new Error(`Pacote F4G/XLSX inconsistente (${first?.code ?? "VALIDACAO"}): ${first?.message ?? "verifique os dados"}.`);
  }
  const zip = new JSZip();
  for (const p of result.programs) zip.file("F4G/" + p.filename, p.text);
  // Planilha é parte essencial do lote F4Integrate: mesma pasta dos F4G.
  const XLSX = await import("xlsx");
  const workbook = XLSX.utils.book_new();
  const worksheet = XLSX.utils.aoa_to_sheet([
    [...FORMAT4_XLSX_HEADERS],
    ...result.programs.map(p=>p.sheetRow),
  ]);
  worksheet["!cols"] = [{wch:30},{wch:28},{wch:9},{wch:11},{wch:14},{wch:9},{wch:12},{wch:12},
    ...Array.from({length:11},()=>({wch:32}))];
  XLSX.utils.book_append_sheet(workbook,worksheet,"Worksheet");
  const workbookBytes = XLSX.write(workbook,{bookType:"xlsx",type:"array"});
  zip.file("F4G/Lista de pecas Felder.xlsx",workbookBytes);
  const csv = (value: string) => `"${value.replace(/"/g, '""')}"`;
  zip.file("F4G_VERIFICACAO_ORIENTACAO.csv", [
    "programa;angle;origem_do_angle;status",
    ...result.programs.map(p=>[p.filename,String(p.sheetRow[5]),p.angleOrigin,
      p.angleOrigin==="FELDER_XLSX" ? "ORIGINAL_DA_PLANILHA" : "REVISAR_ANTES_DA_PRODUCAO"].map(csv).join(";")),
  ].join("\r\n"));
  // Ø3 -> Ø4 documentado, mesmo quando o programa F4G for bloqueado.
  zip.file("F4G_CONVERSAO_3_PARA_4.csv", [
    "peca;id_peca;operacao;tipo;face;diametro_projeto_mm;diametro_preparado_f4_mm;profundidade_mm;estado;observacao",
    ...(result.diameterConversions??[]).map(row=>[
      row.pieceCode,row.pieceId,row.operationId,row.operationType,row.face,
      String(row.originalDiameterMm),String(row.exportDiameterMm),
      row.depthMm===null?"":String(row.depthMm),row.status,
      "Somente F4Integrate; programa incluido no ZIP apenas se validacoes de maquina e Outfit permitirem",
    ].map(csv).join(";")),
  ].join("\r\n"));
  zip.file("F4G_VERIFICACAO_FURACAO.csv", [
    "peca;operacao;tipo_broca;face;diametro_mm;profundidade_mm;gravidade;codigo;ferramentas_referencia;posicoes_referencia;observacao",
    ...(result.drillFindings??[]).map(f=>[
      f.pieceCode,f.operationId,f.kind,f.face,
      f.diameterMm===null?"":String(f.diameterMm),f.depthMm===null?"":String(f.depthMm),
      f.severity,f.code,f.referenceToolIds.join(","),f.observedSlots.join(","),f.message,
    ].map(csv).join(";")),
  ].join("\r\n"));
  zip.file("VALIDACAO_F4INTEGRATE.csv", [
    "severidade;codigo;arquivo;mensagem",
    ...integrity.issues.map(issue =>
      [issue.severity, issue.code, issue.filename, issue.message].map(csv).join(";")),
  ].join("\r\n"));
  // Os passantes Ø3 permanecem registrados pelo diâmetro ORIGINAL, mesmo
  // que a cópia de análise F4Integrate tenha preparado Ø4.
  const through3mm = result.through3mmEvidence
    ? result.through3mmEvidence.map(row=>({
      pieceCode:row.pieceCode,operationId:row.operationId,face:row.face,
      diameterMm:3,depthMm:row.depthDeclaredMm,status:"NAO_HOMOLOGADO",
      pending:"Conversão de diâmetro não homologa passante: comprovar comando, UL/LL, Outfit e Z0",
    }))
    : reviewFormat4Through3mm(result.drillFindings ?? []);
  zip.file("F4G_PASSANTES_3MM_HOMOLOGACAO.csv", [
    "peca;operacao;face;diametro_mm;profundidade_declarada_mm;status;pendencias",
    ...through3mm.map(row => [
      row.pieceCode,row.operationId,row.face,String(row.diameterMm),
      row.depthMm===null?"":String(row.depthMm),row.status,row.pending,
    ].map(csv).join(";")),
  ].join("\r\n"));
  // Evidências Ø3 passantes de face A: nunca alteram programs/blocked/TOOLBOX.
  const throughRows=result.through3mmEvidence??[];
  const groups=new Map<string,{rows:Format4Through3mmEvidenceRow[];pieceCodes:Set<string>}>();
  for(const row of throughRows){
    const key=JSON.stringify([row.thicknessMm,row.depthDeclaredMm,row.declaredDepthRelation]);
    const group=groups.get(key)??{rows:[],pieceCodes:new Set<string>()};
    group.rows.push(row);group.pieceCodes.add(row.pieceCode);groups.set(key,group);
  }
  zip.file("F4G_PASSANTES_3MM_MEDIDAS_FACE_A.csv",[
    "peca;id_peca;operacao;material;face;diametro_mm;espessura_chapa_mm;profundidade_declarada_mm;diferenca_declarada_mm;relacao_profundidade_espessura;status_maquina",
    ...throughRows.map(f=>[
      f.pieceCode,f.pieceId,f.operationId,f.material,f.face,String(f.diameterMm),
      f.thicknessMm===null?"":String(f.thicknessMm),
      f.depthDeclaredMm===null?"":String(f.depthDeclaredMm),
      f.depthMinusThicknessMm===null?"":String(f.depthMinusThicknessMm),
      f.declaredDepthRelation,f.status,
    ].map(csv).join(";")),
  ].join("\r\n"));
  zip.file("F4G_PASSANTES_3MM_RESUMO_DIMENSOES.csv",[
    "espessura_chapa_mm;profundidade_declarada_mm;relacao_profundidade_espessura;operacoes;pecas_distintas;status_maquina",
    ...[...groups.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([_,g])=>{
      const row=g.rows[0]!;
      return [row.thicknessMm===null?"":String(row.thicknessMm),
        row.depthDeclaredMm===null?"":String(row.depthDeclaredMm),row.declaredDepthRelation,
        String(g.rows.length),String(g.pieceCodes.size),
        "BLOQUEADO_PASSANTE_3MM_SEM_HOMOLOGACAO"].map(csv).join(";");
    }),
  ].join("\r\n"));
  const sample=result.through3mmSample;
  zip.file("F4G_PASSANTES_3MM_AMOSTRA_ORIGINAL.csv",[
    "estado_amostra;arquivo;linha;unidades_cabecalho;espessura_cabecalho_mm;total_g81_ativos;total_g81_d3;diametro_linha_mm;modificador_g81;z_literal_original;comando_original;estado_interpretacao;homologacao",
    ...(!sample ? [
      ["AMOSTRA_NAO_FORNECIDA","","","","","","","","","","",
        "Nenhum F4G original foi fornecido nesta exportacao","NAO_HOMOLOGADO"].map(csv).join(";")
    ] : sample.commands.length ? sample.commands.map(c=>[
      "AMOSTRA_FORNECIDA",sample.filename,String(c.sourceLine),sample.units,
      sample.thicknessHeaderMm===null?"":String(sample.thicknessHeaderMm),
      String(sample.activeG81Count),String(sample.observedD3Count),
      c.diameterMm===null?"":String(c.diameterMm),
      c.modifier===null?"":String(c.modifier),c.zExpression,
      c.rawCommand,c.parsingStatus,sample.approval,
    ].map(csv).join(";")) : [[
      "AMOSTRA_SEM_G81_ATIVO",sample.filename,"",sample.units,
      sample.thicknessHeaderMm===null?"":String(sample.thicknessHeaderMm),
      "0","0","","","","","Nenhum G81 ativo na amostra",sample.approval
    ].map(csv).join(";")]),
  ].join("\r\n"));
  // Confronto apenas dimensional/documental com UM F4G original.
  // Não atribui G81 a furo específico e NUNCA libera programa passante.
  zip.file("F4G_PASSANTES_3MM_CONFRONTO_AMOSTRA.csv", [
    "espessura_lote_mm;profundidade_lote_mm;relacao;operacoes;pecas_distintas;arquivo_amostra;espessura_amostra_mm;g81_d3_legiveis;status_confronto;status_maquina",
    ...compareFormat4Through3mmSample(throughRows,sample).map(row=>[
      row.thicknessMm===null?"":String(row.thicknessMm),
      row.depthDeclaredMm===null?"":String(row.depthDeclaredMm),
      row.depthRelation,String(row.operations),String(row.distinctPieces),
      row.originalFilename,row.sampleThicknessMm===null?"":String(row.sampleThicknessMm),
      String(row.observedD3Count),row.status,row.machineStatus,
    ].map(csv).join(";")),
  ].join("\r\n"));
  zip.file("F4G_CONTORNO_W_PENDENCIAS.csv", [
    "peca;comprimento_mm;largura_mm;espessura_mm;menor_lado_mm;status;proxima_acao",
    ...(result.contourWFindings ?? []).map(f => [
      f.code,String(f.lengthMm),String(f.widthMm),String(f.thicknessMm),
      String(f.minSideMm),"W_NAO_MAPEADO",
      "Comparar com F4G original de material e espessura equivalentes; não inferir W",
    ].map(csv).join(";")),
  ].join("\r\n"));
  // Auditar todas as operações, inclusive as peças bloqueadas antes por outros motivos.
  zip.file("F4G_FACES_FURACAO_PENDENTES.csv", [
    "peca;id_peca;operacao;tipo;face_informada;face_original_rhex;face_lateral_rhex;evidencia_origem;indice_job_rhex;x_mm;y_mm;diametro_mm;profundidade_mm;arquivo_origem;linha_origem;G81_original;expressao_Z;modificador_G81;status;proxima_acao",
    ...(result.faceReview ?? []).map(f => [
      f.pieceCode,f.pieceId,f.operationId,f.operationType,f.reportedFace,
      f.rawRhexFace,f.lateralFace,f.originEvidence,f.rhexJobIndex===null?"":String(f.rhexJobIndex),
      f.xMm===null?"":String(f.xMm),f.yMm===null?"":String(f.yMm),
      f.diameterMm===null?"":String(f.diameterMm),f.depthMm===null?"":String(f.depthMm),
      f.sourceFile,f.sourceLine===null?"":String(f.sourceLine),
      f.rawG81,f.zExpression,f.g81Modifier,f.status,f.nextAction,
    ].map(csv).join(";")),
  ].join("\r\n"));
  // Contagem por estado documental, sem duplicar operações nem inferir faces.
  const faceCounts = new Map<string,number>();
  for (const f of result.faceReview ?? []) {
    const key = f.status + "|" + f.originEvidence;
    faceCounts.set(key,(faceCounts.get(key)??0)+1);
  }
  zip.file("F4G_RESUMO_FACES_RHEX.csv", [
    "status;evidencia_origem;operacoes",
    ...[...faceCounts].sort(([a],[b])=>a.localeCompare(b)).map(([key,n])=>
      [...key.split("|"),String(n)].map(csv).join(";")),
  ].join("\r\n"));
  zip.file("F4G_CONFRONTO_RHEX_AMBIGUIDADES.csv", [
    "peca;id_peca;operacao;x_mm;y_mm;diametro_mm;profundidade_mm;quantidade_candidatos;faces_candidatas;indices_job_candidatos;indice_original_informado;status",
    ...(result.rhexCrosscheckFindings??[]).map(f=>[
      f.pieceCode,f.pieceId,f.operationId,
      f.xMm===null?"":String(f.xMm),f.yMm===null?"":String(f.yMm),
      f.diameterMm===null?"":String(f.diameterMm),f.depthMm===null?"":String(f.depthMm),
      String(f.candidateCount),f.candidateFaces,f.candidateJobIndices,
      f.originalJobIndex===null?"":String(f.originalJobIndex),f.status,
    ].map(csv).join(";")),
  ].join("\r\n"));
  zip.file("F4G_CONFRONTO_RHEX_INDICES.csv", [
    "peca;operacao;indice_job_original;face_lateral_confirmada;status",
    ...(result.rhexIndexedProofs??[]).map(f=>[
      f.pieceCode,f.operationId,String(f.originalJobIndex),f.lateralFace,f.status,
    ].map(csv).join(";")),
  ].join("\r\n"));
  // Pré-homologação horizontal informativa: não produz comando de máquina.
  zip.file("F4G_FURACAO_HORIZONTAL_PENDENCIAS.csv", [
    "peca;id_peca;operacao;tipo;face_projeto;face_original_rhex;lado_lateral;estado_lado;indice_job_original;prova_indice;x_local_mm;y_local_mm;diametro_mm;profundidade_mm;estado_geometria;arquivo_origem;comprovacoes_pendentes;estado_maquina",
    ...(result.horizontalReview??[]).map(row=>[
      row.pieceCode,row.pieceId,row.operationId,row.operationType,row.faceInProject,
      row.rawRhexFace,row.lateralFace,row.faceStatus,
      row.jobIndex===null?"":String(row.jobIndex),row.jobIndexProof,
      row.xLocalMm===null?"":String(row.xLocalMm),row.yLocalMm===null?"":String(row.yLocalMm),
      row.diameterMm===null?"":String(row.diameterMm),row.depthMm===null?"":String(row.depthMm),
      row.geometryStatus,row.sourceFile,row.requiredProofs,row.machineStatus,
    ].map(csv).join(";")),
  ].join("\r\n"));
  const hRows=result.horizontalReview??[];
  const horizontalStatuses=["LADO_IDENTIFICADO","LADO_AMBIGUO","FACE_CONFLITANTE","LADO_NAO_COMPROVADO"];
  zip.file("F4G_RESUMO_FURACAO_HORIZONTAL.csv", [
    "estado_lado;operacoes;status_maquina",
    ...horizontalStatuses.map(status=>[
      status,String(hRows.filter(row=>row.faceStatus===status).length),
      "BLOQUEADO_HORIZONTAL_SEM_HOMOLOGACAO",
    ].map(csv).join(";")),
  ].join("\r\n"));
  // O ZIP informa explicitamente se houve arquivo RHEX selecionado na exportação.
  // Arquivos de confronto vazios sem esta informação são inconclusivos.
  const refReceipt=result.rhexReferenceReceipt;
  zip.file("F4G_REFERENCIA_RHEX_EXPORTACAO.csv", [
    "estado_referencia;arquivo_referencia;pecas_no_rhex;jobs_no_rhex;jobs_laterais_no_rhex;furos_identificados;indices_originais_comprovados;furos_ambiguos;furos_sem_correspondencia;indices_invalidos;status_maquina;observacao",
    [
      refReceipt?"REFERENCIA_SELECIONADA_E_CONFRONTADA":"REFERENCIA_NAO_SELECIONADA",
      refReceipt?safe(refReceipt.filename):"",
      refReceipt?String(refReceipt.referencePartCount):"",
      refReceipt?String(refReceipt.referenceJobCount):"",
      refReceipt?String(refReceipt.referenceLateralJobCount):"",
      refReceipt?String(refReceipt.matchedOperations):"",
      refReceipt?String(refReceipt.indexedMatchedOperations):"",
      refReceipt?String(refReceipt.ambiguousOperations):"",
      refReceipt?String(refReceipt.unmatchedOperations):"",
      refReceipt?String(refReceipt.invalidIndexOperations):"",
      "NAO_HOMOLOGADO_PARA_PRODUCAO",
      refReceipt
        ? "Confronto documental concluido. Ambiguidade nao autoriza escolha Left ou Right nem furo horizontal."
        : "Arquivo RHEX original nao foi selecionado neste pacote. Relatorios de confronto sem linhas nao provam ausencia de operacoes.",
    ].map(csv).join(";"),
  ].join("\r\n"));
  // Omissão deliberada e auditável. Nunca usar estes furos para gerar G81.
  zip.file("F4G_FUROS_IGNORADOS_FACE_A.csv", [
    "peca;id_peca;operacao;tipo;face_projeto;face_original_rhex;face_lateral_rhex;x_mm;y_mm;diametro_mm;profundidade_mm;motivo;acao",
    ...(result.ignoredFaceAHoles??[]).map(f=>[
      f.pieceCode,f.pieceId,f.operationId,f.operationType,f.reportedFace,
      f.rawRhexFace,f.lateralRhexFace,
      f.xMm===null?"":String(f.xMm),f.yMm===null?"":String(f.yMm),
      f.diameterMm===null?"":String(f.diameterMm),f.depthMm===null?"":String(f.depthMm),
      f.reason,f.action,
    ].map(csv).join(";")),
  ].join("\r\n"));
  zip.file("F4G_RESUMO_FUROS_FACE_A.csv", [
    "classificacao;quantidade",
    ["FUROS_FACE_A_CONSIDERADOS",String(result.selectedFaceADrillCount??0)].map(csv).join(";"),
    ["FUROS_FORA_DA_FACE_A_IGNORADOS",String((result.ignoredFaceAHoles??[]).length)].map(csv).join(";"),
    ...(["FACE_LATERAL","FACE_B","FACE_NAO_CONFIRMADA"] as const).map(reason=>[
      reason,String((result.ignoredFaceAHoles??[]).filter(f=>f.reason===reason).length)
    ].map(csv).join(";")),
  ].join("\r\n"));
  const blockerAudit = auditFormat4Blocked(result);
  zip.file("F4G_PENDENCIAS_POR_PECA.csv", [
    "peca;categoria;proxima_acao;motivo_original",
    ...blockerAudit.map(row => [
      row.pieceCode,row.category,row.nextAction,row.reason,
    ].map(csv).join(";")),
  ].join("\r\n"));
  const categoryCounts = new Map<string,number>();
  for (const row of blockerAudit) categoryCounts.set(row.category,(categoryCounts.get(row.category)??0)+1);
  zip.file("F4G_RESUMO_BLOQUEIOS.csv", [
    "categoria;pecas_bloqueadas",
    ...[...categoryCounts].sort(([a],[b])=>a.localeCompare(b)).map(([category,count]) =>
      [category,String(count)].map(csv).join(";")),
  ].join("\r\n"));
  zip.file("F4G_MANIFESTO.csv", [
    "status;arquivo;aviso_ou_motivo",
    ...result.programs.flatMap(p => p.warnings.map(w => ["GERADO", p.filename, w].map(csv).join(";"))),
    ...result.blocked.map(b => ["BLOQUEADO", b.code, b.reason].map(csv).join(";")),
  ].join("\r\n"));
  zip.file("LEIA_ANTES_DE_USAR.txt", [
    "FORMAT-4 PROFIT H100 — EXPORTAÇÃO PILOTO NÃO VALIDADA PARA PRODUÇÃO",
    "Destino: F4Integrate/F4Create. Na pasta F4G estão os programas e a lista XLSX vinculada por ProgramName.",
    "Não executar diretamente na máquina: importar e simular.",
    "template TemplateDivinize, perfil, coordenadas, profundidades e colisões.",
    "A verificação documental de brocas não equivale a ferramenta montada nem Z0 homologado.",
    "Veja F4G_VERIFICACAO_FURACAO.csv para diâmetro/tipo/UL/face e os avisos de Z0.",
    "CONVERSAO F4INTEGRATE: furos Ø3 da face A preparados como Ø4 SOMENTE neste pos F4G; projeto e demais exportadores permanecem intactos.",
    "Veja F4G_CONVERSAO_3_PARA_4.csv. Sem posicao de broca cega Ø4 confirmada no Outfit, os programas correspondentes permanecem BLOQUEADOS (NO_OUTFIT_SLOT).",
    "Furos passantes permanecem bloqueados sem comando, UL/LL, Outfit e Z0 homologados; nunca executar sem validar na maquina.",
    "FILTRO FACE A: o F4Integrate considera apenas os furos da face A (TOP / Upper). Furos laterais, face B e de face nao comprovada foram ignorados no F4G.",
    "Confira F4G_FUROS_IGNORADOS_FACE_A.csv e F4G_RESUMO_FUROS_FACE_A.csv para todas as exclusoes e quantidades. Os furos ignorados continuam intactos no projeto.",
    "Furos passantes da face A continuam sujeitos a homologacao especifica; ignorar outras faces nao libera automaticamente a producao.",
    "PASSANTES 3 MM: F4G_PASSANTES_3MM_MEDIDAS_FACE_A.csv cruza profundidade declarada com espessura; diferenca 0 NAO prova Z0 nem avanco passante.",
    "F4G_PASSANTES_3MM_RESUMO_DIMENSOES.csv agrupa pendencias e F4G_PASSANTES_3MM_AMOSTRA_ORIGINAL.csv apenas descreve G81 de amostra opcional, sem liberar operacoes.",
    "F4G_PASSANTES_3MM_CONFRONTO_AMOSTRA.csv confronta apenas espessuras e G81 D3 ativos: correspondencia documental nao prova furo passante nem libera maquina.",
    "Veja F4G_REFERENCIA_RHEX_EXPORTACAO.csv: se a referencia nao foi selecionada, os relatórios de confronto vazios nao permitem concluir sobre LEFT/RIGHT.",
    "Veja F4G_VERIFICACAO_ORIENTACAO.csv para identificar Angle original/inferido; inferências não homologam o veio nem a face.",
    "Veja VALIDACAO_F4INTEGRATE.csv para a integridade estrutural F4G/XLSX, sem equivalência a homologação da máquina.",
    "Peças bloqueadas são omitidas e listadas abaixo.",
    ...result.blocked.map(b => `${b.code}: ${b.reason}`),
  ].join("\r\n"));
  return zip.generateAsync({type:"blob"});
}
