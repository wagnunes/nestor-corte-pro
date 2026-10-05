# Fitas de borda a partir da planilha do lote Felder

Os arquivos .f4g não informam fita. Essa informação vem só da planilha do lote, em dois lugares:
- **Letras no nome da peça**, como "1192676-Base F0.45E0.45D0.45T0.45".
- **Observação**, como "Lam 4L", "Lam 1C e 1L" ou "Lam 2C 1L".

## Regras (confirmadas por você)
1. **Letras no nome** (têm prioridade):
   - F = lado de baixo
   - T = lado de cima
   - E = lado esquerdo
   - D = lado direito

   O número depois da letra é a espessura da fita.
2. **Sem letras no nome**, vale a observação "Lam" (ou "Lam."):
   - 4L = os quatro lados
   - 1C = baixo; 2C = baixo e cima
   - 1L = esquerdo; 2L = esquerdo e direito
   - As combinações se somam: "1C e 2L" e "2C 1L" também funcionam.
3. **Nome da fita**: "FITA {material} {espessura}". Exemplo: "FITA BRANCO15 0,45".
   - Quando a espessura vem só da observação, sem letras, o nome fica só "FITA {material}". A espessura não é inventada.
4. **Sem letras e sem "Lam"** (por exemplo, "Enc. p/ Engrossar" ou observação vazia), a peça entra sem fita.
5. Se as letras e a observação não baterem (por exemplo, nome com 2 lados e "Lam 4L"), vale o nome e aparece um aviso.

## Resultado
As fitas aparecem marcadas na peça, no plano de corte, nas etiquetas e no orçamento, como nas outras importações.

## Detalhes técnicos
- `f4g-sheet.ts`: novas funções `edgesFromName(peca)` (regex `([FTED])(\d+(?:[.,]\d+)?)`) e `edgesFromObs(obs)` (regex `Lam\.?\s*…(\d)([CL])`). Em `mergeF4gWithSheet`, preencher `edgeBanding` e `edgeTapes` (bottom=F, top=T, left=E, right=D).
- Espessura formatada com vírgula (0.45 vira "0,45").
- Testes:
  - fixture de texto: 219571 com 4 lados, nome "FITA BRANCO15 0,45";
  - Talita: 225024 "Lam 1C e 1L" fica com baixo e esquerdo;
  - "Lam 4L" com os 4 lados;
  - "Enc. p/ Engrossar" sem fita.
