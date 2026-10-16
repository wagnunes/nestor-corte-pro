# Ler material e espessura do cabeçalho do PDF SketchCut

## Causa
No PDF do SketchCut, os valores ficam numa linha acima dos rótulos:

```text
beige_matt     15 mm                    SketchCut
Material:                    Espessura:
```

O leitor só procura o texto depois de "Material:". Ali não há nada, então o material fica "NÃO INFORMADO". A espessura depende de achar "15 mm" na mesma leitura, o que nem sempre acontece.

## Correção
1. **Linha de valores do cabeçalho**: antes da tabela, procurar a linha que tem `<nome> <número> mm`, por exemplo "beige_matt 15 mm". O texto antes do número vira o material e o número vira a espessura. Palavras como "SketchCut" e rótulos ("Ordem", "Data") são descartados.
2. **Rótulo vazio**: quando "Material:" ou "Espessura:" vierem sem valor, usar a linha de valores logo acima em vez de deixar o campo em branco.
3. **Só no cabeçalho**: a busca para na linha de títulos da tabela (# / Compr. / Largura). Assim, um "mm" que apareça no nome de uma peça não é confundido com a espessura.
4. Material e espessura passam para todas as peças (colunas Material e Esp. em Peças) e para a chapa. Se não forem encontrados, continuam como "NÃO INFORMADO".

## Testes
Novo caso em `pdf-import.test.ts` com as linhas reais do arquivo `peças_falta_beige_matt3`. Resultado esperado: material "beige_matt", espessura 15 em todas as peças. Os testes atuais continuam passando.

## Detalhes técnicos
- Ajustar o primeiro laço de `parsePdfPieceList` em `src/lib/cnc/pdf-import.ts`. Ele deve parar na linha de títulos (`isHeaderRow`/regex `Compr.*Largura`) e usar o fallback `^\s*([A-Za-zÀ-ú][\w À-ú.\-]*?)\s+(\d{1,2}(?:[.,]\d)?)\s*mm\b`.
- Conferir que o recorte do cabeçalho em `ocrHeaderLines` cobre a primeira linha da página, onde ficam os valores.
