/** Evidências documentais dos passantes Ø3 mm da face A do F4Integrate.
 * Não interpreta o modificador G81 (;0/;1) como prova de furação passante.
 * Nenhuma amostra autoriza postprocessamento ou elimina bloqueios CNC.
 */
import type { Piece } from "./types";
import {parseF4gG81Line} from "./format4-g81";

export interface Format4Through3mmEvidenceRow {
  pieceId:string;
  pieceCode:string;
  operationId:string;
  material:string;
  thicknessMm:number|null;
  diameterMm:number;
  depthDeclaredMm:number|null;
  depthMinusThicknessMm:number|null;
  declaredDepthRelation:"IGUAL_ESPESSURA"|"MAIOR_ESPESSURA"|"MENOR_ESPESSURA"|"SEM_DADOS";
  face:"TOP";
  status:"BLOQUEADO_PASSANTE_3MM_SEM_HOMOLOGACAO";
}
export interface Format4Through3mmSampleCommand {
  sourceLine:number;
  rawCommand:string;
  diameterMm:number|null;
  modifier:number|null;
  zExpression:string;
  simpleBlindZ:boolean;
  parsingStatus:"G81_LEGIVEL_SEM_PROVA_DE_PASSANTE"|"G81_NAO_INTERPRETADO";
}
export interface Format4Through3mmSample {
  filename:string;
  units:"METRICO_DECLARADO"|"POLEGADAS"|"NAO_INFORMADO";
  thicknessHeaderMm:number|null;
  activeG81Count:number;
  observedD3Count:number;
  commands:Format4Through3mmSampleCommand[];
  approval:"NAO_HOMOLOGADO";
}
const near=(a:number,b:number)=>Math.abs(a-b)<=0.001;
const valid=(n:number|null):n is number=>n!==null&&Number.isFinite(n)&&n>0;

export function reviewFormat4FaceAThrough3mm(pieces:readonly Piece[]):Format4Through3mmEvidenceRow[]{
  const rows:Format4Through3mmEvidenceRow[]=[];
  for(const p of pieces) for(const op of p.operations){
    if(op.type!=="THROUGH_HOLE" || op.face!=="TOP" ||
       !valid(op.diameter) || !near(op.diameter,3))continue;
    const thickness=valid(p.thickness)?p.thickness:null;
    const depth=valid(op.depth)?op.depth:null;
    const difference=thickness!==null&&depth!==null
      ?Number((depth-thickness).toFixed(4)):null;
    const relation= difference===null?"SEM_DADOS"
      :near(difference,0)?"IGUAL_ESPESSURA"
      :difference>0?"MAIOR_ESPESSURA":"MENOR_ESPESSURA";
    rows.push({
      pieceId:p.id,pieceCode:p.code,operationId:op.id,
      material:p.material,thicknessMm:thickness,diameterMm:3,
      depthDeclaredMm:depth,depthMinusThicknessMm:difference,
      declaredDepthRelation:relation,face:"TOP",
      status:"BLOQUEADO_PASSANTE_3MM_SEM_HOMOLOGACAO",
    });
  }
  return rows;
}

/** Analisa uma AMOSTRA fornecida pelo operador. Não emite G81 nem muda biblioteca. */
export function inspectFormat4Through3mmSample(text:string,filename:string):Format4Through3mmSample {
  if(!/\.f4g$/i.test(filename))throw new Error("Selecione um programa original .f4g.");
  if(!text.trim() || text.length>1024*1024)throw new Error("Amostra F4G vazia ou acima de 1 MB.");
  const header=text.match(/\[header\]([\s\S]*?)\[\/header\]/i)?.[1]??"";
  const inch=header.match(/^\s*isinch\s*=\s*([01])\s*$/im)?.[1];
  const units=inch==="0"?"METRICO_DECLARADO":inch==="1"?"POLEGADAS":"NAO_INFORMADO";
  const thicknessText=header.match(/^\s*t\s*=\s*(\d+(?:[.,]\d+)?)\s*$/im)?.[1];
  const t=thicknessText?Number(thicknessText.replace(",",".")):NaN;
  const thicknessHeaderMm=units==="METRICO_DECLARADO"&&Number.isFinite(t)&&t>0?t:null;
  const commands:Format4Through3mmSampleCommand[]=[];
  text.split(/\r?\n/).forEach((line,i)=>{
    const trimmed=line.trim();
    if(trimmed.startsWith("//"))return; // G81 comentado não é operação ativa
    const core=line.split("//",1)[0]!.trim();
    if(!/G81(?=D|\s|$)/i.test(core))return;
    const parsed=parseF4gG81Line(core);
    commands.push({
      sourceLine:i+1,rawCommand:core.slice(0,220),
      diameterMm:parsed?.diameterMm??null,modifier:parsed?.modifier??null,
      zExpression:parsed?.zExpression??"",
      simpleBlindZ:parsed?.simpleBlindZ??false,
      parsingStatus:parsed?"G81_LEGIVEL_SEM_PROVA_DE_PASSANTE":"G81_NAO_INTERPRETADO",
    });
  });
  return {
    filename:filename.slice(0,180),units,thicknessHeaderMm,
    activeG81Count:commands.length,
    observedD3Count:commands.filter(c=>c.diameterMm!==null&&near(c.diameterMm,3)).length,
    commands,approval:"NAO_HOMOLOGADO",
  };
}
