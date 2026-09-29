# Padronizar visualizações técnicas

## Objetivo
Aplicar a mesma linguagem visual operacional do nesting a todas as abas que mostram peças individuais ou chapas inteiras, preservando integralmente dados, geometria, escalas e exportações.

## Alterações
- Criar estilos compartilhados para área CAD, cabeçalho técnico, superfície da chapa/peça, contornos, seleção, conflitos, grade e legendas.
- Substituir cores literais por tokens semânticos únicos para corte, furos, rasgos, recortes, marcações, veio e fitas de borda.
- Padronizar as visualizações de peça, nesting, plano de corte, DXF, etiquetas e simulação CNC, respeitando as necessidades específicas de cada uma.
- Manter contraste e leitura equivalentes nos temas claro e escuro.
- Preservar zoom, movimentação, medição, edição, impressão e geração dos arquivos atuais.

## Validação
- Conferir as abas afetadas em desktop e celular, inclusive tema escuro.
- Confirmar que não há sobreposição ou estouro horizontal.
- Executar os testes existentes e verificar a compilação automática.

## Detalhes técnicos
A padronização ficará concentrada nos tokens globais e em classes reutilizáveis. Nenhuma regra de nesting, CNC, DXF ou etiqueta será modificada.
