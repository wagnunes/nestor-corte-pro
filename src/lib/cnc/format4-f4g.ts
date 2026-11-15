/** Exportador piloto F4G — FORMAT-4 profit H100.
 * Estrutura reproduzida de programas originais enviados pelo usuário.
 * Programas devem ser simulados/verificados no ambiente Format4 ANTES da máquina.
 * Fail closed: operações sem mapeamento validado nunca são descartadas.
 */
import JSZip from "jszip";
import { validateFormat4Export } from "./format4-validator";
import { explainF4gOperation, validatedOriginalG231 } from "./format4-operation-proof";
import {format4NestorChannelPreflight,type Format4ChannelCandidate} from "./format4-channel-preflight";
import {generateFormat4ChannelGeometryDxf} from "./format4-channel-dxf";
import {format4XlsxDimensionMode,format4XlsxDimensions,type Format4XlsxDimensionMode} from "./format4-dimensions";
import {reviewFormat4ThreeMm,generateFormat4ThreeMmDxf,format4ThreeMmSummary,type Format4ThreeMmRow} from "./format4-3mm-export";
import {prepareFormat4Through3mmPilots,format4Through3mmPilotCsv,type Format4Through3mmPilotSetup} from "./format4-through-3mm-pilot";
import { reviewFormat4Drilling, type Format4DrillFinding } from "./format4-drill-validator";
import { FORMAT4_H100_V104_REPLACEMENT, FORMAT4_REFERENCE_BD15_PILOT, FORMAT4_V104_LEGACY_BLIND_3MM } from "./format4-drill-reference";
import { auditFormat4Toolchain,format4ToolchainCsv,type Format4ToolchainPreflight } from "./format4-toolchain";
import { resolveFormat4G81Tool, type Format4G81ToolSelection } from "./format4-tool-resolver";
import { reviewFormat4Partial15mm, format4Partial15Summary, isFormat4Partial15PilotAllowed, type Format4Partial15Row } from "./format4-partial-15mm";
import { buildFormat4ReviewDrafts, format4ReviewOperationRows, type Format4ReviewDraft, type Format4ReviewOperation } from "./format4-review-export";
import { auditFormat4Blocked } from "./format4-blocked-audit";
import { reviewFormat4Through3mm } from "./format4-through-3mm-audit";
import {reviewFormat4FaceAThrough3mm, compareFormat4Through3mmSample, validateFormat4Through3mmOutfitReference, format4Through3mmOutfitReferenceCsv, type Format4Through3mmOutfitValidationRow, type Format4Through3mmEvidenceRow, type Format4Through3mmSample} from "./format4-through-3mm-evidence";
import { auditFormat4UnconfirmedFaces, type Format4FaceReview } from "./format4-face-audit";
import { auditFormat4HorizontalDrilling, type Format4HorizontalFinding } from "./format4-horizontal-preflight";
import { selectFormat4FaceAHoles, type Format4IgnoredHole } from "./format4-face-a-holes";
import type { Format4RhexCrosscheckFinding, Format4RhexCrosscheckResult } from "./format4-rhex-crosscheck";
import type { Piece, Project } from "./types";
import { auditFormat4ThroughStudy, format4ThroughStudyCsv, format4ThroughStudySummaryCsv } from "./format4-through-study";
import { buildFormat4ThroughEditorDrafts, format4ThroughEditorManifestCsv } from "./format4-through-editor";
import { format4ThreeMmCloneCsv, format4ThreeMmCloneJson, format4ThreeMmReviewReleaseCsv } from "./format4-3mm-clone";
import { auditFormat4F4NestImport, format4F4NestImportCsv, format4F4NestImportReadme } from "./format4-f4nest-compat";
import { parseFormat4F4NestResult, auditFormat4F4NestResult, format4F4NestResultCsv, format4F4NestResultSummary } from "./format4-f4nest-result";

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
export interface F4gProgram { sourceIndex?:number; filename: string; text: string; warnings: string[]; sheetRow: F4gSheetRecord; angleOrigin: Format4AngleOrigin; xlsxDimensionMode?:Format4XlsxDimensionMode }
/** Registro documental do arquivo de referência usado na exportação, sem homologação CNC. */
export type Format4RhexReferenceReceipt = Pick<Format4RhexCrosscheckResult,
  "filename" | "referencePartCount" | "referenceJobCount" | "referenceLateralJobCount"
  | "matchedOperations" | "indexedMatchedOperations" | "invalidIndexOperations"
  | "unmatchedOperations" | "ambiguousOperations">;
export interface F4gExport { f4nestResultXml?:string; originalStudyPieces?:Piece[]; through3mmOutfitValidation?:Format4Through3mmOutfitValidationRow[]; through3mmPilotSetup?:Format4Through3mmPilotSetup; threeMmRows?:Format4ThreeMmRow[]; channelChecks?:Format4ChannelCandidate[]; inputPieceCount?:number; reviewDrafts?:Format4ReviewDraft[]; reviewOperationRows?:Format4ReviewOperation[]; toolchainAudit?:Format4ToolchainPreflight; partial15mmRows?: Format4Partial15Row[]; through3mmEvidence?: Format4Through3mmEvidenceRow[]; through3mmSample?: Format4Through3mmSample; ignoredFaceAHoles?: Format4IgnoredHole[]; selectedFaceADrillCount?:number; rhexReferenceReceipt?: Format4RhexReferenceReceipt; programs: F4gProgram[]; blocked: { code: string; reason: string }[]; drillFindings?: Format4DrillFinding[]; faceReview?: Format4FaceReview[]; horizontalReview?: Format4HorizontalFinding[]; rhexCrosscheckFindings?: Format4RhexCrosscheckFinding[]; rhexIndexedProofs?: {pieceCode:string;operationId:string;originalJobIndex:number;lateralFace:string;status:string}[]; contourWFindings?: {code:string;lengthMm:number;widthMm:number;thicknessMm:number;minSideMm:number}[] }

/** Apenas furos verticais com centro, diâmetro e profundidade conhecidos.
 * G90G81, D e Z reproduzem a família de comandos do pacote de referência.
 */
export function buildFormat4ProfitH100(project: Project, pieces: Piece[]): F4gExport {
  const programs: F4gProgram[] = [];
  const blocked: F4gExport["blocked"] = [];
  const names = new Set<string>();
  const xlsxDimensionMode=format4XlsxDimensionMode(project);
  const faceASelection=selectFormat4FaceAHoles(pieces);
  // Todas as validações operacionais F4G usam SOMENTE as operações da face A.
  // Os demais furos são excluídos do pós, mas auditados separadamente.
  const selectedPieces=faceASelection.pieces;
  const drillFindings = reviewFormat4Drilling(selectedPieces);
  const faceReview = auditFormat4UnconfirmedFaces(selectedPieces);
  const horizontalReview = auditFormat4HorizontalDrilling(selectedPieces).rows;
  const through3mmEvidence=reviewFormat4FaceAThrough3mm(selectedPieces);
  const partial15mmRows=reviewFormat4Partial15mm(selectedPieces);
  const channelChecks=format4NestorChannelPreflight(selectedPieces);
  const contourWFindings: NonNullable<F4gExport["contourWFindings"]> = [];
  for (const [sourceIndex,p] of selectedPieces.entries()) {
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
    // A referência histórica é usada sem catálogo importado. Quando o
    // operador informa Toolbox + Outfit, a ferramenta do cadastro atual
    // substitui a referência histórica somente para furação cega validada.
    const toolSelections=new Map<string,Format4G81ToolSelection>();
    for(const op of p.operations){
      if(!["HOLE","DRILLING","BLIND_HOLE"].includes(op.type))continue;
      toolSelections.set(op.id,resolveFormat4G81Tool(op,project.felderToolchain));
    }
    const pieceDrillFindings=reviewFormat4Drilling([p]);
    const unsupportedDrill=pieceDrillFindings.find(issue=>
      issue.severity==="BLOCK" && [
        "DEPTH_EXCEEDS_REFERENCE_UL", "3MM_BLIND_EXCEDE_UL_HERDADO",
        "NO_LIBRARY_DRILL", "NO_OUTFIT_SLOT",
      ].includes(issue.code) && toolSelections.get(issue.operationId)?.status!=="MATCH");
    if(unsupportedDrill){
      blocked.push({code:p.code,reason:`Operação ${unsupportedDrill.operationId} [${unsupportedDrill.code}]: ${unsupportedDrill.message}`});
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
    // Toolbox importado é vinculante para o pós piloto: sem correspondência
    // unívoca no Outfit, não é permitido gerar F/S genéricos silenciosamente.
    if(project.felderToolchain?.toolbox){
      const mismatch=[...toolSelections.entries()].find(([,r])=>r.status!=="MATCH");
      if(mismatch){
        blocked.push({code:p.code,
          reason:`F4G_TOOLBOX_SEM_CORRESPONDENCIA: furo ${mismatch[0]} — ${mismatch[1].reason}`});
        continue;
      }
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
      ...p.operations.map(op => {
        if(op.type==="CHANNEL")return validatedOriginalG231(op)!;
        const matched=toolSelections.get(op.id);
        // Ø15 cego sem catálogo usa S4000/F2000 da BD_15 fornecida.
        // Com catálogo+Outfit, somente parâmetros vinculados à broca.
        const bd15=op.type==="BLIND_HOLE"&&op.diameter!==null&&
          Math.abs(op.diameter-FORMAT4_REFERENCE_BD15_PILOT.diameterMm)<=0.001;
        const inheritedV104Blind3=op.type==="BLIND_HOLE"&&op.diameter!==null&&
          Math.abs(op.diameter-FORMAT4_V104_LEGACY_BLIND_3MM.targetDiameterMm)<=0.001;
        const feed=matched?.status==="MATCH"?matched.feedMmMin!:
          bd15?FORMAT4_REFERENCE_BD15_PILOT.workingFeedMmMin:
          inheritedV104Blind3?FORMAT4_V104_LEGACY_BLIND_3MM.workingFeedMmMin:2000;
        const rpm=matched?.status==="MATCH"?matched.rpm!:
          bd15?FORMAT4_REFERENCE_BD15_PILOT.workingRpm:
          inheritedV104Blind3?FORMAT4_V104_LEGACY_BLIND_3MM.workingRpm:6000;
        return `G90G81D${number(op.diameter!)};0X${number(op.x!)}Y${number(op.y!)}Z-${number(op.depth!)}F${number(feed)}U0S${number(rpm)}`;
      }),
    ];
    let filename = `${name}.f4g`;
    if (names.has(filename.toLowerCase())) filename = `${name}_${p.id.replace(/[^a-zA-Z0-9]/g,"").slice(0,12)}.f4g`;
    if (names.has(filename.toLowerCase())) { blocked.push({code:p.code,reason:"Nome de programa F4G duplicado"});continue; }
    names.add(filename.toLowerCase());
    const programId = filename.replace(/\.f4g$/i, "");
    const label = (key: string, value: string) => `${key}="${value.replace(/[\r\n"]/g," ").trim()}"`;
    const material = (p.material || project.settings.sheet.material || "").trim();
    const [l,w]=format4XlsxDimensions(length,width,xlsxDimensionMode);
    const thickness=number(t);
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
      // Length/Width da XLSX preservam l/h do F4G, salvo modo legado explícito.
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
    programs.push({ sourceIndex, filename, sheetRow, angleOrigin, xlsxDimensionMode, text: lines.join("\r\n") + "\r\n", warnings: [
      "PILOTO: exige importação e simulação no F4Integrate antes da execução.",
      "Validar no F4Integrate: TemplateDivinize, G241, W, ferramenta T1004, G81, origem, profundidades e parâmetros de avanço.",
      project.felderToolchain?.toolbox
        ?"G81 gerado com PworkingRPM e WorkingFeed do Toolbox cruzados com Outfit documental; confirmar parâmetros na máquina, Z0 e simulação."
        :"Furação piloto G90G81D...;0: F2000/S6000 legado sem cruzamento com F4Toolbox; importar catálogo e Outfit antes de produzir.",
      ...[...toolSelections.entries()].filter(([,r])=>r.status==="MATCH")
        .map(([id,r])=>`G81 ${id}: ${r.toolId} em ${r.slots.join(",")} — F${number(r.feedMmMin!)} S${number(r.rpm!)} (cadastro, não homologação física).`),
      ...p.operations.filter(op=>isFormat4Partial15PilotAllowed(op,length,width,t))
        .map(op=>`FURO Ø15 PARCIAL GERADO EM PILOTO: operação ${op.id}, X=${op.x}, Y=${op.y}, Z=${op.depth}, D15 preservados. Conferir simulação, fixação e Z0 antes de execução.`),
      ...(p.operations.some(op=>op.type==="BLIND_HOLE"&&op.diameter!==null&&
          Math.abs(op.diameter-15)<=0.001)&&!project.felderToolchain?.toolbox
        ? ["BROCA BD_15: referência documental F2000/S4000 do tool15mm.json; montagem física não comprovada."] : []),
      ...(faceASelection.ignoredHoles.some(f=>f.pieceId===p.id) ?
        [`FILTRO FACE A: ${faceASelection.ignoredHoles.filter(f=>f.pieceId===p.id).length} furo(s) de outras faces ou sem comprovação omitidos deste programa. Ver F4G_FUROS_IGNORADOS_FACE_A.csv.`] : []),
      ...(p.operations.some(op=>op.type==="BLIND_HOLE"&&op.diameter!==null&&
          Math.abs(op.diameter-3)<=0.001&&toolSelections.get(op.id)?.status!=="MATCH")
        ? [`BLIND Ø3: parâmetros herdados AUTOMATICAMENTE da antiga TD_4/CTD_4 V104:
             S${FORMAT4_V104_LEGACY_BLIND_3MM.workingRpm} F${FORMAT4_V104_LEGACY_BLIND_3MM.workingFeedMmMin}
             UL${FORMAT4_V104_LEGACY_BLIND_3MM.usableLengthMm} LL${FORMAT4_V104_LEGACY_BLIND_3MM.lanceLengthMm}.
             Vínculo documental para piloto; a TD_4 era passante Ø4 e não prova uma broca cega Ø3 instalada.`.replace(/\s+/g," ").trim()]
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
      xlsxDimensionMode==="EXACT_MM"
        ?"DIMENSÕES F4G/XLSX: Length/Width numéricos preservam a precisão física de l/h (até 3 casas decimais). Conferir importação dos decimais no F4Integrate."
        :"MODO LEGADO FELDER: Length/Width numéricos truncados para inteiros por escolha explícita; existe divergência dimensional em peças fracionárias. Conferir impacto no F4Integrate.",
      ...(p.quantity > 1 ? [`Programa reutilizado para ${p.quantity} unidades; configurar quantidade na máquina.`] : []),
    ]});
  }
  // Verificação cruzada pós-geração: S/F utilizados provêm do Toolbox+Outfit
  // quando há correspondência. Divergências residuais vão à quarentena.
  const toolchainAudit=auditFormat4Toolchain(programs,project.felderToolchain);
  const quarantine=project.felderToolchain?.toolbox
    ?new Set(toolchainAudit.quarantinedPrograms):new Set<string>();
  const safePrograms=programs.filter(p=>!quarantine.has(p.filename));
  for(const program of programs){
    if(!quarantine.has(program.filename))continue;
    const errors=toolchainAudit.findings.filter(f=>f.program===program.filename&&f.severity==="BLOCK");
    blocked.push({code:String(program.sheetRow[1]??program.filename),
      reason:"F4G_FERRAMENTAL_NAO_VALIDADO: "+errors.map(f=>f.code+" ("+f.toolId+
        (f.diameterMm!==null?", Ø"+f.diameterMm:"")+")").join(" | ")});
  }
  return { programs:safePrograms,toolchainAudit, blocked, drillFindings, contourWFindings, faceReview, horizontalReview,
    ignoredFaceAHoles:faceASelection.ignoredHoles,selectedFaceADrillCount:faceASelection.selectedDrillCount,
    through3mmEvidence, through3mmOutfitValidation:validateFormat4Through3mmOutfitReference(through3mmEvidence,project.felderToolchain), partial15mmRows, channelChecks,threeMmRows:reviewFormat4ThreeMm(selectedPieces,safePrograms) };
}

/**
 * Ação da tela CNC: nenhuma peça do lote se perde na exportação.
 * CNC comprovado fica em F4G/; peças sem programa completo recebem
 * rascunho SEM COMANDOS DE MOVIMENTO em F4G_REVISAO/ para edição na Felder.
 * Nunca se convertem blocos não homologados em operações máquinas presumidas.
 */
export function buildFormat4ProfitH100Complete(project:Project,pieces:Piece[]):F4gExport {
  const result=buildFormat4ProfitH100(project,pieces);
  // Uma inconsistência estrutural de F4G/XLSX nunca cancela o ZIP inteiro:
  // somente o programa afetado sai da área de CNC e vai para revisão manual.
  const integrity=validateFormat4Export(result);
  const errors=integrity.issues.filter(issue=>issue.severity==="ERROR");
  const globalError=errors.some(issue=>!issue.filename);
  const invalidNames=new Set(errors.map(issue=>issue.filename));
  const toReview=result.programs.filter(p=>globalError||invalidNames.has(p.filename));
  const programs=result.programs.filter(p=>!globalError&&!invalidNames.has(p.filename));
  const blocked=[...result.blocked,...toReview.map(p=>({
    code:p.sourceIndex!==undefined?pieces[p.sourceIndex]?.code??p.filename:p.filename,
    reason:"VALIDACAO_ESTRUTURAL_PENDENTE_F4INTEGRATE: "+
      errors.filter(issue=>globalError||issue.filename===p.filename)
        .map(issue=>issue.code+" ("+issue.message+")").join(" | "),
  }))];
  const indices=new Set(programs.flatMap(p=>
    p.sourceIndex===undefined?[]:[p.sourceIndex]));
  return {
    ...result,programs,blocked,inputPieceCount:pieces.length,
    originalStudyPieces:structuredClone(pieces),
    // Recontar "gerado" após o filtro estrutural F4G/XLSX; não falsificar aprovação.
    ...(result.threeMmRows?{threeMmRows:result.threeMmRows.map(row=>{
      const stillPresent=programs.some(p=>p.sourceIndex===row.sourceIndex);
      return stillPresent||row.generatedCnc!=="GERADO_F4G_PILOTO"?row:{
        ...row,generatedCnc:"REVISAO_F4INTEGRATE" as const,
        filename:"",observation:"Programa F4G removido após verificação de integridade; furo Ø3 permanece na revisão",
      };
    })}:{}),
    reviewDrafts:buildFormat4ReviewDrafts(project,pieces,indices,blocked),
    reviewOperationRows:format4ReviewOperationRows(pieces),
  };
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
  // A compatibilidade F4Nest é documental: configurações do EXE e conteúdo
  // real das linhas de XLSX; não afirma teste de importação no Windows.
  const f4nestChecks=auditFormat4F4NestImport(result.programs);
  zip.file("F4NEST_COMPATIBILIDADE_F4G_EXCEL.csv",format4F4NestImportCsv(f4nestChecks));
  zip.file("F4NEST_COMPATIBILIDADE_LEIA.txt",format4F4NestImportReadme(
    f4nestChecks,result.blocked.length));
  // Resultado real .F4Nres opcional: compara peças efetivamente posicionadas
  // contra F4G presentes neste lote. Não confunde espessura nominal e física.
  if(result.f4nestResultXml){
    const imported=parseFormat4F4NestResult(result.f4nestResultXml);
    const checks=auditFormat4F4NestResult(imported,result.programs);
    zip.file("F4NEST_RETORNO_COMPARACAO_F4G.csv",format4F4NestResultCsv(checks));
    zip.file("F4NEST_RETORNO_RESUMO.txt",format4F4NestResultSummary(imported,checks));
  }
  // Study is based on originals, not the face-A/operational selection.
  const throughStudy=auditFormat4ThroughStudy(result.originalStudyPieces??[]);
  zip.file("F4G_PASSANTES_TODOS_MODO_LIVRE.csv",format4ThroughStudyCsv(throughStudy));
  zip.file("F4G_PASSANTES_TODOS_RESUMO.csv",format4ThroughStudySummaryCsv(throughStudy));
  // Liberação INDEPENDENTE de homologação para edição no F4Integrate:
  // todos os passantes originais são apresentados por peça, mesmo se o
  // programa CNC completo estiver bloqueado. Nenhum movimento é inventado.
  const editorDrafts=buildFormat4ThroughEditorDrafts(result.originalStudyPieces??[]);
  const editorFolder="F4G_PASSANTES_TODOS_EDICAO/";
  for(const draft of editorDrafts)zip.file(editorFolder+draft.filename,draft.content);
  zip.file(editorFolder+"MANIFESTO.csv",format4ThroughEditorManifestCsv(editorDrafts));
  // Copia nominal de parâmetros da broca histórica Ø4 para DOIS perfis Ø3
  // alternativos, sem manipular catálogo ativo ou fingir ferramenta física.
  const cloneFolder="F4G_BROCA_3MM_COPIA_4MM_REVISAO/";
  zip.file(cloneFolder+"PERFIS_CEGO_E_PASSANTE.csv",format4ThreeMmCloneCsv());
  zip.file(cloneFolder+"PERFIS_DOCUMENTAIS.json",format4ThreeMmCloneJson());
  zip.file(cloneFolder+"PASSANTES_3MM_LIBERADOS_REVISAO.csv",
    format4ThreeMmReviewReleaseCsv(throughStudy,editorDrafts));
  zip.file(cloneFolder+"LEIA_ANTES_DE_USAR.txt",[
    "BROCA Ø3 MM — COPIA DOS PARAMETROS HISTORICOS DA TD_4/CTD_4 Ø4 V104.",
    "Foram criados DOIS CENARIOS DOCUMENTAIS ALTERNATIVOS: CEGO e PASSANTE.",
    "Cada perfil preserva todos os parametros conhecidos da referencia Ø4 e altera o diametro nominal para 3 mm.",
    "ATENCAO: a nova broca Ø3 NAO foi medida; geometria real, UL, LL, ferramental e Z0 nao estao validados.",
    "Os perfis nao sao dois equipamentos fisicos simultaneos em V104.",
    "O JSON tem draftTools para consulta; nao e arquivo de instalacao no Toolbox nem de maquina.",
    "Todas as operacoes passantes Ø3 podem ser EXPORTADAS para REVISAO sem homologacao.",
    "O manifesto associa cada furo Ø3 ao seu rascunho F4G de edicao, incluindo pecas bloqueadas por outros motivos.",
    "Nao gerar ou executar G81 passante pela copia: parametros de Ø4 nao comprovam ciclo de Ø3.",
    "F4G/ e Lista de pecas Felder.xlsx continuam sendo apenas do lote operacional ja validado pelo pos.",
  ].join("\r\n")+"\r\n");
  zip.file(editorFolder+"LEIA_ANTES_DE_USAR.txt",[
    "F4INTEGRATE: TODOS OS FUROS PASSANTES LIBERADOS PARA EDICAO, SEM EXIGIR HOMOLOGACAO.",
    "Cada peça com passantes originais tem arquivo F4G de edição (ou TXT se faltarem dimensões).",
    "A face, o diâmetro e as coordenadas são preservados conforme a origem, inclusive face B e laterais.",
    "Estes F4G não contêm G81, G231, G241 nem movimento ativo: NAO EXECUTAR NA CNC.",
    "Não usar o offset Outfit -0,2 mm como profundidade suficiente para furo passante.",
    "Preencher e conferir ciclos, referência Z0, ferramenta e percurso no F4Integrate antes de fabricar.",
    "Os arquivos de produção continuam apenas em F4G/ e na XLSX operacional.",
  ].join("\r\n")+"\r\n");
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
  const drafts=result.reviewDrafts??[];
  for(const draft of drafts){
    zip.file("F4G_REVISAO/"+draft.filename,draft.content);
  }
  if(result.reviewDrafts){
    // Workbook separado: jamais misturar arquivos sem usinagem em lote CNC.
    const reviewBook=XLSX.utils.book_new();
    const reviewSheet=XLSX.utils.aoa_to_sheet([
      [...FORMAT4_XLSX_HEADERS],
      ...drafts.filter(d=>d.sheetRow!==null).map(d=>d.sheetRow!),
    ]);
    reviewSheet["!cols"]=worksheet["!cols"];
    XLSX.utils.book_append_sheet(reviewBook,reviewSheet,"Worksheet");
    zip.file("F4G_REVISAO/Lista de pecas Felder - REVISAO.xlsx",
      XLSX.write(reviewBook,{bookType:"xlsx",type:"array"}));
  }
  const csv = (value: string) => `"${value.replace(/"/g, '""')}"`;

  // Programa de ESTUDO Ø3 passante fica fora de F4G/ e nunca é
  // incorporado à lista XLSX operacional. Só existe com parâmetros
  // inseridos conscientemente pelo usuário para simulação F4Integrate.
  const through3mmPilot=prepareFormat4Through3mmPilots(
    result.threeMmRows??[],result.through3mmPilotSetup);
  const pilotFolder="F4G_PASSANTES_3MM_SIMULACAO/";
  for(const program of through3mmPilot.programs)
    zip.file(pilotFolder+program.filename,program.content);
  zip.file("F4G_PASSANTES_3MM_CONFIGURACAO_PILOTO.csv",
    format4Through3mmPilotCsv(through3mmPilot));
  zip.file("F4G_PASSANTES_3MM_RESUMO_PILOTO.csv",[
    "indicador;quantidade",
    ...[
      ["furos_passantes_3mm",through3mmPilot.rows.length],
      ["candidatos_para_simulacao",through3mmPilot.rows.filter(x=>x.status==="CANDIDATO_SIMULACAO").length],
      ["f4g_pilotos_isolados",through3mmPilot.programs.length],
      ["pendentes_para_simulacao",through3mmPilot.rows.filter(x=>x.status!=="CANDIDATO_SIMULACAO").length],
      ["programas_liberados_para_producao",0],
    ].map(([k,v])=>[String(k),String(v)].map(csv).join(";")),
  ].join("\r\n"));
  zip.file(pilotFolder+"LEIA_ANTES_DE_USAR.txt",[
    "F4INTEGRATE / PROFIT H100 - RASCUNHOS G81 PASSANTE Ø3 PARA SIMULACAO ISOLADA",
    "NÃO EXECUTAR ESTES ARQUIVOS NA CNC. PODEM CONTER G81 ATIVO.",
    "O Nestor não conhece o modificador G81 passante homologado na H100.",
    "Com dados manuais e marcação explícita de hipóteses, gera G81D3;0 apenas para revisão no F4Integrate.",
    "Não colocar esta pasta na fila de produção ou na lista XLSX principal.",
    "O programa contém SOMENTE furos passantes Ø3; não inclui cortes, canais ou demais operações.",
    "Z da simulação = -(espessura + ultrapassagem informada). Não inferir Z0 a partir da profundidade declarada.",
    "UL, LL, S, F, posição V104 e ferramenta TD_3 devem ser conferidas com a broca real e o F4Integrate.",
    "Verifique possíveis colisões no apoio, mesa e fixadores: o sistema não conhece estes dados.",
    "Confirme compatibilidade de G81D3;0, posicionamento e referencial Z no F4Integrate.",
    "O arquivo de auditoria informa exatamente por que cada operação não recebeu piloto.",
    "Sem configuração completa, nenhum arquivo G81 passante é gerado.",
  ].join("\r\n"));

  // Confronto por programa entre dimensões físicas F4G e colunas G/H XLSX.
  // Não modifica a geometria das operações nem adapta contornos ao inteiro.
  const dimensionRows=result.programs.map(program=>{
    const physicalLength=program.text.match(/^l=([-+]?\d+(?:\.\d+)?)\r?$/m);
    const physicalWidth=program.text.match(/^h=([-+]?\d+(?:\.\d+)?)\r?$/m);
    const length=physicalLength?Number(physicalLength[1]):NaN;
    const width=physicalWidth?Number(physicalWidth[1]):NaN;
    const listedLength=Number(program.sheetRow[6]);
    const listedWidth=Number(program.sheetRow[7]);
    const deltaLength=Number((length-listedLength).toFixed(3));
    const deltaWidth=Number((width-listedWidth).toFixed(3));
    const difference=Math.abs(deltaLength)>0.001||Math.abs(deltaWidth)>0.001;
    const mode=program.xlsxDimensionMode??"EXACT_MM";
    const status=difference
      ?mode==="LEGACY_INTEGER"?"TRUNCAMENTO_LEGADO_EXPLICITO":"ERRO_DIMENSIONAL"
      :"DIMENSOES_IDENTICAS";
    return {filename:program.filename,length,width,listedLength,listedWidth,
      deltaLength,deltaWidth,mode,status};
  });
  zip.file("F4G_CONFRONTO_DIMENSOES_F4G_XLSX.csv",[
    "programa;comprimento_f4g_mm;largura_f4g_mm;length_xlsx_mm;width_xlsx_mm;delta_length_mm;delta_width_mm;modo_xlsx;status",
    ...dimensionRows.map(row=>[
      row.filename,row.length,row.width,row.listedLength,row.listedWidth,
      row.deltaLength,row.deltaWidth,row.mode,row.status,
    ].map(v=>csv(String(v))).join(";")),
  ].join("\r\n"));
  zip.file("F4G_RESUMO_PRECISAO_DIMENSIONAL.csv",[
    "indicador;quantidade",
    ...[
      ["programas_auditados",dimensionRows.length],
      ["dimensoes_identicas",dimensionRows.filter(row=>row.status==="DIMENSOES_IDENTICAS").length],
      ["divergencia_legada_declarada",dimensionRows.filter(row=>row.status==="TRUNCAMENTO_LEGADO_EXPLICITO").length],
      ["erros_dimensionais",dimensionRows.filter(row=>row.status==="ERRO_DIMENSIONAL").length],
    ].map(([k,v])=>[String(k),String(v)].map(csv).join(";")),
  ].join("\r\n"));
  // Exportação de geometria de TODOS os furos Ø3 da face A.
  // F4G executável permanece restrito ao ciclo CEGO conhecido; os passantes
  // são preparações DXF/CSV, sem inventar eixo Z ou modificador G81.
  const threeMm=result.threeMmRows??[];
  const blind3Rows=threeMm.filter(r=>r.kind==="CEGO");
  const pilotGenerated=new Map(result.programs
    .filter(p=>p.sourceIndex!==undefined).map(p=>[p.sourceIndex!,p.filename] as const));
  const source3=FORMAT4_V104_LEGACY_BLIND_3MM;
  zip.file("F4G_BROCAS_3MM_CEGAS_HERANCA_V104.csv",[
    "peca;operacao;face;diametro_original_mm;profundidade_mm;posicao_referencia;cadastro_original;tipo_original;diametro_original_ferramenta_mm;id_proposto;rpm_herdado;avanco_herdado_mm_min;avanco_entrada_herdado;avanco_saida_herdado;ul_herdado_mm;ll_herdado_mm;pausa_herdada_s;estado;programa_piloto;gerado_no_lote",
    ...blind3Rows.map(row=>[
      row.pieceCode,row.operationId,row.face,3,row.depthMm??"",source3.slot,
      source3.sourceToolId,source3.sourceKind,source3.sourceDiameterMm,
      source3.proposedToolId,source3.workingRpm,source3.workingFeedMmMin,
      source3.entryFeedMmMin,source3.exitFeedMmMin,source3.usableLengthMm,
      source3.lanceLengthMm,source3.dwellTimeSeconds,source3.status,
      pilotGenerated.get(row.sourceIndex)??"",
      pilotGenerated.has(row.sourceIndex)?"SIM_PILOTO":"NAO_REVISAO",
    ].map(v=>csv(String(v))).join(";")),
  ].join("\r\n"));
  for(const dxf of generateFormat4ThreeMmDxf(threeMm))zip.file(dxf.filename,dxf.content);
  zip.file("F4G_3MM_DXF_REVISAO/LEIA_ANTES_DE_USAR.txt",[
    "FELDER H100 — FUROS 3MM CEGOS E PASSANTES — REFERENCIA GEOMETRICA",
    "Arquivos DXF em mm; cada CIRCLE de raio 1,5 mm corresponde ao centro XY original.",
    "Camadas FURO_CEGO_3MM, FURO_PASSANTE_3MM e FURO_TIPO_INCERTO_3MM.",
    "O DXF nao contem comandos CNC, profundidade Z, compensacao, Z0, LL nem ferramentas.",
    "Dados de profundidade/espessura e a origem de cada furo constam em F4G_FUROS_3MM_OPERACOES.csv.",
    "G81D3;0 pode ser gerado pelo pos somente para furos cegos TOP internos e profundidade valida.",
    "NUNCA converter furos passantes em cegos. Este ZIP nao inventa G81 passante.",
    "A posicao V104 informada para substituir a broca Ø4 nao comprova familia, UL, LL ou Z0 da Ø3.",
    "Verificar ferramenta, programa e simulacao no F4Integrate antes de executar.",
  ].join("\r\n"));
  zip.file("F4G_FUROS_3MM_OPERACOES.csv",[
    "peca;indice_peca;id_peca;operacao;tipo_original;classificacao;face;centro_x_mm;centro_y_mm;diametro_mm;profundidade_original_mm;espessura_mm;geometria;relacao_profundidade;programa_f4g;estado_exportacao;comando_g81_original;observacao",
    ...threeMm.map(row=>[
      row.pieceCode,row.sourceIndex+1,row.pieceId,row.operationId,row.type,
      row.kind,row.face,row.x??"",row.y??"",3,row.depthMm??"",
      row.thicknessMm??"",row.geometry,row.depthRelation,
      row.filename,row.generatedCnc,row.originalF4gG81,row.observation,
    ].map(x=>csv(String(x))).join(";")),
  ].join("\r\n"));
  const threeSummary=format4ThreeMmSummary(threeMm);
  zip.file("F4G_FUROS_3MM_RESUMO.csv",[
    "indicador;quantidade",
    ...Object.entries(threeSummary).map(([k,v])=>[k,String(v)].map(csv).join(";")),
  ].join("\r\n"));

  // Geometria dos rasgos/canais e respectiva situação na exportação.
  // A ferramenta não é inferida da largura final da faixa. Um canal
  // original com G231 íntegro pode ser preservado; novo G231 não é inventado.
  const channels=result.channelChecks??[];
  const channelDxf=generateFormat4ChannelGeometryDxf(channels);
  for(const file of channelDxf)zip.file(file.filename,file.content);
  zip.file("F4G_CANAIS_DXF_REVISAO/LEIA_ANTES_DE_IMPORTAR.txt",[
    "F4INTEGRATE — DXF DE REFERENCIA DE CANAIS / RASGOS (UNIDADES MM)",
    "Contem SOMENTE o contorno retangular de faixas nas coordenadas XY locais da peca.",
    "Nao contem trajetoria da fresa, compensacao, entrada/saida, profundidade ou ciclo G231.",
    "NAO usar como programa de maquina; importar no ambiente CAD para conferir a geometria.",
    "Nome 0001_codigo.dxf identifica indice da peca e codigo original.",
    "Em F4G_CANAIS_RASGOS_TRIAGEM.csv constam IDs, medidas, profundidades e pendencias individuais.",
    "Fresa Ø6 e canal 7 mm sao compatíveis na triagem, mas nao bastam para homologar G231.",
  ].join("\r\n"));
  const producedByIndex=new Map(result.programs
    .filter(p=>p.sourceIndex!==undefined).map(p=>[p.sourceIndex!,p] as const));
  const channelAction=(c:Format4ChannelCandidate)=>{
    const file=producedByIndex.get(c.sourceIndex);
    return c.originalG231Preserved&&file&&file.text.includes("G90G231")
      ?"G231_ORIGINAL_PRESERVADO":c.status==="REVISAR_GEOMETRIA"
        ?"GEOMETRIA_PENDENTE":"DADOS_EXPORTADOS_PARA_REVISAO";
  };
  zip.file("F4G_CANAIS_RASGOS_TRIAGEM.csv",[
    "peca;indice_peca;operacao;tipo;eixo;centro_ou_origem_x;centro_ou_origem_y;largura_retangulo_mm;altura_retangulo_mm;comprimento_canal_mm;largura_faixa_mm;diametro_fresa_declarado_mm;profundidade_mm;status_geometria;motivo;g231_original_inalterado;programa_f4g;resultado_exportacao",
    ...channels.map(c=>[
      c.pieceCode,c.sourceIndex+1,c.operationId,c.operationType,c.axis??"",
      c.x??"",c.y??"",c.width??"",c.height??"",
      c.channelLengthMm??"",c.channelWidthMm??"",c.toolDiameterMm??"",
      c.depth??"",c.status,c.reason,
      c.originalG231Preserved?"SIM":"NAO",
      producedByIndex.get(c.sourceIndex)?.filename??"",channelAction(c),
    ].map(v=>csv(String(v))).join(";")),
  ].join("\r\n"));
  const channelCounts=[
    ["operacoes_de_canais",channels.length],
    ["candidatos_geometricos",channels.filter(c=>c.status==="CANDIDATO_GEOMETRICO").length],
    ["revisar_ferramenta",channels.filter(c=>c.status==="REVISAR_FERRAMENTA").length],
    ["revisar_geometria",channels.filter(c=>c.status==="REVISAR_GEOMETRIA").length],
    ["g231_original_preservado",channels.filter(c=>channelAction(c)==="G231_ORIGINAL_PRESERVADO").length],
    ["dados_para_revisao",channels.filter(c=>channelAction(c)==="DADOS_EXPORTADOS_PARA_REVISAO").length],
  ] as const;
  zip.file("F4G_CANAIS_RASGOS_RESUMO.csv",[
    "indicador;quantidade",
    ...channelCounts.map(([k,v])=>[k,String(v)].map(csv).join(";")),
  ].join("\r\n"));
  zip.file("F4G_CANAIS_RASGOS_LEIA.txt",[
    "FORMAT4 H100 — TRIAGEM E EXPORTACAO DE CANAIS E RASGOS",
    "A largura de canal e o diametro da fresa sao grandezas independentes.",
    "Exemplo original Felder: G231T1004 com fresa Ø6 mm e parametro P7 (faixa de 7 mm).",
    "CANDIDATO_GEOMETRICO indica que a faixa e suas coordenadas podem ser descritas; nao homologa trajeto G231.",
    "Sem diametro de fresa: nao modificar largura da faixa; selecionar ferramenta e percurso no F4Integrate.",
    "Canais SLOT e CHANNEL sem G231 original integro sao exportados como DADOS, DXF geométrico e em rascunhos F4G_REVISAO sem comandos ativos.",
    "Canais com G231 original ativo, assinatura e dimensoes intactas seguem a preservacao ja validada do exportador.",
    "Um canal elegivel pode estar em peca com outra operacao bloqueante, impedindo F4G CNC completo.",
    "O caso 9598 tambem pode conter passantes Ø3 nao homologados, que continuam bloqueados independentemente do rasgo.",
    "Este relatorio nao comprova configuracao fisica, ferramenta, origem Z0 nem percurso de corte novo.",
  ].join("\r\n"));

  if(result.reviewDrafts){
    const opRows=result.reviewOperationRows??[];
    zip.file("F4G_TODAS_OPERACOES_REVISAO.csv",[
      "indice_peca;peca;id_peca;operacao;tipo;face;x_mm;y_mm;largura_mm;altura_mm;profundidade_mm;diametro_mm;angulo;ferramenta;G_comando_original;status;observacao",
      ...opRows.map(op=>[
        op.sourceIndex+1,op.pieceCode,op.pieceId,op.operationId,
        op.operationType,op.face,op.xMm??"",op.yMm??"",op.widthMm??"",
        op.heightMm??"",op.depthMm??"",op.diameterMm??"",op.angle??"",
        op.tool,op.originalF4gCommand,op.status,op.pendingReason,
      ].map(x=>csv(String(x))).join(";")),
    ].join("\r\n"));
    zip.file("F4G_REVISAO_MANIFESTO.csv",[
      "indice_peca;peca;id_peca;arquivo;formato;operacoes;status;pendencia",
      ...drafts.map(d=>[
        d.sourceIndex+1,d.pieceCode,d.pieceId,
        "F4G_REVISAO/"+d.filename,d.kind,d.operationCount,
        "RASCUNHO_INCOMPLETO_NAO_EXECUTAR",d.reason,
      ].map(x=>csv(String(x))).join(";")),
    ].join("\r\n"));
    zip.file("F4G_REVISAO/LEIA_ANTES_DE_IMPORTAR.txt",[
      "F4INTEGRATE H100 — LOTE LIBERADO PARA EXPORTACAO E REVISAO, NAO PARA PRODUCAO",
      "F4G/ contém somente programas de usinagem suportados pelo pós piloto.",
      "F4G_REVISAO/ contém arquivos .f4g SEM usinagens ativas, apenas estrutura e comentários.",
      "Nao executar rascunhos: inserir e validar operações no F4Integrate antes de habilitar a maquina.",
      "Arquivos *.pendencia.txt indicam dimensoes ausentes ou invalidas; nao sao programas F4G.",
      "A planilha da pasta F4G_REVISAO cobre apenas rascunhos .f4g com dimensoes validas.",
      "F4G_TODAS_OPERACOES_REVISAO.csv contém todas as operações originais, inclusive faces B e laterais.",
      "Nenhum G81 passante, G231 desconhecido, furo Ø15 parcial, contorno especial ou fresa é inventado.",
      "Uma ferramenta no Toolbox nao comprova fixacao, Z0, colisao ou homologacao no F4Integrate.",
      "Responsavel pela CNC deve revisar cada rascunho e cada comando no ambiente Felder.",
    ].join("\r\n"));
  }
  zip.file("F4G_VERIFICACAO_ORIENTACAO.csv", [
    "programa;angle;origem_do_angle;status",
    ...result.programs.map(p=>[p.filename,String(p.sheetRow[5]),p.angleOrigin,
      p.angleOrigin==="FELDER_XLSX" ? "ORIGINAL_DA_PLANILHA" : "REVISAR_ANTES_DA_PRODUCAO"].map(csv).join(";")),
  ].join("\r\n"));
  const toolV104=FORMAT4_H100_V104_REPLACEMENT;
  zip.file("F4G_SUBSTITUICAO_BROCA_V104.csv",[
    "posicao_outfit;ferramenta_antiga;diametro_antigo_mm;diametro_novo_mm;tipo_ferramenta_nova_confirmado;id_ferramenta_nova;ul_novo_mm;ll_novo_mm;f4toolbox_confirmado;z0_homologado;status",
    [
      toolV104.slot,toolV104.previousToolId,String(toolV104.previousDiameterMm),
      String(toolV104.declaredNewDiameterMm),
      toolV104.newToolKindVerified?"SIM":"NAO",
      toolV104.newToolId??"",toolV104.newUsableLengthMm??"",
      toolV104.newLancetLengthMm??"",
      toolV104.programmedInF4ToolboxVerified?"SIM":"NAO",
      toolV104.newZ0Validated?"SIM":"NAO",
      "TROCA_INFORMADA_NA_MESMA_POSICAO_SEM_HOMOLOGACAO",
    ].map(value=>csv(String(value))).join(";"),
  ].join("\r\n"));
  // Relatório pós-geração: elegibilidade geométrica não prova que a peça
  // foi exportada (outros bloqueios podem impedir o arquivo F4G completo).
  const partial15=result.partial15mmRows??[];
  const partial15Summary=format4Partial15Summary(partial15);
  const fileByIndex=new Map(result.programs.filter(p=>p.sourceIndex!==undefined)
    .map(p=>[p.sourceIndex!,p.filename] as const));
  const pilotExported=partial15.filter(p=>p.status==="ELEGIVEL_PILOTO_PARCIAL_15MM"&&
    fileByIndex.has(p.sourceIndex)).length;
  zip.file("F4G_PARCIAIS_15MM_HOMOLOGACAO.csv",[
    "peca;id_peca;operacao;tipo;face;diametro_mm;centro_x_mm;centro_y_mm;profundidade_mm;espessura_mm;comprimento_mm;largura_mm;geometria;bordas_interceptadas;excesso_maximo_mm;centro_dentro;profundidade_cega_valida;profundidade_dentro_ul;broca_referencia;posicao_referencia;ul_referencia_mm;status;pendencias;arquivo_f4g;gerado_no_lote",
    ...partial15.map(p=>[
      p.pieceCode,p.pieceId,p.operationId,p.type,p.face,String(p.diameterMm),
      p.xMm===null?"":String(p.xMm),p.yMm===null?"":String(p.yMm),
      p.depthMm===null?"":String(p.depthMm),
      p.thicknessMm===null?"":String(p.thicknessMm),
      p.lengthMm===null?"":String(p.lengthMm),
      p.widthMm===null?"":String(p.widthMm),
      p.geometry,p.crossedEdges.join(","),p.edgeOverhangMm===null?"":String(Number(p.edgeOverhangMm.toFixed(4))),
      p.centerInside?"SIM":"NAO",p.blindDepthCompatible?"SIM":"NAO",
      p.depthBelowReferenceUL?"SIM":"NAO",p.toolId,p.referenceOutfitSlot,
      p.referenceUsableLengthMm===null?"":String(p.referenceUsableLengthMm),
      p.status,p.pending,fileByIndex.get(p.sourceIndex)??"",
      p.status==="ELEGIVEL_PILOTO_PARCIAL_15MM"&&fileByIndex.has(p.sourceIndex)
        ?"SIM_PILOTO":"NAO",
    ].map(csv).join(";")),
  ].join("\r\n"));
  zip.file("F4G_PARCIAIS_15MM_RESUMO.csv",[
    "indicador;quantidade",
    ...[
      ["furos_15mm_total",partial15Summary.holes],
      ["pecas_com_15mm",partial15Summary.pieces],
      ["furos_internos",partial15Summary.internal],
      ["furos_parciais_uma_borda",partial15Summary.partialEdge],
      ["furos_parciais_canto",partial15Summary.partialCorner],
      ["elegiveis_exportacao_piloto",partial15Summary.pilotAllowed],
      ["furos_parciais_gerados_piloto_no_lote",pilotExported],
      ["elegiveis_bloqueados_por_outros_motivos",partial15Summary.pilotAllowed-pilotExported],
      ["centro_fora_da_peca",partial15Summary.outsideCenter],
      ["sem_intersecao",partial15Summary.disjoint],
      ["parametros_invalidos",partial15Summary.invalid],
      ["operacoes_homologadas_para_producao",partial15Summary.operationallyHomologated],
    ].map(([k,v])=>[String(k),String(v)].map(csv).join(";")),
  ].join("\r\n"));
  zip.file("F4G_PARCIAIS_15MM_PLANO_TESTE.txt",[
    "F4INTEGRATE FORMAT4 profit H100 — Ø15 MM FURO CEGO PARCIAL: EXPORTACAO PILOTO",
    "EXPORTACAO G81D15 PILOTO PERMITIDA PARA Ø15 CEGO DE BORDA/CANTO COM CENTRO DENTRO DA PECA.",
    "ESTA GERACAO NAO EQUIVALE A HOMOLOGACAO OPERACIONAL DA MAQUINA.",
    "1) Conferir cada centro X/Y, raio 7,5 mm, espessura, bordas interceptadas e excesso no CSV.",
    "2) BD_15 / V105 provêm de referência documental; não são pré-requisito de configuração física para GERAR o F4G piloto.",
    "3) Programa original equivalente é recomendado para comparar sintaxe e comportamento, não exigido para GERAR piloto.",
    "4) Antes de EXECUTAR na máquina, conferir Z0, fixação e apoio da borda; recomenda-se simulação e análise de colisões.",
    "5) Recomenda-se primeiro teste supervisionado com operador habilitado; conferir diâmetro e profundidade obtidos.",
    "6) O exportador aceita G81D15 cego parcial PILOTO para uma borda ou duas bordas adjacentes.",
    "Centro fora, bordas opostas, profundidade passante, UL insuficiente e faces nao TOP permanecem bloqueados.",
    "A profundidade declarada de 13 mm e o UL catalogado de 50 mm NAO homologam uma furacao parcial.",
    "SEM TOOLBOX: para Ø15 cego usar F2000/S4000 do BD_15 fornecido, nunca S6000 genérico.",
    "COM TOOLBOX/OUTFIT: vinculo BD_15/V105 e parametros S/F importados devem ser coerentes.",
    "A coluna gerado_no_lote indica se o F4G completo foi exportado, inclusive outras usinagens.",
  ].join("\r\n"));
  const tAudit=result.toolchainAudit;
  zip.file("F4G_HOMOLOGACAO_TODAS_FERRAMENTAS.csv",
    tAudit?format4ToolchainCsv(tAudit):"programa;linha;comando;ferramenta;posicao;diametro_mm;rpm_g81;rpm_toolbox;avanco_g81;avanco_toolbox;severidade;codigo;pendencia");
  zip.file("F4G_HOMOLOGACAO_FERRAMENTAS_RESUMO.txt",[
    "FORMAT4 H100 — PREVALIDACAO DOCUMENTAL DE TODO O FERRAMENTAL",
    "Nenhuma ferramenta fica liberada fisicamente por estes relatórios.",
    "Biblioteca: "+(tAudit?.sourceToolbox||"NÃO IMPORTADA"),
    "Outfit: "+(tAudit?.sourceOutfit||"NÃO IMPORTADO"),
    "Ferramentas cadastradas: "+(tAudit?.registeredTools??0),
    "Associações de Outfit compatíveis: "+(tAudit?.matchedSlots??0),
    "Ferramentas sem associação neste snapshot: "+(tAudit?.catalogedButUnassigned??0),
    "V104: "+(tAudit?.v104??"NAO_COMPROVADA"),
    "V105: "+(tAudit?.v105??"NAO_COMPROVADA"),
    "Programas em quarentena por incompatibilidade: "+(tAudit?.quarantinedPrograms.length??0),
    "Máquina fisicamente homologada: NÃO. Aprovação para produção: 0.",
    "Ferramentas Ø3 V104, broca BD_15 V105, Z0, G81 passante e Ø15 parcial exigem evidências específicas.",
    "Desvios de S/F não são corrigidos automaticamente: são bloqueados até conferência F4Toolbox/F4Integrate.",
    "A leitura de T1004/G241 não prova percurso de fresa, usinagem segura ou ferramenta instalada.",
    "Os arquivos F4G emitidos seguem piloto, sujeitos à simulação e validação do responsável.",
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
  // Um furo costuma produzir vários diagnósticos; não duplicar a operação no CSV.
  const through3mm = reviewFormat4Through3mm(result.drillFindings ?? []);
  zip.file("F4G_PASSANTES_3MM_HOMOLOGACAO.csv", [
    "peca;operacao;face;diametro_mm;profundidade_declarada_mm;status;pendencias",
    ...through3mm.map(row => [
      row.pieceCode,row.operationId,row.face,String(row.diameterMm),
      row.depthMm===null?"":String(row.depthMm),row.status,row.pending,
    ].map(csv).join(";")),
  ].join("\r\n"));
  // Evidências Ø3 passantes de face A: nunca alteram programs/blocked/TOOLBOX.
  const throughRows=result.through3mmEvidence??[];
  zip.file("F4G_PASSANTES_3MM_VALIDACAO_OUTFIT_MENOS_0_2.csv",
    format4Through3mmOutfitReferenceCsv(result.through3mmOutfitValidation??
      validateFormat4Through3mmOutfitReference(throughRows)));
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
    ...result.blocked.map(b => ["BLOQUEADO_CNC_MAS_INCLUIDO_EM_REVISAO", b.code, b.reason].map(csv).join(";")),
    ...drafts.map(d => ["RASCUNHO_PARA_F4INTEGRATE","F4G_REVISAO/"+d.filename,
      d.reason].map(csv).join(";")),
  ].join("\r\n"));
  zip.file("LEIA_ANTES_DE_USAR.txt", [
    "FORMAT-4 PROFIT H100 — EXPORTAÇÃO PILOTO NÃO VALIDADA PARA PRODUÇÃO",
    "TODOS OS PASSANTES DISPONIVEIS PARA ESTUDO INDEPENDENTEMENTE DA HOMOLOGACAO: qualquer diametro e face, inclusive pecas bloqueadas por outros motivos.",
    "F4G_PASSANTES_TODOS_MODO_LIVRE.csv preserva uma linha por operacao original; F4G_PASSANTES_TODOS_RESUMO.csv totaliza por diametro e face, inclusive lote vazio.",
    "F4G_PASSANTES_TODOS_EDICAO/ inclui rascunho F4G de cada peça com passantes, sem homologação exigida para abrir e editar; sem comandos CNC ativos, nunca na pasta operacional.",
    "F4G_BROCA_3MM_COPIA_4MM_REVISAO/: dois perfis documentais Ø3 (cego/passante) com todos os parâmetros históricos da Ø4, mais manifesto de TODOS os passantes Ø3 exportados para revisão. Não é homologação física.",
    "F4NEST_COMPATIBILIDADE_F4G_EXCEL.csv e F4NEST_COMPATIBILIDADE_LEIA.txt: conferem vínculo F4G/Excel, precisão e rótulos antes da importação no F4Nest; exame estático, não homologação.",
    "Se for importado resultado .F4Nres, F4NEST_RETORNO_COMPARACAO_F4G.csv confronta comprimento, largura, espessura, Angle, posições e programas do lote; não presume que a espessura nominal é a real.",
    "LIBERADO_PARA_ESTUDO_SEM_HOMOLOGACAO / NAO_LIBERADO_PARA_EXECUCAO: estudo nao exige F4Toolbox, Outfit, UL, LL ou Z0 e NAO libera comandos de maquina.",
    "XY sao dados originais locais, sem espelhamento ou projecao de face B/lateral; campos ausentes ficam declarados. Nenhum DXF lateral/B e inferido neste modo.",
    "Este modo livre nao gera G81 passante nem converte passantes em cegos; F4G/ e XLSX operacionais permanecem independentes. Offset Outfit -0,2 e apenas auditoria, nao ultrapassagem suficiente.",
    "Destino: F4Integrate/F4Create. Na pasta F4G estão os programas e a lista XLSX vinculada por ProgramName.",
    "Não executar diretamente na máquina: importar e simular.",
    "template TemplateDivinize, perfil, coordenadas, profundidades e colisões.",
    "A verificação documental de brocas não equivale a ferramenta montada nem Z0 homologado.",
    "RELATORIO GERAL: veja F4G_HOMOLOGACAO_TODAS_FERRAMENTAS.csv e F4G_HOMOLOGACAO_FERRAMENTAS_RESUMO.txt para auditoria de S/F, Outfit, UL, familias e quarentena.",
    "Ferramentas não passam a LIBERADAS por importacao; programas com incompatibilidades identificadas ficam em quarentena no F4Integrate.",
    "Com Toolbox e Outfit importados, comandos G81 cegos com mapeamento unico usam S=PworkingRPM e F=WorkingFeed do cadastro.",
    "Exemplos documentais: BD_15 S4000; BD_35 S4500; verificar os valores no catálogo atual importado.",
    "Furos sem correspondência de ferramenta, UL/RPM/F incompatíveis ou posições ambíguas são bloqueados, nunca substituídos por S6000.",
    "Sem biblioteca importada, permanece o G81 legado piloto F2000/S6000, explicitamente NÃO homologado para produção.",
    "BROCA Ø3: usuário informou broca compatível presente na H100. Furos cegos TOP preservam G81D3, sujeitos a conferência física de tipo/Outfit/Z0.",
    "F4G_BROCAS_3MM_CEGAS_HERANCA_V104.csv documenta a atribuição automática da referência antiga TD_4/CTD_4 (V104) ao furo cego Ø3.",
    "Parâmetros herdados V104: S6000, F2000, UL25, LL5, entrada/saída 2000 e pausa 0. Herança não transforma broca passante Ø4 em cega Ø3 instalada.",
    "Com Toolbox e Outfit importados, a herança documental NÃO substitui broca cega Ø3 compatível para gerar F4G ativo; divergências seguem em revisão.",
    "F4G_FUROS_3MM_OPERACOES.csv e F4G_FUROS_3MM_RESUMO.csv listam ambos os tipos Ø3 sem perda de coordenadas ou profundidade.",
    "F4G_3MM_DXF_REVISAO/ tem todos os furos Ø3 da face A em DXF por peça, com camadas separadas para cego/passante; é geometria, não programa de máquina.",
    "PASSANTES Ø3: a disponibilidade da broca NAO valida comando passante G81 nem referencias Z0/LL; continuam bloqueados ate homologacao especifica.",
    "NOVO: F4G_PASSANTES_3MM_CONFIGURACAO_PILOTO.csv separa as pendências de ferramenta, geometria e hipótese G81 por furo.",
    "NOVO: com parâmetros manuais completos, F4G_PASSANTES_3MM_SIMULACAO/ contém G81D3;0 de ESTUDO separado do lote CNC principal. NÃO EXECUTAR NA MÁQUINA.",
    "NOVO: F4G_PASSANTES_3MM_RESUMO_PILOTO.csv quantifica os pilotos isolados e mantém produção liberada = 0.",
    "Nenhum furo Ø3 foi convertido para Ø4. Outros exportadores e projetos permanecem com dados originais.",
    "SUBSTITUICAO V104: operador informou que a broca antiga Ø4 (CTD_4) sera substituida por Ø3 na mesma posicao V104.",
    "A antiga TD_4/CTD_4 Ø4 NÃO é considerada instalada. Para furos cegos Ø3, os parâmetros UL/LL/S/F são herdados apenas como referência piloto; não transferir ferramenta T, família física nem Z0 como homologados.",
    "Confira F4G_SUBSTITUICAO_BROCA_V104.csv: troca fisica informada nao confirma cadastro F4Toolbox nem liberação de passantes.",
    "Veja F4G_VERIFICACAO_FURACAO.csv para diâmetro/tipo/UL/face e os avisos de Z0.",
    "CANAIS/RASGOS: F4G_CANAIS_RASGOS_TRIAGEM.csv informa faixa, diâmetro de fresa separadamente, estado da geometria e se G231 original íntegro foi exportado.",
    "F4G_CANAIS_DXF_REVISAO/ tem DXF geométricos dos canais elegíveis, sem trajetórias CNC ou G231; importar apenas para conferência CAD.",
    "F4G_CANAIS_RASGOS_RESUMO.csv contabiliza candidatos, revisões de ferramenta/geometria e comandos G231 originais preservados.",
    "Canais novos sem G231 comprovado são documentados no ZIP e rascunho de revisão, não convertidos automaticamente em trajetória de usinagem.",
    "BROCA 15 MM: BD_15 (UL=50 mm) / V105 sao REFERENCIAS de cadastro, nao prova de montagem ou de furo de borda seguro.",
    "FURO Ø15 CEGO DE BORDA: geração de G81D15;0 PILOTO aceita com centro dentro e borda/canto adjacente, mantendo profundidade cega e UL.",
    "SEM TOOLBOX: G81D15 cego usa S4000/F2000 documentais da BD_15; com Toolbox usa o vínculo de ferramenta e Outfit.",
    "Consulte gerado_no_lote no CSV parcial para distinguir elegibilidade geométrica da geração efetiva de F4G.",
    "F4G_PARCIAIS_15MM_HOMOLOGACAO.csv separa furo interno, uma borda, canto e centro fora, com excesso e pendencias por operacao.",
    "F4G_PARCIAIS_15MM_RESUMO.csv apresenta contagens e zero operacoes parciais homologadas para producao.",
    "F4G_PARCIAIS_15MM_PLANO_TESTE.txt especifica os passos de prova F4Integrate/H100; nenhum furo Ø15 parcial foi liberado automaticamente.",
    "FILTRO FACE A: o F4Integrate considera apenas os furos da face A (TOP / Upper). Furos laterais, face B e de face nao comprovada foram ignorados no F4G.",
    "Confira F4G_FUROS_IGNORADOS_FACE_A.csv e F4G_RESUMO_FUROS_FACE_A.csv para todas as exclusoes e quantidades. Os furos ignorados continuam intactos no projeto.",
    "Furos passantes da face A continuam sujeitos a homologacao especifica; ignorar outras faces nao libera automaticamente a producao.",
    "F4G_PASSANTES_3MM_VALIDACAO_OUTFIT_MENOS_0_2.csv: hipótese de referência documental assinada -0,2 mm RELATIVA À FACE INFERIOR DA CHAPA; offset_validacao_outfit_mm=-0.2 e z_referencia_outfit_mm=-(espessura+0.2). Exemplo: 15,5 mm -> Z=-15,7 mm.",
    "Não é tolerância de diâmetro, nem penetração suficiente para atravessar a ponta, nem referencial Z0 aprovado; NÃO usar como Z de usinagem. G241 não comprova G81 passante.",
    "A comparação exige V104 ThroughDrill Ø3 atual vinculada ao Toolbox, sem herdar TD_4/CTD_4: UL >= espessura+0,2; LL > 0,2 gera PONTA_NAO_ATRAVESSA_COM_0_2. toolPenetrationMm é apenas valor declarado, não prova Z0 ou montagem física.",
    "Mesmo com UL/LL compatíveis, Z0, montagem e G81 passante continuam não verificados; produção liberada = 0. Esta auditoria não altera comandos, medidas, XLSX, furos cegos ou ultrapassagem >= LL do piloto hipotético.",
    "PASSANTES 3 MM: F4G_PASSANTES_3MM_MEDIDAS_FACE_A.csv cruza profundidade declarada com espessura; diferenca 0 NAO prova Z0 nem avanco passante.",
    "F4G_PASSANTES_3MM_RESUMO_DIMENSOES.csv agrupa pendencias e F4G_PASSANTES_3MM_AMOSTRA_ORIGINAL.csv apenas descreve G81 de amostra opcional, sem liberar operacoes.",
    "F4G_PASSANTES_3MM_CONFRONTO_AMOSTRA.csv confronta apenas espessuras e G81 D3 ativos: correspondencia documental nao prova furo passante nem libera maquina.",
    "Veja F4G_REFERENCIA_RHEX_EXPORTACAO.csv: se a referencia nao foi selecionada, os relatórios de confronto vazios nao permitem concluir sobre LEFT/RIGHT.",
    "Veja F4G_VERIFICACAO_ORIENTACAO.csv para identificar Angle original/inferido; inferências não homologam o veio nem a face.",
    "Veja VALIDACAO_F4INTEGRATE.csv para a integridade estrutural F4G/XLSX, sem equivalência a homologação da máquina.",
    "DIMENSÕES: F4G_CONFRONTO_DIMENSOES_F4G_XLSX.csv detalha l/h físicos vs Length/Width e divergências por programa.",
    "PADRÃO XLSX: comprimento e largura com até 3 casas decimais, iguais ao cabeçalho F4G. Testar a importação de valores fracionários no F4Integrate.",
    "MODO LEGADO OPCIONAL: manter Length/Width inteiros como os exemplos originais. Para dimensões fracionárias, relatório registra truncamento explícito e aviso.",
    "F4G_RESUMO_PRECISAO_DIMENSIONAL.csv identifica divergências legadas e erros reais; nenhuma geometria ou furo é arredondado no F4G.",
    ...(result.reviewDrafts?[
      "EXPORTACAO COMPLETA DO LOTE: "+String(result.inputPieceCount??0)+" pecas na origem, "+
        String(result.programs.length)+" programas piloto e "+
        String(drafts.length)+" arquivos de revisao.",
      "F4G_REVISAO contem rascunhos sem movimentos CNC ativos, nao programas completos.",
      "F4G_TODAS_OPERACOES_REVISAO.csv preserva dados de TODAS as operacoes, incluindo faces nao A.",
      "Operacoes desconhecidas nao sao transformadas em G81/G231/G241 artificiais.",
      "A homologacao e montagem na H100 cabem ao tecnico no F4Integrate: nenhum rascunho esta liberado para usinagem.",
    ]:[]),
    "Peças impedidas de gerar CNC completo permanecem documentadas abaixo.",
    ...result.blocked.map(b => `${b.code}: ${b.reason}`),
  ].join("\r\n"));
  return zip.generateAsync({type:"blob"});
}
