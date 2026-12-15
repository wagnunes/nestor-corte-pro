import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { filterProjectsBySearch, normalizeSearchText, projectMatchesSearch } from "./project-search";

const projects = [
  { id: "1", name: "1_SUITE_BAMBA + 1_SUITE_MASTER — Reposição", client: "GRAZIELLA_BARBOSA", updated_at: "2026-12-14T15:39:53" },
  { id: "2", name: "IGREJA", client: "VDPL", updated_at: "2026-12-13T01:38:59" },
  { id: "3", name: "PEREQUE", client: "AGUSTINHO", updated_at: "2026-12-11T08:22:21" },
  { id: "4", name: "1_LAVANDERIA", client: null, updated_at: "2026-12-10T18:58:21" },
];

describe("Busca em Projetos salvos", () => {
  it("normaliza acentos e caixa alta/baixa", () => {
    expect(normalizeSearchText("Reposição")).toBe("reposicao");
    expect(normalizeSearchText("  IGREJA  ")).toBe("igreja");
  });

  it("busca pelo nome, sem acento e sem diferenciar maiúsculas", () => {
    expect(filterProjectsBySearch(projects, "reposiç").map((p) => p.id)).toEqual(["1"]);
    expect(filterProjectsBySearch(projects, "REPOSICAO").map((p) => p.id)).toEqual(["1"]);
    expect(filterProjectsBySearch(projects, "igreja").map((p) => p.id)).toEqual(["2"]);
  });

  it("busca pelo cliente", () => {
    expect(filterProjectsBySearch(projects, "graziella").map((p) => p.id)).toEqual(["1"]);
    expect(filterProjectsBySearch(projects, "vdpl").map((p) => p.id)).toEqual(["2"]);
  });

  it("exige todos os termos digitados", () => {
    expect(filterProjectsBySearch(projects, "suite master").map((p) => p.id)).toEqual(["1"]);
    expect(filterProjectsBySearch(projects, "suite igreja")).toEqual([]);
  });

  it("consulta vazia mantém a lista inteira na ordem original", () => {
    expect(filterProjectsBySearch(projects, "")).toEqual(projects);
    expect(filterProjectsBySearch(projects, "   ")).toEqual(projects);
  });

  it("peça sem cliente não quebra a busca", () => {
    expect(projectMatchesSearch(projects[3]!, "lavanderia")).toBe(true);
    expect(projectMatchesSearch(projects[3]!, "nada")).toBe(false);
  });

  it("a barra de busca aparece no diálogo antes da lista", () => {
    const source = readFileSync(new URL("../components/cnc/CloudProjects.tsx", import.meta.url), "utf8");
    const search = source.indexOf('aria-label="Buscar projetos"');
    const list = source.indexOf('max-h-96 space-y-1 overflow-y-auto');
    expect(search).toBeGreaterThan(-1);
    expect(list).toBeGreaterThan(-1);
    expect(search).toBeLessThan(list);
    expect(source).toContain("filterProjectsBySearch");
    expect(source).toContain("Nenhum projeto encontrado para");
    expect(source).toContain('aria-label="Limpar busca"');
  });
});
