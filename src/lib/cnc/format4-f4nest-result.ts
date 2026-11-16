/**
 * F4Nest ResultProject (.F4Nres) — importação e confronto documental.
 *
 * Estrutura observada no resultado SUELEM.F4Nres real (2026-11-15).
 * Não importa a geometria de furação, não substitui o programa F4G e não
 * homologa CNC. Sem dependências de DOM/Windows para testes e SSR.
 */
import type {F4gProgram} from "./format4-f4g";

export interface Format4F4NestPlacement {
  sheetIndex:number;
  panelCode:string;
  panelL:number;
  panelH:number;
  panelT:number;
  filename:string;
  gridRow:number|null;
  l:number;
  h:number;
  t:number;
  centerX:number;
  centerY:number;
  rotationRad:number;
  configuredAngle:number|null;
  configuredL:number|null;
  configuredH:number|null;
  configuredT:number|null;
  toolId:string;
  toolDia:number|null;
  mirror:boolean;
  bounds:[number,number,number,number]|null;
}
export interface Format4F4NestBin {
  index:number;
  code:string;
  l:number;
  h:number;
  t:number;
  placements:Format4F4NestPlacement[];
  geometricUtilizationPct:number;
}
export interface Format4F4NestResult {
  projectCode:string;
  binCount:number;
  placementCount:number;
  bins:Format4F4NestBin[];
  placements:Format4F4NestPlacement[];
  spacingMm:number|null;
  distanceFromEdgesMm:number|null;
  distanceBetweenToolpathMm:number|null;
}
export type Format4F4NestReturnStatus =
  "CONFERIDO_DOCUMENTALMENTE"|"ESPESSURA_DIVERGENTE"|
  "GEOMETRIA_DIVERGENTE"|"F4G_SEM_CORRESPONDENCIA"|"FORA_DOS_LIMITES"|
  "SOBREPOSICAO_POTENCIAL";
export interface Format4F4NestReturnFinding {
  filename:string;
  sheetIndex:number;
  panelCode:string;
  gridRow:number|null;
  rotationDegrees:number;
  configuredAngle:number|null;
  x:number;
  y:number;
  lengthF4Nest:number;
  widthF4Nest:number;
  thicknessF4Nest:number;
  lengthF4g:number|null;
  widthF4g:number|null;
  thicknessF4g:number|null;
  thicknessDifferenceMm:number|null;
  toolId:string;
  toolDia:number|null;
  status:Format4F4NestReturnStatus;
  notices:string[];
}
const entities:Record<string,string>={
  amp:"&",lt:"<",gt:">",quot:'"',apos:"'",
};
const decode=(s:string)=>s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi,
  (_,v:string)=>v.startsWith("#")?String.fromCodePoint(
    v[1]?.toLowerCase()==="x"?parseInt(v.slice(2),16):parseInt(v.slice(1),10)
  ):entities[v.toLowerCase()]??"");
const blocks=(text:string,name:string)=>[...text.matchAll(new RegExp(
  "<"+name+"(?:\\s[^>]*)?>([\\s\\S]*?)</"+name+"\\s*>","gi"))].map(m=>m[1]!);
const one=(text:string,name:string)=>blocks(text,name)[0]??null;
const value=(text:string,name:string):string|null=>{
  const raw=one(text,name);
  return raw===null?null:decode(raw.trim());
};
const finite=(v:string|null):number|null=>{
  if(v===null||v==="")return null;
  const n=Number(v.replace(",","."));
  return Number.isFinite(n)?n:null;
};
const positive=(v:number|null)=>v!==null&&v>0&&Number.isFinite(v);
const required=(src:string,name:string):number=>{
  const n=finite(value(src,name));
  if(!positive(n))throw Error("F4Nres: "+name+" ausente/inválido");
  return n!;
};
const coord=(src:string,name:string):number=>{
  const n=finite(value(src,name));
  if(n===null)throw Error("F4Nres: "+name+" ausente/inválido");
  return n;
};
const basename=(s:string)=>s.split(/[\\/]/).pop()??"";
const close=(a:number,b:number)=>Math.abs(a-b)<=0.001;
const bound=(x:number,y:number,l:number,h:number,angle:number):
  [number,number,number,number]|null=>{
  const norm=((angle%(Math.PI*2))+Math.PI*2)%(Math.PI*2);
  let w=l,hh=h;
  if(close(norm,Math.PI/2)||close(norm,Math.PI*1.5)){
    w=h;hh=l;
  }else if(!close(norm,0)&&!close(norm,Math.PI))return null;
  return [x-w/2,y-hh/2,x+w/2,y+hh/2];
};
/**
 * XML específico da serialização Felder, sem DOCTYPE/entidades externas.
 * Usa blocos delimitados por tags conhecidas; não pretende ser parser XML geral.
 */
export function parseFormat4F4NestResult(xml:string):Format4F4NestResult{
  if(xml.length>20_000_000)throw Error("F4Nres: tamanho máximo 20 MB");
  if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error("F4Nres: DTD/entidade não permitida");
  const source=xml.replace(/^\uFEFF/,"").trim();
  if(!/^<\?xml\b[\s\S]*?\?>\s*<ResultProject\b/i.test(source)&&
     !/^<ResultProject\b/i.test(source))
    throw Error("F4Nres: raiz ResultProject ausente");
  if(!/<\/ResultProject\s*>\s*$/i.test(source))
    throw Error("F4Nres: fim de ResultProject ausente");
  const settings=one(source,"NesterSettings")??"";
  const prj=one(source,"PrjParameters")??"";
  const body=one(source,"Bins");
  if(body===null)throw Error("F4Nres: Bins ausente");
  const rawBins=blocks(body,"ResultProjectBin");
  if(rawBins.length>10_000)throw Error("F4Nres: chapas demais");
  const bins=rawBins.map((raw,index)=>{
    const sheetIndex=coord(raw,"BinIndex");
    const l=required(raw,"L"),h=required(raw,"H"),t=required(raw,"T");
    const code=value(raw,"PanelCode")??"";
    const rawPlacements=blocks(one(raw,"Placements")??"","ResultProjectPlacement");
    if(rawPlacements.length>10_000)throw Error("F4Nres: peças demais por chapa");
    const placements=rawPlacements.map(p=>{
      const configured=one(p,"FileConfigured")??"";
      const center=one(p,"Vector")??"";
      const name=basename(value(configured,"ShortName")??value(p,"Filename")??"");
      if(!/^[^/\\]+\.f4g$/i.test(name))
        throw Error("F4Nres: nome de programa inválido na chapa "+sheetIndex);
      const pl=required(p,"L"),ph=required(p,"H"),pt=required(p,"T");
      const centerX=coord(center,"X"),centerY=coord(center,"Y");
      const rotationRad=coord(p,"Rotation");
      return {
        sheetIndex,panelCode:code,panelL:l,panelH:h,panelT:t,
        filename:name,gridRow:finite(value(configured,"GridRow")),
        l:pl,h:ph,t:pt,centerX,centerY,rotationRad,
        configuredAngle:finite(value(configured,"Rotation")),
        configuredL:finite(value(configured,"Lm")),
        configuredH:finite(value(configured,"Hm")),
        configuredT:finite(value(configured,"Sm")),
        toolId:value(configured,"ToolId")??"",
        toolDia:finite(value(configured,"ToolDia")),
        mirror:(value(p,"Mirror")??"false").toLowerCase()==="true",
        bounds:bound(centerX,centerY,pl,ph,rotationRad),
      } satisfies Format4F4NestPlacement;
    });
    const used=placements.reduce((sum,p)=>sum+p.l*p.h,0);
    return {index:sheetIndex,code,l,h,t,placements,
      geometricUtilizationPct:Number((used/(l*h)*100).toFixed(3))};
  });
  const placements=bins.flatMap(b=>b.placements);
  return {projectCode:value(source,"NameNoExt")??value(prj,"PanelCode")??"",
    binCount:bins.length,placementCount:placements.length,bins,placements,
    spacingMm:finite(value(settings,"Spacing")),
    distanceFromEdgesMm:finite(value(prj,"DistanceFromEdges")),
    distanceBetweenToolpathMm:finite(value(prj,"DistanceBetweenToolpath"))};
}
const f4gDimension=(text:string,key:"l"|"h"|"t"):number|null=>{
  const m=text.match(new RegExp("^"+key+"=([-+]?\\d+(?:\\.\\d+)?)\\r?$","m"));
  return m?finite(m[1]!):null;
};
export function auditFormat4F4NestResult(
  result:Format4F4NestResult,
  programs:readonly F4gProgram[],
):Format4F4NestReturnFinding[]{
  const byFilename=new Map(programs.map(p=>[p.filename.toLowerCase(),p]));
  const findings=result.placements.map<Format4F4NestReturnFinding>(p=>{
    const f=byFilename.get(p.filename.toLowerCase());
    const l=f?f4gDimension(f.text,"l"):null;
    const h=f?f4gDimension(f.text,"h"):null;
    const t=f?f4gDimension(f.text,"t"):null;
    const notices:string[]=[];
    if(!f)notices.push("F4G_ORIGINAL_NAO_PRESENTE_NO_LOTE_ATUAL");
    if(f&&(l===null||h===null||!close(l,p.l)||!close(h,p.h)))
      notices.push("COMPRIMENTO_LARGURA_DIVERGENTES");
    if(f&&(t===null||!close(t,p.t)))
      notices.push("ESPESSURA_F4G_DIFERE_RESULTADO_F4NEST");
    if(p.configuredL!==null&&!close(p.configuredL,p.l)||
       p.configuredH!==null&&!close(p.configuredH,p.h))
      notices.push("FILECONFIGURED_DIMENSAO_DIVERGENTE");
    if(p.configuredT!==null&&!close(p.configuredT,p.t))
      notices.push("FILECONFIGURED_ESPESSURA_DIVERGENTE");
    if(p.bounds===null)notices.push("ROTACAO_FORA_0_90_180_270");
    else if(p.bounds[0]<-0.001||p.bounds[1]<-0.001||
            p.bounds[2]>p.panelL+0.001||p.bounds[3]>p.panelH+0.001)
      notices.push("RETANGULO_FORA_DA_CHAPA");
    if(f&&p.configuredAngle!==null&&p.configuredAngle!==f.sheetRow[5])
      notices.push("ANGLE_FILECONFIGURED_DIFERE_XLSX");
    if(f&&p.panelCode!==String(f.sheetRow[0]??""))
      notices.push("MATERIAL_CHAPA_DIFERE_XLSX");
    const status:Format4F4NestReturnStatus=!f?"F4G_SEM_CORRESPONDENCIA":
      notices.includes("RETANGULO_FORA_DA_CHAPA")?"FORA_DOS_LIMITES":
      notices.some(s=>s==="COMPRIMENTO_LARGURA_DIVERGENTES"||
        s==="FILECONFIGURED_DIMENSAO_DIVERGENTE"||
        s==="ROTACAO_FORA_0_90_180_270"||
        s==="ANGLE_FILECONFIGURED_DIFERE_XLSX"||
        s==="MATERIAL_CHAPA_DIFERE_XLSX")?"GEOMETRIA_DIVERGENTE":
      notices.some(s=>s.includes("ESPESSURA"))?"ESPESSURA_DIVERGENTE":
      "CONFERIDO_DOCUMENTALMENTE";
    return {filename:p.filename,sheetIndex:p.sheetIndex,panelCode:p.panelCode,
      gridRow:p.gridRow,rotationDegrees:Number((p.rotationRad*180/Math.PI).toFixed(6)),
      configuredAngle:p.configuredAngle,x:p.centerX,y:p.centerY,
      lengthF4Nest:p.l,widthF4Nest:p.h,thicknessF4Nest:p.t,
      lengthF4g:l,widthF4g:h,thicknessF4g:t,
      thicknessDifferenceMm:t===null?null:Number((p.t-t).toFixed(3)),
      toolId:p.toolId,toolDia:p.toolDia,status,notices};
  });
  // Interseções de retângulos são avaliadas SOMENTE com rotações ortogonais.
  const byBin=new Map<number,Format4F4NestPlacement[]>();
  for(const p of result.placements){
    const bin=byBin.get(p.sheetIndex)??[];
    bin.push(p);byBin.set(p.sheetIndex,bin);
  }
  for(const [_,items] of byBin){
    for(let i=0;i<items.length;i++){
      const a=items[i]!;
      if(!a.bounds)continue;
      for(let j=i+1;j<items.length;j++){
        const b=items[j]!;
        if(!b.bounds)continue;
        const dx=Math.min(a.bounds[2],b.bounds[2])-Math.max(a.bounds[0],b.bounds[0]);
        const dy=Math.min(a.bounds[3],b.bounds[3])-Math.max(a.bounds[1],b.bounds[1]);
        if(dx>0.001&&dy>0.001){
          for(const p of [a,b]){
            const target=findings.find(f=>f.sheetIndex===p.sheetIndex&&f.filename===p.filename);
            if(target){
              target.notices.push("SOBREPOSICAO_RETANGULAR_COM_"+(p===a?b.filename:a.filename));
              target.status="SOBREPOSICAO_POTENCIAL";
            }
          }
        }
      }
    }
  }
  return findings;
}
const csvCell=(v:unknown)=>'"'+String(v??"").replace(/"/g,'""')+'"';
export function format4F4NestResultCsv(findings:readonly Format4F4NestReturnFinding[]):string{
  const header=["arquivo","chapa","material","gridrow","rotacao_geometrica_graus",
    "angle_fileconfigured","x_centro_mm","y_centro_mm",
    "length_f4nest_mm","width_f4nest_mm","t_f4nest_mm",
    "l_f4g_mm","h_f4g_mm","t_f4g_mm","diferenca_espessura_f4nest_menos_f4g_mm",
    "tool_id_f4nest","tool_diameter_f4nest_mm","status","alertas"];
  return [header.map(csvCell).join(";"),...findings.map(f=>[
    f.filename,f.sheetIndex,f.panelCode,f.gridRow,f.rotationDegrees,
    f.configuredAngle,f.x,f.y,f.lengthF4Nest,f.widthF4Nest,f.thicknessF4Nest,
    f.lengthF4g,f.widthF4g,f.thicknessF4g,f.thicknessDifferenceMm,
    f.toolId,f.toolDia,f.status,f.notices.join("|"),
  ].map(csvCell).join(";"))].join("\r\n");
}
export function format4F4NestResultSummary(
  result:Format4F4NestResult,findings:readonly Format4F4NestReturnFinding[]):string{
  const count=(status:Format4F4NestReturnStatus)=>
    findings.filter(f=>f.status===status).length;
  const used=result.bins.reduce((sum,b)=>sum+b.placements.reduce((s,p)=>s+p.l*p.h,0),0);
  const total=result.bins.reduce((sum,b)=>sum+b.l*b.h,0);
  return [
    "AUDITORIA RESULTADO F4NEST .F4Nres (XML) VS F4G DO NESTOR",
    "Nao confirma homologacao, preservacao de G81 ou execucao da maquina.",
    "Projeto/grupo: "+result.projectCode,
    "Chapas: "+result.binCount,
    "Pecas posicionadas: "+result.placementCount,
    "Aproveitamento geometrico (soma area de retangulos): "+
      (total>0?(used/total*100).toFixed(2):"0")+"%",
    "Espacamento informado: "+(result.spacingMm??"NAO INFORMADO")+" mm",
    "Distancia entre percursos informada: "+(result.distanceBetweenToolpathMm??"NAO INFORMADO")+" mm",
    "Borda configurada: "+(result.distanceFromEdgesMm??"NAO INFORMADO")+" mm",
    "Conferidos documentalmente: "+count("CONFERIDO_DOCUMENTALMENTE"),
    "Divergencia de espessura: "+count("ESPESSURA_DIVERGENTE"),
    "Divergencia geometrica/orientacao/material: "+count("GEOMETRIA_DIVERGENTE"),
    "Sem arquivo F4G correspondente: "+count("F4G_SEM_CORRESPONDENCIA"),
    "Pecas alem da chapa: "+count("FORA_DOS_LIMITES"),
    "Sobreposicoes de retangulos: "+count("SOBREPOSICAO_POTENCIAL"),
    "FileConfigured/Rotation (Angle de importacao) NAO e a rotacao geometrica em radianos.",
    "F4Nest pode usar espessura nominal da chapa distinta do t do F4G; investigar antes de executar.",
    "Para comparar furação, fornecer os programas F4G reexportados pelo F4Nest; .F4Nres nao contem comandos G81.",
    "Não modificar silenciosamente espessura ou coordenadas de furo por causa do resultado.",
  ].join("\r\n")+"\r\n";
}
