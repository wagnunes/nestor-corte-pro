# Ponto zero das chapas no Nesting

## Resultado esperado
- Nova configuração do projeto: **ponto zero da chapa**, com 4 opções — inferior esquerdo (padrão atual), inferior direito, superior esquerdo e superior direito.
- A escolha vale para **todas as chapas do projeto** e passa a valer também no **arquivo .TAP**: as coordenadas X/Y saem relativas ao canto escolhido, para coincidir com o zero da máquina.
- A visualização do Nesting mostra o indicador de eixos no canto escolhido, e as leituras de coordenadas (cursor, posição da peça) acompanham o novo zero.

## Implementação

1. **Configuração do projeto**
   - Adicionar `sheetOrigin: "bl" | "br" | "tl" | "tr"` às configurações CNC do projeto (ausente = inferior esquerdo, comportamento atual).
   - Seletor "Ponto zero da chapa" na tela CNC (coluna de configurações), com os 4 cantos; salvo junto ao projeto.

2. **Transformação única de coordenadas**
   - Criar função compartilhada `transformForOrigin(x, y, W, H, origin)` em `src/lib/cnc/coordinates.ts`:
     - inferior esquerdo: `x, y` (inalterado)
     - inferior direito: `W − x, y`
     - superior esquerdo: `x, H − y`
     - superior direito: `W − x, H − y`
   - Aplicada em um único ponto, na emissão dos movimentos do .TAP, garantindo que nesting, prévia e arquivo falem a mesma coordenada.

3. **G-code (.TAP)**
   - Em `tap-generator.ts`, converter X/Y de cada movimento (G00, G1, G2/G3) e dos centros de arco (I/J) conforme o canto escolhido.
   - Espelhamento de um eixo inverte o sentido dos arcos: ao espelhar X ou Y, trocar G2 ↔ G3 para preservar a geometria real do corte.
   - O cabeçalho do .TAP registra o ponto zero escolhido como comentário (ex.: `( PONTO ZERO: INFERIOR DIREITO )`).
   - Z não muda: zero continua na mesa.

4. **Prévia animada CNC**
   - Como a prévia deriva dos `moves` emitidos junto com o .TAP, ela reflete automaticamente o novo zero — sem reinterpretação.

5. **Visualização no Nesting**
   - Indicador de eixos (`CoordinateAxes`) desenhado no canto escolhido, com setas X+/Y+ apontando para dentro da chapa.
   - Leituras de cursor e posição da peça convertidas para o zero escolhido.
   - A posição física das peças e o resultado do nesting **não mudam** — só a referência de leitura e de saída.

6. **Validação**
   - Testes: retângulo e arco conhecidos nos 4 cantos, conferindo coordenadas e troca G2/G3; equivalência entre prévia e .TAP.
   - `tsgo`, `vitest` e build.

## Detalhes técnicos
- O modelo interno continua com origem inferior esquerda; a conversão acontece só na emissão do .TAP e na camada de apresentação. Nenhum dado salvo (peças, nesting, projetos) é convertido ou migrado.
- O DXF permanece com origem inferior esquerda (padrão CAD); apenas o .TAP segue o ponto zero escolhido, pois é o arquivo que vai à máquina.
- Projetos antigos sem a configuração continuam saindo com zero no inferior esquerdo, sem alteração.
