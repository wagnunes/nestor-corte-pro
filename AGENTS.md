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

- Prévia DXF usa registros do builder R12 para coincidir com a saída.
- .TAP vem do nesting (mapper → gerador → pós → validador), nunca do DXF; retângulos têm quatro retas compensadas e arcos são circulares.
- RECESS/05_RECORTES no .TAP: compensação interna, corte passante antes do externo; comparar via `CncOperation.nominalPaths`.
- Ø35: `hole35Mode` BORE padrão ou DRILL; outros furos usam broca do diâmetro correspondente.
- Medição usa mm reais; CNC só encaixa; passadas só na simulação, sem alterar .TAP. CNC: console claro, dados laterais, trajetória central, configurações em guia.
- Telas: ribbon superior, Space Grotesk/DM Sans, tokens técnicos, tema escuro. Etiquetas usam mesmo SVG e offsets X/Y. Chapas, Etiquetas, Orçamento e Configurações ficam no ribbon.
- Chapas: origem inferior-esquerda, X+ direita, Y+ cima, Z+ acima da mesa; inverter Y só na tela. Padrão X=1840, Y=2740; importações alinham lado menor a X, planos antigos recalculam.
- Veio sempre em Y: importadas horizontais giram 90° com operações/contorno/fitas; planos salvos recalculam; edição manual veda 90°/270°.
- Chapas: nome exato do material + sequência de dois dígitos por material/espessura, nunca CHAPA_###.

- Projetos, peças e nesting persistem no Supabase (jsonb, RLS por user_id) via server fns autenticadas; localStorage é rascunho.
- Telas de produção ficam em src/routes/_authenticated/ (AppShell no layout); /auth e /reset-password são públicas.
- /auth e AppShell usam os mesmos SVGs Nestor; tokens da marca ficam em .nestor-auth/.app-workbench e .cnc-page mantém console claro para contraste técnico.
- Sobras têm RLS por user_id; runNesting as usa antes de chapas inteiras, com baixa ao salvar.
- Nesting: lote no visor à esquerda, peça selecionada/ajustes à direita, sem barra esquerda; coordenadas locais. Plano, DXF, CNC: três colunas; zoom não afeta exportações.
- Texturas do Nesting vêm do catálogo privado por nome exato normalizado do material, só nas peças; manter fundo da chapa neutro e exportações independentes da visualização.
- Nesting avançado = busca local determinística sobre as 20 combinações, aceitando só melhorias; ordem do .TAP refinada por 2-opt/Or-opt dentro de cada grupo ferramenta/prioridade, sem mudar geometria.
- Prévia animada CNC deriva ordem e categorias de `SheetTapResult.moves` emitidos com o .TAP, sem reinterpretar DXF nem alterar o pós; ao desenhar, converte movimentos do referencial do ponto zero para coordenadas físicas da chapa — evita percursos espelhados sem mudar o .TAP.
- Ponto zero da chapa: `CncSettings.sheetOrigin` (bl/br/tl/tr, padrão bl) vale para todo o projeto; ao reprocessar, o nesting reorienta fisicamente peças para o canto escolhido (tr gira 180° quando permitido), mantendo DXF na origem inferior esquerda; o .TAP converte X/Y só na emissão (`transformForOrigin`), troca G2↔G3 ao espelhar um eixo e registra o canto no cabeçalho — evita dupla conversão.
- Encaixe por contorno usa geometria física compartilhada com DXF/CNC e Clipper para testar GAP, inclusive só vazios de recortes internos passantes; o retângulo é limite de dimensões e fallback para contornos ausentes/inválidos — evita colisões e geometrias inventadas.
- Plano e PDF compartilham o mesmo SVG, usando a geometria física do DXF para contorno, rotação e recortes passantes.
- Vectric .pp vira PostProcessor comum: sem FOOTER, emite só registros declarados e resolve dimensões da chapa real, bloqueando valores ausentes para não inventar comandos. Raizen permanece byte-idêntico com validação exclusiva; posts ficam no projeto e a extensão vem de FILE_EXTENSION.
- Conjuntos de ferramentas por máquina ficam na tabela `tool_presets` (jsonb, RLS por user_id) via server fns autenticadas, separados dos perfis de máquina locais.
- Sinal das coordenadas é por pós (`CustomPost.negativeCoords`, padrão negativo para nomes TURBO_DUO; Raizen positivo): no modo negativo o .TAP só desloca X/Y para o canto escolhido (`toMachineXY`), sem espelhar nem trocar G2/G3; limites do pós e simulação usam a mesma conversão.
- Logos de perfis CNC casam pela marca no nome da máquina ou início do perfil, sem igualdade exata — preserva a identidade sem alterar dados.
- Built-in machine profiles may be renamed or deleted with tombstones; brand-managed profiles remain until changed in Machines — this respects operator control without recreating deleted entries.
- Perfis permanentes de marcas cadastradas vêm da tabela `machine_brands` (logo no bucket privado `machine-logos`, RLS por user_id) e são mesclados aos perfis locais por `brandId` — marcas fixas no código continuam como fallback.
- CNC settings edits update the selected profile by ID and the current project together; unselected settings affect only the project — this prevents cross-machine configuration leakage.
- PWA: vite-plugin-pwa generateSW (NetworkFirst para páginas, sem navigateFallback) registrado só por src/lib/pwa.ts, recusado em dev/preview/iframe — evita cache obsoleto no editor.
- Multiempresa: todo dado de produção tem `organization_id` (default/trigger `user_org_id()`), RLS por empresa via funções security definer (`can_write_org`, `org_has_access`); papéis ficam em `organization_members`, super admin em `platform_admins` — nunca no perfil, evita escalação de privilégio.
- Assinatura controla acesso pelo status efetivo (`effective_subscription_status`, expira por data); gravações são barradas no banco e o layout autenticado mostra "Assinatura necessária" — dados nunca são apagados.
- Planos/limites/recursos são dados (`plans.limits/features` jsonb) editados no Painel da Plataforma; gateway de pagamento fica atrás de `PaymentGateway` + `/api/public/billing/webhook/$gateway` (idempotente via `gateway_events`) — troca de provedor sem tocar a lógica do app.
