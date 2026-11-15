/**
 * G81D3;0 de estudo PARA SIMULAÇÃO, não habilita operação na profit H100.
 *
 * O G81D3;0 é uma hipótese de pós-processador (mesma família do cego)
 * e nunca será classificado aqui como ciclo passante homologado.
 * O usuário deve fornecer explicitamente TODOS os parâmetros dependentes
 * da ferramenta Ø3 e reconhecer a semântica do ciclo no F4Integrate.
 * Sem configuração completa, só são geradas linhas de diagnóstico.
 */
import type {Format4ThreeMmRow} from "./format4-3mm-export";

export interface Format4Through3mmPilotSetup {
  toolId:string;
  position:string;
  usableLengthMm:number|null;
  lanceLengthMm:number|null;
  extraDepthMm:number|null;
  workingRpm:number|null;
  workingFeedMmMin:number|null;
  g81Modifier:number|null;
  topSurfaceZConfirmed:boolean;
  g81ForThroughConfirmed:boolean;
}
export interface Format4Through3mmPilotRecord {
  pieceCode:string;
  sourceIndex:number;
  operationId:string;
  thicknessMm:number|null;
  nominalDepthMm:number|null;
  xMm:number|null;
  yMm:number|null;
  extraDepthMm:number|null;
  targetZMm:number|null;
  status:"SEM_CONFIGURACAO"|"REVISAO_GEOMETRIA"|"REVISAO_FERRAMENTA_OU_Z"|
    "REVISAO_CICLO_G81"|"CANDIDATO_SIMULACAO";
  reason:string;
  file:string;
}
export interface Format4Through3mmPilotProgram {
  filename:string;
  content:string;
  operations:string[];
  sourceIndex:number;
}
export interface Format4Through3mmPilotResult {
  rows:Format4Through3mmPilotRecord[];
  programs:Format4Through3mmPilotProgram[];
}
const number=(n:number)=>Number(n.toFixed(3)).toString();
const positive=(n:number|null):n is number=>n!==null&&Number.isFinite(n)&&n>0;
const validInput=(v:string)=>/^[A-Za-z][A-Za-z0-9_-]{1,24}$/.test(v);
const safe=(code:string)=>code.replace(/[^A-Za-z0-9_-]/g,"_").slice(0,35)||"PECA";
export function prepareFormat4Through3mmPilots(
  rows:readonly Format4ThreeMmRow[],
  setup?:Format4Through3mmPilotSetup,
):Format4Through3mmPilotResult{
  const records:Format4Through3mmPilotRecord[]=[];
  const groups=new Map<number,Format4ThreeMmPilotRecordInternal[]>();
  for(const row of rows.filter(r=>r.kind==="PASSANTE")){
    const thickness=row.thicknessMm,depth=row.depthMm;
    const z=setup&&positive(thickness)&&positive(setup.extraDepthMm)
      ?Number((-(thickness+setup.extraDepthMm)).toFixed(3)):null;
    let status:Format4Through3mmPilotRecord["status"]="SEM_CONFIGURACAO";
    let reason="Informe manualmente os parâmetros de Ø3 passante para preparar o G81 de simulação.";
    if(!setup){
      // Nenhuma exportação executável sem dados explícitos.
    }else if(row.face!=="TOP"||row.geometry!=="VALIDA_INTERNA"||
      !positive(thickness)||!positive(depth)||Math.abs(depth-thickness)>0.01||
      !positive(row.pieceLengthMm)||!positive(row.pieceWidthMm)||
      !positive(row.x)||!positive(row.y)){
      status="REVISAO_GEOMETRIA";
      reason="Somente furo Ø3 passante de face TOP, centro interno, dimensões e profundidade nominal iguais à espessura; não alterar a operação original.";
    }else if(!validInput(setup.toolId)||setup.toolId==="TD_4"||
      setup.position!=="V104"||!positive(setup.usableLengthMm)||
      !positive(setup.lanceLengthMm)||!positive(setup.extraDepthMm)||
      !positive(setup.workingRpm)||!positive(setup.workingFeedMmMin)||
      setup.workingRpm>20000||setup.workingFeedMmMin>10000||
      setup.extraDepthMm<setup.lanceLengthMm||
      thickness+setup.extraDepthMm>setup.usableLengthMm+0.001){
      status="REVISAO_FERRAMENTA_OU_Z";
      reason="Revisar TD_3/V104, UL e ponta medidas, Z adicional informado, RPM/F e condição UL >= espessura + ultrapassagem; a ultrapassagem deve cobrir a ponta da broca.";
    }else if(setup.g81Modifier!==0||
      !setup.topSurfaceZConfirmed||!setup.g81ForThroughConfirmed){
      status="REVISAO_CICLO_G81";
      reason="Confirmar explicitamente referência Z da face TOP e que o modificador ;0 é apropriado para a simulação no F4Integrate. Sem isso, não gerar G81.";
    }else{
      status="CANDIDATO_SIMULACAO";
      reason="G81D3;0 piloto hipotético, com Z/F/S INFORMADOS PELO OPERADOR; nunca é homologação ou autorização de produção.";
    }
    const item:Format4Through3mmPilotRecord={
      pieceCode:row.pieceCode,sourceIndex:row.sourceIndex,
      operationId:row.operationId,thicknessMm:thickness,nominalDepthMm:depth,
      xMm:row.x,yMm:row.y,extraDepthMm:setup?.extraDepthMm??null,targetZMm:z,
      status,reason,file:"",
    };
    records.push(item);
    const list=groups.get(row.sourceIndex)??[];
    list.push({record:item,source:row});groups.set(row.sourceIndex,list);
  }
  const programs:Format4Through3mmPilotProgram[]=[];
  if(!setup)return {rows:records,programs};
  for(const [index,items] of groups){
    if(!items.length||items.some(item=>item.record.status!=="CANDIDATO_SIMULACAO"))continue;
    const first=items[0]!.source;
    const filename="SIM_PASSANTE_3MM_"+String(index+1).padStart(4,"0")+"_"+safe(first.pieceCode)+".f4g";
    const text=[
      "[version]",'versioninfo="1.7.5.185"',"[/version]",
      "[header]","l="+number(first.pieceLengthMm!),
      "h="+number(first.pieceWidthMm!),
      "t="+number(first.thicknessMm!),"isinch=0",'area="AD1"',
      'outfit="Default"',"[/header]","",
      'G107P"TemplateDivinize"X('+number(first.pieceLengthMm!)+
        "/2)Y("+number(first.pieceWidthMm!)+"/2)V1W0S0Q0:",
      "{Material}=(\" \" );".replace(" \" );"," \" );"), // marcador de compatibilidade do template (sem mudança de operação)
      "// NÃO EXECUTAR NA CNC — PILOTO PARA SIMULAÇÃO F4INTEGRATE",
      "// SOMENTE OS FUROS PASSANTES Ø3; SEM CONTORNO G241 OU CANAIS G231",
      "// HIPÓTESE G81D3;0: sintaxe/seleção TD_3 exige prova no F4Integrate.",
      "// Operador informou: ferramenta "+setup.toolId+" posição "+setup.position,
      "// UL="+number(setup.usableLengthMm!)+"mm LL="+number(setup.lanceLengthMm!)+"mm"+
        " ultrapassagem="+number(setup.extraDepthMm!)+"mm",
      "// Z final assumindo Z0 na face TOP; verificar sinal/origem no F4Integrate.",
      ...items.map(({source})=>
        "G90G81D3;"+String(setup.g81Modifier)+"X"+number(source.x!)+
        "Y"+number(source.y!)+"Z"+number(-(source.thicknessMm!+setup.extraDepthMm!))+
        "F"+number(setup.workingFeedMmMin!)+"U0S"+number(setup.workingRpm!)),
      "",
    ].join("\r\n");
    // Não criar cabeçalho G107 ou contorno supostamente homologado.
    // Programa é um snippet de estudo isolado para abrir no editor Felder.
    for(const {record}of items)record.file=filename;
    programs.push({filename,content:text,sourceIndex:index,operations:items.map(x=>x.record.operationId)});
  }
  return {rows:records,programs};
}
type Format4ThreeMmPilotRecordInternal={
  record:Format4Through3mmPilotRecord;
  source:Format4ThreeMmRow;
};
export function format4Through3mmPilotCsv(result:Format4Through3mmPilotResult):string{
  const csv=(v:unknown)=>'"'+String(v??"").replace(/"/g,'""')+'"';
  const header=["peca","indice_peca","operacao","espessura_mm","profundidade_nominal_mm",
    "x_mm","y_mm","ultrapassagem_mm","z_final_calculado_mm","status","arquivo_simulacao","pendencia"];
  return [header.join(";"),
    ...result.rows.map(r=>[
      r.pieceCode,r.sourceIndex+1,r.operationId,r.thicknessMm,r.nominalDepthMm,
      r.xMm,r.yMm,r.extraDepthMm,r.targetZMm,r.status,r.file,r.reason,
    ].map(csv).join(";")),
  ].join("\r\n");
}
