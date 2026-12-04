export const tabAccessGroups = [
  { key: 'overview', label: 'Painel do Usuário', pages: ['Painel do Usuário'] },
  { key: 'properties', label: 'Imóveis', pages: ['Imóveis'] },
  { key: 'clients', label: 'Clientes & leads', pages: ['Clientes & leads'] },
  { key: 'deals', label: 'Negociações e Funil', pages: ['Negociações', 'Funil'] },
  { key: 'agenda', label: 'Agenda', pages: ['Agenda'] },
  { key: 'messages', label: 'Mensagens e Comunicação', pages: ['Mensagens', 'Comunicação'] },
  { key: 'assistant', label: 'ANA · Assistente IA', pages: ['ANA · Assistente IA'] },
  { key: 'alerts', label: 'Alertas de funil', pages: ['Alertas de funil'] },
  { key: 'queues', label: 'Distribuição e Filas', pages: ['Distribuição', 'Filas'] },
  { key: 'automations', label: 'Automações', pages: ['Automações'] },
  { key: 'analytics', label: 'Análises', pages: ['Análises'] },
  { key: 'marketing', label: 'Marketing', pages: ['Marketing'] },
  { key: 'teams', label: 'Equipes & acessos', pages: ['Equipes & acessos'] },
  { key: 'access_requests', label: 'Solicitações de acesso', pages: ['Solicitações de acesso'] },
  { key: 'settings', label: 'Configurações', pages: ['Configurações'] },
] as const

export type TabAccessKey = (typeof tabAccessGroups)[number]['key']

export const pageTabAccessKey = Object.fromEntries(
  tabAccessGroups.flatMap(({ key, pages }) => pages.map((page) => [page, key])),
) as Record<string, TabAccessKey>
