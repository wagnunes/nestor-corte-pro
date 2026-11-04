import {describe,expect,it} from "vitest";
import {defaultProject} from "./demo";
import {detectOffcuts, type DetectedOffcut} from "./offcuts";
import {allowsGeneratedOffcutsForMaterial,filterGeneratedOffcuts} from "./offcut-generation";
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
  it("configuração all explícita equivale à regra anterior",()=>{
    const s={...settings(),offcutGeneration:{mode:"all" as const}};
    expect(filterGeneratedOffcuts(data,s)).toEqual(data);
  });
});
