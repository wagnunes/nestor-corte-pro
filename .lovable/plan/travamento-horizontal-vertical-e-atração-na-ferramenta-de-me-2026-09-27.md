# Travamento horizontal/vertical e atração na ferramenta de medição

## Objetivo
Tornar a medição na chapa mais precisa: permitir travar a linha de cota na horizontal ou na vertical e atrair automaticamente o segundo ponto para alinhamentos relevantes.

## Interação
- Botões de travamento na barra da medição: **Livre**, **Horizontal** e **Vertical** (atalhos de teclado: `H` e `V` enquanto a ferramenta estiver ativa).
- Com travamento ativo, o segundo ponto desliza apenas sobre o eixo escolhido a partir do primeiro ponto (mesmo Y na horizontal, mesmo X na vertical).
- **Atração automática de alinhamento**: sem travamento, quando o cursor estiver perto do mesmo X ou do mesmo Y do primeiro ponto (tolerância proporcional ao zoom), a linha "gruda" no alinhamento — mesma regra de tolerância do encaixe geométrico já existente.
- Linhas-guia tracejadas mostram o eixo de alinhamento ativo (horizontal/vertical) durante a medição.
- O encaixe geométrico existente (vértices e segmentos da chapa, peças, recortes e trajetórias) continua funcionando e tem prioridade sobre a atração de eixo.
- O painel de leitura indica o estado: "Travado na horizontal", "Travado na vertical" ou "Alinhamento atraído".

## Leituras
- Com travamento ou atração, ΔX ou ΔY fica exatamente zero e o ângulo lê 0,000° ou 90,000°, sem ruído de arredondamento.
- Distância continua com três casas decimais, em milímetros reais da chapa.

## Detalhes técnicos
- Tudo em `src/components/cnc/ToolpathSimulation.tsx`, somente na camada de visualização — nenhuma geometria CNC ou `.TAP` é alterada.
- Novo estado `measureLock: "free" | "h" | "v"` e função pura `applyAxisLock(start, point, lock)`; atração implementada em `snapAxisAlignment(start, point, tolerance)` aplicada antes do encaixe geométrico no fluxo de pointer.
- Tolerância da atração segue a mesma fórmula do encaixe (`view.w / larguraEmPx * 12`), preservando precisão em qualquer zoom.
- Testes em `ToolpathSimulation.test.ts` cobrindo `applyAxisLock` e `snapAxisAlignment`; validação da interação no navegador.
