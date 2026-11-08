# Destacar Projeto e sequência da peça nas etiquetas

## O que muda
- **Projeto** (ex.: "1_COZINHA"): fonte cerca de 30% maior que as outras linhas (Módulo, Peça), em negrito. Se o nome for comprido, ele é comprimido para caber na largura.
- **Sequência da peça** (ex.: "1.BI", no canto superior direito): fonte cerca de 50% maior e em negrito forte, para ler de longe. O texto "Chapa 01" ao lado continua do tamanho atual.
- Isso vale para a prévia e para a impressão/PDF, porque as duas usam o mesmo desenho. A posição dos itens e os ajustes X/Y continuam iguais. As linhas de baixo descem só o necessário para não sobrepor.

## Detalhes técnicos
- `src/lib/cnc/labels.ts`:
  - `addRow("project", …)` com tamanho 46 (hoje 36), e `rowY` ganha um pequeno espaço a mais nessa linha.
  - O `<text>` de `instance` passa de `font-size 34*compact / weight 600` para `52*compact / weight 800`.
- Etiquetas de sobra não mudam.
