# Corrigir a importação do pós Felder F4Integrate

## Resultado esperado
O arquivo Felder enviado poderá ser importado como um pós completo, mesmo sem bloco `FOOTER`, e selecionado para gerar arquivos `.f4g`. O sistema não acrescentará comandos de encerramento que o fabricante não forneceu.
O arquivo `213507.f4g` serve como referência do formato aceito, não como saída a ser copiada literalmente.

## Ajustes
1. Tornar o `FOOTER` opcional para pós Vectric válidos e mostrar claramente na importação quando o arquivo não traz esse bloco. Os demais blocos necessários continuarão obrigatórios.
2. Ler corretamente as linhas do arquivo Felder que não estão entre aspas, os caracteres literais `[91]` e `[93]`, e os campos `[XLENGTH]`, `[YLENGTH]` e `[ZLENGTH]` com as dimensões reais da chapa. Isso evita aceitar o arquivo, mas gerar um cabeçalho ou uma troca de ferramenta incompletos.
3. Manter as linhas e a extensão definidas pelo `.pp`; não inserir um rodapé ou comandos de segurança presumidos. Se faltar algum dado necessário para preencher uma linha do pós, bloquear a exportação com erro específico.
4. Comparar a estrutura gerada com o exemplo `.f4g` — especialmente `[header]`, dimensões e sintaxe — sem copiar seus comandos específicos ausentes no `.pp`. Testar a importação e geração com o pós Felder, incluindo cabeçalho, dimensões, troca de ferramenta, movimentos e ausência de rodapé; manter testes que rejeitam arquivos inválidos e conferem a saída existente dos outros pós, especialmente Raizen.

## Detalhes técnicos
O parser e o renderizador Vectric serão ajustados em conjunto; o exportador fornecerá ao pós o contexto da chapa para preencher os comprimentos. A validação continuará verificando movimentos e valores inválidos, sem exigir um rodapé que não existe no arquivo Felder. Antes de usar o `.f4g` na máquina, será necessária uma simulação/verificação operacional do arquivo produzido.
O exemplo `.f4g` traz seções e comandos adicionais que não constam no `.pp` anexado; eles não serão inferidos nem acrescentados automaticamente.
