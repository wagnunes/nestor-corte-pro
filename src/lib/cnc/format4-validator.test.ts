import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { defaultProject } from "./demo";
import type { Piece } from "./types";
import { buildFormat4ProfitH100, format4ProfitH100Zip } from "./format4-f4g";
import { validateFormat4Export } from "./format4-validator";
import { FORMAT4_H100_PROFILE } from "./format4-machine-profile";

const part = (overrides: Partial<Piece> = {}): Piece => ({
  id:"p-6078",code:"6078",name:"H_PTA_INF_NORMAL_ESQ",
  material:"NEBLINA_18MM",width:795,height:360.5,thickness:18,
  quantity:1,grainDirection:"none",rotationLocked:false,
  face:"TOP",operations:[],origin:{file:"teste.csv",line:1,jsonPath:null},
  edgeBanding:{top:false,bottom:false,left:false,right:false},
  module:{number:"5269",description:null},
  felderLabelProject:"1_GOURMET",
  ...overrides,
});
describe("pré-validação F4Integrate — programa e lista XLSX",()=>{
  const example=()=>buildFormat4ProfitH100(defaultProject(),[part()]);
  it("aceita vínculo coerente com medida fracionária sem homologar usinagem",()=>{
    const result=validateFormat4Export(example());
    expect(result.programs).toBe(1);
    expect(result.hasBlockingErrors).toBe(false);
    expect(result.machiningApproved).toBe(false);
    expect(result.issues.some(i=>i.code==="TOOL_MAPPING_UNCONFIRMED")).toBe(true);
    expect(FORMAT4_H100_PROFILE.drillingSlots).toHaveLength(12);
    expect(FORMAT4_H100_PROFILE.machiningApproved).toBe(false);
  });
  it("bloqueia ProgramName da XLSX diferente do nome F4G",()=>{
    const input=example();input.programs[0]!.sheetRow[1]="OUTRO.f4g";
    expect(validateFormat4Export(input).issues.some(i=>i.code==="PROGRAM_NAME"&&i.severity==="ERROR")).toBe(true);
  });
  it("bloqueia erro de projeto, módulo ou identificação F4G versus XLSX",()=>{
    const input=example();input.programs[0]!.sheetRow[8]='projeto="2_COZINHA"';
    expect(validateFormat4Export(input).issues.some(i=>i.code==="LABEL_MISMATCH")).toBe(true);
  });
  it("bloqueia perda de precisão da dimensão da etiqueta da peça 6078",()=>{
    const input=example();input.programs[0]!.sheetRow[12]='dimensao="795x360x18"';
    expect(validateFormat4Export(input).issues.some(i=>i.code==="LABEL_MISMATCH")).toBe(true);
    input.programs[0]!.text=input.programs[0]!.text.replace(
      'dimensao}=("795x360.5x18")','dimensao}=("795x360x18")');
    expect(validateFormat4Export(input).issues.some(i=>i.code==="DIMENSION_LABEL")).toBe(true);
  });
  it("bloqueia divergência entre dimensões físicas e numéricas da XLSX",()=>{
    const input=example();input.programs[0]!.sheetRow[7]=359;
    expect(validateFormat4Export(input).issues.some(i=>i.code==="XLSX_DIMENSIONS")).toBe(true);
  });
  it("bloqueia identificadores repetidos",()=>{
    const input=example();input.programs.push({...input.programs[0]!,sheetRow:[...input.programs[0]!.sheetRow]});
    expect(validateFormat4Export(input).issues.some(i=>i.code==="DUPLICATE_FILENAME")).toBe(true);
  });
  it("anexa relatório e perfil informativo sem permitir ZIP estruturalmente inconsistente",async()=>{
    const input=example();
    const zip=await JSZip.loadAsync(await (await format4ProfitH100Zip(input)).arrayBuffer());
    expect(zip.file("F4G/6078.f4g")).not.toBeNull();
    expect(zip.file("F4G/Lista de pecas Felder.xlsx")).not.toBeNull();
    expect(zip.file("VALIDACAO_F4INTEGRATE.csv")).not.toBeNull();
    const profile=JSON.parse(await zip.file("PERFIL_H100_REFERENCIA.json")!.async("string"));
    expect(profile.machiningApproved).toBe(false);
    expect(profile.drillingHead).toBe("DH16_H100");
    const warning=await zip.file("VALIDACAO_F4INTEGRATE.csv")!.async("string");
    expect(warning).toContain("TOOL_MAPPING_UNCONFIRMED");
    input.programs[0]!.sheetRow[1]="TROCA.f4g";
    await expect(format4ProfitH100Zip(input)).rejects.toThrow("Inconsistência");
  });
});
