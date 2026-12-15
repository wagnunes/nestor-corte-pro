/** Busca textual na lista de projetos salvos.
 * Módulo puro: normaliza acentos e compara nome + cliente, sem tocar em
 * carregamento, salvamento ou exclusão de projetos.
 */

export type SearchableProject = {
  id: string;
  name: string;
  client?: string | null;
  updated_at?: string;
};

/** Remove acentos, caixa alta/baixa e espaços das pontas para comparar texto. */
export function normalizeSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/** Um projeto serve quando todos os termos digitados aparecem no nome ou no cliente. */
export function projectMatchesSearch(project: SearchableProject, query: string): boolean {
  const terms = normalizeSearchText(query).split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const haystack = normalizeSearchText(`${project.name ?? ""} ${project.client ?? ""}`);
  return terms.every((term) => haystack.includes(term));
}

/** Filtra a lista mantendo a ordem original (mais recentes primeiro). */
export function filterProjectsBySearch<T extends SearchableProject>(projects: T[], query: string): T[] {
  return projects.filter((project) => projectMatchesSearch(project, query));
}
