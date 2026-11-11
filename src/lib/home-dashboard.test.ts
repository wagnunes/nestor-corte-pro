import {describe,expect,it} from "vitest";
import {HOME_SHORTCUTS} from "./home-dashboard";

describe("Industry 4.0 — atalhos do painel inicial",()=>{
  it("mostra oito cartões com rótulos únicos e acessos reais",()=>{
    expect(HOME_SHORTCUTS).toHaveLength(8);
    expect(new Set(HOME_SHORTCUTS.map(x=>x.id)).size).toBe(8);
    expect(new Set(HOME_SHORTCUTS.map(x=>x.to)).size).toBe(8);
    expect(HOME_SHORTCUTS.every(x=>x.label.trim()&&x.description.trim()&&x.to.startsWith("/"))).toBe(true);
  });
  it("liga nesting, plano, etiquetas e CNC às mesmas rotas existentes",()=>{
    expect(HOME_SHORTCUTS.slice(0,4).map(x=>x.to)).toEqual([
      "/nesting","/plano-corte","/etiquetas","/cnc",
    ]);
  });
  it("o cartão visual Designer abre o Ambiente 3D real, sem criar rota fictícia",()=>{
    expect(HOME_SHORTCUTS.find(x=>x.id==="ambiente")).toMatchObject({
      label:"Ambiente 3D",to:"/ambiente-3d",
    });
    expect(HOME_SHORTCUTS.map(x=>String(x.to))).not.toContain("/designer");
  });
  it("não reativa o Nestor Produção pausado",()=>{
    expect(HOME_SHORTCUTS.map(x=>String(x.to))).not.toContain("/nestor-producao");
  });
});
