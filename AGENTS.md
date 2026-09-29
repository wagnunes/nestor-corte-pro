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

- A prévia de profundidade DXF usa os registros do builder do R12 para não divergir da saída.
- O .TAP nasce do nesting em src/lib/cnc/cnc/ (mapper → gerador → pós → validador), nunca do DXF.
- Retângulos no .TAP usam quatro retas compensadas; arcos ficam para geometrias circulares.
- Recortes (05_RECORTES, tipo RECESS) comportam-se como recorte interno no .TAP: contorno com compensação para dentro, corte passante, usinado antes do corte externo (operation-mapper.ts kindOf).
- Furo Ø35 mm: configurável via CncSettings.hole35Mode — "BORE" (padrão, interpolado com fresa) ou "DRILL" (broca caneco Ø35); demais diâmetros usam a broca de mesmo diâmetro (operation-mapper.ts).
- A comparação do recorte usa `CncOperation.nominalPaths` do mapper da trajetória compensada.
- A medição usa coordenadas reais da chapa (mm) e geometria CNC só para encaixe; nunca altera o `.TAP`.
- A aba CNC usa console claro: simulação em largura total e configurações abaixo — prioriza leitura sem alterar `.TAP`.
- Telas: ribbon superior, Space Grotesk/DM Sans, tokens técnicos e tema escuro. Etiquetas: mesmo SVG com offsets X/Y em mm na prévia/impressão — evita divergência.
- Chapas, Etiquetas, Orçamento e Configurações ficam no ribbon superior, não na navegação lateral — concentra as ações de produção, saída e sistema no cabeçalho.
- Chapas em mm: origem inferior-esquerda, X+ direita, Y+ cima e Z+ acima da mesa; Y só se inverte no SVG/canvas. Chapa padrão vertical X=1840, Y=2740; importações orientam o lado menor em X, e planos antigos exigem recálculo — evita exportação espelhada ou desatualizada.
- Veio sempre no eixo Y da chapa: peças importadas com veio horizontal são giradas 90° com operações/contorno/fitas; planos salvos são migrados e recalculados; nesting e edição manual proíbem 90°/270° — evita qualquer peça com seta de veio fora do eixo Y.
- Chapas usam o nome exato do material importado + sequência de dois dígitos por material/espessura; nunca CHAPA_###.

- Projetos, peças e nesting persistem no Supabase (projects/project_pieces/nesting_results, jsonb, RLS por user_id) via server fns com requireSupabaseAuth; localStorage fica como rascunho — evita perder geometria e isola dados por usuário.
- Telas de produção ficam em src/routes/_authenticated/ (AppShell no layout); /auth e /reset-password são públicas.
