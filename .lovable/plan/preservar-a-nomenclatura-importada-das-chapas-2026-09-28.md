# Preservar a nomenclatura importada das chapas

## Objetivo

Nomear cada chapa com o texto exato do material recebido no arquivo, seguido apenas da sequência daquela mesma referência:

- `Madeiras Bold Carvalho Mel 15mm 01`
- `Madeiras Bold Carvalho Mel 15mm 02`
- `Branco TX Ultra 15mm 01`
- `Branco TX Ultra 15mm 02`
- `Madeiras Bold Carvalho Mel 18mm 01`

O sistema não exibirá nem usará nomes genéricos como `CHAPA 001` ou `CHAPA_001` quando a nomenclatura importada estiver disponível.

## Alterações

1. **Identidade da chapa**
   - Acrescentar ao resultado do nesting um nome de chapa derivado do `material` importado, preservando integralmente maiúsculas, minúsculas, espaços, palavras e espessura.
   - Numerar separadamente dentro de cada nomenclatura importada: a primeira chapa de cada material recebe `01`, a segunda `02` e assim por diante.
   - Não reconstruir o nome a partir de códigos internos nem concatenar novamente uma espessura que já esteja no texto importado.
   - Usar `NÃO INFORMADO` somente quando o arquivo realmente não fornecer nomenclatura.

2. **Aplicação em todas as telas**
   - Substituir o rótulo genérico pela nomenclatura completa no visualizador de nesting, seletor de chapa, tela Chapas, plano de corte, etiquetas, DXF e simulador/exportação CNC.
   - Manter índice interno apenas para ordenação e vínculos; ele não substituirá o nome operacional importado.

3. **Aplicação nas exportações**
   - Usar a nomenclatura completa nos nomes dos arquivos DXF, TAP, SVG e no ZIP/relatórios de produção.
   - Preservar o texto importado; para nome de arquivo, alterar somente caracteres que o sistema operacional não permite, sem substituir o nome por código genérico.
   - Atualizar mensagens de validação e auditoria para identificar a chapa pela mesma nomenclatura.

4. **Compatibilidade e validação**
   - Tratar planos já salvos que ainda não tenham o novo campo, calculando o nome a partir do material preservado no próprio nesting.
   - Adicionar testes para materiais iguais em várias chapas, materiais diferentes com a mesma espessura e o mesmo material em espessuras diferentes.
   - Reimportar o arquivo enviado e confirmar especificamente as sequências `Madeiras Bold Carvalho Mel 15mm 01/02`, `Branco TX Ultra 15mm 01/02` e `Madeiras Bold Carvalho Mel 18mm 01` nas telas e saídas.

## Detalhes técnicos

- A numeração será calculada por grupo de material importado e espessura, não pelo índice global atual de `NestedSheet`.
- Um único formatador central fornecerá o nome da chapa para evitar diferenças entre tela, etiqueta, plano, DXF e TAP.
- Os parsers continuarão responsáveis por conservar `Piece.material`; o nesting apenas associará a sequência da chapa ao valor importado.
