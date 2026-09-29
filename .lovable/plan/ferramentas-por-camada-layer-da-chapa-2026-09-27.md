# Ferramentas por camada (layer) da chapa

## Objetivo
Substituir o campo "Ferramenta por tipo de operação" por uma escolha de ferramenta **por camada real presente na chapa** — ex.: `02_FUROS_D15_P13` → T2 (broca 15 mm), `03_FUROS_D35_P13` → T5 (fresa 35 mm), `03_RASGOS` → T3, `01_CORTE` → T1. Assim cada diâmetro de furo pode usar a broca exata, e camadas sem ferramenta definida caem no padrão por tipo.

## O que muda

### 1. Modelo de dados (`src/lib/cnc/cnc/types.ts`)
- `CncSettings` ganha `toolByLayer: Record<string, number | null>` (nome da camada → número da ferramenta).
- `toolFor` (por tipo) é mantido como **fallback** quando a camada não tem ferramenta específica.
- Perfis de máquina salvos no navegador passam a guardar também `toolByLayer` (migração: perfis antigos carregam com `toolByLayer` vazio).

### 2. Resolução da ferramenta (`operation-mapper.ts` / `tool-manager.ts`)
- Nova função `toolForOperation(op, settings)`: calcula o nome da camada da operação (reutilizando `layerNameForOperation` do `dxf.ts`, incluindo a numeração sequencial de furos) e consulta nesta ordem:
  1. `toolByLayer[layer]` — escolha específica da camada;
  2. `toolFor[kind]` — padrão por tipo de operação;
  3. erro bloqueante se nenhum dos dois estiver definido (como hoje).
- O mapa de camadas de furo (`buildHoleLayerMap`) é calculado por chapa a partir das peças do nesting, garantindo que o nome da camada no .TAP seja o mesmo do DXF.

### 3. Interface (`src/routes/cnc.tsx`)
- A seção passa a se chamar **"Ferramenta por camada da chapa"** e lista as camadas realmente presentes na chapa selecionada (derivadas das operações do nesting), cada uma com seu seletor de ferramenta:
  - `01_CORTE`, `02_FUROS_D15_P13`, `03_FUROS_D35_P13`, `04_RASGOS`, `05_CANAIS`, `06_RECORTES`, `07_POCKETS`, `08_MARCACOES` — apenas as que existirem naquela chapa.
- Ao trocar de chapa no seletor, a lista de camadas muda; a escolha é por nome de camada, então camadas comuns entre chapas (ex.: `02_FUROS_D15_P13`) mantêm a mesma ferramenta.
- Abaixo, seção recolhível **"Padrão por tipo de operação (fallback)"** com os seletores atuais, usados quando a camada não tem ferramenta específica.
- Sem nesting executado, a seção mostra aviso: "Execute o nesting para listar as camadas das chapas."

### 4. Validação e exportação
- `tap-validator.ts` / `cnc-exporter.ts`: erro bloqueante passa a citar a camada sem ferramenta (ex.: "Camada 03_FUROS_D35_P13 sem ferramenta definida").
- Simulação e contadores continuam lendo os movimentos gerados — sem mudança.

## Detalhes técnicos
- Arquivos: `src/lib/cnc/cnc/types.ts`, `tool-manager.ts`, `operation-mapper.ts`, `tap-generator.ts` (passa a camada resolvida), `src/routes/cnc.tsx`, testes em `tap.test.ts` (novo caso: duas camadas de furo com ferramentas diferentes geram duas trocas de ferramenta T2/T5).
- Reutiliza `layerNameForOperation` + `buildHoleLayerMap` de `src/lib/cnc/dxf.ts` para nomes de camada idênticos entre DXF e .TAP.
- Verificação: `bunx tsgo --noEmit`, `bunx vitest run`, e teste no navegador com chapa contendo furos de dois diâmetros.
