/** Rotas já existentes do Nestor Corte Pro.
 * A tela "Designer" da referência visual corresponde ao Ambiente 3D real.
 * O módulo Nestor Produção está pausado e não entra como atalho novo.
 */
export const HOME_SHORTCUTS = [
  {id:"nesting",label:"Nesting",description:"Otimização de chapas",to:"/nesting"},
  {id:"plano",label:"Plano de corte",description:"Distribuição das peças",to:"/plano-corte"},
  {id:"etiquetas",label:"Etiquetas",description:"Identificação e rastreio",to:"/etiquetas"},
  {id:"cnc",label:"CNC TAP",description:"Simulação e exportação",to:"/cnc"},
  {id:"ambiente",label:"Ambiente 3D",description:"Visualização do mobiliário",to:"/ambiente-3d"},
  {id:"relatorios",label:"Relatórios",description:"Indicadores do projeto",to:"/relatorios"},
  {id:"estoque",label:"Estoque",description:"Chapas e sobras",to:"/estoque"},
  {id:"config",label:"Configurações",description:"Parâmetros do sistema",to:"/configuracoes"},
] as const;
