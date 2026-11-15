/** Leitura DOCUMENTAL de resultados F4Nest (.F4NPres).
 * Referências a F4G são caminhos externos, não contêm comandos CNC.
 * FileConfigured.Rotation NÃO é homologação do campo Angle na planilha Felder.
 * Não modifica projeto, peças, nesting calculado ou CNC.
 */
export interface F4NestMaterialSummary {
  name:string;
  thicknessMm:number|null;
  panelLengthMm:number|null;
  panelWidthMm:number|null;
  sheets:number;
  placements:number;
  rests:number;
}
export interface F4NestAudit {
  materials:F4NestMaterialSummary[];
  projectCount:number;
  sheetCount:number;
  placementCount:number;
  restCount:number;
  toolDiametersMm:number[];
  outfits:string[];
  rotationPairs:{fileConfiguredRotation:string;pieceRotation:string;count:number}[];
  referencedPrograms:string[];
  warnings:string[];
  hasEmbeddedG81:boolean;
}

/** Acesso restrito a tags bem conhecidas do documento F4Nest, não a XML arbitrário. */
function blocks(source:string,tag:string):string[]{
  const escaped=tag.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
  const re=new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`,"gi");
  return [...source.matchAll(re)].map(m=>m[1]??"");
}
const first=(source:string,tag:string)=>blocks(source,tag)[0]??"";
const txt=(source:string,tag:string)=>first(source,tag).trim();
function val(source:string,tag:string):number|null{
  const s=txt(source,tag);
  if(!s||!/^[+-]?\\d+(?:[.,]\\d+)?$/.test(s))return null;
  const n=Number(s.replace(",","."));
  return Number.isFinite(n)?n:null;
}
function basename(path:string):string{
  return path.replace(/\\\\/g,"/").split("/").pop()??"";
}

export function auditF4NestResult(xml:string):F4NestAudit{
  if(xml.length>10_000_000)throw Error("F4Nest: arquivo maior que 10 MB, análise cancelada.");
  if(!/<ResultProjects(?:\\s|>)/i.test(xml)||!/<\\/ResultProjects>/i.test(xml))
    throw Error("F4Nest: documento não reconhecido (ResultProjects ausente).");
  const projects=blocks(xml,"ResultProject");
  if(!projects.length)throw Error("F4Nest: não foram encontrados ResultProject.");
  const materials:F4NestMaterialSummary[]=[];
  const programNames=new Set<string>();
  const outfits=new Set<string>(),tools=new Set<number>(),warnings:string[]=[];
  const rotations=new Map<string,number>();
  let sheetCount=0,placementCount=0,restCount=0;
  for(const project of projects){
    const params=first(project,"PrjParameters");
    const name=txt(project,"NameNoExt")||txt(params,"PanelCode")||txt(project,"Name")||"(sem nome)";
    const panelLengthMm=val(params,"PanelXDimension");
    const panelWidthMm=val(params,"PanelYDimension");
    const thicknessMm=val(params,"PanelZDimension");
    let sheets=0,placements=0,rests=0;
    for(const bin of blocks(first(project,"Bins"),"ResultProjectBin")){
      sheets++;
      const binL=val(bin,"L"),binH=val(bin,"H");
      if(binL===null||binH===null||binL<=0||binH<=0)
        warnings.push(`${name}: dimensões de chapa ausentes ou inválidas`);
      const binRests=blocks(first(bin,"Rests"),"Rest");
      rests+=binRests.length;
      for(const placement of blocks(first(bin,"Placements"),"ResultProjectPlacement")){
        placements++;
        const setup=first(placement,"FileConfigured");
        const sourcePath=txt(placement,"Filename");
        const short=txt(setup,"ShortName");
        const filename=basename(sourcePath);
        if(!filename&&!short)warnings.push(`${name}: posicionamento sem referência ao programa F4G`);
        if(short&&filename&&short.toLowerCase()!==filename.toLowerCase())
          warnings.push(`${name}: ShortName ${short} difere do caminho ${filename}`);
        const prog=short||filename;
        if(prog)programNames.add(prog);
        const rotation=txt(setup,"Rotation")||"?";
        const pieceRotation=txt(placement,"PieceRotation")||"?";
        const key=`${rotation}||${pieceRotation}`;
        rotations.set(key,(rotations.get(key)??0)+1);
        const toolDia=val(setup,"ToolDia");
        if(toolDia!==null&&toolDia>0)tools.add(toolDia);
        const outfit=txt(setup,"Outfit");
        if(outfit)outfits.add(outfit);
        const pL=val(placement,"L"),pH=val(placement,"H");
        if(pL===null||pH===null||pL<=0||pH<=0)warnings.push(`${name}: peça ${prog} sem dimensões válidas`);
        else if(binL!==null&&binH!==null&&Math.max(pL,pH)>Math.max(binL,binH)+0.001)
          warnings.push(`${name}: dimensão declarada de ${prog} maior que a chapa; verificar orientação`);
      }
    }
    sheetCount+=sheets;placementCount+=placements;restCount+=rests;
    materials.push({name,thicknessMm,panelLengthMm,panelWidthMm,sheets,placements,rests});
  }
  const rotationPairs=[...rotations].map(([pair,count])=>{
    const [fileConfiguredRotation,pieceRotation]=pair.split("||");
    return {fileConfiguredRotation:fileConfiguredRotation??"?",
      pieceRotation:pieceRotation??"?",count};
  }).sort((a,b)=>b.count-a.count);
  return {materials,projectCount:projects.length,sheetCount,placementCount,restCount,
    toolDiametersMm:[...tools].sort((a,b)=>a-b),outfits:[...outfits].sort(),
    rotationPairs,referencedPrograms:[...programNames].sort(),
    warnings,hasEmbeddedG81:/G81D\\d/i.test(xml)};
}
