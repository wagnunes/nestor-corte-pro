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
- Removed standalone production pages have no route or navigation entry; retain legacy module keys without routes to avoid changing stored plan/company settings or piece operations.
- Keep public access routes unsplit, never cancel Vite preload errors (cancellation resolves failed imports as undefined), and recover missing lazy-route exports only when the stack identifies the lazy loader; bounded reloads avoid blank screens without masking application TypeErrors.
- /auth e AppShell usam os mesmos SVGs Nestor; tokens da marca ficam em .nestor-auth/.app-workbench e .cnc-page mantém console claro para contraste técnico.
- Nesting: lote no visor à esquerda, peça selecionada/ajustes à direita, sem barra esquerda; coordenadas locais. Plano, DXF, CNC: três colunas; zoom não afeta exportações.
- PWA: vite-plugin-pwa generateSW (NetworkFirst para páginas, sem navigateFallback) registrado só por src/lib/pwa.ts, recusado em dev/preview/iframe — evita cache obsoleto no editor.
- Multiempresa: todo dado de produção tem `organization_id` (default/trigger `user_org_id()`), RLS por empresa via funções security definer (`can_write_org`, `org_has_access`); papéis ficam em `organization_members`, super admin em `platform_admins` — nunca no perfil, evita escalação de privilégio.
- Assinatura controla acesso pelo status efetivo (`effective_subscription_status`, expira por data); gravações são barradas no banco e o layout autenticado mostra "Assinatura necessária" — dados nunca são apagados.
- Planos/limites/recursos são dados (`plans.limits/features` jsonb) editados no Painel da Plataforma; gateway de pagamento fica atrás de `PaymentGateway` + `/api/public/billing/webhook/$gateway` (idempotente via `gateway_events`) — troca de provedor sem tocar a lógica do app.
- Regras de geometria/CNC/nesting/pós: ver src/lib/cnc/AGENTS.md.
- Nesting 3D machining volume is constructed in a visualization-only geometry module; manufacturing exports keep their existing independent pipeline to avoid changing production data.
- Nesting laminate UVs use physical sheet coordinates; texture rotation applies only catalog bitmap orientation and calibration, never placement rotation again, to preserve grain continuity without modifying manufacturing grain.
- Company modules/limits: superadmin-managed `organizations.features/limits` override the plan; `org_limit` enforces limits in the database (including `max_machines`). Navigation always displays every module; `src/lib/modules.ts` maps routes for the authenticated layout to show an unavailable-module notice instead of restricted content. Missing definitions allow access.
- Barra de etapas do lote (AppShell) deriva só de peças/nesting/stale do store — sem estado próprio.
- Public assembly uses the shared scanner's compact mode and changes selection only on QR detection; keeping camera state and camera framing independent prevents scans from closing the feed or hiding other modules.
- Shared assembly hides doors and fronts by explicit imported names through viewer indices only; scanning one restores their visibility so QR selection remains visible without changing stored scenes or production data.
- Resolve 3D appearance through scene-appearance using original references or unambiguous catalog names; embed bounded raster copies in shared scenes, never private signed URLs, so public assembly remains independent of private catalog access.
- Felder workbook metadata is resolved only by the F4G sheet adapter, with raw numeric cells and duplicate-program rejection; F4G remains authoritative for machining geometry, and undocumented placement codes never determine grain.
- Apply authorized Felder marking defaults only inside the F4G import adapter, retaining raw-command audit metadata; downstream production uses the normalized blind operation rather than replaying ambiguous source commands.
- Felder per-piece label project metadata lives on Piece, not machining operations; label generation uses it only for F4G origins, preserving other importers and empty-operation pieces.
- Multi-PDF imports use the browser-side PDF batch adapter and commit pieces once; validate each file against its own header and aggregate every blocking issue to preserve mixed-material batches safely.
- Biblioteca de texturas: os cartões são agrupados em pastas por importador (Felder F4G, SMART/Gabster .rhex, JSON padrão, Planilha CSV, DXF, PDF/Promob, Outras). A pasta vem da extensão do `origin.file` das peças do projeto aberto (`importerFolderForFile` em material-textures.ts); texturas sem material correspondente no projeto ficam em "Outras texturas". Por quê: cada importador traz nomes de materiais próprios e o usuário organiza o catálogo por origem.
- Same-size grouping (`groupSameSizeMaterials`): selected materials pack same-size copies as row blocks (with GAP) in MaxRects and explode them before consolidation; contour lots and other materials keep the normal search.
- Sheet clearance validation uses the project's configured margin, matching nesting geometry instead of imposing a separate fixed threshold.
- F4Integrate through-hole Outfit reference auditing reuses face-A evidence and imported toolchain snapshots only; audit rows never enter machining or pilot generation, keeping documentary comparisons independent of production authorization.
- Format4 all-through study auditing reads detached original Piece snapshots before face decisions, emits CSVs independently of operational gates, and never feeds machining or projects unconfirmed faces — this preserves documentary completeness without inventing CNC semantics.
- Assembly contact lines use a pure visualization-only oriented-box face intersection module with AABB broad phase and cached display-state results; depth-tested batched lines skip walls/unsupported shapes, preserving imported contours and manufacturing exports.
- SCM iCut reference filename validation is shared by the upload UI and pure tests; the pilot serializer remains separate from CNC exporters so validation cannot authorize machine execution.
- Complete project ZIP contains only CHAPAS_TAP, ETIQUETAS_PDF and PLANO_DE_CORTE_PDF; production-documents.ts builds real PDFs from existing SVGs, package plans force no banding and null TAPs block the archive. Standalone CSV/DXF/report exports stay separate.
