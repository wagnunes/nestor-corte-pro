/** Mapeia a furação cega TOP a uma ferramenta F4Toolbox + Outfit fornecidos.
 * Os parâmetros só vêm do cadastro importado; nunca do padrão F2000/S6000.
 * Documento de referência != instalação nem liberação física da máquina.
 */
import type {CNCOperation} from "./types";
import type {Format4ToolchainSnapshot} from "./format4-toolchain";
import {FORMAT4_V104_LEGACY_BLIND_3MM} from "./format4-drill-reference";

export interface Format4G81ToolSelection {
  status:"NOT_IMPORTED"|"MATCH"|"BLOCK";
  toolId:string;
  slots:string[];
  diameterMm:number|null;
  feedMmMin:number|null;
  rpm:number|null;
  usableLengthMm:number|null;
  reason:string;
}
const result=(status:Format4G81ToolSelection["status"],reason:string,
  other:Partial<Format4G81ToolSelection>={}):Format4G81ToolSelection=>({
    status,reason,toolId:"",slots:[],diameterMm:null,feedMmMin:null,rpm:null,
    usableLengthMm:null,...other,
  });
const same=(a:number|null,b:number)=>a!==null&&Number.isFinite(a)&&Math.abs(a-b)<0.001;
const holes=new Set(["HOLE","DRILLING","BLIND_HOLE"]);

export function resolveFormat4G81Tool(op:Pick<CNCOperation,"type"|"diameter"|"depth">,
  snapshot:Format4ToolchainSnapshot|undefined):Format4G81ToolSelection {
  if(!holes.has(op.type))return result("BLOCK","Somente furos cegos G81 são mapeados neste pós");
  const blind3=op.type==="BLIND_HOLE"&&same(op.diameter,3);
  const inherited=blind3?{
    toolId:FORMAT4_V104_LEGACY_BLIND_3MM.proposedToolId,
    slots:["V104"],diameterMm:3,
    feedMmMin:FORMAT4_V104_LEGACY_BLIND_3MM.workingFeedMmMin,
    rpm:FORMAT4_V104_LEGACY_BLIND_3MM.workingRpm,
    usableLengthMm:FORMAT4_V104_LEGACY_BLIND_3MM.usableLengthMm,
  }:undefined;
  if(!snapshot?.toolbox)return result("NOT_IMPORTED",
    blind3?"BLIND Ø3: parâmetros de TD_4/V104 herdados documentalmente para piloto; ferramenta Ø3 física não confirmada"
      :"Toolbox não importado: manter F4G piloto antigo e revisão obrigatória",
    inherited??{});
  if(!snapshot.outfit)return result("BLOCK","Toolbox importado sem auditoria do Outfit; nenhuma posição comprovada");
  if(op.diameter===null||!Number.isFinite(op.diameter)||op.diameter<=0||
      op.depth===null||!Number.isFinite(op.depth)||op.depth<=0)
    return result("BLOCK","Diâmetro/profundidade inválidos");
  const types=snapshot.toolbox.tools;
  const ids=new Set<string>();
  const duplicates=new Set<string>();
  for(const t of types){if(ids.has(t.id))duplicates.add(t.id);ids.add(t.id);}
  const candidates=types.filter(t=>t.isDrill&&t.kind==="BLIND"&&
    same(t.diameterMm,op.diameter!)&&!duplicates.has(t.id)&&
    !t.findings.some(f=>f.severity==="BLOCK"));
  const positions=candidates.flatMap(t=>snapshot.outfit!.drillSlots
    .filter(s=>s.toolId===t.id&&s.type==="BlindDrill"&&
      s.toolPresentInLibrary&&same(s.diameterMm,t.diameterMm!))
    .map(s=>({t,s})));
  if(!positions.length)return result("BLOCK",
    blind3
      ?"BLIND Ø3: parâmetros TD_4/V104 atribuídos como referência (S6000 F2000 UL25). Toolbox/Outfit importado não confirma broca cega Ø3 compatível; F4G executável permanece em revisão"
      :"Nenhuma broca cega com diâmetro e ToolId compatíveis no Toolbox e Outfit",
    inherited??{});
  // Mais de uma posição da MESMA broca (BD_5) não gera ambiguidade.
  const toolIds=[...new Set(positions.map(p=>p.t.id))];
  if(toolIds.length!==1)return result("BLOCK",
    "Ferramentas distintas atendem ao mesmo diâmetro: vínculo do G81 não comprovado");
  const t=positions[0]!.t;
  const slots=positions.map(p=>p.s.slot);
  const partial={toolId:t.id,slots,diameterMm:t.diameterMm,
    usableLengthMm:t.usableLengthMm,feedMmMin:t.workingFeed,rpm:t.workingRpm};
  if(t.usableLengthMm===null||t.usableLengthMm<=0||op.depth>t.usableLengthMm+0.001)
    return result("BLOCK","Comprimento útil insuficiente ou ausente",partial);
  if(t.workingRpm===null||t.workingRpm<=0||t.minRpm===null||t.maxRpm===null||
      t.workingRpm<t.minRpm||t.workingRpm>t.maxRpm)
    return result("BLOCK","PworkingRPM ausente ou fora da faixa MinRPM/Max_RPM",partial);
  if(t.workingFeed===null||t.workingFeed<=0)
    return result("BLOCK","WorkingFeed ausente ou inválido",partial);
  if(snapshot.outfit.drillSlots.some(s=>s.slot==="V104"&&s.toolId==="TD_4")&&
      slots.includes("V104"))
    return result("BLOCK","V104 antiga Ø4 não pode representar a Ø3 planejada",partial);
  return result("MATCH","Parâmetros extraídos do Toolbox e associação documental no Outfit; simulação ainda obrigatória",partial);
}
