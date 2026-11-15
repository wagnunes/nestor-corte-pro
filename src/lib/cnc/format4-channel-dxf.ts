/**
 * Exportação DXF de GEOMETRIA de canais SLOT/CHANNEL para conferência CAD.
 * Linhas delimitam somente a faixa retangular em XY. Não representam
 * compensação, centro da ferramenta, entrada/saída, profundidade ou G231.
 * Exportar um DXF não aprova o percurso CNC.
 */
import type {Format4ChannelCandidate} from "./format4-channel-preflight";

export interface Format4ChannelDxf {
  filename:string;
  sourceIndex:number;
  pieceCode:string;
  operations:string[];
  content:string;
}
const number=(v:number)=>Number(v.toFixed(3)).toString();
const eligible=(r:Format4ChannelCandidate)=>
  r.status!=="REVISAR_GEOMETRIA"&&
  r.x!==null&&r.y!==null&&r.width!==null&&r.height!==null&&
  [r.x,r.y,r.width,r.height].every(v=>Number.isFinite(v))&&
  r.width>0&&r.height>0;
const filename=(code:string,index:number)=>
  "F4G_CANAIS_DXF_REVISAO/"+String(index+1).padStart(4,"0")+"_"+
  (code.replace(/[^a-zA-Z0-9_-]/g,"_").slice(0,40)||"PECA")+".dxf";
export function generateFormat4ChannelGeometryDxf(
  rows:readonly Format4ChannelCandidate[],
):Format4ChannelDxf[]{
  const groups=new Map<number,Format4ChannelCandidate[]>();
  for(const r of rows.filter(eligible)){
    const list=groups.get(r.sourceIndex)??[];
    list.push(r);groups.set(r.sourceIndex,list);
  }
  return [...groups.entries()].sort(([a],[b])=>a-b).map(([sourceIndex,items])=>{
    const contents=["0","SECTION","2","HEADER","9","$ACADVER","1","AC1015",
      "9","$INSUNITS","70","4","0","ENDSEC",
      "0","SECTION","2","ENTITIES"];
    for(const [i,op] of items.entries()){
      const x=op.x!,y=op.y!,w=op.width!,h=op.height!;
      const corners=[[x,y],[x+w,y],[x+w,y+h],[x,y+h]] as const;
      const layer="FAIXA_"+String(i+1).padStart(3,"0");
      contents.push("0","LWPOLYLINE","8",layer,"90","4","70","1");
      for(const [vx,vy] of corners){
        contents.push("10",number(vx),"20",number(vy));
      }
    }
    contents.push("0","ENDSEC","0","EOF");
    return {sourceIndex,pieceCode:items[0]!.pieceCode,
      filename:filename(items[0]!.pieceCode,sourceIndex),
      operations:items.map(x=>x.operationId),
      content:contents.join("\r\n")+"\r\n"};
  });
}
