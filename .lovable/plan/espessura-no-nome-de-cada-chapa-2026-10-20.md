# Espessura no nome de cada chapa

Hoje a chapa aparece como "Nuvem 01". Passará a aparecer como **"Nuvem 18mm 01"** (sobras: "Nuvem 18mm 01 SOBRA"). Sem espessura informada, fica como antes (nada inventado).

Vale em todos os lugares que usam o nome da chapa: Nesting, Chapas, PDF, etiquetas e nome dos arquivos DXF/.TAP baixados — para qualquer importação, não só JSON, para manter um único padrão.

## Detalhes técnicos
- `src/lib/cnc/sheet-naming.ts` → `sheetName` inclui `${thickness}mm` quando `sheet.thickness !== null` e o material ainda não termina com essa espessura (evita "Nuvem 18mm 18mm").
- Atualizar `sheet-naming.test.ts` com: com espessura, sem espessura, material que já contém a espessura.
