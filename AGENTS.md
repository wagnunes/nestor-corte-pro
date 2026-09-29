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
- Medição usa coordenadas reais da chapa em mm; geometria CNC só encaixa, sem alterar .TAP.
- CNC: console claro, simulação em largura total, configurações abaixo, sem alterar .TAP.
- Telas: ribbon superior, Space Grotesk/DM Sans, tokens técnicos, tema escuro. Etiquetas usam mesmo SVG e offsets X/Y em prévia/impressão.
- Chapas, Etiquetas, Orçamento e Configurações ficam no ribbon superior.
- Chapas: origem inferior-esquerda, X+ direita, Y+ cima, Z+ acima da mesa; inverter Y só no SVG/canvas. Padrão X=1840, Y=2740; importações alinham lado menor a X, planos antigos recalculam.
- Veio sempre em Y: importadas horizontais giram 90° com operações/contorno/fitas; planos salvos migram e recalculam; nesting e edição manual vedam 90°/270°.
- Chapas: nome exato do material + sequência de dois dígitos por material/espessura, nunca CHAPA_###.

- Projetos, peças e nesting persistem no Supabase (projects/project_pieces/nesting_results, jsonb, RLS por user_id) via server fns com requireSupabaseAuth; localStorage fica como rascunho — evita perder geometria e isola dados por usuário.
- Telas de produção ficam em src/routes/_authenticated/ (AppShell no layout); /auth e /reset-password são públicas.
- /auth e AppShell usam os mesmos SVGs Nestor; tokens da marca ficam escopados em .nestor-auth/.app-workbench e .cnc-page mantém console claro para preservar contraste técnico.
- Sobras ficam na tabela offcuts (RLS por user_id) via src/lib/offcuts.functions.ts; runNesting recebe sobras e as usa antes das chapas inteiras (NestedSheet.offcutId) — reaproveitamento com baixa ao salvar o projeto.
