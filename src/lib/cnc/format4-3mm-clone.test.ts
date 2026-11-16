import {describe,expect,it} from "vitest";
import JSZip from "jszip";
import {defaultProject} from "./demo";
import type {CNCOperation,Piece} from "./types";
import {FORMAT4_V104_LEGACY_BLIND_3MM} from "./format4-drill-reference";
import {
  format4ThreeMmClonedProfiles,format4ThreeMmCloneCsv,
  format4ThreeMmCloneJson,format4ThreeMmReviewReleaseCsv,
} from "./format4-3mm-clone";
import {auditFormat4ThroughStudy} from "./format4-through-study";
import {buildFormat4ThroughEditorDrafts} from "./format4-through-editor";
import {buildFormat4ProfitH100Complete,format4ProfitH100Zip} from "./format4-f4g";

const hole=(id:string,face:CNCOperation["face"]="TOP"):CNCOperation=>({
  id,pieceId:"p",type:"THROUGH_HOLE",face,
  x:25,y:30,diameter:3,depth:15.5,
  width:null,height:null,angle:null,tool:null,metadata:{},
});
const part=(operations:CNCOperation[],patch:Partial<Piece>={}):Piece=>({
  id:"p",code:"PECA_100",name:"PECA",material:"MDF",width:300,
  height:200,thickness:15.5,quantity:1,grainDirection:"none",
  rotationLocked:false,face:"TOP",
  edgeBanding:{top:false,bottom:false,left:false,right:false},
  origin:{file:"arquivo.rhex",line:1,jsonPath:null},
  operations,...patch,
});

describe("Cópia Ø4 -> Ø3 para revisão de furo cego/passante",()=>{
  it("replica todos os valores históricos conhecidos sem modificar a ferramenta Ø4",()=>{
    const original=JSON.stringify(FORMAT4_V104_LEGACY_BLIND_3MM);
    const profiles=format4ThreeMmClonedProfiles();
    expect(profiles).toHaveLength(2);
    expect(profiles.map(p=>p.profile)).toEqual(["CEGO","PASSANTE"]);
    for(const p of profiles){
      expect(p).toMatchObject({
        slot:"V104",sourceToolId:"TD_4",sourceOutfitId:"CTD_4",
        sourceDiameterMm:4,diameterMm:3,
        status:"COPIA_DOCUMENTAL_4MM_PARA_3MM_SEM_HOMOLOGACAO",
        machineApproved:false,
      });
      for(const key of [
        "usableLengthMm","lanceLengthMm","shaftLengthMm",
        "shaftDiameterMm","totalLengthFromConeMm","minRpm",
        "maxRpm","workingRpm","entryFeedMmMin","workingFeedMmMin",
        "exitFeedMmMin","dwellTimeSeconds",
      ] as const)expect(p[key]).toBe(FORMAT4_V104_LEGACY_BLIND_3MM[key]);
    }
    expect(profiles[0]?.toolId).not.toBe(profiles[1]?.toolId);
    expect(JSON.stringify(FORMAT4_V104_LEGACY_BLIND_3MM)).toBe(original);
  });
  it("gera JSON de rascunho, nunca um cadastro Tools ativo ou aprovação física",()=>{
    const draft=JSON.parse(format4ThreeMmCloneJson()) as Record<string,unknown>;
    expect(draft).not.toHaveProperty("tools");
    expect(draft).toHaveProperty("draftTools");
    expect(draft["releasedForProduction"]).toBe(0);
    expect(draft["z0Validated"]).toBe(false);
    expect(draft["physicalToolValidated"]).toBe(false);
    expect(draft["alternativesNotSimultaneous"]).toBe(true);
    expect(format4ThreeMmCloneCsv()).toContain('"PASSANTE";"V104"');
    expect(format4ThreeMmCloneCsv()).toContain('"CEGO";"V104"');
    expect(format4ThreeMmCloneCsv()).toContain('"25";"5";"40";"10";"70"');
  });
  it("libera para exportação de revisão qualquer passante Ø3 com arquivo F4G ou TXT",()=>{
    const pieces=[
      part([hole("superior"),hole("inferior","BOTTOM")]),
      part([hole("sem-dimensoes")],{id:"p2",code:"OUTRA",width:null}),
    ];
    const rows=auditFormat4ThroughStudy(pieces);
    const drafts=buildFormat4ThroughEditorDrafts(pieces);
    const csv=format4ThreeMmReviewReleaseCsv(rows,drafts);
    expect(drafts).toHaveLength(2);
    expect(csv.split("\r\n")).toHaveLength(4);
    expect(csv.match(/LIBERADO_PARA_EXPORTACAO_DE_REVISAO/g)).toHaveLength(3);
    expect(csv).toContain('"superior"');
    expect(csv).toContain('"inferior"');
    expect(csv).toContain('"sem-dimensoes"');
    expect(csv).toContain(".f4g");
    expect(csv).toContain(".txt");
    expect(csv).toContain('"NAO_LIBERADO_PARA_EXECUCAO_CNC"');
  });
  it("mantém comandos e XLSX operacionais separados; ZIP traz os três arquivos de revisão",async()=>{
    const original=part([hole("passante")]);
    const before=JSON.stringify(original);
    const result=buildFormat4ProfitH100Complete(defaultProject(),[original]);
    const zip=await JSZip.loadAsync(await (await format4ProfitH100Zip(result)).arrayBuffer());
    const folder="F4G_BROCA_3MM_COPIA_4MM_REVISAO/";
    expect(zip.file(folder+"PERFIS_CEGO_E_PASSANTE.csv")).not.toBeNull();
    expect(zip.file(folder+"PERFIS_DOCUMENTAIS.json")).not.toBeNull();
    expect(zip.file(folder+"PASSANTES_3MM_LIBERADOS_REVISAO.csv")).not.toBeNull();
    const release=await zip.file(folder+"PASSANTES_3MM_LIBERADOS_REVISAO.csv")!.async("string");
    expect(release).toContain('"LIBERADO_PARA_EXPORTACAO_DE_REVISAO"');
    expect(zip.file("F4G_PASSANTES_TODOS_EDICAO/PASSANTES_EDICAO_0001_PECA_100.f4g")).not.toBeNull();
    expect(zip.file(/^F4G\/.*\.f4g$/)).toHaveLength(0);
    expect(zip.file("F4G/Lista de pecas Felder.xlsx")).not.toBeNull();
    expect(JSON.stringify(original)).toBe(before);
  });
});
