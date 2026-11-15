/**
 * Leitura DOCUMENTAL do toolbox.json do F4Toolbox.
 * A estrutura foi conferida contra a amostra real do usuário: tools[].type,
 * data["ToolId"], UsableDiameter/UsableLength, Measures, PworkingRPM e feeds.
 * TreeImage (base64) nunca é armazenada, exibida ou exportada.
 *
 * Importar o catálogo NÃO modifica peças, brocas montadas, Outfit, Z0 nem CNC.
 */
import { FORMAT4_H100_V104_REPLACEMENT } from "./format4-drill-reference";

export type Format4ToolboxKind = "BLIND" | "THROUGH" | "UNCONFIRMED";
export type Format4ToolboxCategory = "DRILL" | "SPECIAL_DRILL" | "CUTTER" | "SAW" | "OTHER";
export interface Format4ToolboxTool {
  id: string;
  description: string;
  rawType: string;
  category: Format4ToolboxCategory;
  kind: Format4ToolboxKind;
  diameterMm: number | null;
  usableLengthMm: number | null;
  totalLengthMm: number | null;
  lanceLengthMm: number | null;
  minRpm: number | null;
  maxRpm: number | null;
  workingRpm: number | null;
  entryFeed: number | null;
  workingFeed: number | null;
  exitFeed: number | null;
  dwellTimeSeconds: number | null;
  isDrill: boolean;
  measureCount: number;
  findings: Format4ToolboxFinding[];
}
export interface Format4ToolboxFinding {
  severity: "BLOCK" | "REVIEW";
  code: string;
  message: string;
}
export interface Format4ToolboxV104Review {
  slot: string;
  oldDiameterMm: number;
  declaredReplacementMm: number;
  candidateToolIds: string[];
  blindCandidateIds: string[];
  throughCandidateIds: string[];
  /** Só o Outfit atualizado, não o toolbox, pode confirmar a posição física. */
  slotVerified: false;
  z0Validated: false;
  throughG81Validated: false;
  status: "NO_3MM_DRILL_IN_TOOLBOX" | "3MM_TOOL_FOUND_UNVERIFIED";
}
export interface Format4ToolboxAudit {
  toolCount: number;
  tools: Format4ToolboxTool[];
  findings: Format4ToolboxFinding[];
  v104: Format4ToolboxV104Review;
}
const record = (v:unknown): v is Record<string,unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const value = (v:unknown): number|null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;
const positive = (v:unknown): number|null => {
  const n=value(v);
  return n!==null && n>0?n:null;
};
const nonnegative = (v:unknown):number|null => {
  const n=value(v);
  return n!==null&&n>=0?n:null;
};
const same=(a:number|null,b:number)=>a!==null&&Math.abs(a-b)<=0.001;

export function parseFormat4ToolboxJson(text:string):Format4ToolboxAudit {
  if(text.length>10_000_000) throw Error("Toolbox: arquivo maior que 10 MB.");
  let root:unknown;
  try {
    // Exportações reais do F4Toolbox podem iniciar com UTF-8 BOM.
    root=JSON.parse(text.replace(/^\uFEFF/,""));
  } catch {
    throw Error("Toolbox: JSON inválido, verifique o arquivo original.");
  }
  if(!record(root)||!Array.isArray(root["tools"]))
    throw Error("Toolbox: formato esperado é um objeto com a lista tools.");
  if(root["tools"].length>5000)throw Error("Toolbox: mais de 5.000 ferramentas; análise cancelada.");

  const tools:Format4ToolboxTool[]=[];
  const globalFindings:Format4ToolboxFinding[]=[];
  const seenIds=new Set<string>();
  const duplicateIds=new Set<string>();
  for(const [index,raw] of root["tools"].entries()){
    if(!record(raw)||!record(raw["data"])){
      globalFindings.push({severity:"BLOCK",code:"INVALID_TOOL_ENTRY",
        message:"Item "+(index+1)+" sem objeto data válido."});
      continue;
    }
    const data=raw["data"];
    const id=typeof data["ToolId"]==="string"&&data["ToolId"].trim()
      ?data["ToolId"].trim():"(sem ID, item "+(index+1)+")";
    const desc=typeof data["Description"]==="string"?data["Description"].trim():"";
    const rawType=typeof raw["type"]==="string"?raw["type"]:"";
    const kind:Format4ToolboxKind=rawType==="BlindDrill"?"BLIND":
      rawType==="ThroughDrill"?"THROUGH":"UNCONFIRMED";
    const category:Format4ToolboxCategory=kind!=="UNCONFIRMED"?"DRILL":
      ["SinkDrill","SawDrill"].includes(rawType)?"SPECIAL_DRILL":
      ["CylindricCut","NoseBallCut","ProfiledCut","PencilCut"].includes(rawType)?"CUTTER":
      rawType==="Saw"?"SAW":"OTHER";
    const diameterMm=positive(data["UsableDiameter"]);
    const usableLengthMm=positive(data["UsableLength"]);
    const totalLengthMm=positive(data["TotalLengthFromCone"]);
    // A amostra BD_15 não tem LanceLength: null significa desconhecido.
    const lanceLengthMm=nonnegative(data["LanceLength"]);
    const minRpm=positive(data["MinRPM"]),maxRpm=positive(data["Max_RPM"]);
    const workingRpm=positive(data["PworkingRPM"]);
    const entryFeed=positive(data["EntryFeed"]),workingFeed=positive(data["WorkingFeed"]);
    const exitFeed=positive(data["ExitFeed"]);
    const dwellTimeSeconds=nonnegative(data["DwellTime"]);
    const measureCount=Array.isArray(data["Measures"])?data["Measures"].length:0;
    const findings:Format4ToolboxFinding[]=[];
    const add=(severity:Format4ToolboxFinding["severity"],code:string,message:string)=>
      findings.push({severity,code,message});
    // Perfis Ø3 gerados por espelhamento de Ø4 são rascunhos. Mesmo que
    // alguém converta draftTools[] em tools[], nunca os homologar por engano.
    if(data["NestorProfileStatus"]==="PROPOSTO_NAO_VALIDADO"||
       data["NestorProfileStatus"]==="RASCUNHO_NAO_HOMOLOGADO")
      add("BLOCK","CLONED_PROFILE_NOT_VALIDATED",
        "Perfil derivado de ferramenta Ø4: diâmetro nominal não comprova UL, LL, RPM, avanço, Z0 ou montagem Ø3");
    if(!data["ToolId"]||typeof data["ToolId"]!=="string"||!data["ToolId"].trim())
      add("BLOCK","TOOL_ID_MISSING","ToolId ausente ou inválido.");
    if((category==="DRILL"||category==="SPECIAL_DRILL")&&data["IsDrill"]!==true)
      add("BLOCK","NOT_CONFIRMED_DRILL","Ferramenta classificada como broca mas IsDrill não é true.");
    if(kind==="UNCONFIRMED"&&(category==="SPECIAL_DRILL"||category==="OTHER"))
      add("REVIEW","DRILL_KIND_UNCONFIRMED",
        "Classe não homologada para ciclo G81 cego/passante; não inferir tipo de furação.");
    if(diameterMm===null)add(category==="DRILL"?"BLOCK":"REVIEW",
      "DIAMETER_MISSING","UsableDiameter ausente ou inválido; conferir geometria da ferramenta.");
    if(usableLengthMm===null&&category!=="SAW")
      add("REVIEW","UL_MISSING","UsableLength ausente ou inválido.");
    if(kind==="THROUGH"&&lanceLengthMm===null)
      add("REVIEW","LL_MISSING","LanceLength não informado para broca passante.");
    if(workingRpm!==null&&minRpm!==null&&workingRpm<minRpm)
      add("BLOCK","RPM_BELOW_MIN","PworkingRPM menor que MinRPM.");
    if(workingRpm!==null&&maxRpm!==null&&workingRpm>maxRpm)
      add("BLOCK","RPM_ABOVE_MAX","PworkingRPM maior que Max_RPM.");
    if(minRpm!==null&&maxRpm!==null&&minRpm>maxRpm)
      add("BLOCK","RPM_RANGE_INVALID","MinRPM maior que Max_RPM.");
    if(workingRpm===null||workingFeed===null)
      add("REVIEW","WORKING_PARAMS_MISSING","Rotação ou avanço de trabalho não informado.");
    if(!Array.isArray(data["Measures"])||!measureCount)
      add("REVIEW","GEOMETRY_MISSING","Measures da ferramenta não informado.");
    if(seenIds.has(id)){
      duplicateIds.add(id);
      add("BLOCK","TOOL_ID_DUPLICATE","ToolId repetido no catálogo.");
    }
    seenIds.add(id);
    const tool:Format4ToolboxTool={id,description:desc,rawType,category,kind,diameterMm,
      usableLengthMm,totalLengthMm,lanceLengthMm,minRpm,maxRpm,workingRpm,
      entryFeed,workingFeed,exitFeed,dwellTimeSeconds,
      isDrill:data["IsDrill"]===true,measureCount,findings};
    tools.push(tool);
    for(const f of findings)globalFindings.push({...f,message:id+": "+f.message});
  }
  const candidate=tools.filter(t=>t.isDrill&&same(t.diameterMm,3)&&
    t.kind!=="UNCONFIRMED"&&!duplicateIds.has(t.id)&&
    !t.findings.some(f=>f.severity==="BLOCK"));
  const v104:Format4ToolboxV104Review={
    slot:FORMAT4_H100_V104_REPLACEMENT.slot,
    oldDiameterMm:FORMAT4_H100_V104_REPLACEMENT.previousDiameterMm,
    declaredReplacementMm:FORMAT4_H100_V104_REPLACEMENT.declaredNewDiameterMm,
    candidateToolIds:candidate.map(t=>t.id),
    blindCandidateIds:candidate.filter(t=>t.kind==="BLIND").map(t=>t.id),
    throughCandidateIds:candidate.filter(t=>t.kind==="THROUGH").map(t=>t.id),
    slotVerified:false,z0Validated:false,throughG81Validated:false,
    status:candidate.length?"3MM_TOOL_FOUND_UNVERIFIED":"NO_3MM_DRILL_IN_TOOLBOX",
  };
  return {toolCount:tools.length,tools,findings:globalFindings,v104};
}

export function format4ToolboxAuditCsv(audit:Format4ToolboxAudit):string{
  const quote=(v:string|number|null)=>'"'+String(v??"").replace(/"/g,'""')+'"';
  const head=["tool_id","tipo_cadastro","categoria","tipo_reconhecido","diametro_mm",
    "ul_mm","ll_mm","comprimento_total_mm","rpm_min","rpm_trabalho","rpm_max",
    "avanco_entrada","avanco_trabalho","avanco_saida","pausa_segundos",
    "eh_broca","alertas","status_v104"];
  const rows=audit.tools.map(t=>[
    t.id,t.rawType,t.category,t.kind,t.diameterMm,t.usableLengthMm,t.lanceLengthMm,
    t.totalLengthMm,t.minRpm,t.workingRpm,t.maxRpm,t.entryFeed,
    t.workingFeed,t.exitFeed,t.dwellTimeSeconds,t.isDrill?"SIM":"NAO",
    t.findings.map(f=>f.code).join(","),
    audit.v104.candidateToolIds.includes(t.id)
      ?"CANDIDATA_3MM_SEM_OUTFIT_HOMOLOGADO":"SEM_CONFIRMACAO_V104",
  ].map(quote).join(";"));
  return [head.map(quote).join(";"),...rows].join("\r\n");
}
