# Ler planilha Excel real (.xls/.xlsx) junto com os .f4g

A planilha "Talita_Parte_I.xls" é um Excel binário de verdade (a versão anterior era texto com extensão .xls). As colunas são as mesmas (Material, ProgramName, Quantity, Length, Width, LabelInfo1..10), então só falta saber abri-la.

## O que muda para você
- No cartão Programas Felder, selecione a planilha (.xls ou .xlsx, binária ou texto) junto com os .f4g.
- Cada peça recebe material (ex.: BETON MATT ARAUCO18), nome ("194-Lateral"), quantidade, módulo, cliente e projeto, como já acontece com a planilha em texto.
- Lotes com várias abas são lidos por completo.

## Detalhes técnicos
- Adicionar dependência `xlsx` (SheetJS), carregada sob demanda só no navegador.
- `f4g-sheet.ts`: separar o parser em `parseF4gSheetRows(rows: string[][])`; `parseF4gSheet(text)` passa a usá-lo (TSV), e nova `parseF4gSheetWorkbook(bytes)` converte todas as abas via `sheet_to_json({header:1, raw:false})` e reutiliza o mesmo parser.
- `ImportPanel.tsx`: quando `isBinaryExcel(bytes)` for verdadeiro, usar `parseF4gSheetWorkbook` em vez de recusar/avisar.
- Teste com fixture `Talita_Parte_I.xls`: 428 linhas, 225021 → material "BETON MATT ARAUCO18", Length 2385, Width 80, peca "194-Lateral".
