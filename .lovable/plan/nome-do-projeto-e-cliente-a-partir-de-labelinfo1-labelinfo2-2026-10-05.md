# Nome do projeto e cliente a partir de LabelInfo1/LabelInfo2

## Verificação
A importação do lote Felder (.f4g + planilha) já lê essas colunas:

- **LabelInfo1** (`projeto="576932-Mesa Noite Ripada"`) → preenche o **Nome do projeto**.
- **LabelInfo2** (`cliente="Carlos Bordin"`) → preenche o **Cliente**.

Regra atual (ImportPanel.tsx): os campos do projeto só são preenchidos quando estão **vazios** — dados digitados manualmente nunca são sobrescritos. Um aviso na tela mostra o projeto e o cliente identificados.

## O que será feito
Nenhuma alteração de código — o comportamento pedido já existe. Validação:

1. Reimportar um lote (ex.: Talita_Parte_I.xls ou lote-felder.xls) com os campos Nome do projeto e Cliente vazios.
2. Conferir na tela Projeto que os campos foram preenchidos e que o aviso "Projeto: … — Cliente: …" aparece no resumo da importação.

## Opcional (só se você pedir)
- Preencher também quando os campos já tiverem valor (sobrescrever).
- Gravar projeto/cliente por peça nas etiquetas, em vez de só no projeto.
