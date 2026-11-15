import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { auditFormat4Blocked } from "./format4-blocked-audit";
import { format4ProfitH100Zip } from "./format4-f4g";

const blocked = [
  {code:"9445",reason:"Operação op1 [NO_LIBRARY_DRILL]: A biblioteca enviada não contém broca passante Ø3 mm. Verificar F4Toolbox atual"},
  {code:"11043",reason:"Operação op2 [NO_LIBRARY_DRILL]: A biblioteca enviada não contém broca passante Ø100 mm. Verificar F4Toolbox atual"},
  {code:"9460",reason:"Operação BLIND_HOLE (op3): BLIND_HOLE: face unknown não homologada; somente TOP"},
  {code:"9455",reason:"Operação CHANNEL (op4): CHANNEL: comando G231 original ausente/alterado ou variante não validada"},
  {code:"9347",reason:"Parâmetro de contorno W não mapeado para peça estreita nesta espessura"},
];
describe("auditoria de bloqueios piloto F4Integrate",()=>{
  it("separa passante Ø3 e Ø100 sem confundir com a broca cega Ø3 planejada",()=>{
    expect(auditFormat4Blocked({blocked}).map(r=>r.category)).toEqual([
      "PASSANTE_3MM_NAO_HOMOLOGADO","PASSANTE_100MM_REVISAR_TIPO",
      "FACE_NAO_CONFIRMADA","CANAL_G231_SEM_PROVA","CONTORNO_W_SEM_REFERENCIA",
    ]);
  });
  it("separa broca Ø3 relatada como disponível do comando passante ainda não homologado",async()=>{
    const pending={code:"9445",reason:"Operação THROUGH_HOLE (pass-3): THROUGH_HOLE Ø3: broca informada como disponível, porém comando passante G81, referência Z0/LL e percurso não homologados; não converter em furo cego"};
    expect(auditFormat4Blocked({blocked:[pending]})[0]).toMatchObject({
      pieceCode:"9445",category:"PASSANTE_3MM_COMANDO_NAO_HOMOLOGADO",
    });
    const zip=await JSZip.loadAsync(await (await format4ProfitH100Zip({
      programs:[],blocked:[pending],drillFindings:[],
    })).arrayBuffer());
    const csv=await zip.file("F4G_PENDENCIAS_POR_PECA.csv")!.async("string");
    expect(csv).toContain("PASSANTE_3MM_COMANDO_NAO_HOMOLOGADO");
    expect(csv).toContain("validar sintaxe G81 passante");
  });
  it("gera CSV por peça e sumário sem alterar o F4G",async()=>{
    const result = {programs:[],blocked,drillFindings:[]};
    const zip=await JSZip.loadAsync(await (await format4ProfitH100Zip(result)).arrayBuffer());
    const audit=await zip.file("F4G_PENDENCIAS_POR_PECA.csv")!.async("string");
    const summary=await zip.file("F4G_RESUMO_BLOQUEIOS.csv")!.async("string");
    expect(audit).toContain('"9445";"PASSANTE_3MM_NAO_HOMOLOGADO"');
    expect(audit).toContain("F4Toolbox atual");
    expect(summary).toContain('"PASSANTE_100MM_REVISAR_TIPO";"1"');
    expect(zip.file("F4G_MANIFESTO.csv")).not.toBeNull();
    expect(zip.file("F4G/Lista de pecas Felder.xlsx")).not.toBeNull();
  });
});
