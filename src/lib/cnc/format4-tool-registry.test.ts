import {describe,expect,it} from "vitest";
import {FORMAT4_H100_PROFILE} from "./format4-machine-profile";
import {defaultFormat4ToolRegistry,normalizeFormat4ToolRegistry,countConfirmedFormat4Tools} from "./format4-tool-registry";

describe("cadastro documental das ferramentas H100",()=>{
  it("inicia vazio e sem ferramenta operacional ativa",()=>{
    const reg=defaultFormat4ToolRegistry();
    expect(reg.tools).toHaveLength(15);
    expect(reg.tools.find(x=>x.slot==="V101")?.diameterMm).toBeNull();
    expect(reg.tools.some(x=>x.confirmedInToolbox)).toBe(false);
    expect(FORMAT4_H100_PROFILE.machiningApproved).toBe(false);
  });
  it("preserva apenas slots conhecidos e confirma V com diâmetro/descrição",()=>{
    const reg=defaultFormat4ToolRegistry();
    reg.tools[0]={slot:"V101",diameterMm:5,description:"Broca Ø5",confirmedInToolbox:true};
    reg.tools.push({slot:"T1004",diameterMm:8,description:"Inventada",confirmedInToolbox:true});
    const normalized=normalizeFormat4ToolRegistry(reg);
    expect(countConfirmedFormat4Tools(normalized)).toBe(1);
    expect(normalized.tools.some(x=>x.slot==="T1004")).toBe(false);
  });
  it("não aceita ferramenta vertical conferida sem diâmetro válido",()=>{
    const reg=defaultFormat4ToolRegistry();
    reg.tools[0]={slot:"V101",diameterMm:-10,description:"Broca",confirmedInToolbox:true};
    const normalized=normalizeFormat4ToolRegistry(reg);
    expect(normalized.tools[0]?.diameterMm).toBeNull();
    expect(normalized.tools[0]?.confirmedInToolbox).toBe(false);
  });
  it("ignora perfis persistidos incompatíveis",()=>{
    const parsed=normalizeFormat4ToolRegistry({profileId:"other",tools:[]});
    expect(parsed.tools).toHaveLength(15);
    expect(countConfirmedFormat4Tools(parsed)).toBe(0);
  });
});
