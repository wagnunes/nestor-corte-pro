# Importar programas Felder (.f4g)

## O que o arquivo traz
O `219567.f4g` é o programa de **uma peça**:
- Cabeçalho com as medidas: comprimento 451, largura 314 e espessura 15 mm.
- Bloco de etiqueta com material, cliente e outros campos, todos vazios.
- 6 furos (`G81`) com posição X/Y, diâmetro (D4) e profundidade.
- Uma linha `G231` que parece um canal ou rasgo (ferramenta 1004, largura 457, profundidade 8).
- Uma linha `G241` de configuração da ferramenta 1004.

## O que será feito
1. Adicionar um novo cartão **"Programas Felder (.f4g)"** em Importar arquivos. Ele aceita vários arquivos de uma vez, e um arquivo com erro não interrompe os demais.
2. Cada arquivo vira uma peça:
   - código e nome tirados do nome do arquivo;
   - medidas lidas do cabeçalho;
   - material vindo de `{Material}` quando preenchido; se vazio, fica "NÃO INFORMADO";
   - quantidade vinda de `{Quantity}` quando preenchida; se vazia, fica 1;
   - veio "não informado".
3. Furos `G81` viram operações de furo, com posição, diâmetro e profundidade conforme o arquivo, na face superior.
4. Comandos que o sistema ainda não sabe interpretar com segurança, como `G231`, `G241` e macros `G107`, não serão inventados. A peça entra no sistema e aparece um aviso de que a operação foi ignorada, com o número da linha. Isso inclui o canal deste exemplo.
5. Arquivos em polegadas (`isinch=1`) ou sem medidas válidas serão recusados, com uma mensagem explicando o motivo.
6. As peças importadas somam-se às demais e marcam o Nesting como desatualizado.

## Detalhes técnicos
- Novo `src/lib/cnc/f4g-import.ts`, uma função pura `parseF4g(text, fileName)` que devolve `{ piece, warnings }`. Ela lê `[header]` com chave=valor e os campos `{Campo}=|'valor'|` (valores vazios viram null) e interpreta `G81` com `X`, `Y`, `D` (diâmetro) e `Z` (profundidade). O furo vira passante quando a profundidade é maior ou igual à espessura.
- Testes com o arquivo enviado como exemplo de referência: medidas, 6 furos, aviso para `G231` e recusa de arquivos em polegadas.
- `ImportPanel.tsx`: novo cartão com `accept=".f4g"`, juntando as peças à origem "json".
- A interpretação de `G231` (canal) fica para quando houver a documentação dos parâmetros.
