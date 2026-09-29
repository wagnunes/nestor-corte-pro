# Nesting Master Pro

SISTEMA PROFISSIONAL DE PLANO DE CORTE CNC — MDF / CSV / JSON / DXF / VECTRIC ASPIRE

Crie uma aplicação web profissional, responsiva e preparada para produção chamada:

CNC NEST PRO

Sistema profissional para transformar arquivos CSV e JSON de projetos de marcenaria em planos de corte CNC, realizando análise dos dados, interpretação das operações, nesting automático em chapas de MDF de 2740 × 1840 mm, validação geométrica e geração de arquivos DXF compatíveis com Vectric Aspire.

A aplicação deverá ser construída como um sistema real de engenharia de produção, e NÃO como uma demonstração visual.

1. OBJETIVO DA APLICAÇÃO

O sistema deverá permitir que o usuário:

Faça upload de arquivos CSV.

Faça upload de arquivos JSON.

Analise automaticamente os arquivos.

Identifique todas as peças.

Identifique quantidades.

Identifique dimensões.

Identifique materiais.

Identifique espessuras.

Identifique sentido do veio.

Identifique fita de borda.

Identifique furos.

Identifique rasgos.

Identifique canais.

Identifique pockets.

Identifique rebaixos.

Identifique recortes.

Identifique marcações.

Identifique operações CNC.

Valide inconsistências.

Gere o nesting.

Gere os planos de corte.

Gere arquivos DXF.

Gere mapas visuais.

Gere relatórios.

Permita revisão manual antes da exportação.

Permita edição das peças e operações.

Permita reprocessar o nesting.

Permita exportar todos os arquivos.

2. STACK TECNOLÓGICA

Utilize uma arquitetura moderna e escalável.

Preferências:

React

TypeScript

Vite

Tailwind CSS

shadcn/ui

Supabase

PostgreSQL

Storage para arquivos

Web Workers para processamento pesado

Bibliotecas especializadas para DXF/CAD quando disponíveis

Biblioteca de geometria computacional para colisão e nesting

A arquitetura deverá permitir posteriormente integração com:

CNC

Vectric Aspire

ERPs

PCP

Sistemas de orçamento

APIs externas

máquinas de corte

máquinas CNC

3. INTERFACE

Criar interface profissional semelhante a um software industrial CAD/CAM.

Layout:

SIDEBAR

Dashboard

Novo Projeto

Projetos

Importar CSV

Importar JSON

Biblioteca de Materiais

Peças

Operações CNC

Nesting

Chapas

Visualizador DXF

Relatórios

Configurações

ÁREA PRINCIPAL

Dashboard com:

Projetos recentes

Projetos em processamento

Chapas utilizadas

Aproveitamento médio

Peças processadas

Erros pendentes

Últimos arquivos exportados

4. CRIAÇÃO DE PROJETO

Ao criar projeto:

Campos:

Nome do projeto

Cliente

Projeto

Responsável

Data

Observações

Configurações:

Chapa X = 2740 mm
Chapa Y = 1840 mm

Margem = 10 mm

GAP = 1 mm

Unidade = mm

Origem = canto inferior esquerdo

Escala = 1:1


Todos esses parâmetros deverão ser editáveis.

5. IMPORTAÇÃO CSV

Criar interface:

IMPORTAR CSV

Permitir:

Drag & Drop

Selecionar arquivo

Visualizar prévia

Detectar delimitador

Detectar encoding

Detectar cabeçalhos

Detectar unidade

Após importação:

mostrar tabela.

Exemplo:

CódigoNomeComprimentoLarguraQtdMaterialEspessuraVeio

O usuário deverá poder mapear colunas manualmente.

6. IMPORTAÇÃO JSON

Permitir:

Upload JSON

Validação JSON

Visualização da estrutura

Identificação automática das propriedades

Mapeamento manual quando necessário

Mostrar:

JSON
 ├── peças
 ├── dimensões
 ├── operações
 ├── furos
 ├── rasgos
 ├── canais
 ├── recortes
 └── configurações


7. COMPARAÇÃO CSV + JSON

Quando os dois arquivos estiverem presentes, criar mecanismo de comparação.

Comparar:

Código

Dimensão

Quantidade

Material

Espessura

Veio

Operações

Mostrar divergências.

Exemplo:

P034

CSV:
1200 × 450

JSON:
1198 × 450

STATUS:
⚠ CONFLITO


Não corrigir automaticamente.

Permitir:

Usar CSV

Usar JSON

Editar manualmente

Marcar como resolvido

8. MOTOR DE INTERPRETAÇÃO

Criar um serviço responsável por transformar os dados importados em um modelo interno padronizado.

Estrutura:

Piece {
  id
  code
  name
  material
  thickness
  width
  height
  quantity
  grainDirection
  rotationLocked
  edgeBanding
  face
  contour
  operations[]
}


Operação:

CNCOperation {
  id
  pieceId
  type
  x
  y
  width
  height
  diameter
  depth
  angle
  face
  tool
  metadata
}


9. TIPOS DE OPERAÇÃO

O sistema deverá reconhecer:

CUT
HOLE
THROUGH_HOLE
BLIND_HOLE
SLOT
CHANNEL
POCKET
RECESS
INNER_CUT
OUTER_CUT
MARK
REFERENCE
DRILLING
HINGE
MINIFIX
DOWEL
CUSTOM


Permitir novos tipos no futuro.

10. REGRAS DE INTERPRETAÇÃO

CUT

Representa corte.

HOLE

Representa furação.

THROUGH_HOLE

Furo passante.

BLIND_HOLE

Furo com profundidade.

SLOT

Rasgo.

CHANNEL

Canal.

POCKET

Rebaixo/cavidade.

INNER_CUT

Recorte interno.

OUTER_CUT

Contorno externo.

MARK

Marcação.

REFERENCE

Linha auxiliar.

Nunca transformar automaticamente uma operação em outra.

11. MOTOR GEOMÉTRICO

Criar uma camada de geometria independente da interface.

Funções:

createRectangle()
createCircle()
createArc()
createPolyline()
createSlot()
createPocket()
createContour()
offsetGeometry()
rotateGeometry()
translateGeometry()
checkCollision()
checkClosedPolyline()
calculateBoundingBox()
calculateArea()
calculatePerimeter()


12. VALIDAÇÃO GEOMÉTRICA

Antes do nesting:

verificar:

Dimensão válida

Área > 0

Contorno fechado

Sem auto-interseção

Operações dentro da peça

Furos dentro da peça

Rasgos dentro da peça

Pockets dentro da peça

Recortes válidos

Coordenadas válidas

Criar status:

VALID
WARNING
ERROR
CRITICAL


13. MOTOR DE NESTING

Criar um motor de nesting configurável.

Entrada:

Peças
Chapa
Margem
GAP
Veio
Rotação
Restrições


Saída:

Chapa 001
Peças posicionadas

Chapa 002
Peças posicionadas

...


Objetivo:

PRIMEIRA PRIORIDADE

Todas as peças devem caber corretamente.

SEGUNDA

Respeitar orientação.

TERCEIRA

Maximizar aproveitamento.

QUARTA

Minimizar desperdício.

QUINTA

Minimizar número de chapas.

14. ROTAÇÃO

Permitir:

0°
90°
180°
270°


Porém respeitar:

Veio

Fita de borda

Face

Restrições

Operações

Se:

rotationLocked = true


não permitir rotação.

15. VEIO

Representar visualmente:

→


O sentido deverá acompanhar a peça.

No nesting:

se:

grainDirection = horizontal


não permitir rotação que transforme o veio em vertical.

16. FITA DE BORDA

Permitir configurar:

top
bottom
left
right


A fita deverá aparecer na interface.

A rotação deverá respeitar a configuração.

17. VISUALIZADOR DE NESTING

Criar visualizador CAD 2D.

A chapa deverá aparecer proporcionalmente:

2740 × 1840 mm


Cada peça deverá possuir:

Contorno

Código

Dimensões

Veio

Furos

Rasgos

Recortes

Pockets

Marcações

Permitir:

Zoom

Pan

Selecionar peça

Arrastar peça

Rotacionar

Duplicar

Excluir

Reposicionar

Undo

Redo

18. CORES POR OPERAÇÃO

Utilizar diferenciação visual:

CORTE
FURO
RASGO
POCKET
MARCAÇÃO
VEIO


As cores deverão ser configuráveis pelo usuário.

19. EDIÇÃO MANUAL

O usuário poderá clicar em uma peça.

Abrir painel:

Código
Nome
Dimensão
Quantidade
Material
Espessura
Veio
Rotação
Fita de borda


E operações:

Tipo
X
Y
Largura
Altura
Diâmetro
Profundidade
Face


Permitir editar.

Após edição:

mostrar:

NESTING DESATUALIZADO

e solicitar novo processamento.

20. CHAPAS

Tela:

CHAPAS

Mostrar:

ChapaDimensãoPeçasAproveitamentoDesperdícioStatus

Exemplo:

CHAPA 001
2740 × 1840
18 peças
87,4%
12,6%
OK


21. CÁLCULO DE APROVEITAMENTO

Calcular:

área das peças
÷
área útil da chapa
× 100


Mostrar:

Área da chapa

Área ocupada

Área desperdiçada

Percentual de aproveitamento

22. DXF

Criar módulo:

EXPORTAR DXF

Gerar:

CHAPA_001.dxf
CHAPA_002.dxf
CHAPA_003.dxf


E:

PLANO_CORTE_COMPLETO.dxf


23. ESTRUTURA DXF

Layers:

00_CHAPA
01_CORTE
02_FUROS
03_RASGOS
04_CANAIS
05_RECORTES
06_MARCACOES
07_REFERENCIAS
08_IDENTIFICACAO
09_VEIO
10_POCKETS
11_FACE_TOP
12_FACE_BOTTOM


24. REGRAS DXF

Gerar:

Escala 1:1

Unidade mm

Geometria CAD limpa

Polylines fechadas

Círculos corretos

Arcos corretos

Sem linhas duplicadas

Sem segmentos de tamanho zero

Sem coordenadas inválidas

Evitar SPLINE quando POLYLINE ou ARC resolver corretamente.

25. COMPATIBILIDADE VECTRIC ASPIRE

O arquivo deverá ser preparado para:

DXF
↓
Vectric Aspire
↓
Importação
↓
Seleção das geometrias
↓
Toolpath
↓
Simulação
↓
CNC


Não gerar toolpath dentro do DXF.

O DXF deverá representar a geometria nominal.

26. CONTROLE DE OPERAÇÕES

Criar uma tela:

OPERAÇÕES CNC

Tabela:

PeçaTipoXYØLarguraComprimentoProfundidadeFace

Permitir filtros por:

Peça

Operação

Face

Tipo

Diâmetro

Profundidade

27. VALIDAÇÃO DE FERRAMENTA

Criar biblioteca de ferramentas:

Ferramenta
Diâmetro
Tipo
Comprimento
Raio
Aplicação


Exemplo:

FRESA_6
Ø6 mm


Validar:

Rasgo 3 mm
Ferramenta Ø6 mm


Resultado:

⚠ OPERAÇÃO INCOMPATÍVEL


Não corrigir automaticamente.

28. RAIO INTERNO

Quando o usuário definir:

Raio interno = 2 mm


e a ferramenta possuir:

Ø6 mm


detectar incompatibilidade.

Mostrar:

Raio interno menor que o raio mínimo da ferramenta.

29. DOGBONE

Adicionar configuração:

Dogbone:
OFF
AUTO
MANUAL


Se AUTO:

calcular somente quando necessário.

Não modificar a geometria original sem registrar a alteração.

30. AUDITORIA

Criar módulo:

AUDITORIA

Comparar:

ENTRADA
CSV + JSON

VERSUS

SAÍDA
MODELO + NESTING + DXF


Mostrar:

Peças recebidas: 125
Peças processadas: 125
Operações recebidas: 438
Operações processadas: 438

Perdas: 0


Se houver perda:

ERRO CRÍTICO


31. RELATÓRIO

Gerar PDF profissional contendo:

CAPA

Projeto

Cliente

Data

Responsável

RESUMO

Total de peças

Total de chapas

Aproveitamento

Desperdício

CHAPAS

Para cada chapa:

Mapa

Código das peças

Dimensões

Quantidades

Veio

OPERAÇÕES

Lista de operações CNC.

AUDITORIA

Lista de erros e avisos.

32. LISTA DE PEÇAS

Exportar CSV:

codigo
nome
largura
comprimento
espessura
quantidade
material
veio
fita_top
fita_bottom
fita_left
fita_right
chapa
pos_x
pos_y
rotacao


33. LISTA DE OPERAÇÕES

Exportar CSV:

piece_id
operation_id
type
x
y
width
height
diameter
depth
face
tool


34. PROJETOS

Salvar projetos no Supabase.

Estrutura:

projects
materials
sheets
pieces
operations
nesting_results
dxf_exports
audit_logs
tools
users


Relacionamentos:

PROJECT
 ↓
PIECES
 ↓
OPERATIONS

PROJECT
 ↓
SHEETS
 ↓
NESTING

PROJECT
 ↓
DXF
 ↓
AUDIT


35. STORAGE

Armazenar:

CSV original

JSON original

DXF

PDF

PNG

Relatórios

Organização:

/projects/{project_id}/input/
 /csv/
 /json/

 /output/
 /dxf/
 /pdf/
 /maps/


36. PROCESSAMENTO PESADO

O processamento de nesting e geometria deverá ocorrer fora da interface principal quando possível.

Utilizar:

Web Worker

para:

Nesting

Colisão

Cálculo geométrico

Validação

Geração de mapas

Mostrar progresso:

Analisando arquivos... 100%

Construindo peças... 100%

Processando operações... 100%

Executando nesting... 72%

Validando geometrias... 35%

Gerando DXF...


37. PROGRESSO

Criar barra de progresso real.

Etapas:

1. Upload
2. Leitura
3. Interpretação
4. Validação
5. Geometria
6. Nesting
7. Auditoria
8. DXF
9. Relatório
10. Finalização


38. ERROS

Classificar:

CRÍTICO

Impede fabricação.

ERRO

Necessita correção.

WARNING

Possível problema.

INFO

Informação.

Mostrar no painel:

🔴 3 críticos
🟠 5 erros
🟡 8 avisos
🔵 14 informações


39. REGRA DE NÃO-ASSUNÇÃO

O sistema jamais deverá inventar:

Dimensões

Coordenadas

Diâmetros

Profundidades

Veio

Face

Ferramenta

Tolerância

Fita

Operações

Quando não houver informação:

NÃO INFORMADO


40. REGRA DE SEGURANÇA

Nunca permitir exportação final se houver:

ERRO CRÍTICO


Mostrar:

EXPORTAÇÃO BLOQUEADA

Motivo:

Existem erros críticos que podem comprometer a fabricação.


Permitir exportação somente após resolver ou explicitamente liberar pelo usuário, registrando a decisão.

41. DASHBOARD

Mostrar:

PROJETOS
24

PEÇAS PROCESSADAS
8.542

CHAPAS UTILIZADAS
421

APROVEITAMENTO MÉDIO
87,8%

ERROS PENDENTES
3


42. VISUALIZADOR DXF

Criar visualizador interno.

Permitir:

Abrir DXF

Zoom

Pan

Medir distância

Medir área

Selecionar layer

Ocultar layer

Mostrar layer

Ver peça

Ver operações

Ver coordenadas

43. MEDIÇÃO

Ferramenta:

MEDIR

Usuário clica:

Ponto A → Ponto B

Mostrar:

Distância:
720,00 mm


Também permitir medir:

distância

diâmetro

área

perímetro

coordenadas

44. CONTROLE DE VERSÃO

Cada processamento deverá gerar uma versão.

Exemplo:

Projeto
V1
V2
V3


Registrar:

Alterações

Usuário

Data

Arquivos

Nesting

DXF

Permitir voltar para versão anterior.

45. REPROCESSAMENTO

Após qualquer alteração:

NESTING DESATUALIZADO


Botão:

REPROCESSAR

O sistema deverá:

Validar.

Recalcular geometria.

Recalcular nesting.

Executar auditoria.

Gerar nova versão.

Atualizar DXF.

46. CONFIGURAÇÕES AVANÇADAS

Criar:

CONFIGURAÇÕES CNC

Campos:

Diâmetro padrão
GAP
Margem
Precisão decimal
Unidade
Origem
Rotação permitida
Veio obrigatório
Dogbone
Ferramentas


47. PRECISÃO

Padrão:

0,01 mm

Não arredondar coordenadas durante cálculos internos.

Somente arredondar na apresentação visual quando necessário.

48. DESEMPENHO

A aplicação deverá suportar inicialmente:

10.000 peças

50.000 operações

múltiplas chapas

grandes arquivos CSV

JSON complexo

Não carregar tudo simultaneamente no DOM.

Utilizar virtualização de tabelas.

49. EXPERIÊNCIA DO USUÁRIO

O fluxo principal deverá ser extremamente simples:

NOVO PROJETO
      ↓
IMPORTAR CSV / JSON
      ↓
ANALISAR
      ↓
CORRIGIR ERROS
      ↓
GERAR NESTING
      ↓
REVISAR
      ↓
VALIDAR
      ↓
EXPORTAR DXF


Criar botão principal:

GERAR PLANO DE CORTE

50. BOTÃO DE EXPORTAÇÃO

Criar:

EXPORTAR PROJETO

Gerar ZIP contendo:

DXF/
MAPAS/
RELATORIO/
CSV/
VALIDACAO/


Exemplo:

PLANO_CORTE_PROJETO_001.zip


51. DESIGN

Utilizar aparência profissional de software industrial.

Características:

Interface limpa

Dark mode

Painéis técnicos

Tabelas densas

Ícones discretos

Dashboard

CAD viewer central

Sidebar profissional

Status visuais

Feedback de processamento

Evitar aparência de aplicativo genérico.

52. RESPONSIVIDADE

Desktop:

prioridade máxima.

Tablet:

suporte.

Mobile:

visualização e gerenciamento básico.

O editor CAD deverá ser otimizado principalmente para desktop.

53. BANCO DE DADOS

Criar schema relacional no Supabase.

Tabelas:

profiles
projects
project_files
materials
sheets
pieces
piece_operations
nesting_results
nesting_items
tools
dxf_exports
reports
audit_logs
project_versions


Criar:

Foreign Keys

Indexes

Timestamps

RLS

relacionamentos corretos

54. AUTENTICAÇÃO

Preparar:

Login

Cadastro

Recuperação de senha

Perfil

Organização/empresa

Estruturar desde o início para SaaS multiempresa.

55. MULTI-TENANT

Cada empresa deverá possuir:

organization
users
projects
materials
tools


Um usuário não poderá acessar projetos de outra organização.

Utilizar RLS no Supabase.

56. ARQUITETURA FUTURA

Estruturar o código para permitir futuramente:

CNC
ERP
PCP
ORÇAMENTO
ESTOQUE
COMPRAS
PRODUÇÃO
MÁQUINAS
API


Não criar arquitetura descartável.

57. API INTERNA

Criar serviços separados:

parserService
pieceService
geometryService
operationService
nestingService
validationService
dxfService
reportService
auditService


Cada serviço deverá possuir responsabilidades bem definidas.

58. PRINCÍPIO DE INTEGRIDADE

O sistema deverá manter rastreabilidade:

Arquivo original
      ↓
Registro original
      ↓
Peça
      ↓
Operação
      ↓
Geometria
      ↓
Nesting
      ↓
DXF


Cada elemento deverá possuir um ID único.

59. AUDITORIA DE RASTREABILIDADE

Ao selecionar uma peça no nesting, permitir:

VER ORIGEM

Mostrar:

Arquivo:
projeto.csv

Linha:
154

Código:
P034

JSON:
pieces[33]

Operações:
7

Chapa:
CHAPA_004

Posição:
X 1240
Y 820

Rotação:
0°


60. PRINCÍPIO ABSOLUTO

O sistema NÃO deve ser apenas uma interface bonita.

O objetivo é construir um motor real de preparação de fabricação CNC.

Prioridades:

1. INTEGRIDADE DOS DADOS
2. PRECISÃO GEOMÉTRICA
3. FABRICABILIDADE
4. VALIDAÇÃO
5. NESTING
6. COMPATIBILIDADE DXF
7. VECTRIC ASPIRE
8. APROVEITAMENTO
9. DESEMPENHO
10. INTERFACE


61. CRITÉRIOS DE ACEITAÇÃO

O projeto somente será considerado concluído quando for possível:

TESTE 1

Importar CSV com peças.

TESTE 2

Importar JSON com operações.

TESTE 3

Comparar CSV + JSON.

TESTE 4

Visualizar peças.

TESTE 5

Visualizar furos.

TESTE 6

Visualizar rasgos.

TESTE 7

Visualizar pockets.

TESTE 8

Gerar nesting.

TESTE 9

Mover peça manualmente.

TESTE 10

Recalcular nesting.

TESTE 11

Gerar DXF.

TESTE 12

Abrir DXF no visualizador.

TESTE 13

Validar escala 1:1.

TESTE 14

Validar chapa 2740 × 1840.

TESTE 15

Gerar relatório.

TESTE 16

Executar auditoria.

TESTE 17

Detectar erro crítico.

TESTE 18

Bloquear exportação quando necessário.

62. DADOS DE TESTE

Crie automaticamente um projeto de demonstração com:

CHAPA

2740 × 1840 mm

PEÇAS

P001 — 1200 × 600
P002 — 800 × 450
P003 — 600 × 300
P004 — 900 × 400

OPERAÇÕES

P001:

4 furos Ø8

1 rasgo 500 × 6

1 pocket

P002:

6 furos Ø5

P003:

1 recorte circular

P004:

2 rasgos

4 marcações

Utilize esses dados para testar:

Geometria

Nesting

Visualização

DXF

Auditoria

63. NÃO FAZER

Não:

Criar somente mockups.

Criar somente telas sem backend.

Criar botões falsos.

Simular geração de DXF sem realmente gerar.

Simular nesting sem geometria real.

Ignorar operações.

Transformar tudo em retângulos.

Inventar dados.

Ocultar erros.

Permitir exportação silenciosa de dados inconsistentes.

64. IMPLEMENTAÇÃO POR FASES

Construa o sistema incrementalmente.

FASE 1

Layout

Autenticação

Projetos

Upload CSV/JSON

Parser

Banco de dados

FASE 2

Modelo de peças

Operações

Geometria

Validação

FASE 3

Nesting

Visualizador

Edição manual

FASE 4

Gerador DXF

Visualizador DXF

Auditoria

FASE 5

Relatórios

Exportação ZIP

Versionamento

FASE 6

Otimização

Ferramentas

Regras CNC avançadas

65. REGRA PARA O LOVABLE

Não apenas descreva o que deverá ser feito.

IMPLEMENTE.

Crie:

Banco de dados

Componentes

Serviços

APIs

Funções

Interfaces

Validações

Processamento

Exportação

Arquivos reais

Quando uma funcionalidade depender de uma biblioteca externa, utilize uma biblioteca adequada e documente sua utilização no código.

Se uma implementação inicial precisar ser simplificada, mantenha a arquitetura preparada para substituí-la por um algoritmo industrial posteriormente.

66. RESULTADO FINAL

Quero uma aplicação funcional capaz de executar:

CSV
+
JSON
        ↓
ANÁLISE
        ↓
VALIDAÇÃO
        ↓
INTERPRETAÇÃO
        ↓
GEOMETRIA
        ↓
NESTING
        ↓
AUDITORIA
        ↓
DXF
        ↓
VECTRIC ASPIRE
        ↓
CNC


O sistema deverá tratar cada peça como um elemento real de fabricação.

A aplicação deve ser preparada para evolução futura para uma plataforma completa de:

PROJETOS + ORÇAMENTO + PCP + NESTING + CNC + PRODUÇÃO + GESTÃO DE MARCENARIA.

INSTRUÇÃO FINAL

Comece implementando o sistema completo.

Não entregue apenas uma landing page.

Não entregue apenas protótipos.

Não utilize dados falsos para simular funcionalidades que deveriam ser reais.

Construa primeiro a arquitetura, banco de dados e fluxo de processamento.

Depois implemente o parser CSV/JSON, modelo de peças, operações CNC, geometria, nesting, validação, geração de DXF e auditoria.

Ao final, deixe um projeto funcional com dados de demonstração para que todas as funcionalidades possam ser testadas diretamente no navegador.

PRIORIDADE ABSOLUTA: PRECISÃO DOS DADOS → GEOMETRIA → FABRICABILIDADE → NESTING → DXF → VECTRIC ASPIRE.

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://cutsmart-nestpro.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/ecb9239e-ddd5-4fdb-9d6d-89467494dcab).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
