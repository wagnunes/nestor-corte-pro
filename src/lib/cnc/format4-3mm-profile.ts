/**
 * Espelhamento DOCUMENTAL das brocas Ø4 do catálogo Felder do operador.
 * Nunca representa a ferramenta física Ø3 nem substitui Toolbox/Outfit.
 * Exportação intencionalmente NÃO usa a chave tools[] do F4Toolbox, pois
 * rascunhos não podem ser ingeridos como ferramentas homologadas.
 */
export interface Format4ThreeMmProposedTool {
  sourceToolId:"TD_4"|"BD_4";
  proposedToolId:"TD_3"|"BD_3";
  family:"ThroughDrill"|"BlindDrill";
  outfitReference:"V104"|null;
  status:"RASCUNHO_NAO_HOMOLOGADO";
  copiedWithoutPhysicalProof:string[];
  changedFromSource:string[];
  data:Record<string,unknown>;
}
export interface Format4ThreeMmProposal {
  format:"NESTOR_3MM_TOOL_PROFILE_DRAFT_V1";
  status:"NAO_IMPORTAR_NO_F4TOOLBOX_DA_MAQUINA";
  source:string;
  referenceOutfitSlot:"V104";
  oldOutfitTool:"CTD_4";
  v104ReplacementRegisteredInOutfit:false;
  g81ThroughCycleValidated:false;
  z0Validated:false;
  notes:string[];
  draftTools:Format4ThreeMmProposedTool[];
}
const rec=(value:unknown):value is Record<string,unknown> =>
  typeof value==="object"&&value!==null&&!Array.isArray(value);
const same=(value:unknown,reference:number)=>typeof value==="number"&&
  Number.isFinite(value)&&Math.abs(value-reference)<=0.001;
const copy=(value:unknown):unknown=>{
  if(Array.isArray(value))return value.map(copy);
  if(rec(value)){
    return Object.fromEntries(Object.entries(value)
      // Imagens F4Toolbox são enormes e não representam parâmetros da broca.
      .filter(([key])=>!["TreeImage","Image","ImageData"].includes(key))
      .map(([key,v])=>[key,copy(v)]));
  }
  return value;
};
const kinds=[
  {source:"TD_4" as const,target:"TD_3" as const,family:"ThroughDrill" as const,slot:"V104" as const},
  {source:"BD_4" as const,target:"BD_3" as const,family:"BlindDrill" as const,slot:null},
];
export function proposeFormat4ThreeMmFromFourMm(
  rawText:string,filename="tools_original.json",
):Format4ThreeMmProposal{
  if(rawText.length>10_000_000)throw Error("Arquivo acima de 10 MB");
  let raw:unknown;
  try{raw=JSON.parse(rawText.replace(/^\uFEFF/,""));}catch{
    throw Error("O arquivo de ferramentas Ø4 não é um JSON válido");
  }
  if(!rec(raw)||!Array.isArray(raw["tools"]))
    throw Error("Importe um catálogo com tools[] e ferramentas Ø4 reais");
  const draftTools:Format4ThreeMmProposedTool[]=[];
  for(const kind of kinds){
    const matched=raw["tools"].filter(item=>rec(item)&&item["type"]===kind.family&&
      rec(item["data"])&&item["data"]["ToolId"]===kind.source&&
      same(item["data"]["UsableDiameter"],4));
    if(matched.length>1)throw Error("Ferramenta Ø4 duplicada: "+kind.source);
    if(matched.length===0)continue;
    const original=matched[0] as {data:Record<string,unknown>};
    const data=copy(original.data) as Record<string,unknown>;
    const originalMeasures=data["Measures"];
    if(!Array.isArray(originalMeasures)||!originalMeasures.length)
      throw Error(kind.source+": Measures ausente; não gerar perfil incompleto");
    let measuredDiameterChanges=0;
    data["Measures"]=originalMeasures.map(value=>{
      if(!rec(value))return value;
      if(same(value["Diameter"],4)){
        measuredDiameterChanges++;
        return {...value,Diameter:3};
      }
      return value;
    });
    if(!measuredDiameterChanges)
      throw Error(kind.source+": falta segmento Ø4 no Measures original");
    data["ToolId"]=kind.target;
    data["UsableDiameter"]=3;
    data["Description"]="RASCUNHO Ø3 ("+kind.family+") derivado de "+kind.source+"; verificar broca física";
    // Marcadores redundantes: o JSON exportado é um dossiê, não biblioteca
    // F4Toolbox. Mesmo extraídos manualmente para tools[] são bloqueados no
    // parser do Nestor pelo campo NestorProfileStatus.
    data["NestorProfileStatus"]="PROPOSTO_NAO_VALIDADO";
    data["NestorSourceToolId"]=kind.source;
    const dynamicFields=["ShaftLength","ShaftDiameter","UsableLength",
      "LanceLength","TotalLengthFromCone","ExitLength","OldTotalLengthFromCone",
      "RotDirection","Spin","EntryFeed","WorkingFeed","ExitFeed",
      "MinRPM","PworkingRPM","Max_RPM","DwellTime","CollisionDiameter",
      "CollisionHeight","Blowing","OffsetAxeRot","MaxCuttingStep"];
    const copiedWithoutPhysicalProof=dynamicFields.filter(key=>Object.prototype.hasOwnProperty.call(data,key));
    if(kind.family==="ThroughDrill"&&(!same(data["LanceLength"],5)||
      !same(data["UsableLength"],25))){
      // Não exigir 5/25 para outros catálogos, apenas registrar sua proveniência.
    }
    draftTools.push({
      sourceToolId:kind.source,proposedToolId:kind.target,family:kind.family,
      outfitReference:kind.slot,status:"RASCUNHO_NAO_HOMOLOGADO",
      copiedWithoutPhysicalProof,
      changedFromSource:["ToolId","Description","UsableDiameter",
        "Measures[*].Diameter (somente segmentos de corte Ø4)"],
      data,
    });
  }
  if(!draftTools.length)throw Error("Não foram encontradas TD_4/BD_4 Ø4 compatíveis neste catálogo");
  return {
    format:"NESTOR_3MM_TOOL_PROFILE_DRAFT_V1",
    status:"NAO_IMPORTAR_NO_F4TOOLBOX_DA_MAQUINA",
    source:filename.slice(0,200),referenceOutfitSlot:"V104",
    oldOutfitTool:"CTD_4",v104ReplacementRegisteredInOutfit:false,
    g81ThroughCycleValidated:false,z0Validated:false,
    notes:[
      "TD_3 é proposta passante baseada em TD_4; BD_3 é proposta cega baseada em BD_4.",
      "V104 pertence ao antigo CTD_4/TD_4: não há associação atual demonstrada da Ø3.",
      "RPM/avanços foram COPIADOS dos cadastros Ø4, não calculados nem certificados para Ø3.",
      "UL, LL, haste, ponta, comprimento e sentido de giro são características da ferramenta física: confirmar antes de programação.",
      "Não reaproveitar automaticamente G81 passante, Z0, profundidade de atravessamento ou ferramental Ø4.",
      "Este arquivo é um dossiê de parâmetros de referência para editar, não é um toolbox.json ativo.",
    ],
    draftTools,
  };
}
export function format4ThreeMmProposalCsv(proposal:Format4ThreeMmProposal):string{
  const quoted=(v:unknown)=>'"'+String(v??"").replace(/"/g,'""')+'"';
  const columns=["ToolId","tipo","base","posicao_referencia","UsableDiameter",
    "UsableLength","LanceLength","ShaftLength","ShaftDiameter",
    "TotalLengthFromCone","ExitLength","RotDirection","PworkingRPM",
    "MinRPM","Max_RPM","EntryFeed","WorkingFeed","ExitFeed","DwellTime",
    "status","campos_sem_comprovacao"];
  return [columns.map(quoted).join(";"),
    ...proposal.draftTools.map(x=>{
      const d=x.data;
      const fields=[x.proposedToolId,x.family,x.sourceToolId,x.outfitReference,
        ...columns.slice(4,19).map(k=>d[k]),x.status,
        x.copiedWithoutPhysicalProof.join(",")];
      return fields.map(quoted).join(";");
    })].join("\r\n");
}
