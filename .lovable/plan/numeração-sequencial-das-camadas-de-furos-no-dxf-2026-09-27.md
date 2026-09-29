# Numeração sequencial das camadas de furos no DXF

## Objetivo
No visualizador/exportação DXF, as camadas de furos passam a ser numeradas em sequência a partir de 02, na ordem dos pares diâmetro/profundidade encontrados na chapa:

```text
02_FUROS_D15_P13
03_FUROS_D35_P13
04_FUROS_D8_P5
...
```

As demais camadas permanecem fixas como estão hoje (03_RASGOS, 04_CANAIS, 05_RECORTES, etc.), mesmo que o número coincida com uma camada de furo — decisão confirmada pelo usuário.

## Mudanças

### `src/lib/cnc/dxf.ts`
1. **Mapa de numeração por chapa**: o builder faz uma primeira passagem pelas operações de furo da chapa, coleta os pares distintos (diâmetro, profundidade), ordena (diâmetro, depois profundidade; "SEM" por último) e atribui números sequenciais começando em 02.
2. **`layerNameForOperation(op, holeIndex?)`**: recebe o mapa de numeração; furos viram `NN_FUROS_D<d>_P<p>` com `NN` = número sequencial (2 dígitos, zero à esquerda). Sem mapa (uso isolado), mantém `02_FUROS_...` como fallback.
3. **`baseLayerOf`**: reconhece qualquer camada `NN_FUROS...` (regex `^\d+_FUROS`) como base `02_FUROS`, preservando Z = −profundidade e cores.
4. **`allLayers()`**: insere as camadas dinâmicas de furo (qualquer prefixo numérico + `_FUROS`) logo após `02_FUROS`, já em ordem sequencial.
5. **Cores**: camadas dinâmicas de furo herdam a cor 1 (vermelho) da base `02_FUROS`.

### Pontos afetados (sem mudança de comportamento além do nome)
- Prévia de profundidade (`depthPreview`) — usa o mesmo builder, então reflete os novos nomes automaticamente.
- Exportação .TAP — não depende dos nomes de camada DXF (gera a partir do nesting); inalterada.
- Testes em `src/lib/cnc/__tests__` que afirmam nomes `02_FUROS_D...`: atualizar para a nova numeração e adicionar caso com 2+ pares D/P verificando 02, 03, 04...

## Verificação
- `bunx tsgo --noEmit` e `bunx vitest run` passando.
- Conferir no navegador a prévia de Z em Relatórios/DXF com uma chapa contendo furos de diâmetros/profundidades diferentes, confirmando a sequência 02, 03, 04...
