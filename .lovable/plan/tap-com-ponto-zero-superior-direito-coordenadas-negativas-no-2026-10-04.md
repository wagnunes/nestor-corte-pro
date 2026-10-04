# .TAP com ponto zero superior direito — coordenadas negativas no TurboDuo

## Resultado da verificação
Gerei arquivos de teste (chapa 1840 × 2740, furo perto do canto superior direito) com o Raizen e com o TURBO_DUO_DNA_ASPIRE.pp.

- Hoje o sistema **segue o ponto zero, mas sempre com valores positivos**: o furo na posição física X1818 Y2708 sai como **X22 Y32**, ou seja, os eixos são espelhados.
- **Para o TurboDuo isso está errado.** Nessa máquina, a partir do canto superior direito, o mesmo furo deve sair como **X-22 Y-32**. Sem os sinais negativos, a fresa iria para o lado oposto da chapa.
- Com sinais negativos os eixos não são espelhados: o arquivo só é deslocado para o canto. Os arcos mantêm o sentido original, sem troca G2↔G3.
- O cabeçalho já registra `( PONTO ZERO: SUPERIOR DIREITO )`; os limites XMIN/XMAX/YMIN/YMAX enviados ao pós ainda são calculados pelo canto inferior esquerdo.

## O que muda
1. **Nova opção "Sinal das coordenadas"** em cada pós-processador: **Positivas (espelhadas)** ou **Negativas (a partir do zero)**.
   - O TurboDuo (e pós importados cujo nome contenha "TURBO_DUO") vem marcado como **Negativas**. O Raizen continua como **Positivas**, idêntico ao de hoje.
   - A opção fica na aba Configurações CNC / Pós-processador, ao lado do pós ativo, e é salva no projeto.
2. **Conversão com sinais negativos**, por canto:
   - Superior direito: X = x − largura, Y = y − altura (os dois negativos)
   - Inferior direito: X = x − largura, Y = y
   - Superior esquerdo: X = x, Y = y − altura
   - Inferior esquerdo: sem alteração
   - Os arcos não trocam G2/G3 nesse modo.
3. **Limites do pós** (XMIN…ZMAX) calculados com as mesmas coordenadas do arquivo.
4. **Simulação** desfaz a mesma conversão só para desenhar; as leituras mostram os valores negativos do arquivo.
5. O nesting não muda: as peças continuam partindo do canto escolhido.

## Validação
- Teste com zero superior direito no TurboDuo: furo em X-22 Y-32, corte externo e arco com G2/G3 preservados, cabeçalho e limites corretos.
- Raizen com zero inferior esquerdo continua idêntico byte a byte; os testes atuais de espelhamento continuam valendo para o modo positivo.
- Antes de produzir, rodar a primeira chapa na máquina sem material ou com a fresa acima da mesa.

## Detalhes técnicos
- `types.ts`: `CustomPost.negativeCoords?: boolean` (padrão por nome contendo TURBO_DUO); o Raizen fica positivo.
- `coordinates.ts`: `toMachineXY(x, y, W, H, origin, negative)` e a inversa; `originMirrorsArcs` só vale no modo positivo.
- `tap-generator.ts`: recebe `negative` em `generateTap` e usa a nova função na emissão; `cnc-exporter.ts` resolve o modo pelo pós ativo, aplica-o em `boundsOf` e grava `SheetTapResult.negativeCoords`.
- `ToolpathSimulation.tsx`: inversa conforme `negativeCoords`.
- `cnc.tsx`: seletor de sinal ao lado do pós ativo.
- Testes em `tap-origin.test.ts`.
- `roadmap.md`: registrar a tarefa ao implementar.
