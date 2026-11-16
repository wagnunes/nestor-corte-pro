# Diagnóstico e correção — botão Ocultar portas e frentes (3D público HTTPS)

**Data:** 16/11/2026. **Escopo:** Nestor Corte Pro, rota pública `/montagem/$token`. O exportador F4Integrate continua fora do escopo.

## Falha observada e evidência real

Na versão anterior, `doorAndFrontIndices` buscava nomes genéricos `porta/frente` ou a sequência `int_ftr`. Essa regra ignorava os códigos reais `frt` presentes nos ambientes Promob importados.

Foi feita **consulta agregada e somente leitura** no banco Nestor Corte Pro, tabela `public.shared_scenes`, examinando as arrays `scene.parts`. Não foram alterados dados nem expostos tokens de compartilhamento, nomes de clientes ou IDs de ambientes:

- 33 ambientes públicos existentes; 5.497 componentes registrados.
- 489 peças possuem a sequência `frt` como token independente no campo `name`, distribuídas por 24 ambientes. **Nenhuma é parede.**
- Nenhum componente possui token `ftr` no nome e nenhum tem `ftr` na descrição.
- Nenhum componente tinha as palavras literais `porta` ou `frente` em nome/descrição.
- Exemplos de nomes originais realmente observados: `lNT-frt_18mm_4l`, `lNT-031_frt_18mm_4l`, `aca_ilu_15mm_frt_4la`.
- Outros nomes igualmente frequentes mas **não identificados como frentes**: `lNT-031_int_15mm_4l`, `lNT-cai_15mm_4l`, `lNT-pnl_18mm_4l`, `lNT-fnd_06mm_sla`.

`frt` (FRente) é o padrão efetivamente salvo para essas peças. O código `ftr` foi mantido como alias para outras variantes de origem. **Não se deve ocultar toda peça iniciada por lNT/INT**, pois muitas são divisórias, painéis, caixas ou fundos.

## Regras aplicadas

1. `doorAndFrontIndices(parts)` marca `frt` / `ftr` somente como **token delimitado por hífen, underscore, espaço ou outro separador**, sem exigir `INT` literal nem confundir letras dentro de outras palavras.
2. Continua reconhecendo `porta` e `frente` escritos explicitamente, com variantes de plural, maiúsculas/minúsculas, acentos e separadores.
3. Nunca classifica `kind="parede"` como porta/frente, nem faz inferências por dimensões, material, cor ou posição.
4. O botão da rota pública mostra o número de peças classificadas: `Ocultar portas e frentes (N)` / `Mostrar portas e frentes (N)`.
5. Ao ocultar uma frente que esteja selecionada, limpa a seleção e o estado de foco. A busca de uma etiqueta QR Code continua podendo revelar a peça específica.
6. O nome funcional apresentado no rodapé também usa `Frente` para códigos `frt/ftr`.
7. As peças existentes já contêm esses códigos no `name` salvo; a correção pode operar sobre links existentes **sem migração do banco e sem reimportar cenas**, após publicação da nova versão web.

## Verificação

- Teste sintético da função de classificação: 11 casos de portas/frentes/peças estruturais/parede — todas as 11 expectativas satisfeitas.
- Testes Vitest de regressão adicionados em `shared-scene.test.ts` e `functional-part-name.test.ts`. A suíte completa ainda depende de execução de CI.
- Uma consulta SQL agregada constatou **489 candidatas com `frt` em 24 cenas**; isso confirma a relevância da nova regra, mas não constitui inspeção visual individual das 489 peças.
- O renderizador `Ambiente3DViewer` já omite índices em `hidden`; não foi necessário alterar geometria nem estados do arquivo Promob.

**Publicação:** alteração feita no GitHub; não afirmar funcionamento no HTTPS hospedado até confirmar que a nova versão foi publicada. O commit não implica necessariamente deploy no domínio.
