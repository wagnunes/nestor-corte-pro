# Espessura junto à descrição da chapa (importação JSON)

Hoje o importador CorteCloud separa "Nuvem 18mm" em material "Nuvem" e espessura 18. A descrição da chapa passará a mostrar a espessura junto: **"Nuvem 18mm"**.

## O que muda
- Peças, chapas, etiquetas, nesting e orçamento mostram o material como "Nuvem 18mm".
- A espessura continua no campo próprio (18 mm), usada no CNC, GAP e fresa de chapa grossa — sem alteração.
- Se o arquivo não trouxer espessura, a descrição fica só com o nome (nada inventado).
- Texturas continuam encontradas, pois a busca já ignora o sufixo de espessura.
- Peças já importadas só mudam ao reimportar o JSON.

## Detalhes técnicos
- `src/lib/cnc/cortecloud.ts`: após `splitMaterial`, montar `material = thickness != null ? \`${nome} ${fmt(thickness)}mm\` : nome` (formato pt-BR com vírgula para decimais, ex. "15,5mm").
- Atualizar `cortecloud.test.ts` para esperar "Nuvem 18mm" e espessura 18.
- Rodar `bunx vitest run src/lib/cnc/cortecloud.test.ts`.
