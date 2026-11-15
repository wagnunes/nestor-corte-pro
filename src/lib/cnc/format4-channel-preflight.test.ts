import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { defaultProject } from "./demo";
import { parseF4g } from "./f4g-import";
import { buildFormat4ProfitH100Complete, format4ProfitH100Zip } from "./format4-f4g";
import { format4NestorChannelPreflight } from "./format4-channel-preflight";
import type { Piece,CNCOperation } from "./types";
const channel=(o:Partial<CNCOperation>={}):CNCOperation=>({
  id:"op_mwhb1d1q7j",pieceId:"pc_9598",type:"CHANNEL",face:"TOP",
  x:10,y:40,width:120,height:7,diameter:null,depth:5,angle:0,
  tool:null,metadata:{source:"promob"},...o,
});
const piece=(ops:CNCOperation[],patch:Partial<Piece>={}):Piece=>({
  id:"pc_9598",code:"9598",name:"canal",material:"BRANCO_TX_15MM",
  width:300,height:200,thickness:15.5,quantity:1,
  grainDirection:"none",rotationLocked:false,face:"TOP",
  edgeBanding:{top:false,bottom:false,left:false,right:false},
  origin:{file:"9598.rhex",line:1,jsonPath:null},operations:ops,...patch,
});
describe("triagem Felder de rasgos e canais sem falso erro de Ø",()=>{
  it("9598: aceita canal com diâmetro ausente e faixa de 7 mm",()=>{
    const rows=format4NestorChannelPreflight([piece([channel()])]);
    expect(rows).toMatchObject([{pieceCode:"9598",operationId:"op_mwhb1d1q7j",
      status:"CANDIDATO_GEOMETRICO",axis:"X",channelWidthMm:7,
      channelLengthMm:120,toolDiameterMm:null}]);
    expect(rows[0]?.reason).not.toContain("Diâmetro da ferramenta ausente ou não coincide");
  });
  it("não exige Ø fresa = largura da faixa (Ø6 corta faixa de 7 mm em referência Felder)",()=>{
    const row=format4NestorChannelPreflight([piece([channel({diameter:6})])])[0]!;
    expect(row.status).toBe("CANDIDATO_GEOMETRICO");
    expect(row.toolDiameterMm).toBe(6);
    expect(row.channelWidthMm).toBe(7);
  });
  it("avisa ferramenta Ø maior que a largura, mas não acusa geometria inválida",()=>{
    const row=format4NestorChannelPreflight([piece([channel({diameter:8})])])[0]!;
    expect(row.status).toBe("REVISAR_FERRAMENTA");
    expect(row.reason).toContain("maior que a faixa");
  });
  it("aceita canal vertical e SLOT de eixo Y, sem sintetizar G231",()=>{
    const operation=channel({type:"SLOT",width:7,height:160,angle:90,diameter:6});
    const row=format4NestorChannelPreflight([piece([operation])])[0]!;
    expect(row).toMatchObject({status:"CANDIDATO_GEOMETRICO",axis:"Y",
      channelWidthMm:7,channelLengthMm:160});
  });
  it("bloqueia somente geometrias incompatíveis e não declara furo passante canal",()=>{
    for(const op of [
      channel({face:"BOTTOM"}),channel({depth:15.5}),
      channel({angle:45}),channel({x:800}),
      channel({width:7,height:7}),channel({width:0}),
    ]){
      expect(format4NestorChannelPreflight([piece([op])])[0]?.status).toBe("REVISAR_GEOMETRIA");
    }
  });
  it("preserva G231 original, sem exigir op.diameter, e nunca adivinha programa novo",()=>{
    const original=[
      '[header]','l=457','h=300','t=15','[/header]',
      'G90G231T1004X-3Y296Z-8U1K457P7R3O0W1S0;20',
    ].join("\n");
    const parsed=parseF4g(original,"219567.f4g").piece;
    const ch=parsed.operations.find(x=>x.type==="CHANNEL");
    expect(ch).toBeDefined();
    expect(ch!.diameter).toBeNull();
    const row=format4NestorChannelPreflight([parsed])[0]!;
    expect(row.originalG231Preserved).toBe(true);
    expect(row.status).toBe("CANDIDATO_GEOMETRICO");
  });
  it("exporta geometria da peça 9598 e quatro passantes Ø3 somente para revisão",async()=>{
    const ops=[channel(),...Array.from({length:4},(_,i):CNCOperation=>({
      id:"passante"+i,pieceId:"pc_9598",type:"THROUGH_HOLE",face:"TOP",
      x:45+i*30,y:100,diameter:3,depth:15.5,width:null,height:null,
      angle:null,tool:null,metadata:{},
    }))];
    const input=piece(ops);
    const before=JSON.stringify(input);
    const result=buildFormat4ProfitH100Complete(defaultProject(),[input]);
    expect(JSON.stringify(input)).toBe(before);
    expect(result.programs).toHaveLength(0);
    expect(result.reviewDrafts).toHaveLength(1);
    const zip=await JSZip.loadAsync(await (await format4ProfitH100Zip(result)).arrayBuffer());
    const dxfFile=zip.file("F4G_CANAIS_DXF_REVISAO/0001_9598.dxf");
    expect(dxfFile).not.toBeNull();
    const dxf=await dxfFile!.async("string");
    expect(dxf).toContain("LWPOLYLINE");
    expect(dxf).toContain("FAIXA_001");
    expect(dxf).toContain("10\r\n10\r\n20\r\n40");
    expect(dxf).toContain("10\r\n130\r\n20\r\n47");
    expect(dxf).not.toContain("G231");
    const readme=await zip.file("F4G_CANAIS_DXF_REVISAO/LEIA_ANTES_DE_IMPORTAR.txt")!.async("string");
    expect(readme).toContain("NAO usar como programa");
    const csv=await zip.file("F4G_CANAIS_RASGOS_TRIAGEM.csv")!.async("string");
    const summary=await zip.file("F4G_CANAIS_RASGOS_RESUMO.csv")!.async("string");
    expect(csv).toContain('"9598"');
    expect(csv).toContain('"op_mwhb1d1q7j"');
    expect(csv).toContain('"7";"";"5";"CANDIDATO_GEOMETRICO"');
    expect(csv).toContain('"DADOS_EXPORTADOS_PARA_REVISAO"');
    expect(summary).toContain('"candidatos_geometricos";"1"');
    expect(zip.file("F4G/9598.f4g")).toBeNull();
    const draft=result.reviewDrafts![0]!;
    const review=await zip.file("F4G_REVISAO/"+draft.filename)!.async("string");
    expect(review).toContain("OPERAÇÕES DECLARADAS");
    expect(review).not.toMatch(/(?:^|\n)G90G231/);
    const full=await zip.file("F4G_TODAS_OPERACOES_REVISAO.csv")!.async("string");
    expect(full).toContain('"CHANNEL"');
    expect(full).toContain('"THROUGH_HOLE"');
  });
});
