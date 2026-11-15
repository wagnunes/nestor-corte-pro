/** Pré-homologação geométrica DOCUMENTAL dos furos cegos Ø15 na H100.
 * Nenhum resultado desta auditoria autoriza execução na máquina.
 * A broca BD_15 e o Outfit V105 são referências de cadastro, não montagem.
 */
import type { CNCOperation, Piece } from "./types";
import { FORMAT4_REFERENCE_DRILLS, FORMAT4_REFERENCE_OUTFIT } from "./format4-drill-reference";

export type Format4Partial15Edge = "ESQUERDA"|"DIREITA"|"INFERIOR"|"SUPERIOR";
export type Format4Partial15Geometry =
  "INTERNO" | "PARCIAL_BORDA" | "PARCIAL_CANTO" |
  "CENTRO_FORA" | "SEM_INTERSECAO" | "PARAMETROS_INVALIDOS";
export interface Format4Partial15Row {
  pieceCode:string;
  pieceId:string;
  sourceIndex:number;
  operationId:string;
  face:string;
  type:string;
  xMm:number|null;
  yMm:number|null;
  diameterMm:15;
  depthMm:number|null;
  thicknessMm:number|null;
  lengthMm:number|null;
  widthMm:number|null;
  geometry:Format4Partial15Geometry;
  crossedEdges:Format4Partial15Edge[];
  edgeOverhangMm:number|null;
  centerInside:boolean;
  toolId:"BD_15";
  referenceOutfitSlot:string;
  referenceUsableLengthMm:number|null;
  depthBelowReferenceUL:boolean;
  blindDepthCompatible:boolean;
  status:"GEOMETRIA_INTERNA_PILOTO"|"ELEGIVEL_PILOTO_PARCIAL_15MM"|"BLOQUEADO_GEOMETRIA";
  pending:string;
}
const EPS=1e-6;
const valid=(n:number|null):n is number=>n!==null&&Number.isFinite(n)&&n>0;
export const isFormat4Blind15=(op:CNCOperation)=>
  op.type==="BLIND_HOLE"&&op.diameter!==null&&Number.isFinite(op.diameter)&&
  Math.abs(op.diameter-15)<=0.001;

/** Cálculo no plano original da peça; sem girar, recortar ou limitar coordenadas. */
export function classifyFormat4Partial15mm(
  x:number|null,y:number|null,length:number|null,width:number|null,
):{geometry:Format4Partial15Geometry;crossedEdges:Format4Partial15Edge[];
   edgeOverhangMm:number|null;centerInside:boolean} {
  const invalid={geometry:"PARAMETROS_INVALIDOS" as const,
    crossedEdges:[] as Format4Partial15Edge[],edgeOverhangMm:null,centerInside:false};
  if(x===null||y===null||!Number.isFinite(x)||!Number.isFinite(y)||
     !valid(length)||!valid(width))return invalid;
  const radius=7.5;
  const centerInside=x>=-EPS&&x<=length+EPS&&y>=-EPS&&y<=width+EPS;
  const overhangs:[Format4Partial15Edge,number][]=[
    ["ESQUERDA",radius-x],["DIREITA",x+radius-length],
    ["INFERIOR",radius-y],["SUPERIOR",y+radius-width],
  ];
  const crossedEdges=overhangs.filter(([,over])=>over>EPS).map(([edge])=>edge);
  const edgeOverhangMm=Math.max(0,...overhangs.map(([,over])=>over));
  if(!centerInside){
    const nearestX=Math.max(0,Math.min(length,x));
    const nearestY=Math.max(0,Math.min(width,y));
    const touches=Math.hypot(x-nearestX,y-nearestY)<=radius+EPS;
    return {geometry:touches?"CENTRO_FORA":"SEM_INTERSECAO",
      crossedEdges,edgeOverhangMm,centerInside:false};
  }
  // Um círculo que cruza bordas opostas ou três/quatro bordas não é um
  // furo parcial simples de borda/canto; classificar como geometria inválida.
  const opposite=(crossedEdges.includes("ESQUERDA")&&crossedEdges.includes("DIREITA"))||
    (crossedEdges.includes("SUPERIOR")&&crossedEdges.includes("INFERIOR"));
  const geometry:Format4Partial15Geometry=opposite||crossedEdges.length>2
    ?"PARAMETROS_INVALIDOS":crossedEdges.length===2
      ?"PARCIAL_CANTO":crossedEdges.length===1?"PARCIAL_BORDA":"INTERNO";
  return {geometry,crossedEdges,edgeOverhangMm,centerInside:true};
}

/**
 * Autorização DOCUMENTAL DE EXPORTAÇÃO PILOTO, não homologação de usinagem.
 * Somente broca cega Ø15 em TOP com centro dentro da peça, profundidade
 * estritamente cega, UL de referência suficiente e uma borda/canto simples.
 * Não pode ser usada para passantes, canais ou diâmetros diferentes.
 */
export function isFormat4Partial15PilotAllowed(
  op:CNCOperation,length:number,width:number,thickness:number,
):boolean{
  if(!isFormat4Blind15(op)||op.face!=="TOP"||!valid(thickness)||
     !valid(op.depth)||op.depth>=thickness-EPS||
     (op.angle!==null&&(!Number.isFinite(op.angle)||Math.abs(op.angle)>EPS)))
    return false;
  const geo=classifyFormat4Partial15mm(op.x,op.y,length,width);
  if(!geo.centerInside||
     !["PARCIAL_BORDA","PARCIAL_CANTO"].includes(geo.geometry))return false;
  const availableUL=FORMAT4_REFERENCE_DRILLS.find(t=>t.id==="BD_15"&&t.kind==="BLIND"&&
    Math.abs(t.diameterMm-15)<=0.001)?.usableLengthMm;
  return typeof availableUL==="number"&&Number.isFinite(availableUL)&&op.depth<=availableUL+EPS;
}

const bd15=FORMAT4_REFERENCE_DRILLS.find(t=>t.id==="BD_15"&&
  t.kind==="BLIND"&&Math.abs(t.diameterMm-15)<=0.001);
const outfit15=FORMAT4_REFERENCE_OUTFIT.find(s=>s.toolId==="CBD_15"&&
  s.kind==="BLIND"&&Math.abs(s.diameterMm-15)<=0.001);

export function reviewFormat4Partial15mm(pieces:readonly Piece[]):Format4Partial15Row[]{
  const rows:Format4Partial15Row[]=[];
  for(const [sourceIndex,p] of pieces.entries())for(const op of p.operations){
    if(!isFormat4Blind15(op))continue;
    const geo=classifyFormat4Partial15mm(op.x,op.y,p.width,p.height);
    const blindDepthCompatible=valid(op.depth)&&valid(p.thickness)&&
      op.depth<p.thickness-EPS&&op.face==="TOP"&&
      (op.angle===null||Math.abs(op.angle)<=EPS);
    const referenceUsableLengthMm=bd15?.usableLengthMm??null;
    const depthBelowReferenceUL=valid(op.depth)&&referenceUsableLengthMm!==null&&
      op.depth<=referenceUsableLengthMm+EPS;
    const eligibleInternal=geo.geometry==="INTERNO"&&blindDepthCompatible&&depthBelowReferenceUL;
    const geometryPending=geo.geometry==="PARCIAL_BORDA"||geo.geometry==="PARCIAL_CANTO";
    const exportable=geometryPending&&isFormat4Partial15PilotAllowed(
      op,p.width??NaN,p.height??NaN,p.thickness??NaN);
    const status:Format4Partial15Row["status"]=eligibleInternal?"GEOMETRIA_INTERNA_PILOTO":
      exportable?"ELEGIVEL_PILOTO_PARCIAL_15MM":"BLOQUEADO_GEOMETRIA";
    const pending=geo.geometry==="INTERNO"
      ?"Confirmar no F4Integrate: BD_15/V105, Z0, fixação, simulação e amostra física"
      :geometryPending
        ?(exportable
          ?"GERAÇÃO F4G PILOTO PERMITIDA: Ø15 cego na borda "+
            geo.crossedEdges.join("+")+
            "; BD_15/V105 referência documental. Conferir simulação, fixação e comportamento na H100 antes de executar"
          :"Ø15 parcial fora das condições geométricas/de profundidade aceitas; revisar face, Z, UL e coordenadas")
        :"Geometria/face/profundidade incompatível ou centro fora da peça; reavaliar origem e usinagem real";
    rows.push({
      pieceCode:p.code,pieceId:p.id,sourceIndex,operationId:op.id,face:op.face,type:op.type,
      xMm:op.x,yMm:op.y,diameterMm:15,depthMm:op.depth,
      thicknessMm:p.thickness,lengthMm:p.width,widthMm:p.height,
      ...geo,toolId:"BD_15",referenceOutfitSlot:outfit15?.slot??"",
      referenceUsableLengthMm,depthBelowReferenceUL,blindDepthCompatible,
      status,pending,
    });
  }
  return rows;
}

export function format4Partial15Summary(rows:readonly Format4Partial15Row[]){
  return {
    holes:rows.length,
    pieces:new Set(rows.map(r=>r.pieceId)).size,
    internal:rows.filter(r=>r.geometry==="INTERNO").length,
    partialEdge:rows.filter(r=>r.geometry==="PARCIAL_BORDA").length,
    partialCorner:rows.filter(r=>r.geometry==="PARCIAL_CANTO").length,
    pilotAllowed:rows.filter(r=>r.status==="ELEGIVEL_PILOTO_PARCIAL_15MM").length,
    outsideCenter:rows.filter(r=>r.geometry==="CENTRO_FORA").length,
    disjoint:rows.filter(r=>r.geometry==="SEM_INTERSECAO").length,
    invalid:rows.filter(r=>r.geometry==="PARAMETROS_INVALIDOS").length,
    operationallyHomologated:0, // Não existe autorização física nesta rotina.
  };
}
