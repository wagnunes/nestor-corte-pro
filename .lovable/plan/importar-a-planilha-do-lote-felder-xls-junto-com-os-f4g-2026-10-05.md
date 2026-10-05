# Importar a planilha do lote Felder (.xls) junto com os .f4g

## O que a planilha traz
O arquivo `Nesting - 576932-Carlos_Mesa_Noite2.xls` é um texto separado por tabulação, com uma linha por programa:
- **Material**: BRANCO15, BRANCO18, BRANCO6, FRAPE ARAUCO18.
- **ProgramName**: o nome do .f4g (ex.: `219567.f4g`), que liga cada linha ao seu arquivo.
- **Quantity**, **Length** e **Width**.
- **LabelInfo1–10**: projeto, cliente, Id, peça (nome), dimensão, chapa, obs, mod (módulo), programaa e programab.

## O que será feito
1. O cartão **"Programas Felder (.f4g)"** passa a aceitar também a planilha `.xls` (ou `.txt`/`.tsv` no mesmo formato), selecionada junto com os .f4g.
2. Cada linha da planilha é ligada ao .f4g de mesmo nome. A peça recebe:
   - material da coluna **Material** (ex.: BRANCO15), em vez de "NÃO INFORMADO";
   - nome da peça (ex.: "1198750-Lateral Dir F0.45T0.45");
   - quantidade da planilha;
   - módulo, cliente, projeto e observação para as etiquetas.
3. A geometria (medidas, furos e canal) continua vindo do .f4g. A espessura vem do cabeçalho do .f4g.
4. Divergências são avisadas, e nada é inventado:
   - a linha da planilha não tem .f4g correspondente;
   - o .f4g não aparece na planilha (a peça entra só com os dados do .f4g);
   - Length/Width da planilha diferem do .f4g (vale a medida do .f4g).
5. Se a planilha tiver projeto e cliente, eles preenchem os campos do projeto apenas quando esses campos estiverem vazios.
6. Os códigos de fita no nome da peça (F0.45, T0.45, E0.45, D0.45) ficam como texto e **não** marcam as bordas automaticamente. Falta a regra confirmada de qual aresta corresponde a cada letra.

## Detalhes técnicos
- Novo `src/lib/cnc/f4g-sheet.ts` com a função pura `parseF4gSheet(text)`. Ela lê o cabeçalho, as linhas em TSV e os pares `chave="valor"` de LabelInfo, e devolve as linhas indexadas pelo ProgramName normalizado (sem extensão, sem diferenciar maiúsculas).
- Nova função `mergeF4gWithSheet(piece, row)`, que preenche material, name, quantity, `module.number` e `module.description`, e guarda obs/cliente/projeto em `metadata` da origem. Medidas e operações do .f4g não são alteradas.
- `ImportPanel.tsx`: aceita `.f4g,.xls,.tsv,.txt` no mesmo seletor e processa a planilha antes dos .f4g. Os avisos aparecem no resumo da importação.
- Uma planilha .xls binária de verdade (formato Excel) é recusada com mensagem clara. O arquivo enviado é texto, não Excel.
- Testes com a planilha enviada como referência: 16 linhas, material e nome ligados ao `219567.f4g` e aviso para os programas sem arquivo.
