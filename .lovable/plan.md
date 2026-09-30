# Duas passagens (película) no corte externo de peças pequenas

## Regras
- Peça pequena: área < 0,1 m² (limite editável nas Configurações CNC).
- No corte externo de peça pequena:
  1. 1ª passagem desce até deixar uma película (padrão 1 mm, editável) acima da mesa.
  2. 2ª passagem corta o restante até o sobrecorte atual.
- Peças grandes seguem com passagem única, como hoje.
- Ordem do corte externo: todas as pequenas primeiro (vizinho mais próximo), depois as grandes. Furos, rasgos e recortes continuam antes, como hoje.
- A rampa da T3 continua valendo em cada passagem.
- Resumo da tela CNC mostra quantas peças foram tratadas como pequenas.

## Detalhes técnicos
- `types.ts`: `CncSettings` ganha `smallPieceArea` (0,1 m²), `onionSkin` (1 mm), `smallPieceTwoPass` (true); `CncOperation` ganha `small?: boolean` e `levels?: number[]`.
- `operation-mapper.ts`: calcula área da peça (largura × altura em mm²) e marca `OUTER_CUT` com `small` e níveis `[espessura... zPelicula, zCut]`.
- `tap-generator.ts`: usa `op.levels` quando presente; `orderOperations` separa OUTER_CUT pequenas antes das grandes.
- `cnc.tsx`: campos novos na coluna de configurações e contagem no resumo.
- `tap.test.ts`: testes para duas profundidades em peça pequena, passagem única em grande, e ordem pequenas→grandes. Validador segue igual.
