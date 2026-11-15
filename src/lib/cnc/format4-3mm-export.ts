/**
 * Preparação COMPLETA dos furos Ø3 para o F4Integrate:
 * cegos -> F4G piloto quando a peça inteira passa no pós;
 * passantes -> coordenadas/medidas em CSV+DXF, sem inventar G81.
 * DXF contém círculos geométricos, nunca ferramentas, Z0, UL/LL ou movimentos.
 */
import type {Piece,CNCOperation} from "./types";
export type Format4ThreeMmKind="CEGO"|"PASSANTE"|"TIPO_NAO_CONFIRMADO";
export type Format4ThreeMmGeometry="VALIDA_INTERNA"|"INTERCEPTA_BORDA"|"CENTRO_FORA"|"DIMENSOES_INVALIDAS";
export interface Format4ThreeMmRow {
  sourceIndex:number;
  pieceId:string;
  pieceCode:string;
  operationId:string;
  type:CNCOperation["type"];
  face:CNCOperation["face"];
  kind:Format4ThreeMmKind;
  x:number|null;
  y:number|null;
  depthMm:number|null;
  drillAngle:number|null;
  thicknessMm:number|null;
  pieceLengthMm:number|null;
  pieceWidthMm:number|null;
  geometry:Format4ThreeMmGeometry;
  depthRelation:"CEGO_VALIDO"|"PASSANTE_DECLARADO"|"TIPO_NAO_CONFIRMADO"|"PROFUNDIDADE_INVALIDA";
  originalF4gG81:string;
  generatedCnc:"GERADO_F4G_PILOTO"|"REVISAO_F4INTEGRATE";
  filename:string;
  observation:string;
}
const valid=(x:number|null):x is number=>x!==null&&Number.isFinite(x);
export const isThreeMmDrill=(op:CNCOperation)=>
  ["BLIND_HOLE","THROUGH_HOLE","DRILLING","HOLE"].includes(op.type)&&
  valid(op.diameter)&&Math.abs(op.diameter-3)<0.001;
const code=(c:string)=>c.replace(/[^A-Za-z0-9_-]/g,"_").slice(0,40)||"PECA";
export function reviewFormat4ThreeMm(
  pieces:readonly Piece[],generated:readonly {sourceIndex?:number;filename:string}[]=[],
):Format4ThreeMmRow[]{
  const cnc=new Map(generated.filter(p=>p.sourceIndex!==undefined)
    .map(p=>[p.sourceIndex!,p.filename] as const));
  const rows:Format4ThreeMmRow[]=[];
  for(const [sourceIndex,p] of pieces.entries()){
    for(const op of p.operations){
      if(!isThreeMmDrill(op))continue;
      const kind:Format4ThreeMmKind=op.type==="THROUGH_HOLE"?"PASSANTE":
        op.type==="BLIND_HOLE"?"CEGO":"TIPO_NAO_CONFIRMADO";
      let geometry:Format4ThreeMmGeometry="DIMENSOES_INVALIDAS";
      if(valid(p.width)&&valid(p.height)&&p.width>0&&p.height>0&&
          valid(op.x)&&valid(op.y)){
        const centerInside=op.x>=0&&op.y>=0&&op.x<=p.width&&op.y<=p.height;
        geometry=!centerInside?"CENTRO_FORA":
          op.x-1.5<0||op.y-1.5<0||op.x+1.5>p.width||op.y+1.5>p.height
            ?"INTERCEPTA_BORDA":"VALIDA_INTERNA";
      }
      const zOK=valid(op.depth)&&op.depth>0&&valid(p.thickness)&&p.thickness>0;
      const depthRelation:Format4ThreeMmRow["depthRelation"]=!zOK
        ?"PROFUNDIDADE_INVALIDA":kind==="PASSANTE"?"PASSANTE_DECLARADO"
          :kind==="TIPO_NAO_CONFIRMADO"?"TIPO_NAO_CONFIRMADO"
            :op.depth!<p.thickness!?"CEGO_VALIDO":"PROFUNDIDADE_INVALIDA";
      // Um programa completo só prova inclusão do CEGO, não do passante.
      const cncFilename=cnc.get(sourceIndex)??"";
      const generatedCnc=kind==="CEGO"&&geometry==="VALIDA_INTERNA"&&
        depthRelation==="CEGO_VALIDO"&&cncFilename
          ?"GERADO_F4G_PILOTO":"REVISAO_F4INTEGRATE";
      rows.push({
        sourceIndex,pieceId:p.id,pieceCode:p.code,operationId:op.id,type:op.type,
        face:op.face,kind,x:op.x,y:op.y,depthMm:op.depth,drillAngle:op.angle,thicknessMm:p.thickness,
        pieceLengthMm:p.width,pieceWidthMm:p.height,geometry,depthRelation,
        originalF4gG81:typeof op.metadata["format4RawG81"]==="string"
          ?op.metadata["format4RawG81"].slice(0,180):"",
        generatedCnc,
        filename:generatedCnc==="GERADO_F4G_PILOTO"?cncFilename:"",
        observation:kind==="PASSANTE"
          ?"Exportado para preparacao DXF/CSV; sem comando passante G81 ou conversao para furo cego; requer referencia Z0/LL e ferramenta correta"
          :kind==="TIPO_NAO_CONFIRMADO"
            ?"Tipo de furo nao confirmado; revisar antes de transformar em cego ou passante"
            :generatedCnc==="GERADO_F4G_PILOTO"
              ?"G81D3 cego presente no F4G piloto; verificar parametros de ferramenta e programa no F4Integrate"
              :"Furo cego incluido no DXF/CSV; programa completo bloqueado por geometria, ferramenta ou outra operacao da peca",
      });
    }
  }
  return rows;
}
const n=(v:number)=>Number(v.toFixed(3)).toString();
export interface Format4ThreeMmDxf {
  filename:string;
  content:string;
  operations:string[];
}
export function generateFormat4ThreeMmDxf(rows:readonly Format4ThreeMmRow[]):Format4ThreeMmDxf[]{
  const groups=new Map<number,Format4ThreeMmRow[]>();
  for(const r of rows){
    if(!valid(r.x)||!valid(r.y))continue;
    const group=groups.get(r.sourceIndex)??[];
    group.push(r);groups.set(r.sourceIndex,group);
  }
  return [...groups.entries()].sort(([a],[b])=>a-b).map(([index,group])=>{
    const a=["0","SECTION","2","HEADER","9","$ACADVER","1","AC1015",
      "9","$INSUNITS","70","4","0","ENDSEC","0","SECTION","2","ENTITIES"];
    for(const row of group){
      const layer=row.kind==="PASSANTE"?"FURO_PASSANTE_3MM":
        row.kind==="CEGO"?"FURO_CEGO_3MM":"FURO_TIPO_INCERTO_3MM";
      a.push("0","CIRCLE","8",layer,"10",n(row.x!),"20",n(row.y!),
        "30","0","40","1.5");
    }
    a.push("0","ENDSEC","0","EOF");
    return {
      filename:"F4G_3MM_DXF_REVISAO/"+String(index+1).padStart(4,"0")+"_"+code(group[0]!.pieceCode)+".dxf",
      operations:group.map(x=>x.operationId),content:a.join("\r\n")+"\r\n",
    };
  });
}
export function format4ThreeMmSummary(rows:readonly Format4ThreeMmRow[]){
  return {
    total:rows.length,
    pieces:new Set(rows.map(x=>x.pieceId)).size,
    blind:rows.filter(x=>x.kind==="CEGO").length,
    through:rows.filter(x=>x.kind==="PASSANTE").length,
    undefinedKind:rows.filter(x=>x.kind==="TIPO_NAO_CONFIRMADO").length,
    pilotBlind:rows.filter(x=>x.generatedCnc==="GERADO_F4G_PILOTO").length,
    throughCncGenerated:0,
    geometryReview:rows.filter(x=>x.geometry!=="VALIDA_INTERNA").length,
  };
}
