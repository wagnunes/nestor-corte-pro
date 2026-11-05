/** Ordenação SEQUENCIAL de furos próximos para MACH Turbo Duo DNA / NK280B.
 * Nunca aciona várias brocas; generateTap continua emitindo M6 T... entre
 * ferramentas e movimentos convencionais G0/G1, com retração já existente.
 * Reordena apenas posições que já eram operações DRILL: canais, pockets,
 * interpolações e cortes mantêm a própria posição e ordem relativa.
 */
import {analyzeNk280bDrillProximity} from "./nk280b-drill-proximity";
import {routeTravel} from "./tap-generator";
import type {CncOperation,CncTool} from "./types";

export interface Nk280bSequentialMetrics {
  radiusMm:number;
  groups:number;
  groupedDrills:number;
  totalDrills:number;
  sequenceChanged:boolean;
  toolChangesBefore:number;
  toolChangesAfter:number;
  travelXYBeforeMm:number;
  travelXYAfterMm:number;
  status:"SEQUENCIAL_M6_CONVENCIONAL_SEM_SIMULTANEIDADE";
}
export interface Nk280bSequentialPlan {
  ordered:CncOperation[];
  metrics:Nk280bSequentialMetrics;
}
const toolChanges=(ops:readonly CncOperation[])=>{
  let count=0;
  for(let i=1;i<ops.length;i++)if(ops[i]!.tool!==ops[i-1]!.tool)count++;
  return count;
};
const travel=(ops:readonly CncOperation[])=>Number(routeTravel([...ops]).toFixed(2));

/** Mantém operações, profundidades, ferramentas, pontos e IDs intactos.
 * No máximo nove brocas distintas são agrupadas por região; todos os pares
 * precisam caber no raio. Furos sem geometria/ferramenta comprovada não mudam.
 */
export function planNk280bSequentialDrilling(
  ordered:readonly CncOperation[],tools:readonly CncTool[],radiusMm:number,
):Nk280bSequentialPlan {
  // Configuração inválida não altera TAP; a interface restringe 1..500 mm.
  if(!Number.isFinite(radiusMm)||radiusMm<1||radiusMm>500)
    throw new Error("Distância de proximidade inválida (1–500 mm).");
  const original=[...ordered];
  const review=analyzeNk280bDrillProximity(original,tools,radiusMm);
  const drills=original.filter(o=>o.kind==="DRILL");
  const ids=drills.map(o=>o.id);
  // IDs duplicados podem ocultar operações; em caso de ambiguidade,
  // não aplicar qualquer reordenação.
  if(new Set(ids).size!==ids.length){
    return {ordered:original,metrics:{
      radiusMm,groups:0,groupedDrills:0,totalDrills:drills.length,
      sequenceChanged:false,toolChangesBefore:toolChanges(original),
      toolChangesAfter:toolChanges(original),travelXYBeforeMm:travel(original),
      travelXYAfterMm:travel(original),
      status:"SEQUENCIAL_M6_CONVENCIONAL_SEM_SIMULTANEIDADE",
    }};
  }
  const idToGroup=new Map<string,number>();
  review.groups.forEach((g,index)=>g.holes.forEach(h=>idToGroup.set(h.id,index)));
  const emitted=new Set<number>();
  const reorderedDrills:CncOperation[]=[];
  for(const op of drills){
    const group=idToGroup.get(op.id);
    if(group===undefined){reorderedDrills.push(op);continue;}
    if(emitted.has(group))continue;
    emitted.add(group);
    // Preserva a ordem relativa dos furos pertencentes ao mesmo conjunto
    // encontrada na ordem de fábrica, só aproxima no tempo brocas diferentes.
    for(const member of drills){
      if(idToGroup.get(member.id)===group)reorderedDrills.push(member);
    }
  }
  if(reorderedDrills.length!==drills.length ||
      new Set(reorderedDrills.map(o=>o.id)).size!==drills.length)
    throw new Error("Furação por proximidade: divergência de operações; exportação bloqueada.");
  let i=0;
  const result=original.map(op=>op.kind==="DRILL"?reorderedDrills[i++]!:op);
  const unchanged=original.every((op,j)=>result[j]===op);
  return {
    ordered:result,
    metrics:{
      radiusMm,groups:review.groups.length,groupedDrills:review.candidateHoles,
      totalDrills:drills.length,sequenceChanged:!unchanged,
      toolChangesBefore:toolChanges(original),toolChangesAfter:toolChanges(result),
      travelXYBeforeMm:travel(original),travelXYAfterMm:travel(result),
      status:"SEQUENCIAL_M6_CONVENCIONAL_SEM_SIMULTANEIDADE",
    },
  };
}
