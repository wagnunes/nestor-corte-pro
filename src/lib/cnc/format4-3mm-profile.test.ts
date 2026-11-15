import {describe,expect,it} from "vitest";
import {parseFormat4ToolboxJson} from "./format4-toolbox";
import {proposeFormat4ThreeMmFromFourMm,format4ThreeMmProposalCsv} from "./format4-3mm-profile";

const source={
  source:"Tools.rar",
  tools:[
    {type:"ThroughDrill",data:{
      TType:0,LanceLength:5,ExitFeed:2000,OldTotalLengthFromCone:70,
      RotDirection:1,Spin:0,DwellTime:0,ShaftLength:40,ShaftDiameter:10,
      MainType:0,UsableLength:25,UsableDiameter:4,Blowing:false,IsDrill:true,
      ToolId:"TD_4",MinRPM:3000,EntryFeed:2000,WorkingFeed:2000,
      ExitLength:70,TotalLengthFromCone:70,IsKnife:false,Max_RPM:6000,
      Measures:[{Rotation:0,Length:40,Diameter:10},{Rotation:0,Length:25,Diameter:4},
        {Rotation:0,Length:5,Diameter:4}],
      PworkingRPM:6000,Description:"(Broca passante 4mm)",
      CollisionDiameter:0,CollisionHeight:0,Acceleration:0,Deceleration:0,
      OffsetAxeRot:0,MaxCuttingStep:0,TreeImage:"AAAAAAA" as string,
    }},
    {type:"BlindDrill",data:{
      ExitFeed:2000,RotDirection:2,Spin:0,DwellTime:0,
      ShaftLength:20,ShaftDiameter:10,MainType:0,UsableLength:50,
      UsableDiameter:4,IsDrill:true,ToolId:"BD_4",MinRPM:3000,
      EntryFeed:2000,WorkingFeed:2000,IsKnife:false,Max_RPM:6000,
      Measures:[{Rotation:0,Length:20,Diameter:10},{Rotation:0,Length:50,Diameter:4}],
      PworkingRPM:6000,Description:"300-06-004_R/L_Blind drill diameter_4 ",
      CollisionDiameter:0,Acceleration:0,Deceleration:0,MaxCuttingStep:0,
    }},
  ],
};
describe("F4Toolbox — derivar perfis Ø3 de TD_4/BD_4 sem liberar CNC",()=>{
  it("preserva TODOS os parâmetros disponíveis e altera somente ID, Ø e perfil de corte",()=>{
    const raw=JSON.stringify(source);
    const result=proposeFormat4ThreeMmFromFourMm(raw,"Tools.rar");
    expect(JSON.stringify(source)).toBe(raw);
    expect(result.draftTools).toHaveLength(2);
    const through=result.draftTools[0]!;
    expect(through).toMatchObject({
      sourceToolId:"TD_4",proposedToolId:"TD_3",family:"ThroughDrill",
      outfitReference:"V104",status:"RASCUNHO_NAO_HOMOLOGADO",
      data:{UsableDiameter:3,UsableLength:25,LanceLength:5,
        ShaftLength:40,ShaftDiameter:10,PworkingRPM:6000,WorkingFeed:2000,
        EntryFeed:2000,ExitFeed:2000,RotDirection:1,ToolId:"TD_3"},
    });
    expect(through.data["Measures"]).toEqual([
      {Rotation:0,Length:40,Diameter:10},
      {Rotation:0,Length:25,Diameter:3},
      {Rotation:0,Length:5,Diameter:3},
    ]);
    expect(through.data["TreeImage"]).toBeUndefined();
    const blind=result.draftTools[1]!;
    expect(blind).toMatchObject({sourceToolId:"BD_4",proposedToolId:"BD_3",
      outfitReference:null,data:{ToolId:"BD_3",UsableDiameter:3,
        UsableLength:50,ShaftLength:20,RotDirection:2}});
    expect(blind.data["Measures"]).toEqual([
      {Rotation:0,Length:20,Diameter:10},{Rotation:0,Length:50,Diameter:3},
    ]);
    expect(blind.data["LanceLength"]).toBeUndefined();
    expect(result).toMatchObject({v104ReplacementRegisteredInOutfit:false,
      z0Validated:false,g81ThroughCycleValidated:false});
  });
  it("não aceita rascunhos como ferramentas ativas no importador mesmo após reformatar como tools[]",()=>{
    const proposal=proposeFormat4ThreeMmFromFourMm(JSON.stringify(source));
    expect(()=>parseFormat4ToolboxJson(JSON.stringify(proposal))).toThrow("lista tools");
    const manipulated={
      tools:proposal.draftTools.map(t=>({type:t.family,data:t.data})),
    };
    const audit=parseFormat4ToolboxJson(JSON.stringify(manipulated));
    expect(audit.v104.candidateToolIds).toEqual([]);
    expect(audit.findings.filter(f=>f.code==="CLONED_PROFILE_NOT_VALIDATED")).toHaveLength(2);
  });
  it("gera CSV completo com origem e distingue cegos de passantes",()=>{
    const profile=proposeFormat4ThreeMmFromFourMm(JSON.stringify(source));
    const csv=format4ThreeMmProposalCsv(profile);
    expect(csv).toContain('"TD_3";"ThroughDrill";"TD_4";"V104"');
    expect(csv).toContain('"BD_3";"BlindDrill";"BD_4";""');
    expect(csv).toContain('"25";"5";"40";"10"');
    expect(csv).toContain('"50";"";"20";"10"');
    expect(csv).toContain('"RASCUNHO_NAO_HOMOLOGADO"');
  });
  it("gera proposta isolada apenas com original verificado, sem inventar BD_3",()=>{
    const proposal=proposeFormat4ThreeMmFromFourMm(
      JSON.stringify({tools:[source.tools[0]]}));
    expect(proposal.draftTools.map(x=>x.proposedToolId)).toEqual(["TD_3"]);
  });
  it("rejeita ferramenta com diâmetro diferente, perfil incompleto ou IDs duplicados",()=>{
    expect(()=>proposeFormat4ThreeMmFromFourMm("{")).toThrow("JSON válido");
    expect(()=>proposeFormat4ThreeMmFromFourMm('{"tools":[]}')).toThrow("TD_4/BD_4");
    expect(()=>proposeFormat4ThreeMmFromFourMm(JSON.stringify({
      tools:[source.tools[0],source.tools[0]],
    }))).toThrow("duplicada");
    expect(()=>proposeFormat4ThreeMmFromFourMm(JSON.stringify({
      tools:[{...source.tools[0],data:{...source.tools[0]!.data,Measures:[]}}],
    }))).toThrow("Measures");
  });
});
