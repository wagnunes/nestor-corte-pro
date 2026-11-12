import {describe,expect,it} from "vitest";
import {readFileSync} from "node:fs";

const css=readFileSync(new URL("../styles.css",import.meta.url),"utf8");
const shell=readFileSync(new URL("../components/cnc/AppShell.tsx",import.meta.url),"utf8");
const home=readFileSync(new URL("../routes/_authenticated/index.tsx",import.meta.url),"utf8");
const scopedCss=css.slice(css.indexOf("Indústria 4.0 — SOMENTE os pictogramas"));

describe("Indústria 4.0 — estilo somente dos ícones do ribbon superior",()=>{
  it("não aplica mais o tema amarelo ao dashboard nem altera a área de importação",()=>{
    expect(home).toContain('title="Painel principal"');
    expect(home).toContain("<ImportPanel />");
    expect(home).toContain("<ProjetoPanel />");
    expect(home).toContain("dashboard-kpi");
    expect(home).not.toContain("industry-dashboard");
    expect(home).not.toContain("industry-module-card");
  });
  it("não muda o fundo global, header e ribbon inteiro, apenas os pictogramas",()=>{
    expect(shell).toContain('className="app-workbench flex min-h-screen flex-col bg-background"');
    expect(shell).not.toContain("industry-home-shell");
    expect(shell).toContain("ribbon-glyph industry-ribbon-icon");
    expect(css).not.toContain(".industry-home-shell");
    expect(css).not.toContain(".industry-module-card");
    expect(scopedCss).toContain(".industry-ribbon-icon > svg");
    expect(scopedCss).toContain(".industry-ribbon-icon .ribbon-glyph-plate");
    expect(scopedCss).toContain(".industry-ribbon-icon .ribbon-glyph-marker");
    expect(scopedCss).not.toMatch(/\.industry-(?:hero|statusbar|dashboard|modules|workspace)/);
  });
  it("cores industriais são usadas nos ícones de qualquer rota e focos por teclado",()=>{
    expect(scopedCss).toContain("oklch(0.956 0.193 105)");
    expect(scopedCss).toContain("oklch(0.26 0.015 250)");
    expect(scopedCss).toContain('.ribbon-action:focus-visible .industry-ribbon-icon');
    expect(scopedCss).toContain('.ribbon-action[aria-current="page"] .industry-ribbon-icon');
    expect(scopedCss).not.toContain("industry-home-shell");
  });
  it("preserva rotas da barra sem reativar o Nestor Produção",()=>{
    // Não remover ou redirecionar nenhuma opção do menu existente.
    expect(shell).toContain('to="/nestor-producao"');
    expect(shell).toContain('to="/cnc"');
    expect(shell).toContain('to="/nesting"');
    expect(shell).toContain('to="/ambiente-3d"');
  });
});
