# Corrigir usinagens deslocadas em peças giradas pelo veio

## O erro (confirmado no arquivo da cozinha TANIA)
Peça `PTA_SUP_VIDRO_ENC_1PNL_ESQ` (1115 × 438, com veio) gira corretamente para 438 × 1115, mas os rasgos do vidro e o recorte central saem do lugar:

- Rasgo que deveria ficar em X 50–60 aparece em X 60–70.
- Rasgos laterais caem em X 388–726 — fora da peça (largura 438).
- Recorte do vidro vai para X 378–696 — também fora da peça.
- Furos (pontos) giram certo.

Afeta toda peça com veio que tenha rasgos, canais, rebaixos ou recortes retangulares (portas de vidro, esquerda e direita, e similares).

## Causa
No giro de 90°, o ponto de referência de cada retângulo (canto inferior-esquerdo) vira outro canto. O sistema gira o ponto, mas não desconta a altura do retângulo; por isso tudo se desloca e parte sai da peça.

## Correção
1. No giro da peça, operações com largura/altura usam o novo canto: X = altura da peça − Y − altura da operação; Y = X original. Furos e pontos continuam como hoje.
2. Teste com essa porta: todos os rasgos e o recorte ficam dentro de 438 × 1115, nas posições esperadas (rasgos em X 50–60 e 378–388, recorte X 60–378 × Y 60–1055).
3. Aviso na importação se alguma usinagem ficar fora da peça.
4. Conferir na aba Peças e no Nesting; reimportar o arquivo (peças já carregadas não se corrigem sozinhas).

## Detalhes técnicos
- `src/lib/cnc/parser.ts` `orientPieceToGrainY`: para ops com `width`/`height` não nulos, `x = h − y − op.height`, `y = x`; manter `rot` para pontos e contorno.
- Novo teste em `grain.test.ts` usando fixture da porta; verificar também `store.tsx` (migração de planos salvos usa a mesma função).
