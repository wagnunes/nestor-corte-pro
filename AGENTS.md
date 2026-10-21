<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Telas: ribbon superior, Space Grotesk/DM Sans, tokens técnicos, tema escuro. Etiquetas usam mesmo SVG e offsets X/Y. Chapas, Etiquetas, Orçamento e Configurações ficam no ribbon.
- Chapas: origem inferior-esquerda, X+ direita, Y+ cima, Z+ acima da mesa; inverter Y só na tela. Padrão X=1840, Y=2740; importações alinham lado menor a X, planos antigos recalculam.
- Projetos, peças, nesting, sobras e tool_presets persistem no Supabase (jsonb) via server fns autenticadas; localStorage é rascunho.
- Telas de produção ficam em src/routes/_authenticated/ (AppShell no layout); /auth e /reset-password são públicas.
- /auth e AppShell usam os mesmos SVGs Nestor; tokens da marca ficam em .nestor-auth/.app-workbench e .cnc-page mantém console claro para contraste técnico.
- Nesting: lote no visor à esquerda, peça selecionada/ajustes à direita, sem barra esquerda; coordenadas locais. Plano, DXF, CNC: três colunas; zoom não afeta exportações.
- PWA: vite-plugin-pwa generateSW (NetworkFirst para páginas, sem navigateFallback) registrado só por src/lib/pwa.ts, recusado em dev/preview/iframe — evita cache obsoleto no editor.
- Multiempresa: todo dado de produção tem `organization_id` (default/trigger `user_org_id()`), RLS por empresa via funções security definer (`can_write_org`, `org_has_access`); papéis ficam em `organization_members`, super admin em `platform_admins` — nunca no perfil, evita escalação de privilégio.
- Assinatura controla acesso pelo status efetivo (`effective_subscription_status`, expira por data); gravações são barradas no banco e o layout autenticado mostra "Assinatura necessária" — dados nunca são apagados.
- Planos/limites/recursos são dados (`plans.limits/features` jsonb) editados no Painel da Plataforma; gateway de pagamento fica atrás de `PaymentGateway` + `/api/public/billing/webhook/$gateway` (idempotente via `gateway_events`) — troca de provedor sem tocar a lógica do app.
- Regras de geometria/CNC/nesting/pós: ver src/lib/cnc/AGENTS.md.
- Resolve machining face through the shared operation-face module in Nesting 3D and TAP; explicit faces always prevail and source operations stay unchanged, preventing divergent fallback behavior.
- Nesting 3D machining volume is constructed in a visualization-only geometry module; manufacturing exports keep their existing independent pipeline to avoid changing production data.
- Nesting laminate UVs use physical sheet coordinates; texture rotation applies only catalog bitmap orientation and calibration, never placement rotation again, to preserve grain continuity without modifying manufacturing grain.
- Company modules/limits: superadmin-managed `organizations.features/limits` override the plan; `org_limit` enforces limits in the database (including `max_machines`). Navigation always displays every module; `src/lib/modules.ts` maps routes for the authenticated layout to show an unavailable-module notice instead of restricted content. Missing definitions allow access.
- Barra de etapas do lote (AppShell) deriva só de peças/nesting/stale do store — sem estado próprio.
- Clear nesting staleness only through validateExistingNesting against current dimensions, material, rotations, configured clearances and the manufacturing gate; this preserves manual placements without bypassing fabrication errors.
- Resolve RHEX grain once per material code before piece normalization; every import entry uses the same parser so duplicate variants cannot diverge across single-file and batch imports.
- Public assembly uses the shared scanner's compact mode and changes selection only on QR detection; keeping camera state and camera framing independent prevents scans from closing the feed or hiding other modules.
- Resolve 3D appearance through scene-appearance using original references or unambiguous catalog names; embed bounded raster copies in shared scenes, never private signed URLs, so public assembly remains independent of private catalog access.
