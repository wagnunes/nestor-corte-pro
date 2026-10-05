# Importação em lote de CSV e PDF

## Objetivo
Permitir selecionar ou arrastar vários arquivos de uma vez em todos os cartões da área "Importar arquivos". Hoje JSON, RHEX e .f4g já aceitam lote; CSV e PDF aceitam apenas um arquivo.

## O que muda

### 1. Cartão CSV aceita vários arquivos
- Arquivos no formato Promob/Corte Certo são detectados e importados direto, consolidados em uma única lista de peças.
- Arquivos CSV genéricos são lidos com o mapeamento automático de colunas; se algum arquivo não tiver colunas reconhecíveis, ele abre no painel de mapeamento manual (como hoje) para conferência antes de importar.
- A chapa/material do primeiro arquivo Promob válido é aplicada ao projeto, como já ocorre na importação única.

### 2. Cartão PDF aceita vários arquivos
- Cada PDF é lido em sequência, com o status "Lendo PDF…" mostrando o arquivo atual (ex.: "Lendo PDF 2 de 4: armario.pdf").
- As peças de todos os PDFs são consolidadas em uma única importação.
- A validação pós-OCR roda sobre o conjunto consolidado; se algum arquivo não tiver tabela de peças reconhecível, ele é informado como erro sem interromper os demais.

### 3. Mensagens
- Toasts de sucesso informam o total: "Lote de N arquivos consolidado: X peças."
- Arquivos inválidos aparecem como erro individual e não abortam o lote.

## Detalhes técnicos
- Alterações concentradas em `src/components/cnc/ImportPanel.tsx`: novos `handleCsvFiles` e `handlePdfFiles` (loop assíncrono sobre `File[]`), cartões CSV e PDF passam a usar `multiple` + `onFiles`.
- Reuso dos parsers existentes (`parseCsv`/`isPromobCsv`/`parsePromobCsv`, `extractPdfLines`/`parsePdfPieceList`, `validateOcrImport`) — nenhuma regra de interpretação muda.
- `setPieces` chamado uma única vez por lote, com todas as peças consolidadas.
- Testes: cobrir consolidação de lote CSV (Promob + genérico) e PDF com arquivo inválido no meio.

## Fora de escopo
- Nenhuma mudança nos cartões JSON/RHEX/.f4g (já aceitam lote).
- Nenhuma mudança de layout da tela.
