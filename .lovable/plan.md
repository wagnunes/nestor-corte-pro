# Plano: Ambiente 3D fiel ao modelo — apenas paredes, sem piso e sem teto

## Objetivo
No Ambiente 3D, exibir somente as paredes que existem no arquivo .promob importado, com as medidas exatas do modelo. Sem piso, sem teto, sem nenhuma parede criada ou redimensionada pelo sistema.

## Estado atual (confirmado no código)
- O leitor (`src/lib/cnc/promob-3d.ts`) já desenha paredes apenas quando o nó `PAREDE` traz `LIMITS` reais (MIN/MAX) — sem LIMITS, nada é inventado.
- Porém, nós de `PISO`, `TETO` e `PISOTETO` que contenham modelo de painel (`faces_`) caem no caminho de "painel" e podem virar peça — inclusive indo parar no lote de corte.

## Mudanças

### 1. Leitor Promob (`src/lib/cnc/promob-3d.ts`)
- Nós `PISO`, `TETO` e `PISOTETO` passam a ser ignorados por completo: nunca viram peça, nunca viram parede, nunca entram no lote.
- Paredes (`PAREDE*`) continuam usando exclusivamente os `LIMITS` reais do arquivo — posição, comprimento, altura e espessura exatamente como no modelo. Nenhuma medida é recalculada, arredondada além do já existente (0,1 mm) ou completada.
- Se a parede não trouxer `LIMITS`, ela simplesmente não aparece (nada é inventado).

### 2. Proteção do lote de corte
- Garantir que piso/teto não possam ser enviados ao lote, nesting, etiquetas, DXF ou .TAP em nenhum caminho (importação direta ou "enviar ao lote").

### 3. Verificação
- Testes automatizados: cena com piso/teto/paredes → só paredes e painéis de móveis aparecem; medidas da parede idênticas às do XML.
- Conferência visual no Ambiente 3D e no link público do montador.

## Fora de escopo
- Nenhuma alteração em móveis/painéis, texturas, calibração, nesting ou exportações.
- Paredes continuam sem seleção por clique e com o botão "Ocultar paredes" já existente.

## Observação
Não tenho um .promob real aqui para validar. Após o ajuste, importe o seu arquivo novamente: se alguma parede do modelo não aparecer, me envie o arquivo — só desenho o que está declarado nele.
