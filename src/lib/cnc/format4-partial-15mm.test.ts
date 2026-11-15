import {describe,expect,it} from "vitest";
import JSZip from "jszip";
import {classifyFormat4Partial15mm,format4Partial15Summary,reviewFormat4Partial15mm} from "./format4-partial-15mm";
import {buildFormat4ProfitH100,format4ProfitH100Zip} from "./format4-f4g";
import {auditFormat4Blocked} from "./format4-blocked-audit";
import {explainF4gOperation} from "./format4-operation-proof";
import {defaultProject} from "./demo";
import type {CNCOperation,Piece} from "./types";

const hole=(id:string,x:number,y:number,diameter=15,depth=13):CNCOperation=>({
  id,pieceId:"P",type:"BLIND_HOLE",face:"TOP",x,y,width:null,height:null,
  diameter,depth,angle:null,tool:null,metadata:{},
});
const piece=(overrides:Partial<Piece>={}):Piece=>({
  id:"P",code:"9460",name:"Peça",material:"MDF",thickness:18.5,
  width:500,height:300,quantity:1,grainDirection:"none",rotationLocked:false,
  edgeBanding:{top:false,bottom:false,left:false,right:false},face:"TOP",
  operations:[hole("partial",3,150)],origin:{file:"teste",line:null,jsonPath:null},
  ...overrides,
});

describe("F4Integrate: pré-homologação de furação parcial Ø15",()=>{
  it("classifica interno, borda, canto, centro fora e fora da peça sem arredondar",()=>{
    expect(classifyFormat4Partial15mm(20,20,100,80)).toMatchObject({
      geometry:"INTERNO",crossedEdges:[],edgeOverhangMm:0,centerInside:true});
    expect(classifyFormat4Partial15mm(3,20,100,80)).toMatchObject({
      geometry:"PARCIAL_BORDA",crossedEdges:["ESQUERDA"],edgeOverhangMm:4.5,centerInside:true});
    expect(classifyFormat4Partial15mm(3,3,100,80)).toMatchObject({
      geometry:"PARCIAL_CANTO",crossedEdges:["ESQUERDA","INFERIOR"],edgeOverhangMm:4.5});
    expect(classifyFormat4Partial15mm(-2,20,100,80)).toMatchObject({
      geometry:"CENTRO_FORA",centerInside:false,edgeOverhangMm:9.5});
    expect(classifyFormat4Partial15mm(-20,20,100,80).geometry).toBe("SEM_INTERSECAO");
    expect(classifyFormat4Partial15mm(7.5,20,100,80).geometry).toBe("INTERNO");
    expect(classifyFormat4Partial15mm(null,20,100,80).geometry).toBe("PARAMETROS_INVALIDOS");
  });
  it("confere BD_15, V105, UL 50 e profundidade 13 sem aprovar máquina",()=>{
    const p=piece();
    const a=reviewFormat4Partial15mm([p]);
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({
      pieceCode:"9460",operationId:"partial",diameterMm:15,
      depthMm:13,thicknessMm:18.5,toolId:"BD_15",
      referenceOutfitSlot:"V105",referenceUsableLengthMm:50,
      depthBelowReferenceUL:true,blindDepthCompatible:true,
      geometry:"PARCIAL_BORDA",crossedEdges:["ESQUERDA"],
      status:"ELEGIVEL_PILOTO_PARCIAL_15MM",
    });
    expect(format4Partial15Summary(a)).toMatchObject({
      holes:1,pieces:1,partialEdge:1,operationallyHomologated:0,
    });
    expect(explainF4gOperation(p.operations[0]!,500,300,18.5)).toBeNull();
    const result=buildFormat4ProfitH100(defaultProject(),[p]);
    expect(result.blocked).toHaveLength(0);
    expect(result.programs[0]?.text).toContain("G90G81D15;0X3Y150Z-13F2000U0S4000");
    expect(result.programs[0]?.text).not.toContain("G90G81D15;0X3Y150Z-13F2000U0S6000");
  });
  it("não libera centro fora, face B, passante, profundidade >= espessura ou Ø3",()=>{
    const original=piece();
    const variants=[
      {...hole("outside",-2,150)},
      {...hole("bottom",3,150),face:"BOTTOM" as const},
      {...hole("passante",3,150),type:"THROUGH_HOLE" as const},
      {...hole("too-deep",3,150,15,18.5)},
      {...hole("d3",1,150,3,3)},
    ];
    expect(classifyFormat4Partial15mm(-2,150,500,300).geometry).toBe("CENTRO_FORA");
    expect(variants.map(v=>explainF4gOperation(v,500,300,18.5))).toEqual([
      expect.stringContaining("F4G_15MM_PARCIAL_NAO_HOMOLOGADO"),
      expect.stringContaining("BOTTOM"),
      expect.stringContaining("THROUGH_HOLE"),
      expect.stringContaining("atravessa"),
      expect.stringContaining("borda"),
    ]);
    const before=JSON.stringify(original);
    buildFormat4ProfitH100(defaultProject(),[original]);
    expect(JSON.stringify(original)).toBe(before);
  });
  it("mantém furo interno Ø15 com G81D15 piloto, sem tratar parcial como interno",()=>{
    const good=piece({operations:[hole("internal",50,100)]});
    const result=buildFormat4ProfitH100(defaultProject(),[good]);
    expect(result.blocked).toHaveLength(0);
    expect(result.programs[0]?.text).toContain("G90G81D15;0X50Y100Z-13");
    expect(result.partial15mmRows?.[0]?.geometry).toBe("INTERNO");
    const partial=buildFormat4ProfitH100(defaultProject(),[piece()]);
    expect(partial.programs).toHaveLength(1);
    expect(partial.blocked).toHaveLength(0);
    expect(partial.programs[0]?.text).toContain("G90G81D15;0X3Y150Z-13F2000U0S4000");
    const bad=buildFormat4ProfitH100(defaultProject(),[piece({operations:[hole("outside",-2,150)]})]);
    expect(bad.programs).toHaveLength(0);
    expect(bad.blocked[0]?.reason).toContain("F4G_15MM_PARCIAL_NAO_HOMOLOGADO");
    expect(auditFormat4Blocked(bad)[0]?.category).toBe("FURO_PARCIAL_15MM_NAO_HOMOLOGADO");
  });
  it("gera relatório Ø15 com borda, canto, vínculo à F4G e avisos de piloto",async()=>{
    const p=piece({operations:[hole("left",2,50),hole("corner",2,2)]});
    const result=buildFormat4ProfitH100(defaultProject(),[p]);
    expect(result.blocked).toHaveLength(0);
    expect(result.partial15mmRows).toHaveLength(2);
    expect(result.programs).toHaveLength(1);
    expect(result.programs[0]?.text).toContain("G90G81D15;0X2Y50Z-13F2000U0S4000");
    expect(result.programs[0]?.text).toContain("G90G81D15;0X2Y2Z-13F2000U0S4000");
    const zip=await JSZip.loadAsync(await (await format4ProfitH100Zip(result)).arrayBuffer());
    const csv=await zip.file("F4G_PARCIAIS_15MM_HOMOLOGACAO.csv")!.async("string");
    const summary=await zip.file("F4G_PARCIAIS_15MM_RESUMO.csv")!.async("string");
    const plan=await zip.file("F4G_PARCIAIS_15MM_PLANO_TESTE.txt")!.async("string");
    const manifest=await zip.file("F4G_MANIFESTO.csv")!.async("string");
    expect(csv).toContain('"PARCIAL_BORDA"');
    expect(csv).toContain('"PARCIAL_CANTO"');
    expect(csv).toContain('"ESQUERDA,INFERIOR"');
    expect(csv).toContain('"BD_15";"V105";"50"');
    expect(summary).toContain('"furos_parciais_uma_borda";"1"');
    expect(summary).toContain('"furos_parciais_canto";"1"');
    expect(summary).toContain('"elegiveis_exportacao_piloto";"2"');
    expect(summary).toContain('"furos_parciais_gerados_piloto_no_lote";"2"');
    expect(summary).toContain('"operacoes_homologadas_para_producao";"0"');
    expect(csv).toContain('"ELEGIVEL_PILOTO_PARCIAL_15MM"');
    expect(csv).toContain('"9460.f4g";"SIM_PILOTO"');
    expect(plan).toContain("EXPORTACAO G81D15 PILOTO PERMITIDA");
    expect(manifest).toContain("FURO Ø15 PARCIAL GERADO EM PILOTO");
    expect(zip.file("F4G/9460.f4g")).not.toBeNull();
  });
  it("bloqueia Ø15 com bordas opostas, centro fora ou profundidade passante",()=>{
    const opposite=piece({width:12,height:300,operations:[hole("skinny",6,150)]});
    const row=reviewFormat4Partial15mm([opposite])[0]!;
    expect(row.geometry).toBe("PARAMETROS_INVALIDOS");
    expect(row.status).toBe("BLOQUEADO_GEOMETRIA");
    expect(explainF4gOperation(opposite.operations[0]!,12,300,18.5))
      .toContain("[F4G_15MM_PARCIAL_NAO_HOMOLOGADO]");
    const outside=piece({operations:[hole("outside",-2,150)]});
    expect(reviewFormat4Partial15mm([outside])[0]?.status).toBe("BLOQUEADO_GEOMETRIA");
    const through=piece({operations:[hole("through",3,150,15,18.5)]});
    expect(buildFormat4ProfitH100(defaultProject(),[through]).programs).toHaveLength(0);
    const otherDiameter=piece({operations:[hole("d8",3,150,8,5)]});
    expect(buildFormat4ProfitH100(defaultProject(),[otherDiameter]).programs).toHaveLength(0);
  });
  it("distingue Ø15 elegível de F4G efetivamente gerado quando há outro bloqueio",async()=>{
    const p=piece({operations:[
      hole("edge",3,150),
      {...hole("blocked",90,100,4,6),type:"CHANNEL" as const,
        diameter:null,depth:6,width:20,height:5,angle:0,metadata:{}},
    ]});
    const result=buildFormat4ProfitH100(defaultProject(),[p]);
    expect(result.partial15mmRows?.[0]?.status).toBe("ELEGIVEL_PILOTO_PARCIAL_15MM");
    expect(result.programs).toHaveLength(0);
    expect(result.blocked).toHaveLength(1);
    const zip=await JSZip.loadAsync(await (await format4ProfitH100Zip(result)).arrayBuffer());
    const csv=await zip.file("F4G_PARCIAIS_15MM_HOMOLOGACAO.csv")!.async("string");
    const summary=await zip.file("F4G_PARCIAIS_15MM_RESUMO.csv")!.async("string");
    expect(csv).toContain('"ELEGIVEL_PILOTO_PARCIAL_15MM"');
    expect(csv).toContain('"NAO"');
    expect(csv).not.toContain('"9460.f4g";"SIM_PILOTO"');
    expect(summary).toContain('"elegiveis_bloqueados_por_outros_motivos";"1"');
    expect(summary).toContain('"furos_parciais_gerados_piloto_no_lote";"0"');
  });
  it("exporta quarenta furos cegos parciais em dez peças sintéticas no modo piloto",()=>{
    const batch=Array.from({length:10},(_,i)=>{
      const id="P"+i;
      return piece({id,code:"test_"+i,
        operations:Array.from({length:4},(_,k)=>({...hole("f"+k,1+k,30+k*20),pieceId:id}))});
    });
    const result=buildFormat4ProfitH100(defaultProject(),batch);
    const counts=format4Partial15Summary(result.partial15mmRows??[]);
    expect(counts).toMatchObject({holes:40,pieces:10,partialEdge:40,
      operationallyHomologated:0});
    expect(result.programs).toHaveLength(10);
    expect(result.blocked).toHaveLength(0);
    expect(result.programs.flatMap(p=>p.text.match(/G90G81D15;0/g)??[])).toHaveLength(40);
  });
});
