# Ferramenta de medição precisa no simulador CNC

## Objetivo
Permitir medições técnicas diretamente sobre a chapa e as trajetórias, sem alterar a usinagem ou o arquivo `.TAP`.

## Interação
- Adicionar um botão de medição na barra do simulador.
- O primeiro clique define o ponto inicial e o segundo define o ponto final.
- Durante o movimento do cursor, mostrar uma prévia dinâmica da medição.
- Permitir reposicionar cada extremidade e limpar a medição.
- Usar encaixe automático nos pontos e segmentos relevantes da geometria, com indicação visual quando o encaixe estiver ativo.

## Leituras
- Distância total em milímetros, com três casas decimais.
- Diferenças X e Y com sinal.
- Ângulo em graus.
- Coordenadas X/Y dos dois pontos.
- Linha de cota, extensões e rótulo legível mesmo com zoom.

## Precisão e segurança
- Calcular tudo nas coordenadas reais da chapa, em escala 1:1, sem usar pixels para a medida.
- Incluir como alvos de encaixe: chapa, peças, contornos originais dos recortes e trajetórias compensadas.
- Ajustar a tolerância visual de encaixe conforme o zoom, preservando a precisão geométrica.
- Desativar o arraste da vista enquanto a ferramenta estiver capturando uma medida.
- Cobrir cálculos e encaixe com testes automatizados e validar a interação no navegador.

## Detalhes técnicos
A ferramenta ficará somente na camada de visualização. Os valores serão derivados das coordenadas SVG convertidas para milímetros da chapa; nenhuma geometria CNC será recalculada ou modificada.
