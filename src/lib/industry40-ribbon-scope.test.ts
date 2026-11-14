import {describe,expect,it} from "vitest";
import {readFileSync} from "node:fs";

const css=readFileSync(new URL("../styles.css",import.meta.url),"utf8");
const shell=readFileSync(new URL("../components/cnc/AppShell.tsx",import.meta.url),"utf8");
const home=readFileSync(new URL("../routes/_authenticated/index.tsx",import.meta.url),"utf8");
const scopedCss=css.slice(css.indexOf("TESTE — Industry 4.0 Blue: contornos azul-escuro/grafite e placas"));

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
  it("paleta azul-claro e traços azul-escuro é usada apenas nos pictogramas, com foco acessível",()=>{
    expect(scopedCss).toContain("#2187da");
    expect(scopedCss).toContain("#45aeed");
    expect(scopedCss).toContain("#e7f5ff");
    expect(scopedCss).toContain("#142d45");
    expect(scopedCss).toContain('.ribbon-action:focus-visible .industry-ribbon-icon');
    expect(scopedCss).toContain('.ribbon-action[aria-current="page"] .industry-ribbon-icon');
    expect(scopedCss).not.toContain("industry-home-shell");
    expect(scopedCss).not.toMatch(/\.industry-(?:hero|dashboard|module|workspace|statusbar)/);
    expect(scopedCss).not.toMatch(/\.app-workbench\s+\.(?:ribbon-surface|app-header)\s*\{/);
    expect(scopedCss).not.toContain("industry-icon-yellow");
    expect(scopedCss).not.toContain("#eb796e");
    expect(scopedCss).not.toContain("#f8bd88");
    expect(scopedCss).toContain("ribbon-action:hover .industry-ribbon-icon");
  });
  it("preserva rotas da barra sem reativar o Nestor Produção",()=>{
    // Não remover ou redirecionar nenhuma opção do menu existente.
    expect(shell).toContain('to="/nestor-producao"');
    expect(shell).toContain('to="/cnc"');
    expect(shell).toContain('to="/nesting"');
    expect(shell).toContain('to="/ambiente-3d"');
  });
});
