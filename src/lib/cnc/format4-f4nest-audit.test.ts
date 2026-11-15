import {describe,expect,it} from "vitest";
import {auditF4NestResult} from "./format4-f4nest-audit";

/** Estrutura e nomenclatura copiadas do exemplo F4NPres do usuário.
 * Não contém CNC: Filename é referência externa.
 */
const testXml = `<?xml version="1.0" encoding="utf-8"?>
<ResultProjects xmlns:F4Nest="UserProjects"><Projects>
<ResultProject><NameNoExt>BRANCO15</NameNoExt>
<PrjParameters><PanelCode>BRANCO15</PanelCode><PanelXDimension>2750</PanelXDimension><PanelYDimension>1850</PanelYDimension><PanelZDimension>15</PanelZDimension></PrjParameters>
<Bins><ResultProjectBin><L>2750</L><H>1850</H><Rests><Rest><BigRest>false</BigRest></Rest></Rests>
<Placements>
<ResultProjectPlacement><L>1870</L><H>50</H><PieceRotation>Step180</PieceRotation>
<Filename>\\\\servidor\\pasta\\126957.f4g</Filename>
<FileConfigured><ShortName>126957.f4g</ShortName><Rotation>1</Rotation><Outfit>Default</Outfit><ToolDia>6</ToolDia></FileConfigured>
</ResultProjectPlacement>
<ResultProjectPlacement><L>500</L><H>300</H><PieceRotation>Step90</PieceRotation>
<Filename>\\\\servidor\\pasta\\126967.f4g</Filename>
<FileConfigured><ShortName>126967.f4g</ShortName><Rotation>2</Rotation><Outfit>Default</Outfit><ToolDia>6</ToolDia></FileConfigured>
</ResultProjectPlacement>
</Placements></ResultProjectBin></Bins></ResultProject>
</Projects></ResultProjects>`;

describe("F4Nest F4NPres: auditoria documental somente leitura",()=>{
  it("consolida projetos, chapas, peças, sobras e pares de orientação sem inferir Angle",()=>{
    const a=auditF4NestResult(testXml);
    expect(a).toMatchObject({projectCount:1,sheetCount:1,placementCount:2,
      restCount:1,hasEmbeddedG81:false});
    expect(a.materials).toMatchObject([{name:"BRANCO15",thicknessMm:15,
      panelLengthMm:2750,panelWidthMm:1850,sheets:1,placements:2,rests:1}]);
    expect(a.rotationPairs).toEqual([
      {fileConfiguredRotation:"1",pieceRotation:"Step180",count:1},
      {fileConfiguredRotation:"2",pieceRotation:"Step90",count:1},
    ]);
    expect(a.referencedPrograms).toEqual(["126957.f4g","126967.f4g"]);
    expect(a.toolDiametersMm).toEqual([6]);
    expect(a.outfits).toEqual(["Default"]);
    expect(a.warnings).toEqual([]);
  });
  it("detecta falta de dados sem tratar ferramenta de nesting como broca Ø3",()=>{
    const s=testXml.replace("<ShortName>126957.f4g</ShortName>","<ShortName>outra.f4g</ShortName>");
    const a=auditF4NestResult(s);
    expect(a.warnings.some(w=>w.includes("ShortName outra.f4g"))).toBe(true);
    expect(a.toolDiametersMm).toEqual([6]);
    expect(a.hasEmbeddedG81).toBe(false);
  });
  it("rejeita texto não F4Nest sem modificar nada",()=>{
    expect(()=>auditF4NestResult("<xml>outro</xml>")).toThrow("ResultProjects");
    expect(()=>auditF4NestResult("<ResultProjects/>")).toThrow("ResultProjects");
  });
});
