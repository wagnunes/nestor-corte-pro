import {describe,expect,it} from "vitest";
import {defaultProject} from "./demo";
import {detectOffcuts, type DetectedOffcut} from "./offcuts";
import {allowsGeneratedOffcutsForMaterial,allowsGeneratedOffcutsForSheet,offcutSheetKey,filterGeneratedOffcuts} from "./offcut-generation";
import type {NestedSheet,ProjectSettings} from "./types";

const settings=():ProjectSettings=>defaultProject().settings;
const data:DetectedOffcut[]=[
  {key:"1:0:0",sheetIndex:1,material:"Branco TX",thickness:15,x:0,y:0,width:700,height:800},
  {key:"2:0:0",sheetIndex:2,material:"PRETO TX",thickness:18,x:0,y:0,width:700,height:800},
  {key:"3:0:0",sheetIndex:3,material:"branco tx",thickness:18,x:0,y:0,width:700,height:800},
  {key:"4:0:0",sheetIndex:4,material:null,thickness:15,x:0,y:0,width:700,height:800},
];
describe("Nesting — geração de sobras por material",()=>{
  it("mantém comportamento dos projetos antigos: sem configuração gera todos os materiais",()=>{
    const s=settings();
    expect(s.offcutGeneration).toBeUndefined();
    expect(filterGeneratedOffcuts(data,s)).toEqual(data);
    expect(data).toHaveLength(4);
  });
  it("não gera nenhuma sobra quando desativado, independentemente de material e espessura",()=>{
    const s={...settings(),offcutGeneration:{mode:"none" as const}};
    expect(filterGeneratedOffcuts(data,s)).toEqual([]);
    expect(allowsGeneratedOffcutsForMaterial("Branco TX",s)).toBe(false);
  });
  it("gera somente o material selecionado, ignorando caixa e espaços e permitindo espessuras distintas",()=>{
    const s={...settings(),offcutGeneration:{mode:"material" as const,material:"  BRANCO tx  "}};
    const result=filterGeneratedOffcuts(data,s);
    expect(result.map(d=>d.key)).toEqual(["1:0:0","3:0:0"]);
    expect(result.map(d=>d.thickness)).toEqual([15,18]);
    expect(result.every(d=>d.material?.trim().toUpperCase()==="BRANCO TX")).toBe(true);
    expect(data).toHaveLength(4);
  });
  it("seleção específica ausente não escolhe automaticamente outro material",()=>{
    const s={...settings(),offcutGeneration:{mode:"material" as const,material:""}};
    expect(filterGeneratedOffcuts(data,s)).toEqual([]);
    const missing={...settings(),offcutGeneration:{mode:"material" as const,material:"MATERIAL QUE NÃO EXISTE"}};
    expect(filterGeneratedOffcuts(data,missing)).toEqual([]);
  });
  it("material vazio da chapa usa o material padrão para conferir o filtro",()=>{
    const s={...settings(),sheet:{...settings().sheet,material:"Branco TX"},
      offcutGeneration:{mode:"material" as const,material:"branco tx"}};
    expect(filterGeneratedOffcuts([data[3]!],s)).toEqual([data[3]!]);
  });
  it("não interfere no cálculo geométrico das sobras nem no uso das existentes",()=>{
    const s=settings();
    const sheet:NestedSheet={
      index:1,material:"BRANCO TX",thickness:15,width:1800,height:1200,
      items:[],usedArea:0,usableArea:1800*1200,utilization:0,
    };
    const raw=detectOffcuts([sheet],s.sheet);
    expect(raw.length).toBeGreaterThan(0);
    const disabled={...s,offcutGeneration:{mode:"none" as const}};
    expect(detectOffcuts([sheet],disabled.sheet)).toEqual(raw);
    expect(filterGeneratedOffcuts(raw,disabled)).toHaveLength(0);
    expect(filterGeneratedOffcuts(raw,s)).toEqual(raw);
  });
  it("permite ligar/desligar individualmente chapas iguais do mesmo material e espessura",()=>{
    const a:NestedSheet={index:1,materialIndex:1,material:"Branco TX",thickness:15,
      width:1800,height:2750,items:[],usedArea:0,usableArea:4950000,utilization:0};
    const b:NestedSheet={...a,index:2,materialIndex:2};
    const c:NestedSheet={...a,index:3,material:"Preto TX",materialIndex:1};
    const selected=[
      {...data[0]!,sheetIndex:1},
      {...data[0]!,key:"2:0:0",sheetIndex:2},
      {...data[0]!,key:"3:0:0",sheetIndex:3,material:"Preto TX"},
    ];
    const settingsBySheet={...settings(),offcutGeneration:{
      mode:"sheets" as const,excludedSheetKeys:[offcutSheetKey(b)],
    }};
    expect(offcutSheetKey(a)).not.toEqual(offcutSheetKey(b));
    expect(allowsGeneratedOffcutsForSheet(a,settingsBySheet)).toBe(true);
    expect(allowsGeneratedOffcutsForSheet(b,settingsBySheet)).toBe(false);
    expect(allowsGeneratedOffcutsForSheet(c,settingsBySheet)).toBe(true);
    expect(filterGeneratedOffcuts(selected,settingsBySheet,[a,b,c]).map(r=>r.sheetIndex))
      .toEqual([1,3]);
    // Na ausência da chapa original, nunca assumir que outra chapa é a selecionada.
    expect(filterGeneratedOffcuts(selected,settingsBySheet)).toEqual([]);
    expect(filterGeneratedOffcuts(selected,settingsBySheet,[a])).toEqual([selected[0]]);
  });
  it("separa chapas de espessuras distintas e sobras de estoque do mesmo material",()=>{
    const first:NestedSheet={index:1,materialIndex:1,material:"Savana",thickness:15,
      width:1800,height:2750,items:[],usedArea:0,usableArea:4950000,utilization:0};
    const thick={...first,index:2,materialIndex:1,thickness:18};
    const stock={...first,index:3,materialIndex:1,offcutId:"uuid-sobra"};
    expect(new Set([offcutSheetKey(first),offcutSheetKey(thick),offcutSheetKey(stock)]).size).toBe(3);
    const withDifferentCase={...first,material:" SAVANA "};
    expect(offcutSheetKey(withDifferentCase)).toBe(offcutSheetKey(first));
    const disabled={...settings(),offcutGeneration:{
      mode:"sheets" as const,excludedSheetKeys:[offcutSheetKey(stock)],
    }};
    expect(allowsGeneratedOffcutsForSheet(first,disabled)).toBe(true);
    expect(allowsGeneratedOffcutsForSheet(stock,disabled)).toBe(false);
  });
  it("modo por chapa com todas marcadas mantém o padrão de corte das sobras",()=>{
    const sh:NestedSheet={index:1,materialIndex:1,material:"Branco TX",thickness:15,
      width:1800,height:2750,items:[],usedArea:0,usableArea:4950000,utilization:0};
    const d=[data[0]!];
    expect(filterGeneratedOffcuts(d,{...settings(),offcutGeneration:{
      mode:"sheets",excludedSheetKeys:[],
    }},[sh])).toEqual(d);
  });
  it("configuração all explícita equivale à regra anterior",()=>{
    const s={...settings(),offcutGeneration:{mode:"all" as const}};
    expect(filterGeneratedOffcuts(data,s)).toEqual(data);
  });
});
