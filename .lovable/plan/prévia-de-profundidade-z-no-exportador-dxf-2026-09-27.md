# Prévia de profundidade Z no exportador DXF

## Objetivo
Mostrar, antes da geração do DXF, quais valores Z serão aplicados por camada e destacar operações de usinagem sem profundidade definida.

## Alterações
- Criar uma análise centralizada do DXF que agrupe as entidades por camada, tipo e coordenada Z efetiva.
- Exibir na página de exportação uma tabela por camada com quantidade de entidades/operações e valores Z aplicados.
- Listar em destaque cada operação de usinagem sem profundidade, identificando peça, operação e camada; nesses casos, informar que o DXF usaria Z = 0.
- Impedir a geração do DXF enquanto houver operação de usinagem sem profundidade, mantendo a liberação manual já existente para exportações críticas.
- Garantir que `00_CHAPA` e `01_CORTE` apareçam com Z = 0 e que as camadas de usinagem mostrem Z negativo.

## Validação
- Adicionar testes para agrupamento por camada, profundidades distintas e operações sem profundidade.
- Conferir a tela de exportação em diferentes larguras e validar a geração do arquivo sem erros.
