/** Diagnóstico geométrico do pente de furação MACH Turbo Duo / Weihong NK280B.
 * Não é pós-processador e NÃO prova que brocas podem operar simultaneamente.
 * Sem posição física, offsets, comandos M e homologação, nunca gerar movimentos CNC.
 */
import type {CncOperation,CncTool} from "./types";

export interface Nk280bProximityHole {
  id:string;
  pieceCode:string;
  operationId:string|null;
  tool:number;
  diameterMm:number;
  depthMm:number;
  xMm:number;
  yMm:number;
}
export interface Nk280bProximityGroup {
  id:number;
  holes:Nk280bProximityHole[];
  maxCenterDistanceMm:number;
  distinctTools:number;
  status:"CANDIDATO_GEOMETRICO_SEM_PROVA_PENTE";
}
export interface Nk280bProximityReview {
  radiusMm:number;
  totalDrillHoles:number;
  eligibleDrillHoles:number;
  candidateHoles:number;
  groups:Nk280bProximityGroup[];
  note:"NAO_GERAR_COMANDOS_CNC_NEM_INFERIR_SIMULTANEIDADE";
}
const distance=(a:Nk280bProximityHole,b:Nk280bProximityHole)=>
  Math.hypot(a.xMm-b.xMm,a.yMm-b.yMm);

/** Encontra grupos preliminares sem proximidade em cadeia.
 * Todos os pares do grupo precisam estar dentro do raio escolhido.
 * Cada grupo contém brocas diferentes; no máximo 9 posições candidatas.
 * Cada operação pertence a no máximo um grupo. A seleção é heurística, não exaustiva.
 */
export function analyzeNk280bDrillProximity(
  ops:readonly CncOperation[],
  tools:readonly CncTool[],
  radiusMm:number,
):Nk280bProximityReview {
  if(!Number.isFinite(radiusMm)||radiusMm<1||radiusMm>500)
    throw new Error("A proximidade de análise deve estar entre 1 e 500 mm.");
  const byTool=new Map(tools.map(t=>[t.number,t]));
  const drillOps=ops.filter(op=>op.kind==="DRILL");
  const candidates:Nk280bProximityHole[]=[];
  for(const op of drillOps){
    if(!op.point||op.tool===null||!Number.isFinite(op.point.x)||
       !Number.isFinite(op.point.y)||!Number.isFinite(op.depth)||!(op.depth!>0)||
       !Number.isFinite(op.diameter)||!(op.diameter!>0)) continue;
    const t=byTool.get(op.tool);
    // Sem prova de que é broca instalada e diâmetro correspondente, excluir.
    if(!t||!/broca|drill/i.test(t.description)||
       Math.abs(t.diameter-op.diameter!)>0.05)continue;
    candidates.push({
      id:op.id,pieceCode:op.pieceCode,operationId:op.operationId,
      tool:op.tool,diameterMm:op.diameter!,depthMm:op.depth!,
      xMm:op.point.x,yMm:op.point.y,
    });
  }
  candidates.sort((a,b)=>a.xMm-b.xMm||a.yMm-b.yMm||
    a.tool-b.tool||a.id.localeCompare(b.id));
  const assigned=new Set<string>();
  const groups:Nk280bProximityGroup[]=[];
  for(const seed of candidates){
    if(assigned.has(seed.id))continue;
    const near=candidates.filter(c=>c.id!==seed.id&&!assigned.has(c.id)&&
      c.tool!==seed.tool&&distance(c,seed)<=radiusMm+1e-8&&distance(c,seed)>0.01
    ).sort((a,b)=>distance(a,seed)-distance(b,seed)||a.id.localeCompare(b.id));
    const holes=[seed];
    const usedTools=new Set([seed.tool]);
    for(const c of near){
      if(holes.length>=9)break;
      if(usedTools.has(c.tool))continue;
      // Impede cadeia de furos: distância máxima entre QUAISQUER dois.
      if(holes.every(existing=>distance(existing,c)<=radiusMm+1e-8 &&
        distance(existing,c)>0.01)){
        holes.push(c);usedTools.add(c.tool);
      }
    }
    if(holes.length<2)continue;
    for(const h of holes)assigned.add(h.id);
    let max=0;
    for(let i=0;i<holes.length;i++)for(let j=i+1;j<holes.length;j++)
      max=Math.max(max,distance(holes[i]!,holes[j]!));
    groups.push({
      id:groups.length+1,holes,maxCenterDistanceMm:Number(max.toFixed(3)),
      distinctTools:usedTools.size,
      status:"CANDIDATO_GEOMETRICO_SEM_PROVA_PENTE",
    });
  }
  return {
    radiusMm,totalDrillHoles:drillOps.length,eligibleDrillHoles:candidates.length,
    candidateHoles:assigned.size,groups,
    note:"NAO_GERAR_COMANDOS_CNC_NEM_INFERIR_SIMULTANEIDADE",
  };
}
