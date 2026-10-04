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
- Medição usa mm reais; CNC só encaixa e metadados de passada só servem à simulação, sem alterar .TAP.
- CNC: console claro, simulação em largura total, configurações abaixo, sem alterar .TAP.
- Telas: ribbon superior, Space Grotesk/DM Sans, tokens técnicos, tema escuro. Etiquetas usam mesmo SVG e offsets X/Y.
- Chapas, Etiquetas, Orçamento e Configurações ficam no ribbon superior.
- Chapas: origem inferior-esquerda, X+ direita, Y+ cima, Z+ acima da mesa; inverter Y só na tela. Padrão X=1840, Y=2740; importações alinham lado menor a X, planos antigos recalculam.
- Veio sempre em Y: importadas horizontais giram 90° com operações/contorno/fitas; planos salvos recalculam; edição manual veda 90°/270°.
- Chapas: nome exato do material + sequência de dois dígitos por material/espessura, nunca CHAPA_###.

- Projetos, peças e nesting persistem no Supabase (jsonb, RLS por user_id) via server fns autenticadas; localStorage é rascunho.
- Telas de produção ficam em src/routes/_authenticated/ (AppShell no layout); /auth e /reset-password são públicas.
- /auth e AppShell usam os mesmos SVGs Nestor; tokens da marca ficam escopados em .nestor-auth/.app-workbench e .cnc-page mantém console claro para preservar contraste técnico.
- Sobras têm RLS por user_id; runNesting as usa antes de chapas inteiras, com baixa ao salvar.
- Nesting: lote no visor à esquerda, peça selecionada/ajustes à direita, sem barra esquerda; coordenadas locais. Plano, DXF, CNC: três colunas; zoom não afeta exportações.
- Texturas do Nesting vêm do catálogo privado por nome exato normalizado do material, só nas peças; manter fundo da chapa neutro e exportações independentes da visualização.
- Nesting avançado = busca local determinística sobre as 20 combinações, aceitando só melhorias; ordem do .TAP refinada por 2-opt/Or-opt dentro de cada grupo ferramenta/prioridade, sem mudar geometria.
- Prévia animada CNC deriva ordem e categorias de `SheetTapResult.moves` emitidos junto com o .TAP, sem reinterpretar DXF nem alterar o pós-processador, para que a conferência reflita o arquivo exportável.
- Prévia CNC converte movimentos do referencial do ponto zero capturado em `SheetTapResult` para coordenadas físicas da chapa apenas ao desenhar; operações e peças já são físicas e leituras X/Y continuam no referencial do arquivo — evita percursos espelhados na tela sem mudar o .TAP.
- Ponto zero da chapa: `CncSettings.sheetOrigin` (bl/br/tl/tr, padrão bl) vale para todo o projeto; ao reprocessar, o nesting reorienta fisicamente peças para o canto escolhido (tr gira 180° quando permitido), mantendo coordenadas internas e DXF na origem inferior esquerda; o .TAP converte X/Y só na emissão (`transformForOrigin`), troca G2↔G3 ao espelhar um eixo e registra o canto no cabeçalho — evita dupla conversão.
- Encaixe por contorno usa geometria física compartilhada com DXF/CNC e Clipper para testar GAP, inclusive somente vazios de recortes internos comprovadamente passantes; o retângulo permanece como limite de dimensões e fallback para contornos ausentes/inválidos — evita colisões e geometrias inventadas.
- Plano e PDF compartilham o mesmo SVG, usando a geometria física do DXF para contorno, rotação e recortes passantes — evita divergência entre visualização e impressão.
- Pós-processadores .pp do Vectric/Aspire são parseados em `src/lib/cnc/cnc/vectric-pp.ts` (blocos begin/VAR/POST_NAME) e viram um `PostProcessor` comum; o Raizen embutido segue byte a byte idêntico e a validação específica dele só roda quando ele é o ativo — evita divergência entre pós e regressão no padrão de fábrica.
- Pós importados são salvos no projeto (`CncSettings.customPosts` + `activePostId`); a extensão do arquivo exportado vem do pós ativo (`FILE_EXTENSION`), não é fixa em .tap.
- Conjuntos de ferramentas por máquina ficam na tabela `tool_presets` (jsonb, RLS por user_id) via server fns autenticadas, separados dos perfis de máquina locais — permitem trocar só a lista de ferramentas entre equipamentos e dispositivos.
- Sinal das coordenadas é por pós (`CustomPost.negativeCoords`, padrão negativo para nomes TURBO_DUO; Raizen positivo): no modo negativo o .TAP só desloca X/Y para o canto escolhido (`toMachineXY`), sem espelhar nem trocar G2/G3; limites do pós e simulação usam a mesma conversão — evita fresa no lado oposto da chapa.
- Logos dos perfis CNC são associados pela marca no nome da máquina ou no início do nome do perfil, sem exigir igualdade exata — perfis com descrição adicional preservam a identidade visual sem alterar dados salvos.
- Perfis de máquina Raizen e Mach Duo são permanentes (builtin em `profiles.ts`): sempre presentes mesmo vazios, nunca excluídos — só a configuração é limpa; cada marca aceita vários perfis nomeados.
