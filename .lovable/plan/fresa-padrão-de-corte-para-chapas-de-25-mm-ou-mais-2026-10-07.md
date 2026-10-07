# Fresa padrão de corte para chapas de 25 mm ou mais

## O que muda
Em Configurações CNC / Pós-processador, novo bloco "Chapas grossas (≥ 25 mm)":
- **Espessura mínima** (padrão 25 mm).
- **Fresa de corte**: lista só com fresas cadastradas (sem brocas); opção "Usar padrão normal" (desligado).
- Aviso quando a fresa escolhida não existe no banco de ferramentas.

Quando a chapa tiver espessura igual ou acima do limite, o corte externo (01_CORTE) e o recorte interno passante usam essa fresa no lugar da padrão. Chapas mais finas ficam como hoje. Salva no projeto e no perfil da máquina pelo botão "Salvar configurações" já existente.

## Prioridade da ferramenta
Ferramenta por camada (se configurada) → fresa de chapa grossa (se espessura ≥ limite) → padrão por tipo de operação.

## Detalhes técnicos
- `cnc/types.ts`: `thickCutTool?: number | null`, `thickCutMinThickness?: number` (padrão 25).
- `operation-mapper.ts`: para OUTER_CUT e INNER_CUT, usar `thickCutTool` quando `surfaceZ ≥ thickCutMinThickness` e não houver ferramenta por camada; compensação usa o diâmetro dessa fresa.
- Rampa/duas passagens seguem as regras atuais pelo número da ferramenta.
- `cnc.tsx`: bloco de UI junto a "Ferramenta por camada".
- Teste em `tap.test.ts`: chapa 25 mm usa a fresa escolhida; 18 mm mantém a padrão; Raizen byte-idêntico sem a opção.
