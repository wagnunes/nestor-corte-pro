# Resolver "Operação CUSTOM sem coordenadas suficientes"

## Causa (confirmada no código)
O importador Felder F4G cria uma operação CUSTOM vazia (sem X/Y) quando encontra uma usinagem que não consegue ler com segurança:
- furo G81 com formato desconhecido;
- canal G231 com expressões/valores faltando;
- canal G231 totalmente fora da peça.

Isso é proposital (não inventar usinagem), mas a mensagem atual não diz qual peça, qual linha do arquivo nem o que fazer — e não há como liberar a exportação.

## O que muda
1. **Mensagem clara**: o bloqueio passa a mostrar peça, arquivo, linha e o comando original, ex.: "Peça 12 (lateral.f4g, linha 34): canal G231 não interpretado — `G231 X... K=L-20 ...`".
2. **Botão "Ir para a peça"** em cada pendência, abrindo o editor com a operação destacada.
3. **Decisão do operador no editor de peças**, em cada operação pendente:
   - **Descartar operação** (remove do corte, registra no histórico da peça);
   - **Informar coordenadas** (vira canal/furo normal com X, Y, largura/diâmetro e profundidade digitados).
   Após qualquer das duas, o bloqueio some e a exportação libera.
4. Nada é descartado automaticamente — sem decisão, a exportação continua bloqueada.

## Detalhes técnicos
- `validation.ts`: texto do `OP_COORD_MISSING` usa `op.metadata.line`, `format4UnsupportedCommand`, `format4RawCommand/format4RawG81` e `origin.file`.
- Painel de pendências da CNC: link para `/pecas` com peça/operação selecionadas.
- `PieceEditor.tsx`: bloco "Usinagem não interpretada" para ops CUSTOM sem coordenadas, com ações descartar / converter (CHANNEL ou HOLE) usando os campos já existentes.
- Teste: op CUSTOM bloqueia; após descartar ou preencher coordenadas, validação não retorna `OP_COORD_MISSING`.
