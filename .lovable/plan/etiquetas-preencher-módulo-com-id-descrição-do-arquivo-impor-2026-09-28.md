# Etiquetas: preencher "Módulo" com ID + descrição do arquivo importado

## Diagnóstico (confirmado nos arquivos enviados)
- Promob/BETOI (CSV e JSON): o arquivo traz o ID do módulo na coluna **ESTRUTURA** (ex.: 1411) e a descrição em **MODULO_DESC**. O leitor atual procura colunas `MODULO` / `MODULO_DESCRICAO`, que não existem — por isso a linha Módulo sai "—".
- SMART/Gabster (.rhex): o ID vem de `LabelData.smart_03` ("Estrutura", ex.: 4272) / `Module`. Não há descrição de módulo separada no arquivo; hoje o sistema usa o rótulo "Estrutura" como descrição por engano (`smart_03.Description` é o nome do campo, não do módulo).

## Mudanças
1. `promob.ts` (CSV e JSON): ler ID de `ESTRUTURA` (fallback `MODULO`) e descrição de `MODULO_DESC` (fallback `MODULO_DESCRICAO`).
2. `rhex.ts`: ID = `smart_03.Value` ou `Module`; descrição = campo de LabelData cujo rótulo seja "Módulo"/"Descrição do módulo" se existir; nunca usar o nome do campo ("Estrutura") como descrição. Sem descrição → só o ID.
3. Etiqueta continua no formato `Módulo: <ID> - <descrição>`; ausente = "—" (nunca inventar).
4. Testes: CSV/JSON BETOI com ESTRUTURA+MODULO_DESC e .rhex sem descrição.

Observação: é preciso reimportar os arquivos para as peças já carregadas receberem o módulo.
