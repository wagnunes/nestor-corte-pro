import { describe, it, expect } from "vitest";
import { defaultProject } from "./demo";
import { optimizeSeccionadora, type SawSettings } from "./seccionadora";
import { buildScmIcutPilotXml } from "./scm-icut";
import { extractIcutMaterialReference, selectSawPlanForIcutMaterial, proposeIcutStudyNominalThickness } from "./scm-icut-material";
import type { Piece } from "./types";

const R = "com.geeksystem.cutplanning.cutplan";
const M = R + ".material", P = M + ".program", C = P + ".cut";
const tag = (type: string, value: number, id: number) =>
  "<" + C + ' id="' + id + '" iswaste="false" quantity="1" type="' + type +
  '" value="' + value + '" />';
const program = (thick: number, width: number, length: number) =>
  "<" + P + ' id="1" width="' + width + '" lenght="' + length +
  '" thickness="' + thick + '" quantity="1">' +
  tag("RY", 5, 1) + tag("Y", 350, 2) + tag("RX", 9.2, 3) +
  tag("X", 600, 4) + tag("RU", 4.2, 5) + tag("U*", 0, 6) + "</" + P + ">";
const material = (code: string, desc: string, thick: number, width=1840, length=2740) =>
  "<" + M + ' code="' + code + '" color="branco" description="' + desc +
  '" type="' + desc + '" width="' + width + '" lenght="' + length +
  '" thickness="' + thick + '" stackmax="60">' +
  program(thick, width, length) + "</" + M + ">";
const referenceXml = '<?xml version="1.0" encoding="UTF-8" standalone="no"?>' +
  "<" + R + ' code="ADAIR" version="2.1.3b82" id="1">' +
  material("7002", "Branco TX 15mm", 15) +
  material("7001", "Branco TX 6mm", 6) +
  material("8001", "Chess Connect 15mm", 15, 1820, 2720) +
  "</" + R + ">";
const config: SawSettings = {
  width:1840, height:2740, margin:0, marginX:5, marginY:9.2,
  kerf:4.2, direction:"X", minOffcutSide:100,
};
const piece = (id: string, materialName: string, thickness: number): Piece => ({
  id, code:id, name:id, material:materialName, thickness,
  width:350, height:600, quantity:1, grainDirection:"none", rotationLocked:false,
  edgeBanding: {top:false,bottom:false,left:false,right:false},
  face:"TOP", operations:[], origin:{file:"exemplo.csv",line:1,jsonPath:null},
});
const optimize = (pieces:Piece[]) =>
  optimizeSeccionadora(pieces, {...defaultProject().settings,allowRotation:false},config);

describe("SCM iCut: referência e plano por material sem mistura", () => {
  it("lê cada seção e preserva espessura, código, programas e cabeçalho da origem", () => {
    const first=extractIcutMaterialReference(referenceXml,0);
    const second=extractIcutMaterialReference(referenceXml,1);
    const third=extractIcutMaterialReference(referenceXml,2);
    expect(first).toMatchObject({projectCode:"ADAIR",materialCode:"7002",thickness:15,
      materialType:"Branco TX 15mm",width:1840,length:2740,programCount:1,cutCount:6});
    expect(second).toMatchObject({materialCode:"7001",thickness:6});
    expect(third).toMatchObject({materialCode:"8001",thickness:15,width:1820,length:2720});
  });
  it("recusa índice inválido ou arquivo de referência sem estrutura de materiais consistente", () => {
    expect(()=>extractIcutMaterialReference(referenceXml,-1)).toThrow(/seção de material/i);
    expect(()=>extractIcutMaterialReference(referenceXml,3)).toThrow(/seção de material/i);
    expect(()=>extractIcutMaterialReference(referenceXml.replace("</"+M+">",""),1))
      .toThrow();
  });
  it("exporta exclusivamente chapas e peças do material selecionado, mantendo outras fora", () => {
    const plan=optimize([
      piece("BR15","BRANCO_TX_15MM",15),
      piece("BR6","Branco TX 6mm",6),
      piece("AREIA","Areia 15mm",15),
    ]);
    expect(plan.unplaced).toHaveLength(0);
    expect(plan.sheets).toHaveLength(3);
    const first=extractIcutMaterialReference(referenceXml,0);
    const selected=selectSawPlanForIcutMaterial(plan,first);
    expect(selected.sheets).toHaveLength(1);
    expect(selected.totalPieces).toBe(1);
    expect(selected.totalRequested).toBe(1);
    expect(selected.sheets[0]?.items.map(i=>i.code)).toEqual(["BR15"]);
    expect(plan.totalPieces).toBe(3); // não altera o plano original
    const xml=buildScmIcutPilotXml(selected,first,"ADAIR_M1_ESTUDO",
      {allowComplexReferenceForStudy:true});
    expect(xml).toContain('code="ADAIR_M1_ESTUDO"');
    expect(xml).toContain('thickness="15.00"');
    expect(xml).not.toContain('thickness="6.00"');
    expect(xml).not.toMatch(/type="(?:U|V|S|P)\*?"/);
    expect((xml.match(new RegExp("<" + P.replaceAll(".","\\.") + "\\s","g"))??[]).length).toBe(1);
  });
  it("impede exportação quando plano exibe 15,5 mm e referência exige 15 mm", () => {
    const plan=optimize([piece("BR15_5","BRANCO_TX_15MM",15.5)]);
    expect(()=>selectSawPlanForIcutMaterial(plan,extractIcutMaterialReference(referenceXml,0)))
      .toThrow(/Espessura divergente:.*15.*15,5/);
    expect(plan.sheets[0]?.thickness).toBe(15.5);
  });
  it("permite só estudo com confirmação nominal 15,5 → 15 mm, sem alterar peças ou dimensões", () => {
    const pieces=[piece("BR15_5","BRANCO_TX_15MM",15.5)];
    const plan=optimize(pieces);
    const ref=extractIcutMaterialReference(referenceXml,0);
    const original=JSON.stringify({pieces, plan});
    const proposed=proposeIcutStudyNominalThickness(plan,ref);
    expect(proposed).toEqual({actualThickness:15.5,nominalThickness:15});
    expect(()=>selectSawPlanForIcutMaterial(plan,ref)).toThrow(/Espessura divergente/);
    const selected=selectSawPlanForIcutMaterial(plan,ref,proposed!);
    expect(selected.sheets).toHaveLength(1);
    expect(selected.sheets[0]!.thickness).toBe(15.5);
    expect(selected.warnings.join(" ")).toMatch(/ESPESSURA CADASTRADA DIVERGENTE/);
    const xml=buildScmIcutPilotXml(selected,ref,"ESTUDO_15MM",{
      allowComplexReferenceForStudy:true,studyThicknessApproval:proposed!,
    });
    expect(xml).toContain('thickness="15.00"');
    expect(xml).toContain('ESPESSURA_NOMINAL_DIVERGENTE');
    expect(xml).not.toContain('thickness="15.50"');
    expect(JSON.stringify({pieces,plan})).toBe(original);
    // O aceite não pode ser omitido na serialização.
    expect(()=>buildScmIcutPilotXml(selected,ref,"ESTUDO_15MM",{
      allowComplexReferenceForStudy:true,
    })).toThrow(/Espessura física diferente/);
  });
  it("não aceita divergência não confirmada, fraude no valor ou mais de 0,5 mm", () => {
    const ref=extractIcutMaterialReference(referenceXml,0);
    const plan=optimize([piece("P","Branco TX 15mm",15.5)]);
    expect(()=>selectSawPlanForIcutMaterial(plan,ref,{
      actualThickness:15.4,nominalThickness:15,
    })).toThrow(/Espessura divergente/);
    expect(()=>selectSawPlanForIcutMaterial(plan,ref,{
      actualThickness:15.5,nominalThickness:18,
    })).toThrow(/Espessura divergente/);
    const beyond=optimize([piece("P","Branco TX 15mm",15.6)]);
    expect(proposeIcutStudyNominalThickness(beyond,ref)).toBeNull();
    expect(()=>selectSawPlanForIcutMaterial(beyond,ref,{
      actualThickness:15.6,nominalThickness:15,
    })).toThrow(/Espessura divergente/);
  });
  it("não exclui silenciosamente chapas de 15,5 quando há também 15 mm do mesmo material", () => {
    const ref=extractIcutMaterialReference(referenceXml,0);
    const plan=optimize([
      piece("A","BRANCO_TX_15MM",15),
      piece("B","BRANCO_TX_15MM",15.5),
      piece("C","Branco TX 6mm",6),
    ]);
    expect(plan.sheets).toHaveLength(3);
    expect(proposeIcutStudyNominalThickness(plan,ref)).toBeNull();
    expect(()=>selectSawPlanForIcutMaterial(plan,ref)).toThrow(/Espessura divergente/);
    expect(()=>selectSawPlanForIcutMaterial(plan,ref,{
      actualThickness:15.5,nominalThickness:15,
    })).toThrow(/Espessura divergente/);
  });

  it("impede usar referência do material errado, mesmo com dimensões iguais", () => {
    const plan=optimize([piece("BR15","Branco TX 15mm",15)]);
    expect(()=>selectSawPlanForIcutMaterial(plan,extractIcutMaterialReference(referenceXml,1)))
      .toThrow(/não corresponde exatamente/i);
  });
  it("continua recusando qualquer plano global incompleto antes de separar materiais", () => {
    const plan=optimize([piece("OK","Branco TX 15mm",15),{
      ...piece("GRANDE","Areia",15),width:4000, height:3000,
    }]);
    expect(plan.unplaced).toHaveLength(1);
    expect(()=>selectSawPlanForIcutMaterial(plan,extractIcutMaterialReference(referenceXml,0)))
      .toThrow(/incompleto/i);
  });
  it("não força a chapa 1820×2720 quando o projeto ainda usa 1840×2740", () => {
    const plan=optimize([piece("CHESS","Chess Connect 15mm",15)]);
    const chosen=selectSawPlanForIcutMaterial(plan,extractIcutMaterialReference(referenceXml,2));
    expect(()=>buildScmIcutPilotXml(chosen,extractIcutMaterialReference(referenceXml,2),
      "ADAIR_M3_ESTUDO",{allowComplexReferenceForStudy:true}))
      .toThrow(/Dimensões/i);
  });
});
