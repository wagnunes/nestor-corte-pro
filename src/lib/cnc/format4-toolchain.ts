/**
 * Confronto documental de catálogo F4Toolbox, snapshot Outfit e F4G.
 * Abrange brocas, fresas, serras e demais ferramentas.
 * "Referência encontrada" NUNCA significa ferramenta montada ou CNC homologada.
 */
import {parseF4gG81Line} from "./format4-g81";
import type {Format4ToolboxAudit,Format4ToolboxTool} from "./format4-toolbox";

export interface Format4OutfitSlot {
  slot:string;
  outfitEquipped:string;
  toolId:string;
  toolPresentInLibrary:boolean;
  type:string;
  diameterMm:number|null;
  toolPenetrationMm:number|null;
  rpmDefaultOutfit:number|null;
}
export interface Format4OutfitSnapshot {
  source:string;
  outfitName:string;
  drillSlots:Format4OutfitSlot[];
  /** Valores do arquivo, não declarações verificadas em tempo real. */
  liveMachinePhysicalMountingConfirmed:false;
  v104Replacement3mmRegisteredInSnapshot:boolean;
  partial15mmCommandHomologationConfirmed:false;
  notes:string[];
}
export interface Format4ToolchainSnapshot {
  toolbox?:Format4ToolboxAudit;
  toolboxFilename?:string;
  outfit?:Format4OutfitSnapshot;
  outfitFilename?:string;
}
export interface Format4ToolchainFinding {
  severity:"BLOCK"|"REVIEW";
  code:string;
  program:string;
  line:number|null;
  toolId:string;
  slot:string;
  command:string;
  diameterMm:number|null;
  rpmProgram:number|null;
  rpmToolbox:number|null;
  feedProgram:number|null;
  feedToolbox:number|null;
  message:string;
}
export interface Format4ToolchainPreflight {
  sourceToolbox:string;
  sourceOutfit:string;
  registeredTools:number;
  matchedSlots:number;
  catalogedButUnassigned:number;
  v104:"OUTDATED_4MM"|"DECLARED_3MM_UNVERIFIED"|"NO_OUTFIT";
  v105:"REFERENCE_BD15"|"NOT_CONFIRMED";
  findings:Format4ToolchainFinding[];
  quarantinedPrograms:string[];
  /** Homologação física só pode ser registrada fora desta análise documental. */
  releasedForProduction:0;
}
type Program={filename:string;text:string};
const finite=(x:unknown):x is number=>typeof x==="number"&&Number.isFinite(x);
const pos=(x:unknown):number|null=>finite(x)&&x>0?x:null;
const obj=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const same=(a:number|null,b:number|null)=>a!==null&&b!==null&&Math.abs(a-b)<=0.001;
const text=(x:unknown)=>typeof x==="string"?x:"";

export function parseFormat4OutfitAuditJson(raw:string):Format4OutfitSnapshot{
  if(raw.length>5_000_000)throw Error("Outfit: JSON maior que 5 MB");
  let data:unknown;
  try{data=JSON.parse(raw.replace(/^\uFEFF/,""));}catch{
    throw Error("Outfit: JSON inválido");
  }
  if(!obj(data)||!Array.isArray(data["drillSlots"]))
    throw Error("Outfit: necessário JSON de auditoria com drillSlots");
  if(data["drillSlots"].length>500)throw Error("Outfit: posições demais");
  const seen=new Set<string>();
  const drillSlots=data["drillSlots"].map((row:unknown,index:number)=>{
    if(!obj(row))throw Error("Outfit: posição "+(index+1)+" inválida");
    const slot=text(row["slot"]).trim().toUpperCase();
    const toolId=text(row["toolId"]).trim();
    const outfitEquipped=text(row["outfitEquipped"]).trim();
    if(!/^V\d{2,4}$/.test(slot)||!toolId||!outfitEquipped)
      throw Error("Outfit: posição, associação ou ferramenta inválida no item "+(index+1));
    if(seen.has(slot))throw Error("Outfit: posição repetida "+slot);
    seen.add(slot);
    return {slot,toolId,outfitEquipped,toolPresentInLibrary:row["toolPresentInLibrary"]===true,
      type:text(row["type"]),diameterMm:pos(row["diameterMm"]),
      toolPenetrationMm:finite(row["toolPenetrationMm"])?row["toolPenetrationMm"]:null,
      rpmDefaultOutfit:finite(row["rpmDefaultOutfit"])?row["rpmDefaultOutfit"]:null,
    } as Format4OutfitSlot;
  });
  // A declaração feita pelo operador não altera o snapshot: V104 deve
  // refletir apenas o que está escrito no arquivo de Outfit recebido.
  const v104=drillSlots.find(s=>s.slot==="V104");
  const v104Replacement3mmRegisteredInSnapshot=!!(v104&&
    same(v104.diameterMm,3)&&v104.toolId!=="TD_4"&&v104.outfitEquipped!=="CTD_4");
  return {
    source:text(data["source"])||"Arquivo importado",
    outfitName:text(data["outfitName"])||"não informado",
    drillSlots,
    liveMachinePhysicalMountingConfirmed:false,
    v104Replacement3mmRegisteredInSnapshot,
    partial15mmCommandHomologationConfirmed:false,
    notes:Array.isArray(data["notes"])?data["notes"].filter((v:unknown):v is string=>typeof v==="string").slice(0,30):[],
  };
}
const holeTool=(t:Format4ToolboxTool,diameter:number)=>
  t.isDrill&&t.kind==="BLIND"&&same(t.diameterMm,diameter)&&
  !t.findings.some(f=>f.severity==="BLOCK");
const unique=<T,>(a:T[])=>[...new Set(a)];
/** A biblioteca e o Outfit são opcionais: ausência deles vira pendência explícita. */
export function auditFormat4Toolchain(programs:readonly Program[],
  snapshot:Format4ToolchainSnapshot|undefined):Format4ToolchainPreflight{
  const lib=snapshot?.toolbox?.tools??[];
  const slots=snapshot?.outfit?.drillSlots??[];
  const findings:Format4ToolchainFinding[]=[];
  const quarantined=new Set<string>();
  const findTool=(id:string)=>lib.find(t=>t.id===id);
  const v104=slots.find(s=>s.slot==="V104");
  const v105=slots.find(s=>s.slot==="V105");
  const matchedSlots=slots.filter(s=>{
    const tool=findTool(s.toolId);
    return tool!==undefined&&same(tool.diameterMm,s.diameterMm);
  }).length;
  const assigned=new Set(slots.map(s=>s.toolId));
  const base:Format4ToolchainPreflight={
    sourceToolbox:snapshot?.toolboxFilename??"",
    sourceOutfit:snapshot?.outfitFilename??"",
    registeredTools:lib.length,matchedSlots,
    catalogedButUnassigned:lib.filter(t=>!assigned.has(t.id)).length,
    v104:v104&&same(v104.diameterMm,4)&&v104.toolId==="TD_4"
      ?"OUTDATED_4MM":snapshot?.outfit?.v104Replacement3mmRegisteredInSnapshot
        ?"DECLARED_3MM_UNVERIFIED":"NO_OUTFIT",
    v105:v105?.toolId==="BD_15"&&same(v105.diameterMm,15)
      ?"REFERENCE_BD15":"NOT_CONFIRMED",
    findings,quarantinedPrograms:[],releasedForProduction:0,
  };
  const add=(finding:Format4ToolchainFinding)=>{
    findings.push(finding);
    if(finding.severity==="BLOCK"&&finding.program!=="CATALOGO")quarantined.add(finding.program);
  };
  // Confere associação e parâmetros de TODAS as ferramentas do catálogo.
  for(const t of lib){
    const toolSlots=slots.filter(s=>s.toolId===t.id);
    const issue=(severity:Format4ToolchainFinding["severity"],code:string,message:string)=>
      add({severity,code,program:"CATALOGO",line:null,toolId:t.id,
        slot:toolSlots.map(s=>s.slot).join(","),command:"CADASTRO",
        diameterMm:t.diameterMm,rpmProgram:null,rpmToolbox:t.workingRpm,
        feedProgram:null,feedToolbox:t.workingFeed,message});
    for(const f of t.findings)issue(f.severity,f.code,f.message);
    if(toolSlots.length===0)issue("REVIEW","NAO_ASSOCIADA_NO_OUTFIT",
      "Ferramenta cadastrada, sem posição documentada no snapshot fornecido");
    for(const s of toolSlots){
      if(!same(t.diameterMm,s.diameterMm)||!s.toolPresentInLibrary)
        issue("BLOCK","OUTFIT_DIVERGE_DA_BIBLIOTECA",
          "Diâmetro, ToolId ou vínculo referenciado pelo Outfit não coincide com o catálogo");
      if(t.rawType!==s.type&&s.type)
        issue("REVIEW","TIPO_OUTFIT_DIVERGENTE",
          "Tipo no Outfit difere do cadastro Tools");
    }
  }
  // V104 antigo não confirma a substituição Ø3; nunca reutilizar TD_4.
  if(v104&&v104.toolId==="TD_4")
    add({severity:"REVIEW",code:"V104_AINDA_4MM",program:"CATALOGO",line:null,
      toolId:v104.toolId,slot:"V104",command:"OUTFIT",
      diameterMm:4,rpmProgram:null,rpmToolbox:null,feedProgram:null,feedToolbox:null,
      message:"Snapshot V104 ainda CTD_4/TD_4 Ø4; troca para Ø3 informada pelo operador não foi confirmada no arquivo"});
  for(const prog of programs){
    const lines=prog.text.split(/\r?\n/);
    const headerIndex=lines.findIndex(line=>/^\s*outfit\s*=\s*"/i.test(line));
    const headerName=headerIndex>=0?lines[headerIndex]!.match(/"([^"]+)"/)?.[1]??"":"";
    if(snapshot?.outfit&&headerName&&
       headerName.trim().toUpperCase()!==snapshot.outfit.outfitName.trim().toUpperCase()){
      add({severity:"REVIEW",code:"OUTFIT_NOME_NAO_CONFERIDO",
        program:prog.filename,line:headerIndex+1,toolId:"",slot:"",
        command:"HEADER",diameterMm:null,rpmProgram:null,rpmToolbox:null,
        feedProgram:null,feedToolbox:null,
        message:"Cabeçalho F4G outfit="+headerName+
          " difere do nome interno do snapshot ("+snapshot.outfit.outfitName+
          "). Não trocar automaticamente: conferir associação no F4Integrate."});
    }
    for(let index=0;index<lines.length;index++){
      const line=lines[index]!.trim();
      if(!line||line.startsWith("//"))continue;
      const drill=line.match(/G81(?=[DXYZ])/i)?parseF4gG81Line(line):null;
      const cutter=line.match(/(?:M\d+)?G(?:241|231)T(\d+)/i);
      if(!drill&&!cutter)continue;
      const dia=drill?.diameterMm??null;
      const matching=drill?lib.filter(t=>holeTool(t,drill.diameterMm)):
        lib.filter(t=>t.id===cutter![1]&&!t.isDrill);
      const rpmToken=line.match(/(?:^|[^A-Z])S(\d+(?:\.\d+)?)(?![.\d])/i);
      const feedToken=line.match(/(?:^|[^A-Z])F(\d+(?:\.\d+)?)(?![.\d])/i);
      // G241/G231 com S0 pode significar parâmetro/código, não RPM.
      const rpm=drill&&rpmToken?Number(rpmToken[1]):null;
      const feed=drill&&feedToken?Number(feedToken[1]):null;
      const call=(severity:"BLOCK"|"REVIEW",code:string,message:string,
        tool:Format4ToolboxTool|null=null,slot="")=>
        add({severity,code,program:prog.filename,line:index+1,
          toolId:tool?.id??"",slot,command:drill?"G81":cutter?"G241/G231":"?",
          diameterMm:dia,rpmProgram:rpm,rpmToolbox:tool?.workingRpm??null,
          feedProgram:feed,feedToolbox:tool?.workingFeed??null,message});
      if(drill&&!drill.simpleBlindZ){
        call("BLOCK","G81_NAO_HOMOLOGADO",
          "G81 não é furação cega simples; sem prova de ciclo passante/relativo");
        continue;
      }
      if(!snapshot?.toolbox){
        call("REVIEW","BIBLIOTECA_NAO_IMPORTADA",
          "Importar catálogo F4Toolbox para validar parâmetros de ferramenta");
        continue;
      }
      if(!matching.length){
        if(drill)call("BLOCK","BROCA_NAO_CADASTRADA",
          "Furo G81 sem broca cega do diâmetro correto no Toolbox importado");
        else call("REVIEW","FRESA_T_NAO_COMPROVADA",
          "T do G241/G231 ausente do catálogo somente de brocas; verificar fresa com programa original e Outfit de fresamento");
        continue;
      }
      const outfitted=matching.flatMap(t=>
        slots.filter(s=>s.toolId===t.id&&same(s.diameterMm,t.diameterMm)&&
          s.toolPresentInLibrary&&(!drill||s.type==="BlindDrill"))
          .map(s=>({tool:t,slot:s.slot})));
      // O catálogo isolado não permite atribuir por conta própria a ferramenta.
      if(!snapshot?.outfit||outfitted.length===0){
        call(drill?"BLOCK":"REVIEW","SEM_ASSOCIACAO_NO_OUTFIT",
          "Cadastro encontrado, mas vínculo de posição no Outfit não foi comprovado");
        continue;
      }
      const toolIds=unique(outfitted.map(t=>t.tool.id));
      if(toolIds.length>1){
        call(drill?"BLOCK":"REVIEW","FERRAMENTA_AMBIGUA",
          "Múltiplas ferramentas de mesmo diâmetro; seleção CNC não explicitada");
        continue;
      }
      const t=outfitted[0]!.tool;
      const posicoes=unique(outfitted.map(x=>x.slot)).join(",");
      if(drill){
        const depth=drill.algebraicZ===null?null:-drill.algebraicZ;
        if(depth!==null&&t.usableLengthMm!==null&&depth>t.usableLengthMm+0.001)
          call("BLOCK","PROFUNDIDADE_SUPERA_UL",
            "Profundidade declarada excede comprimento útil cadastrado",t,posicoes);
        if(rpm===null||!finite(rpm)||rpm<=0)call("BLOCK","RPM_NAO_DECLARADO",
          "G81 sem S válido não permite conferência de rotação",t,posicoes);
        else if((t.minRpm!==null&&rpm<t.minRpm)||
                (t.maxRpm!==null&&rpm>t.maxRpm))
          call("BLOCK","RPM_FORA_DA_FAIXA",
            "S do G81 está fora da faixa mínima/máxima do cadastro",t,posicoes);
        else if(t.workingRpm!==null&&Math.abs(rpm-t.workingRpm)>0.001)
          call("BLOCK","RPM_DIVERGE_DO_TOOLBOX",
            "S do G81 diverge de PworkingRPM: rejeitar programa até regenerar com Toolbox e conferir na H100",t,posicoes);
        if(feed===null||!finite(feed)||feed<=0)
          call("BLOCK","AVANCO_NAO_DECLARADO",
            "G81 sem F válido não permite conferência de avanço",t,posicoes);
        else if(t.workingFeed!==null&&Math.abs(feed-t.workingFeed)>0.001)
          call("BLOCK","AVANCO_DIVERGE_DO_TOOLBOX",
            "F do G81 difere do WorkingFeed cadastrado",t,posicoes);
        if(t.usableLengthMm===null)
          call("REVIEW","UL_NAO_INFORMADO","Comprimento útil ausente",t,posicoes);
        call("REVIEW","Z0_E_MONTAGEM_NAO_HOMOLOGADOS",
          "Vínculo documental não comprova ferramenta instalada, Z0, fixação ou simulação física",t,posicoes);
      }else{
        call("REVIEW","FRESA_T_SEM_PARAMETROS_DE_CORTE_COMPROVADOS",
          "T no comando de contorno/canal identificado no catálogo, sem liberar percurso, Z0 ou montagem",t,posicoes);
      }
    }
  }
  base.quarantinedPrograms=[...quarantined];
  return base;
}
export function format4ToolchainCsv(audit:Format4ToolchainPreflight):string{
  const q=(v:unknown)=>'"'+String(v??"").replace(/"/g,'""')+'"';
  const head=["programa","linha","comando","ferramenta","posicao","diametro_mm",
    "rpm_g81","rpm_toolbox","avanco_g81","avanco_toolbox","severidade","codigo","pendencia"];
  return [head.map(q).join(";"),...audit.findings.map(f=>[
    f.program,f.line,f.command,f.toolId,f.slot,f.diameterMm,
    f.rpmProgram,f.rpmToolbox,f.feedProgram,f.feedToolbox,
    f.severity,f.code,f.message].map(q).join(";"))].join("\r\n");
}
