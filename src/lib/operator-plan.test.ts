import {describe,expect,it} from "vitest";
import {MODULES,effectiveModules,moduleForPath} from "./modules";
import {OPERATOR_ALLOWED_MODULES,OPERATOR_PLAN_CODE,OPERATOR_PLAN_DEFAULTS,OPERATOR_PLAN_FEATURES} from "./operator-plan";

describe("Plano Operador — funções básicas da plataforma",()=>{
  it("define preço somente no painel (nenhuma cobrança presumida)",()=>{
    expect(OPERATOR_PLAN_CODE).toBe("operador");
    expect(OPERATOR_PLAN_DEFAULTS.monthly_price).toBeNull();
    expect(OPERATOR_PLAN_DEFAULTS.yearly_price).toBeNull();
    expect(OPERATOR_PLAN_DEFAULTS.code).toBe("operador");
  });
  it("permite somente consultar plano, imprimir etiquetas e bipar sobras",()=>{
    expect(OPERATOR_ALLOWED_MODULES).toEqual(["cut_plan","labels","stock_scan"]);
    const allowed=Object.entries(OPERATOR_PLAN_FEATURES).filter(([,v])=>v).map(([k])=>k);
    expect(allowed.sort()).toEqual([...OPERATOR_ALLOWED_MODULES].sort());
    expect(MODULES.every(m=>Object.hasOwn(OPERATOR_PLAN_FEATURES,m.key))).toBe(true);
    expect(OPERATOR_PLAN_FEATURES["nesting"]).toBe(false);
    expect(OPERATOR_PLAN_FEATURES["cnc_export"]).toBe(false);
    expect(OPERATOR_PLAN_FEATURES["parts"]).toBe(false);
    expect(OPERATOR_PLAN_FEATURES["operations"]).toBe(false);
    expect(OPERATOR_PLAN_FEATURES["machines"]).toBe(false);
    expect(OPERATOR_PLAN_FEATURES["settings"]).toBe(false);
    expect(OPERATOR_PLAN_FEATURES["production"]).toBe(false);
  });
  it("roteia edições, máquinas e configurações a módulos separados dos acessos básicos",()=>{
    expect(moduleForPath("/nesting")?.key).toBe("nesting");
    expect(moduleForPath("/chapas")?.key).toBe("nesting");
    expect(moduleForPath("/plano-corte")?.key).toBe("cut_plan");
    expect(moduleForPath("/etiquetas")?.key).toBe("labels");
    expect(moduleForPath("/producao")?.key).toBe("stock_scan");
    expect(moduleForPath("/estoque")?.key).toBe("stock");
    expect(moduleForPath("/pecas/editar/id")?.key).toBe("parts");
    expect(moduleForPath("/configuracoes")?.key).toBe("settings");
    expect(moduleForPath("/empresa")?.key).toBe("company");
    expect(moduleForPath("/nestor-producao")?.key).toBe("production");
  });
  it("não associa a página Operações excluída a nenhum módulo",()=>{
    expect(moduleForPath("/operacoes")).toBeUndefined();
    expect(moduleForPath("/operacoes/editar")).toBeUndefined();
    expect(MODULES.find(m=>m.key==="operations")?.routes).toEqual([]);
  });
  it("falha fechado no plano Operador, inclusive diante de override 'on' da empresa",()=>{
    const override={nesting:true,cnc_export:true,operations:true,parts:true,cut_plan:false};
    const permissions=effectiveModules(OPERATOR_PLAN_FEATURES,override,"operador");
    expect(permissions["cut_plan"]).toBe(false); // empresa pode reduzir
    expect(permissions["labels"]).toBe(true);
    expect(permissions["stock_scan"]).toBe(true);
    expect(permissions["nesting"]).toBe(false);
    expect(permissions["cnc_export"]).toBe(false);
    expect(permissions["operations"]).toBe(false);
    expect(effectiveModules({}, {cnc_export:true}, "operador")["cnc_export"]).toBe(false);
    const tampered = effectiveModules({...OPERATOR_PLAN_FEATURES, nesting:true, machines:true, company:true}, {nesting:true, machines:true, company:true}, "operador");
    expect(tampered["nesting"]).toBe(false);
    expect(tampered["machines"]).toBe(false);
    expect(tampered["company"]).toBe(false);
    expect(tampered["cut_plan"]).toBe(true);
  });
  it("mantém a compatibilidade dos planos anteriores com módulos novos",()=>{
    const original=effectiveModules({nesting:true,cnc_export:false},{});
    expect(original["nesting"]).toBe(true);
    expect(original["cnc_export"]).toBe(false);
    expect(original["cut_plan"]).toBe(true);
    expect(original["stock_scan"]).toBe(true);
    expect(original["parts"]).toBe(true);
  });
});
