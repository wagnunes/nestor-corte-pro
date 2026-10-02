# Nesting mais avançado e percurso de G-code mais inteligente

## Como funciona hoje
- **Nesting:** o sistema testa 5 jeitos de ordenar as peças e 4 regras de encaixe, ou seja, 20 tentativas, e guarda a melhor. Em cada tentativa, as chapas vão sendo preenchidas uma de cada vez e ninguém mexe nelas depois. Por isso, a última chapa costuma sair quase vazia.
- **G-code:** a ordem das operações é a seguinte:
  1. troca de ferramenta;
  2. tipo de operação;
  3. depois, sempre a peça mais próxima.
  Esse critério de "a mais próxima" cria cruzamentos e idas e voltas longas. Além disso, cada corte externo sempre começa no mesmo canto da peça.

## O que muda

### 1. Encaixe com mais aproveitamento
- **Busca melhorada (modo Avançado):** o sistema parte das melhores tentativas atuais e continua testando trocas na ordem das peças e no giro, quando o giro é permitido. Ele só fica com uma troca quando sobra menos chapa. A busca tem tempo limite (padrão de 8 s) e mostra o progresso.
- **Última chapa mais compacta:** o sistema tenta reencaixar as peças da última chapa nas sobras das anteriores. Se não der para eliminar a chapa, ele junta as peças num canto, para formar uma sobra maior e reaproveitável (mínimo de 900 × 900 mm, como já é a regra).
- **Critério do melhor resultado:** primeiro vem menos peças sem lugar, depois menos chapas, depois a maior sobra contínua na última chapa e, por fim, o maior aproveitamento.
- **O que continua igual:** gap, margem, veio sempre em Y (só giros de 180° quando a peça tem veio), sobras usadas antes das chapas inteiras e coordenadas locais de cada chapa.
- **Novo campo "Qualidade do nesting":** Rápido (como hoje) ou Avançado (novo padrão), na coluna direita do Nesting.

### 2. Percurso de G-code mais curto
- **Ordem melhorada:** dentro de cada ferramenta e de cada tipo de operação, a ordem começa pela peça mais próxima. Depois o sistema desfaz cruzamentos e reposiciona trechos (técnica conhecida como 2-opt/Or-opt), o que diminui o deslocamento em vazio.
- **Ponto de entrada inteligente:** o sistema escolhe o canto de entrada de cada contorno fechado pela posição atual da fresa. O sentido do corte é mantido.
- **Regras que continuam valendo:**
  1. furos e rasgos antes dos cortes;
  2. recorte interno antes do corte externo da mesma peça;
  3. peças pequenas, com duas passadas, antes das grandes;
  4. mesmo número de trocas de ferramenta, com a ferramenta já montada usada primeiro.
- **Resumo na tela CNC:** passa a mostrar a distância em vazio, a distância de corte e o tempo estimado, comparados com a ordem simples.

## Validação
- Testes automáticos de nesting:
  1. nenhuma peça sobreposta;
  2. gap e margem respeitados;
  3. veio respeitado;
  4. quantidade de chapas nunca pior do que no modo Rápido, com os mesmos dados.
- Testes de G-code:
  1. mesmas operações e profundidades;
  2. ordem por ferramenta e por prioridade preservada;
  3. distância em vazio menor ou igual à atual;
  4. arquivo validado pelo validador .TAP existente.

## Detalhes técnicos
- `nesting.ts`: semente = melhor das 20 combinações; busca local por trocas ou inversões na ordem das peças e no giro, com `packSheet` como avaliador. Usa tempo limite e semente determinística, para o mesmo lote dar sempre o mesmo resultado. Também faz o reencaixe da última chapa e chama `onProgress` durante a busca. Nova opção `quality: "fast" | "advanced"` em `ProjectSettings.nesting`.
- `tap-generator.ts`: `orderOperations` mantém a ordem dos grupos e roda vizinho mais próximo seguido de 2-opt/Or-opt dentro de cada grupo, com custo igual à distância da saída de uma operação até a entrada da próxima. A nova `rotatePathStart` gira o ponto inicial dos caminhos fechados, menos nos que têm rampa ou níveis já definidos, para não quebrar a rampa. A restrição de recorte interno antes do externo vale por `instanceId`.
- `cnc-exporter.ts`: soma das distâncias em vazio e de corte para exibir no resumo.
- Nada muda nos formatos DXF, etiquetas e caneta.
