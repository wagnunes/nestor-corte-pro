# Estrutura de empresas e assinaturas (preparada para cobrança futura)

Transforma o Nestor em plataforma para várias empresas, sem remover nenhuma função atual e sem cobrança real nesta etapa.

## O que o usuário verá
- Tudo continua igual para quem já usa: projetos, peças, nesting, CNC, estoque, texturas e máquinas ficam como estão.
- Novos itens no menu da conta: **Minha conta**, **Minha empresa** (administrador gerencia usuários e dados da empresa) e **Minha assinatura** (plano, situação, datas, limites, recursos; botões Fazer upgrade / Alterar plano / Cancelar mostram "Esta função será disponibilizada em breve").
- Tela **Assinatura necessária** quando a assinatura estiver vencida, suspensa ou cancelada após o período pago — os dados continuam guardados.
- **Painel da Plataforma** (só o super administrador): indicadores, tabela de empresas com ações ativar/bloquear/trocar plano, edição de planos (valores, limites, recursos) e duração do período de teste.
- Novo cadastro cria automaticamente uma empresa em período de teste (padrão 14 dias, configurável).
- Ao atingir um limite: "Seu plano atingiu o limite permitido. Faça upgrade para continuar."

## Dados atuais
- Cria a empresa inicial do proprietário, liga todos os usuários e registros existentes a ela e torna você super administrador. Nada é apagado.
- Preciso confirmar o e-mail da conta proprietária antes de executar.

## Fora do escopo
Cobrança real, checkout e escolha do gateway (Stripe/Mercado Pago ficam para depois). Convite de usuários por e-mail: o administrador adiciona usuários que já criaram conta (convite por e-mail pode vir depois).

## Detalhes técnicos
- Novas tabelas: `organizations`, `profiles` (sem role), `organization_members` (role `admin|user|viewer`), `platform_admins` (super admin separado), `plans` (valores, `limits jsonb`, `features jsonb`), `platform_settings` (trial_days, política de cancelamento), `subscriptions` (status TRIAL/ACTIVE/PAST_DUE/CANCELED/EXPIRED/SUSPENDED, gateway ids), `payments`, `audit_logs`, `gateway_events` (idempotência de webhooks). GRANTs + RLS em todas; seed dos 4 planos com valores nulos.
- Tabelas alteradas (só adição de coluna): `projects`, `project_pieces`, `nesting_results`, `offcuts`, `material_textures`, `machine_brands`, `tool_presets` ganham `organization_id` (backfill pela empresa do dono, depois NOT NULL, default via trigger a partir do usuário).
- Funções `security definer`: `is_platform_admin()`, `user_org_id()`, `has_org_role(org, role)`, `org_has_access(org)`, `org_within_limit(org, recurso)`. RLS passa de `auth.uid() = user_id` para: membro da empresa lê; `user/admin` escreve; `viewer` só lê; escrita exige `org_has_access`; super admin lê tudo. Triggers impedem alterar `organization_id`, role, plano ou status pelo cliente; mudanças só por server fns com verificação de papel.
- Trigger em `auth.users` (novo usuário) via função pública: cria profile, empresa, membership admin e subscription TRIAL.
- Server fns (`src/lib/saas.functions.ts`): `getMyAccount`, `updateOrganization`, `listMembers/addMember/changeRole/removeMember`, `getSubscription`, `platformDashboard`, `platformSetOrgStatus`, `platformUpdatePlan`, `platformSettings`; todas registram em `audit_logs`; login/logout auditados pelo cliente.
- Gateway desacoplado: interface `PaymentGateway` em `src/lib/billing/` + rota `src/routes/api/public/billing/webhook.ts` que verifica assinatura (secret futuro), grava `gateway_events` e atualiza `subscriptions`; responde 501 enquanto nenhum provedor estiver configurado.
- Gate de acesso no layout `_authenticated` (consulta `getMyAccount`, mostra bloqueio sem quebrar rotas); limites checados no servidor (salvar projeto, adicionar membro) e no banco.
- Novas rotas: `_authenticated/conta.tsx`, `empresa.tsx`, `assinatura.tsx`, `plataforma.tsx`.
- Testes: SQL simulando claims para os 9 cenários (super admin, admin A, usuário A, usuário B → A negado, ativa, trial, expirada, auto-promoção negada, troca de organization_id negada).
- Registrar decisões em `AGENTS.md`.
