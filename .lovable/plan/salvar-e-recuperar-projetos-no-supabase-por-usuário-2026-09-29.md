# Salvar e recuperar projetos no Supabase (por usuário)

Hoje todo o trabalho (projeto, peças, resultado do nesting) fica só no navegador. O plano adiciona login e uma biblioteca de projetos na nuvem, visível apenas ao dono.

## O que o usuário verá
- Página **Entrar / Criar conta** (e-mail e senha, com "esqueci a senha").
- No ribbon superior: botão **Projetos** (abrir/excluir projetos salvos), **Salvar** e indicador "salvo / alterações não salvas", além do menu da conta com **Sair**.
- As telas de produção passam a exigir login; ao abrir um projeto salvo, peças, operações, chapas e nesting voltam exatamente como estavam (sem recalcular).
- O armazenamento local continua como rascunho/backup offline.

## Dados (cada linha pertence a um usuário)
- **projects**: nome, cliente, dados do projeto, configurações (ferramentas, cores, CNC), versão de normalização do veio.
- **project_pieces**: peças do projeto (dados completos da peça, incluindo operações e fitas) e origem (CSV/JSON/mesclado).
- **nesting_results**: resultado do nesting (chapas, posições, material/espessura), marcação de desatualizado e data.
- Regras de acesso: cada usuário só vê, cria, altera e exclui os próprios registros; nada é público.

## Fora do escopo
Perfis de usuário, compartilhamento entre usuários, histórico de versões na nuvem.

## Detalhes técnicos
- Migração: 3 tabelas com `user_id uuid references auth.users on delete cascade`, `created_at/updated_at` + trigger, GRANTs só para `authenticated`/`service_role`, RLS `auth.uid() = user_id` em todas as operações; `project_pieces`/`nesting_results` referenciam `projects(id) on delete cascade`. Peça e nesting em `jsonb` para preservar a geometria 1:1 (coordenadas mm, origem inferior-esquerda) sem conversões.
- Habilitar autenticação por e-mail; rota pública `/auth` e `/reset-password`; rotas atuais movidas para `src/routes/_authenticated/` (gate gerenciado, URLs iguais); `index.tsx` permanece como entrada pública com redirecionamento conforme sessão.
- `src/lib/projects.functions.ts` com `requireSupabaseAuth`: `listProjects`, `loadProject`, `saveProject` (upsert do projeto, substitui peças e nesting), `deleteProject`; `attachSupabaseAuth` em `src/start.ts`.
- `store.tsx`: novos `currentProjectId`, `dirty`, ações `saveToCloud`/`loadFromCloud` que serializam/hidratam o `State` existente; migração de veio aplicada ao carregar planos antigos.
- Listener único `onAuthStateChange` no `__root.tsx`; sair limpa cache e estado local do projeto.
- Registrar a decisão em `AGENTS.md`.
