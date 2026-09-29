# Associação automática camada de furo → broca de mesmo diâmetro

## Objetivo
Na aba Exportar para CNC, cada camada de furo (ex.: `05_FUROS_D8_P11`) passa a vir associada automaticamente à broca do banco com diâmetro idêntico (ex.: `T5 BROCA 8MM — Ø8`), sem o operador precisar escolher.

## Regras
- Diâmetro lido do nome da camada (`_D8_` → 8 mm); comparação com tolerância de 0,05 mm.
- Procura só brocas (descrição contendo "BROCA"); se houver mais de uma, usa a de menor número.
- Ø35: segue o modo escolhido — "Broca Ø35" associa a broca caneco; "Interpolado" mantém a fresa de interpolação.
- Escolha manual do operador tem prioridade e é preservada; opção "Automático" volta à associação automática.
- Sem broca de mesmo diâmetro: seletor mostra aviso "Sem broca Ø X no banco" e usa o comportamento atual (interpolação/padrão por tipo).
- Ao importar outro `.vtdb` ou editar ferramentas, as associações automáticas se recalculam.

## Interface
Na lista "Ferramenta por camada da chapa", cada camada de furo mostra a ferramenta associada com selo "AUTO" (ou "MANUAL" quando escolhida pelo operador).

## Detalhes técnicos
- `tool-manager.ts`: nova `autoToolForLayer(layer)` (regex `_D([\d.,]+)_P`), usada em `toolNumberForLayer` na ordem: `toolByLayer` manual → auto por diâmetro → `toolFor[kind]`.
- `operation-mapper.ts`: o ramo DRILL usa a mesma resolução, garantindo que interface, simulação e `.TAP` usem a mesma ferramenta.
- `src/routes/cnc.tsx`: opção "Automático (Tn …)" no seletor e selo AUTO/MANUAL.
- Teste em `tap.test.ts`: camada `D8_P11` gera troca para T5 sem configuração manual.
