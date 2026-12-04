import { useContext, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import {
  Bell, Building2, CalendarDays, ChartColumn, CircleAlert,
  Handshake, LayoutDashboard, Menu, Megaphone, MessageSquare, Plus,
  Search, Settings, Sparkles, Upload, Users, UserRoundCheck, X,
} from 'lucide-react'
import { isSupabaseConfigured, supabase } from './lib/supabase'
import AdminSettings from './AdminSettings'
import PropertyMediaManager from './PropertyMediaManager'
import DistributionQueues from './DistributionQueues'
import Communication from './Communication'
import AutomationManager from './AutomationManager'
import MarketingIntegrations from './MarketingIntegrations'
import AnalyticsDashboard from './AnalyticsDashboard'
import { pageTabAccessKey, type TabAccessKey } from './accessTabs'
import { AuthProfileContext } from './auth/AuthProfileContext'

type PropertyRecord = {
  id: string | number
  name: string
  type: string
  purpose: string
  neighborhood: string
  address: string
  cep: string
  owner: string
  broker: string
  brokerId?: string | null
  price: string
  rent: string
  size: number
  bedrooms: number
  bathrooms: number
  suites: number
  parking: number
  iptu: string
  condo: string
  status: string
  description: string
  listingAuthorization?: boolean
}

type ClientRecord = {
  id: string | number
  name: string
  email: string
  phone: string
  interest: string
  observation: string
  stage: string
  origin: string
  neighborhood?: string
  distributionStatus?: string
  assignedTo?: string | null
  createdAt?: string
  value: string
  activities: string[]
  tasks: string[]
}

type DealRecord = {
  id: string | number
  name: string
  clientId?: string | null
  client: string
  property: string
  stage: string
  value: string
  probability: number
  broker: string
  brokerId?: string | null
  createdAt?: string
  notes: string
  tasks: DealTask[]
  history: string[]
}

type DealTask = string | {
  id: string
  type: 'Tarefa' | 'Agendar visita' | 'Proposta' | 'Outros'
  title: string
  scheduledAt?: string
  completed: boolean
  proposalStage?: string
  paymentMethod?: string
}

type DealTaskDraft = {
  type: 'Tarefa' | 'Agendar visita' | 'Proposta' | 'Outros'
  title: string
  date: string
  time: string
  completed: boolean
  proposalStage: string
  paymentMethod: string
}

function formatDealTask(task: DealTask) {
  if (typeof task === 'string') return task
  const timing = task.completed
    ? 'Já realizado'
    : task.scheduledAt
      ? new Date(task.scheduledAt).toLocaleString('pt-BR')
      : 'Sem data'
  const proposal = task.type === 'Proposta'
    ? ` · ${task.proposalStage || 'Rascunho'} · ${task.paymentMethod || 'Pagamento não informado'}`
    : ''
  return `${task.type}: ${task.title} · ${timing}${proposal}`
}

type TeamRecord = {
  id: string | number
  name: string
  description: string
  managerId: string | number | null
}

type TeamUserRecord = {
  id: string | number
  name: string
  email: string
  phone: string
  avatarUrl?: string
  avatarPath?: string | null
  role: 'Executivo' | 'Administrativo' | 'Gerente' | 'Corretor'
  teamId: string | number | null
  status: 'Ativo' | 'Inativo' | 'Aguardando aprovação'
}

type AccessRequestRecord = {
  id: string | number
  name: string
  email: string
  provider: 'Google' | 'E-mail'
  phone: string
  requestedRole: TeamUserRecord['role']
  requestedTeamId: string | number | null
  status: 'Pendente' | 'Aprovado' | 'Rejeitado'
  createdAt: string
}

function roleToDatabase(role: TeamUserRecord['role']): 'ceo' | 'admin' | 'manager' | 'broker' {
  const roles: Record<TeamUserRecord['role'], 'ceo' | 'admin' | 'manager' | 'broker'> = {
    Executivo: 'ceo', Administrativo: 'admin', Gerente: 'manager', Corretor: 'broker',
  }
  return roles[role]
}

function roleFromDatabase(role: string): TeamUserRecord['role'] {
  if (role === 'ceo') return 'Executivo'
  if (role === 'admin' || role === 'collaborator') return 'Administrativo'
  if (role === 'manager') return 'Gerente'
  return 'Corretor'
}

function useLocalState<T>(key: string, initial: T, persist = true) {
  const [value, setValue] = useState<T>(() => {
    if (!persist) return initial
    try {
      const stored = localStorage.getItem(key)
      return stored ? JSON.parse(stored) : initial
    } catch {
      return initial
    }
  })
  const update = (next: T | ((current: T) => T)) => {
    setValue((current) => {
      const resolved = typeof next === 'function' ? (next as (current: T) => T)(current) : next
      if (persist) localStorage.setItem(key, JSON.stringify(resolved))
      return resolved
    })
  }
  return [value, update] as const
}

function moneyToNumber(value: string) {
  const scale = /\bmi(?:lh(?:ões|oes)?)?\b/i.test(value) ? 1_000_000 : /\bmil\b/i.test(value) ? 1_000 : 1
  const normalized = value.replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.')
  const amount = Number(normalized)
  return Number.isFinite(amount) && amount > 0 ? amount * scale : null
}

function numberToMoney(value: number | string | null) {
  if (value === null || value === undefined || value === '') return ''
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 2 }).format(Number(value))
}

type Page = 'Painel do Usuário' | 'Imóveis' | 'Clientes & leads' | 'Negociações' | 'Agenda' |
  'Mensagens' | 'ANA · Assistente IA' | 'Alertas de funil' | 'Distribuição' |
  'Filas' | 'Funil' | 'Automações' | 'Comunicação' |
  'Análises' | 'Marketing' | 'Equipes & acessos' | 'Solicitações de acesso' | 'Configurações'

const groups = [
  { label: 'Operação', items: [
    { label: 'Painel do Usuário', icon: LayoutDashboard },
    { label: 'Imóveis', icon: Building2 },
    { label: 'Clientes & leads', icon: Users },
    { label: 'Negociações', icon: Handshake },
    { label: 'Agenda', icon: CalendarDays },
    { label: 'Mensagens', icon: MessageSquare },
  ]},
  { label: 'Inteligência', items: [
    { label: 'ANA · Assistente IA', icon: Sparkles },
    { label: 'Alertas de funil', icon: Bell },
    { label: 'Distribuição', icon: UserRoundCheck },
    { label: 'Filas', icon: UserRoundCheck },
    { label: 'Funil', icon: ChartColumn },
    { label: 'Automações', icon: Sparkles },
    { label: 'Comunicação', icon: MessageSquare },
    { label: 'Análises', icon: ChartColumn },
    { label: 'Marketing', icon: Megaphone },
  ]},
  { label: 'Administração', items: [
    { label: 'Equipes & acessos', icon: Users },
    { label: 'Solicitações de acesso', icon: UserRoundCheck },
    { label: 'Configurações', icon: Settings },
  ]},
] as const

type OnboardingEntry = { purpose: string; action: string; actionHelp: string }
const onboardingCopy: Record<Page, OnboardingEntry> = {
  'Painel do Usuário': {
    purpose: 'Reúne indicadores atuais de leads, imóveis, negociações e compromissos do CRM.',
    action: 'Indicadores e filtros',
    actionHelp: 'Use os filtros de período e equipe para consultar os registros cadastrados no CRM.',
  },
  Imóveis: {
    purpose: 'Cadastre e consulte imóveis, seus dados comerciais e materiais de divulgação.',
    action: 'Novo imóvel',
    actionHelp: 'Preencha os dados básicos e salve; a galeria de fotos e vídeos será liberada no próprio formulário.',
  },
  'Clientes & leads': {
    purpose: 'Organize contatos, interesses, origem, tarefas e andamento de cada lead.',
    action: 'Novo lead',
    actionHelp: 'Registre os dados de contato e interesse para acompanhar o atendimento.',
  },
  Negociações: {
    purpose: 'Acompanhe oportunidades comerciais em cada etapa até o fechamento.',
    action: 'Nova negociação',
    actionHelp: 'Associe cliente e imóvel, informe valor e mova a oportunidade entre etapas.',
  },
  Agenda: {
    purpose: 'Visualize visitas e compromissos importantes da equipe.',
    action: 'Novo compromisso',
    actionHelp: 'Adicione um horário, tipo e título à agenda local de demonstração; ainda não sincroniza com um calendário externo.',
  },
  Mensagens: {
    purpose: 'Centraliza conversas recebidas pelo WhatsApp Business e Instagram Direct.',
    action: 'Conectar canal',
    actionHelp: 'Conecte uma conta autorizada pela Meta. O envio de texto livre respeita a janela de atendimento de 24 horas.',
  },
  'ANA · Assistente IA': {
    purpose: 'Permite consultar orientações sobre clientes, imóveis e rotinas imobiliárias.',
    action: 'Enviar pergunta',
    actionHelp: 'Digite uma pergunta e envie para receber uma resposta do repertório demonstrativo.',
  },
  'Alertas de funil': {
    purpose: 'Destaca oportunidades que precisam de atenção ou acompanhamento.',
    action: 'Ignorar / Restaurar',
    actionHelp: 'Oculte um alerta da lista ou restaure-o depois.',
  },
  Distribuição: {
    purpose: 'Acompanha a distribuição de leads entre equipes e corretores.',
    action: 'Distribuir lead',
    actionHelp: 'A ação respeita a fila e os critérios de disponibilidade configurados.',
  },
  Filas: {
    purpose: 'Configure filas, participantes, regras de distribuição e ofertas de leads.',
    action: 'Nova fila',
    actionHelp: 'Defina os membros e as regras antes de distribuir leads automaticamente.',
  },
  Funil: {
    purpose: 'Mostra negociações organizadas por etapa do processo comercial.',
    action: 'Nova negociação / mudar etapa',
    actionHelp: 'Crie uma oportunidade ou altere a etapa no cartão para reorganizar o funil.',
  },
  Automações: {
    purpose: 'Crie regras para automatizar tarefas e etapas de clientes e negociações.',
    action: 'Ativar ou desativar automações',
    actionHelp: 'Escolha uma sugestão e ative a regra; com Supabase configurado, ela será executada quando o evento ocorrer.',
  },
  Comunicação: {
    purpose: 'Conecte os canais oficiais de WhatsApp Business e Instagram Direct.',
    action: 'Conectar WhatsApp / Instagram',
    actionHelp: 'A conexão requer um app Meta configurado, permissões aprovadas e URL HTTPS pública.',
  },
  Análises: {
    purpose: 'Acompanha conversões, volume de leads, negociações, equipes e gargalos do funil.',
    action: 'Selecionar período',
    actionHelp: 'Use os filtros de período para comparar leads recebidos, visitas, propostas e movimentações do funil.',
  },
  Marketing: {
    purpose: 'Reúne integrações de anúncios, portais e análise de aquisição.',
    action: 'Ver requisitos',
    actionHelp: 'Consulte os requisitos oficiais de cada provedor; a conexão só é habilitada após configurar OAuth/API e credenciais seguras no servidor.',
  },
  'Equipes & acessos': {
    purpose: 'Gerencie equipes, usuários, funções e acessos à imobiliária.',
    action: 'Nova equipe / Novo usuário',
    actionHelp: 'Organize membros em equipes ou convide usuários com o perfil apropriado.',
  },
  'Solicitações de acesso': {
    purpose: 'Revise pedidos de entrada na imobiliária e acompanhe seus status.',
    action: 'Aprovar / Rejeitar',
    actionHelp: 'Confira os dados do solicitante antes de aprovar e enviar um convite.',
  },
  Configurações: {
    purpose: 'Ajuste dados da imobiliária, permissões e preferências do sistema.',
    action: 'Salvar alterações',
    actionHelp: 'Revise os campos da seção atual e salve para persistir as configurações.',
  },
}
const onboardingPages = groups.flatMap((group) => group.items.map((item) => item.label as Page))

const initialProperties: PropertyRecord[] = [
  { id: 1, name: 'Cobertura no Leblon', type: 'Cobertura', purpose: 'Venda', neighborhood: 'Leblon', address: 'Rua Dias Ferreira, 300', cep: '22431-050', owner: 'Maria Santos', broker: 'Arthur Silva', price: 'R$ 8.400.000', rent: 'R$ 28.000', size: 260, bedrooms: 4, bathrooms: 4, suites: 3, parking: 4, iptu: 'R$ 3.200/mês', condo: 'R$ 4.800/mês', status: 'Disponível', description: 'Cobertura reformada, vista lateral para o mar.' },
  { id: 2, name: 'Apartamento em Ipanema', type: 'Apartamento', purpose: 'Venda', neighborhood: 'Ipanema', address: 'Rua Visconde de Pirajá, 450', cep: '22410-002', owner: 'João Almeida', broker: 'Camila Rocha', price: 'R$ 5.200.000', rent: 'R$ 18.000', size: 180, bedrooms: 3, bathrooms: 3, suites: 2, parking: 2, iptu: 'R$ 2.100/mês', condo: 'R$ 3.100/mês', status: 'Disponível', description: 'Apartamento reformado próximo à praia.' },
  { id: 3, name: 'Residência em Copacabana', type: 'Apartamento', purpose: 'Locação', neighborhood: 'Copacabana', address: 'Rua Constante Ramos, 120', cep: '22051-010', owner: 'Paulo Costa', broker: 'Arthur Silva', price: 'R$ 3.700.000', rent: 'R$ 12.500', size: 220, bedrooms: 3, bathrooms: 2, suites: 1, parking: 2, iptu: 'R$ 1.600/mês', condo: 'R$ 2.400/mês', status: 'Reservado', description: 'Imóvel amplo próximo ao metrô e à praia.' },
  { id: 4, name: 'Studio na Barra', type: 'Studio', purpose: 'Venda', neighborhood: 'Barra da Tijuca', address: 'Av. das Américas, 5000', cep: '22640-100', owner: 'Empresa Horizonte', broker: 'Camila Rocha', price: 'R$ 1.900.000', rent: 'R$ 7.500', size: 72, bedrooms: 1, bathrooms: 1, suites: 1, parking: 1, iptu: 'R$ 800/mês', condo: 'R$ 1.400/mês', status: 'Disponível', description: 'Studio mobiliado em condomínio completo.' },
]

const initialClients: ClientRecord[] = [
  { id: 1, name: 'Fernanda Lima', email: 'fernanda@email.com', phone: '(21) 99841-1002', interest: 'Apartamento de alto padrão no Leblon', observation: 'Busca imóvel para moradia definitiva.', stage: 'Qualificado', origin: 'Instagram', value: 'R$ 5,2 mi', createdAt: new Date(Date.now() - 2 * 86400000).toISOString(), activities: ['Contato iniciado pela campanha do Instagram'], tasks: ['Visita ao Leblon — 09/12'] },
  { id: 2, name: 'Julio César', email: 'julio@email.com', phone: '(21) 99711-2250', interest: 'Cobertura ou apartamento amplo', observation: 'Cliente indica preferencia por exclusividade e vista.', stage: 'Proposta', origin: 'Indicação', value: 'R$ 8,4 mi', createdAt: new Date(Date.now() - 5 * 86400000).toISOString(), activities: ['Proposta enviada'], tasks: ['Ligar para confirmar proposta'] },
  { id: 3, name: 'Ana Souza', email: 'ana@email.com', phone: '(21) 98822-4100', interest: 'Apartamento compacto para investimento', observation: 'Avalia locação e potencial de liquidez.', stage: 'Negociação', origin: 'Google', value: 'R$ 3,7 mi', createdAt: new Date(Date.now() - 16 * 86400000).toISOString(), activities: ['Visita realizada'], tasks: ['Enviar documentação'] },
  { id: 4, name: 'Carlos Henrique', email: 'carlos@email.com', phone: '(21) 99330-9812', interest: 'Studio para investimento', observation: 'Primeiro contato aguardando triagem.', stage: 'Novo Lead', origin: 'WhatsApp', value: 'R$ 1,9 mi', createdAt: new Date(Date.now() - 32 * 86400000).toISOString(), activities: ['Lead recebido pelo WhatsApp'], tasks: ['Fazer primeiro contato'] },
]

const initialTeams: TeamRecord[] = [
  { id: 1, name: 'Equipe Zona Sul', description: 'Atendimento especializado em Leblon, Ipanema e Lagoa.', managerId: 2 },
  { id: 2, name: 'Equipe Barra & Oeste', description: 'Captação e atendimento na Barra da Tijuca e Zona Oeste.', managerId: 4 },
]

const initialUsers: TeamUserRecord[] = [
  { id: 1, name: 'Arthur Silva', email: 'arthur@quintalcarioca.com', phone: '(21) 99910-1001', role: 'Executivo', teamId: null, status: 'Ativo' },
  { id: 2, name: 'Camila Rocha', email: 'camila@quintalcarioca.com', phone: '(21) 99910-1002', role: 'Gerente', teamId: 1, status: 'Ativo' },
  { id: 3, name: 'Bruno Lima', email: 'bruno@quintalcarioca.com', phone: '(21) 99910-1003', role: 'Corretor', teamId: 1, status: 'Ativo' },
  { id: 4, name: 'Juliana Alves', email: 'juliana@quintalcarioca.com', phone: '(21) 99910-1004', role: 'Gerente', teamId: 2, status: 'Ativo' },
  { id: 5, name: 'Rafael Costa', email: 'rafael@quintalcarioca.com', phone: '(21) 99910-1005', role: 'Administrativo', teamId: 2, status: 'Ativo' },
]

const initialDeals: DealRecord[] = [
  { id: 1, name: 'Cobertura Leblon - Fernanda', client: 'Fernanda Lima', property: 'Cobertura no Leblon', stage: 'Qualificação', value: 'R$ 5.200.000', probability: 60, broker: 'Arthur Silva', notes: 'Cliente avalia compra para moradia.', createdAt: new Date(Date.now() - 3 * 86400000).toISOString(), tasks: ['Agendar visita'], history: ['Negociação criada recentemente'] },
  { id: 2, name: 'Cobertura Leblon - Julio', client: 'Julio César', property: 'Cobertura no Leblon', stage: 'Proposta', value: 'R$ 8.400.000', probability: 75, broker: 'Arthur Silva', notes: 'Proposta aguardando aprovação.', createdAt: new Date(Date.now() - 14 * 86400000).toISOString(), tasks: ['Confirmar proposta'], history: ['Negociação criada recentemente'] },
  { id: 3, name: 'Residência Copacabana - Ana', client: 'Ana Souza', property: 'Residência em Copacabana', stage: 'Negociação', value: 'R$ 3.700.000', probability: 82, broker: 'Arthur Silva', notes: 'Analisar custos de condomínio e IPTU.', createdAt: new Date(Date.now() - 35 * 86400000).toISOString(), tasks: ['Enviar documentação'], history: ['Negociação criada recentemente'] },
]

function Sidebar({ active, setActive, close, hiddenTabs = [], accessLoading = false }: { active: Page; setActive: (page: Page) => void; close?: () => void; hiddenTabs?: TabAccessKey[]; accessLoading?: boolean }) {
  return (
    <div className="sidebar-inner">
      <div className="brand">
        <img className="brand-logo" src="https://media.base44.com/images/public/6b07cc0e36ebbf7465b5a6f9/657eaff9baa0fdd4188d692a2d2f943d_generated_8100b39c.png" alt="Witcher CRM" />
        <div><p className="brand-name">WITCHER</p><p className="brand-subtitle">Quintal Carioca</p></div>
        {close && <button className="mobile-close" onClick={close} aria-label="Fechar"><X size={18} /></button>}
      </div>
      <div className="sidebar-rule" />
      <nav className="navigation">
        {accessLoading ? <p className="nav-group-label">Carregando acessos…</p> : groups.map((group) => {
          const visibleItems = group.items.filter((item) => {
            const tabKey = pageTabAccessKey[item.label]
            return !tabKey || !hiddenTabs.includes(tabKey)
          })
          if (visibleItems.length === 0) return null
          return (
          <div className="nav-group" key={group.label}>
            <p className="nav-group-label">{group.label}</p>
            {visibleItems.map((item) => {
              const Icon = item.icon
              return (
                <button key={item.label} className={`nav-item ${active === item.label ? 'active' : ''}`} onClick={() => { setActive(item.label as Page); close?.() }}>
                  <Icon size={16} /><span>{item.label}</span>
                </button>
              )
            })}
          </div>
          )
        })}
      </nav>
      <div className="sidebar-rule" />
      <div className="sidebar-footer"><p>Gestão · Inteligência</p><span>Continuidade comercial</span></div>
    </div>
  )
}

function PageHeader({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <div className="page-header">
      <div><p className="eyebrow">Witcher CRM</p><h2>{title}</h2></div>
      {action && <button className="primary-button" onClick={onAction}><Plus size={15} />{action}</button>}
    </div>
  )
}

function Overview() {
  type OverviewData = {
    clients: ClientRecord[]
    properties: PropertyRecord[]
    deals: DealRecord[]
    teams: TeamRecord[]
    users: TeamUserRecord[]
    demo: boolean
  }
  const [period, setPeriod] = useState('30D')
  const [selectedTeam, setSelectedTeam] = useState('all')
  const [data, setData] = useState<OverviewData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    const load = async () => {
      if (!supabase) {
        try {
          const readLocal = <T,>(key: string, fallback: T): T => {
            const stored = localStorage.getItem(key)
            if (!stored) return fallback
            const parsed: unknown = JSON.parse(stored)
            if (!Array.isArray(parsed)) throw new Error(`Os dados locais de "${key}" têm formato inválido.`)
            return parsed as T
          }
          const localClients = readLocal<ClientRecord[]>('witcher-clients', initialClients)
          const localProperties = readLocal<PropertyRecord[]>('witcher-properties', initialProperties)
          const localDeals = readLocal<DealRecord[]>('witcher-deals', initialDeals)
          const localTeams = readLocal<TeamRecord[]>('witcher-teams', initialTeams)
          const localUsers = readLocal<TeamUserRecord[]>('witcher-users', initialUsers)
          if (active) {
            setData({ clients: localClients, properties: localProperties, deals: localDeals, teams: localTeams, users: localUsers, demo: true })
            setLoading(false)
          }
        } catch (caught) {
          if (active) {
            setError(caught instanceof Error ? caught.message : 'Não foi possível ler os dados locais do CRM.')
            setLoading(false)
          }
        }
        return
      }

      const { data: userData, error: userError } = await supabase.auth.getUser()
      if (userError || !userData.user) {
        if (active) {
          setError(userError?.message || 'Entre na sua conta para carregar o painel.')
          setLoading(false)
        }
        return
      }
      const { data: profile, error: profileError } = await supabase.from('profiles')
        .select('organization_id')
        .eq('id', userData.user.id)
        .single()
      if (profileError || !profile?.organization_id) {
        if (active) {
          setError(profileError?.message || 'Organização do usuário não encontrada.')
          setLoading(false)
        }
        return
      }
      const [clientsResult, propertiesResult, dealsResult, profilesResult, teamsResult] = await Promise.all([
        supabase.from('clients')
          .select('id, name, stage, created_at, assigned_to, tasks')
          .eq('organization_id', profile.organization_id),
        supabase.from('properties')
          .select('id, title, status, broker_id')
          .eq('organization_id', profile.organization_id),
        supabase.from('deals')
          .select('id, name, client_id, client_name, property_title, stage, value, probability, broker_id, broker_name, notes, tasks, history, created_at')
          .eq('organization_id', profile.organization_id),
        supabase.from('profiles')
          .select('id, full_name, team_id')
          .eq('organization_id', profile.organization_id),
        supabase.from('teams')
          .select('id, name, description, manager_id')
          .eq('organization_id', profile.organization_id),
      ])
      if (!active) return
      const queryError = clientsResult.error || propertiesResult.error || dealsResult.error || profilesResult.error || teamsResult.error
      if (queryError) {
        setError(queryError.message)
        setLoading(false)
        return
      }
      const profiles = profilesResult.data || []
      const profileNames = new Map(profiles.map((item) => [item.id, item.full_name || '']))
      setData({
        clients: (clientsResult.data || []).map((item) => ({
          id: item.id,
          name: item.name,
          email: '',
          phone: '',
          interest: '',
          observation: '',
          stage: item.stage,
          origin: '',
          value: '',
          assignedTo: item.assigned_to,
          createdAt: item.created_at,
          activities: [],
          tasks: Array.isArray(item.tasks) ? item.tasks as string[] : [],
        })),
        properties: (propertiesResult.data || []).map((item) => ({
          id: item.id,
          name: item.title,
          type: '',
          purpose: '',
          neighborhood: '',
          address: '',
          cep: '',
          owner: '',
          broker: item.broker_id ? profileNames.get(item.broker_id) || '' : '',
          brokerId: item.broker_id,
          price: '',
          rent: '',
          size: 0,
          bedrooms: 0,
          bathrooms: 0,
          suites: 0,
          parking: 0,
          iptu: '',
          condo: '',
          status: item.status,
          description: '',
        })),
        deals: (dealsResult.data || []).map((item) => ({
          id: item.id,
          name: item.name,
          clientId: item.client_id,
          client: item.client_name,
          property: item.property_title,
          stage: item.stage,
          value: numberToMoney(item.value),
          probability: item.probability,
          broker: item.broker_name,
          brokerId: item.broker_id,
          notes: item.notes,
          tasks: Array.isArray(item.tasks) ? item.tasks as DealTask[] : [],
          history: Array.isArray(item.history) ? item.history : [],
          createdAt: item.created_at,
        })),
        teams: (teamsResult.data || []).map((item) => ({
          id: item.id,
          name: item.name,
          description: item.description || '',
          managerId: item.manager_id,
        })),
        users: profiles.map((item) => ({
          id: item.id,
          name: item.full_name || '',
          email: '',
          phone: '',
          role: 'Corretor' as const,
          teamId: item.team_id,
          status: 'Ativo' as const,
        })),
        demo: false,
      })
      setLoading(false)
    }
    void load()
    return () => { active = false }
  }, [])

  const metrics = useMemo(() => {
    if (!data) return null
    const today = new Date()
    const start = new Date(today)
    if (period === 'ANO') {
      start.setMonth(0, 1)
      start.setHours(0, 0, 0, 0)
    } else start.setDate(start.getDate() - (period === '90D' ? 90 : 30))
    const profiles = new Map(data.users.map((user) => [String(user.id), user]))
    const teamForUser = (id: string | number | null | undefined, name?: string) => {
      const profile = id != null ? profiles.get(String(id)) : undefined
      const matched = profile || data.users.find((user) => name && user.name === name)
      return matched?.teamId == null ? 'unassigned' : String(matched.teamId)
    }
    const teamMatches = (teamId: string) => selectedTeam === 'all' || selectedTeam === teamId
    const inPeriod = (createdAt?: string) => {
      if (!createdAt) return false
      const created = new Date(createdAt)
      return Number.isFinite(created.getTime()) && created >= start && created <= today
    }
    const teamForClient = (client: ClientRecord) => {
      if (client.assignedTo) return teamForUser(client.assignedTo)
      const linkedDeal = data.deals.find((deal) =>
        (deal.clientId && String(deal.clientId) === String(client.id)) || deal.client === client.name)
      return linkedDeal ? teamForUser(linkedDeal.brokerId, linkedDeal.broker) : 'unassigned'
    }
    const filteredClients = data.clients.filter((client) =>
      inPeriod(client.createdAt) && teamMatches(teamForClient(client)))
    const undatedClients = data.clients.filter((client) =>
      !client.createdAt && teamMatches(teamForClient(client))).length
    const filteredDeals = data.deals.filter((deal) => teamMatches(teamForUser(deal.brokerId, deal.broker)))
    const activeDeals = filteredDeals.filter((deal) =>
      !['fechado', 'concluido', 'concluida', 'ganho', 'won', 'closed', 'perdido', 'lost'].includes(
        deal.stage.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(),
      ))
    const availableProperties = data.properties.filter((property) => {
      const status = property.status.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      return ['disponivel', 'available', 'ativo'].includes(status)
        && teamMatches(teamForUser(property.brokerId, property.broker))
    })
    const sumValue = (deals: DealRecord[]) => deals.reduce((total, deal) =>
      total + (moneyToNumber(deal.value) || 0), 0)
    const stageNames = [...new Set(['Qualificação', 'Visita', 'Proposta', 'Negociação', 'Fechamento', ...activeDeals.map((deal) => deal.stage)])]
      .filter((stage) => activeDeals.some((deal) => deal.stage === stage))
    const pipeline = stageNames.map((stage) => {
      const deals = activeDeals.filter((deal) => deal.stage === stage)
      return { stage, count: deals.length, value: sumValue(deals) }
    })
    const maxStageCount = Math.max(1, ...pipeline.map((stage) => stage.count))
    const proposals = activeDeals.filter((deal) => deal.stage.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase() === 'proposta')
    const todayAppointments = filteredDeals.flatMap((deal) => deal.tasks.flatMap((task) => {
      if (typeof task === 'string' || !task.scheduledAt) return []
      const scheduledAt = new Date(task.scheduledAt)
      if (!Number.isFinite(scheduledAt.getTime()) || scheduledAt.toDateString() !== today.toDateString()) return []
      return [{ id: `${deal.id}-${task.id}`, time: scheduledAt, title: `${task.type}: ${task.title}`, client: deal.client }]
    })).sort((a, b) => a.time.getTime() - b.time.getTime())
    return {
      leads: filteredClients.length,
      leadsInService: filteredClients.filter((client) => client.stage.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes('atendimento')).length,
      undatedClients,
      availableProperties: availableProperties.length,
      totalProperties: data.properties.filter((property) => teamMatches(teamForUser(property.brokerId, property.broker))).length,
      activeDeals: activeDeals.length,
      pipelineValue: sumValue(activeDeals),
      proposals: proposals.length,
      proposalValue: sumValue(proposals),
      pipeline,
      maxStageCount,
      todayAppointments,
    }
  }, [data, period, selectedTeam])

  const teamLabel = selectedTeam === 'all'
    ? 'Todas as equipes'
    : selectedTeam === 'unassigned'
      ? 'Sem equipe'
      : data?.teams.find((team) => String(team.id) === selectedTeam)?.name || 'Equipe'
  return (
    <>
      <PageHeader title="Painel do Usuário" />
      <section className="hero">
        <div className="hero-glow" />
        <div className="hero-main">
          <div><span className="agency">Resumo do CRM {data?.demo ? '· dados locais' : ''}</span><h2>Indicadores da sua operação, atualizados com os cadastros do CRM.</h2><p>O período filtra os novos leads; funil, estoque e compromissos refletem os registros atuais.</p></div>
          <div className="hero-controls">
            <div className="period-control">{['30D', '90D', 'ANO'].map((item) => <button key={item} className={period === item ? 'selected' : ''} onClick={() => setPeriod(item)}>{item}</button>)}</div>
            <select aria-label="Equipe" value={selectedTeam} onChange={(event) => setSelectedTeam(event.target.value)}>
              <option value="all">Todas as equipes</option>
              {data?.teams.map((team) => <option key={team.id} value={String(team.id)}>{team.name}</option>)}
              <option value="unassigned">Sem equipe</option>
            </select>
          </div>
        </div>
      </section>
      {error && <div className="settings-error" role="alert">{error}</div>}
      {loading && <p className="empty-state">Carregando dados do CRM…</p>}
      {!loading && !error && metrics && <><section className="stats-grid">
        {[
          ['Leads no período', String(metrics.leads), metrics.undatedClients ? `${metrics.undatedClients} sem data de cadastro` : `${metrics.leadsInService} em atendimento`, Users],
          ['Imóveis disponíveis', String(metrics.availableProperties), `${metrics.totalProperties} imóveis no filtro`, Building2],
          ['Negociações ativas', String(metrics.activeDeals), `${numberToMoney(metrics.pipelineValue)} em pipeline`, Handshake],
          ['Propostas em andamento', String(metrics.proposals), `${numberToMoney(metrics.proposalValue)} em propostas`, ChartColumn],
        ].map(([label, value, hint, Icon]: any) => (
          <article className="stat-card" key={label}><div className="stat-icon"><Icon size={17} /></div><p className="stat-label">{label}</p><p className="stat-value">{value}</p><p className="stat-hint">{hint}</p></article>
        ))}
      </section>
      <section className="dashboard-grid">
        <article className="panel pipeline-panel">
          <div className="panel-header"><div><p className="panel-label">Funil comercial</p><p className="panel-subtitle">Negociações ativas · {teamLabel}</p></div><span className="panel-badge">{numberToMoney(metrics.pipelineValue)}</span></div>
          {metrics.pipeline.length
            ? <div className="pipeline-chart">{metrics.pipeline.map(({ stage, count, value }) => <div className="pipeline-row" key={stage}><div className="pipeline-meta"><span>{stage}</span><strong>{count}</strong></div><div className="pipeline-track"><div className="pipeline-fill" style={{ width: `${(count / metrics.maxStageCount) * 100}%` }} /></div><span className="pipeline-value">{numberToMoney(value)}</span></div>)}</div>
            : <p className="empty-state">Nenhuma negociação ativa para os filtros selecionados.</p>}
        </article>
        <article className="panel agenda-panel"><p className="panel-label">Agenda de hoje</p><p className="panel-subtitle">Tarefas de negociações com horário cadastrado</p>
          {metrics.todayAppointments.length
            ? <div className="agenda-list">{metrics.todayAppointments.map(({ id, time, title, client }) => <div className="agenda-item" key={id}><span>{time.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span><div><strong>{title}</strong><small>{client}</small></div></div>)}</div>
            : <p className="empty-state">Nenhum compromisso cadastrado para hoje.</p>}
        </article>
      </section>
      </>}
    </>
  )
}

function Properties() {
  const [search, setSearch] = useState('')
  const [neighborhood, setNeighborhood] = useState('Todos')
  const [properties, setProperties] = useLocalState<PropertyRecord[]>('witcher-properties', isSupabaseConfigured ? [] : initialProperties, !isSupabaseConfigured)
  const [selected, setSelected] = useState<PropertyRecord | null>(null)
  const [editing, setEditing] = useState(false)
  const [selectedMediaFiles, setSelectedMediaFiles] = useState<File[]>([])
  const [propertyError, setPropertyError] = useState('')
  const [brokerOptions, setBrokerOptions] = useState<Array<{ id: string; full_name: string }>>([])
  const emptyProperty: PropertyRecord = { id: 0, name: '', type: 'Apartamento', purpose: 'Venda', neighborhood: '', address: '', cep: '', owner: '', broker: '', brokerId: null, price: '', rent: '', size: 0, bedrooms: 0, bathrooms: 0, suites: 0, parking: 0, iptu: '', condo: '', status: 'Disponível', description: '', listingAuthorization: false }
  const [draft, setDraft] = useState<PropertyRecord>(emptyProperty)
  const filtered = properties.filter((item) => item.name.toLowerCase().includes(search.toLowerCase()) && (neighborhood === 'Todos' || item.neighborhood === neighborhood))
  const openNew = () => { setDraft(emptyProperty); setSelectedMediaFiles([]); setEditing(true); setSelected(null) }
  useEffect(() => {
    if (!supabase) return
    let active = true
    const load = async () => {
      const { data: userData, error: userError } = await supabase!.auth.getUser()
      if (userError || !userData.user) { if (active) setPropertyError(userError?.message || 'Sessão não encontrada.'); return }
      const { data: profile, error: profileError } = await supabase!.from('profiles').select('organization_id').eq('id', userData.user.id).single()
      if (profileError || !profile?.organization_id) { if (active) setPropertyError(profileError?.message || 'Organização do usuário não encontrada.'); return }
      const [propertyResult, profileResult] = await Promise.all([
        supabase!.from('properties').select('id, title, description, property_type, purpose, address, sale_price, rental_price, area_m2, bedrooms, bathrooms, parking_spaces, iptu, condo_fee, owner_name, broker_id, listing_authorization, status').eq('organization_id', profile.organization_id).order('updated_at', { ascending: false }),
        supabase!.from('profiles').select('id, full_name').eq('organization_id', profile.organization_id),
      ])
      if (!active) return
      if (propertyResult.error || profileResult.error) { setPropertyError(propertyResult.error?.message || profileResult.error?.message || 'Falha ao carregar imóveis.'); return }
      setBrokerOptions(profileResult.data || [])
      const brokerNames = new Map((profileResult.data || []).map((person) => [person.id, person.full_name]))
      setProperties((propertyResult.data || []).map((item) => {
        const address = item.address as Record<string, string>
        const statusLabels: Record<string, string> = { available: 'Disponível', reserved: 'Reservado', sold: 'Vendido', rented: 'Locado' }
        return {
          id: item.id,
          name: item.title,
          type: item.property_type,
          purpose: item.purpose,
          neighborhood: address?.neighborhood || '',
          address: address?.street || '',
          cep: address?.cep || '',
          owner: item.owner_name,
          broker: item.broker_id ? brokerNames.get(item.broker_id) || '' : '',
          brokerId: item.broker_id,
          price: numberToMoney(item.sale_price),
          rent: numberToMoney(item.rental_price),
          size: Number(item.area_m2 || 0),
          bedrooms: item.bedrooms,
          bathrooms: item.bathrooms,
          suites: Number(address?.suites || 0),
          parking: item.parking_spaces,
          iptu: numberToMoney(item.iptu),
          condo: numberToMoney(item.condo_fee),
          status: statusLabels[item.status] || item.status,
          description: item.description,
          listingAuthorization: item.listing_authorization,
        }
      }))
    }
    void load()
    return () => { active = false }
  }, [])
  const save = async (event: FormEvent) => {
    event.preventDefault()
    setPropertyError('')
    const record = { ...draft, id: draft.id || Date.now(), name: draft.name.trim() }
    record.address = record.address.trim()
    record.neighborhood = record.neighborhood.trim()
    record.owner = record.owner.trim()
    if (!record.name || !record.address || !record.neighborhood || !record.owner) {
      setPropertyError('Preencha título, endereço, bairro e proprietário.')
      return
    }
    const counts = [record.bedrooms, record.bathrooms, record.suites, record.parking]
    if (counts.some((value) => !Number.isInteger(value) || value < 0)) {
      setPropertyError('Dormitórios, banheiros, suítes e vagas devem ser números inteiros não negativos.')
      return
    }
    if (!Number.isFinite(record.size) || record.size < 0) {
      setPropertyError('A metragem deve ser um número não negativo.')
      return
    }
    for (const [label, value] of [['Preço de venda', record.price], ['Valor de locação', record.rent], ['IPTU', record.iptu], ['Condomínio', record.condo]]) {
      if (value.trim() && moneyToNumber(value) === null) {
        setPropertyError(`${label}: informe um valor monetário válido e maior que zero.`)
        return
      }
    }
    if (supabase) {
      const { data: userData, error: userError } = await supabase.auth.getUser()
      if (userError || !userData.user) { setPropertyError(userError?.message || 'Sessão não encontrada.'); return }
      const { data: profile, error: profileError } = await supabase.from('profiles').select('organization_id').eq('id', userData.user.id).single()
      if (profileError || !profile?.organization_id) { setPropertyError(profileError?.message || 'Organização do usuário não encontrada.'); return }
      const { data: broker, error: brokerError } = await supabase.from('profiles')
        .select('id, full_name')
        .eq('organization_id', profile.organization_id)
        .eq('id', draft.brokerId || userData.user.id)
        .maybeSingle()
      if (brokerError || !broker) {
        setPropertyError(brokerError?.message || 'O corretor selecionado não pertence a esta imobiliária.')
        return
      }
      record.broker = broker.full_name
      record.brokerId = broker.id
      const status: Record<string, string> = { Disponível: 'available', Reservado: 'reserved', Vendido: 'sold', Locado: 'rented' }
      const values = {
        organization_id: profile.organization_id,
        title: record.name,
        description: record.description,
        property_type: record.type,
        purpose: record.purpose,
        address: { street: record.address, neighborhood: record.neighborhood, cep: record.cep, suites: record.suites },
        sale_price: moneyToNumber(record.price),
        rental_price: moneyToNumber(record.rent),
        area_m2: record.size || null,
        bedrooms: record.bedrooms,
        bathrooms: record.bathrooms,
        parking_spaces: record.parking,
        iptu: moneyToNumber(record.iptu),
        condo_fee: moneyToNumber(record.condo),
        owner_name: record.owner,
        broker_id: broker?.id || userData.user.id,
        listing_authorization: Boolean(record.listingAuthorization),
        status: status[record.status] || 'available',
      }
      const result = record.id && typeof record.id === 'string'
        ? await supabase.from('properties').update(values).eq('id', record.id).select('id').single()
        : await supabase.from('properties').insert(values).select('id').single()
      if (result.error) { setPropertyError(result.error.message); return }
      record.id = result.data.id
    }
    setProperties((items) => draft.id ? items.map((item) => item.id === draft.id ? record : item) : [...items, record])
    if (supabase && typeof record.id === 'string' && typeof draft.id !== 'string') {
      setDraft(record)
      setEditing(true)
    } else if (!supabase && selectedMediaFiles.length > 0) {
      setDraft(record)
      setPropertyError('Imóvel salvo no modo demonstração. Os arquivos não foram enviados; configure o Supabase para armazená-los.')
    } else setEditing(false)
  }
  return <>
    <PageHeader title="Imóveis" />
    {propertyError && <div className="settings-error" role="alert">{propertyError}</div>}
    <button className="primary-button page-action" onClick={openNew}><Plus size={15} />Novo imóvel</button>
    <div className="toolbar">
      <label className="search-box"><Search size={15} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar imóvel" /></label>
      <select value={neighborhood} onChange={(e) => setNeighborhood(e.target.value)}><option>Todos</option><option>Leblon</option><option>Ipanema</option><option>Copacabana</option><option>Barra da Tijuca</option></select>
    </div>
    <section className="cards-grid">{filtered.map((item) => <article className="property-card clickable" key={item.id} onClick={() => setSelected(item)}><div className="property-image"><Building2 size={38} /></div><div className="card-body"><span className="status">{item.status}</span><h3>{item.name}</h3><p>{item.neighborhood} · {item.size} m²</p><strong>{item.price}</strong></div></article>)}</section>
    {selected && <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && setSelected(null)}><section className="detail-modal"><div className="modal-header"><div><p className="eyebrow">Cadastro do imóvel</p><h2>{selected.name}</h2></div><button onClick={() => setSelected(null)}><X size={18} /></button></div><div className="detail-grid"><div><span>Tipo</span><strong>{selected.type}</strong></div><div><span>Finalidade</span><strong>{selected.purpose}</strong></div><div><span>Endereço</span><strong>{selected.address}</strong></div><div><span>Bairro</span><strong>{selected.neighborhood}</strong></div><div><span>CEP</span><strong>{selected.cep}</strong></div><div><span>Proprietário</span><strong>{selected.owner}</strong></div><div><span>Corretor captador</span><strong>{selected.broker}</strong></div><div><span>Preço</span><strong>{selected.price}</strong></div><div><span>Locação</span><strong>{selected.rent}</strong></div><div><span>Área</span><strong>{selected.size} m²</strong></div><div><span>Dormitórios</span><strong>{selected.bedrooms}</strong></div><div><span>Banheiros</span><strong>{selected.bathrooms ?? 0}</strong></div><div><span>Suítes</span><strong>{selected.suites}</strong></div><div><span>Vagas</span><strong>{selected.parking}</strong></div><div><span>IPTU</span><strong>{selected.iptu}</strong></div><div><span>Condomínio</span><strong>{selected.condo}</strong></div><div><span>Status</span><strong>{selected.status}</strong></div></div><p className="detail-description">{selected.description}</p>{typeof selected.id === 'string' && <PropertyMediaManager propertyId={selected.id} />}<div className="modal-actions"><button className="secondary-button" onClick={() => setSelected(null)}>Fechar</button><button className="primary-button" onClick={() => { setDraft({ ...selected, bathrooms: selected.bathrooms ?? 0, brokerId: selected.brokerId ?? null }); setSelectedMediaFiles([]); setEditing(true); setSelected(null) }}>Editar imóvel</button></div></section></div>}
    {editing && <div className="modal-backdrop"><form className="detail-modal form-modal" onSubmit={save}><div className="modal-header"><div><p className="eyebrow">Cadastro completo</p><h2>{typeof draft.id === 'string' ? 'Editar imóvel' : 'Novo imóvel'}</h2></div><button type="button" onClick={() => setEditing(false)}><X size={18} /></button></div><div className="form-grid">
      <label>Título<input required value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
      <label>Tipo<select value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value })}><option>Apartamento</option><option>Casa</option><option>Cobertura</option><option>Studio</option><option>Terreno</option><option>Comercial</option></select></label>
      <label>Finalidade<select value={draft.purpose} onChange={(e) => setDraft({ ...draft, purpose: e.target.value })}><option>Venda</option><option>Locação</option><option>Venda ou locação</option></select></label>
      <label>Status<select value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value })}><option>Disponível</option><option>Reservado</option><option>Vendido</option><option>Locado</option></select></label>
      <label>Endereço<input required value={draft.address} onChange={(e) => setDraft({ ...draft, address: e.target.value })} /></label>
      <label>Bairro<input required value={draft.neighborhood} onChange={(e) => setDraft({ ...draft, neighborhood: e.target.value })} /></label>
      <label>CEP<input inputMode="numeric" pattern="[0-9]{5}-?[0-9]{3}" title="Informe um CEP com 8 dígitos." maxLength={9} value={draft.cep} onChange={(e) => setDraft({ ...draft, cep: e.target.value })} /></label>
      <label>Proprietário<input required value={draft.owner} onChange={(e) => setDraft({ ...draft, owner: e.target.value })} /></label>
      <label>Corretor que captou{isSupabaseConfigured
        ? <select value={draft.brokerId || ''} onChange={(event) => {
          const broker = brokerOptions.find((option) => option.id === event.target.value)
          setDraft({ ...draft, brokerId: broker?.id || null, broker: broker?.full_name || '' })
        }}><option value="">Usuário atual</option>{brokerOptions.map((broker) => <option key={broker.id} value={broker.id}>{broker.full_name || broker.id}</option>)}</select>
        : <input value={draft.broker} onChange={(e) => setDraft({ ...draft, broker: e.target.value })} />}</label>
      <label className="full-field listing-authorization-field"><input type="checkbox" checked={Boolean(draft.listingAuthorization)} onChange={(e) => setDraft({ ...draft, listingAuthorization: e.target.checked })} /><span>Autorização do proprietário para divulgação</span></label>
      <label>Preço de venda<input value={draft.price} onChange={(e) => setDraft({ ...draft, price: e.target.value })} /></label>
      <label>Valor de locação<input value={draft.rent} onChange={(e) => setDraft({ ...draft, rent: e.target.value })} /></label>
      <label>Metragem (m²)<input type="number" min="0" step="0.01" value={draft.size} onChange={(e) => setDraft({ ...draft, size: Number(e.target.value) })} /></label>
      <label>Dormitórios<input type="number" min="0" step="1" value={draft.bedrooms} onChange={(e) => setDraft({ ...draft, bedrooms: Number(e.target.value) })} /></label>
      <label>Banheiros<input type="number" min="0" step="1" value={draft.bathrooms} onChange={(e) => setDraft({ ...draft, bathrooms: Number(e.target.value) })} /></label>
      <label>Suítes<input type="number" min="0" step="1" value={draft.suites} onChange={(e) => setDraft({ ...draft, suites: Number(e.target.value) })} /></label>
      <label>Vagas<input type="number" min="0" step="1" value={draft.parking} onChange={(e) => setDraft({ ...draft, parking: Number(e.target.value) })} /></label>
      <label>IPTU<input value={draft.iptu} onChange={(e) => setDraft({ ...draft, iptu: e.target.value })} /></label>
      <label>Condomínio<input value={draft.condo} onChange={(e) => setDraft({ ...draft, condo: e.target.value })} /></label>
      <label className="full-field">Descrição<textarea value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></label>
    </div>{typeof draft.id === 'string'
      ? <PropertyMediaManager propertyId={draft.id} initialFiles={selectedMediaFiles} onInitialFilesProcessed={() => setSelectedMediaFiles([])} />
      : <div className="property-media-pending"><strong>Fotos e vídeos</strong><p>Selecione fotos e vídeos agora. No Supabase, eles serão enviados depois que você salvar os dados do imóvel.</p><label className="secondary-button property-media-select"><Upload size={14} />Selecionar arquivos<input className="visually-hidden-file" type="file" multiple accept="image/jpeg,image/png,image/webp,image/avif,video/mp4,video/quicktime,video/webm" onChange={(event) => { const files = Array.from(event.currentTarget.files || []); setSelectedMediaFiles(files); event.currentTarget.value = '' }} /></label>{selectedMediaFiles.length > 0 && <div className="property-media-selected"><strong>{selectedMediaFiles.length} arquivo(s) selecionado(s)</strong><ul>{selectedMediaFiles.map((file, index) => <li key={`${file.name}-${index}`}>{file.name}</li>)}</ul><button type="button" className="secondary-button" onClick={() => setSelectedMediaFiles([])}>Limpar seleção</button></div>}{!supabase && <p className="property-media-config-note">Modo demonstração: os arquivos podem ser selecionados, mas só serão enviados e armazenados após configurar o Supabase.</p>}</div>}
    {propertyError && <div className="settings-error" role="alert">{propertyError}</div>}
    <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setEditing(false)}>Cancelar</button><button type="submit" className="primary-button">{typeof draft.id === 'string' ? 'Salvar alterações' : isSupabaseConfigured ? 'Salvar e adicionar fotos/vídeos' : 'Salvar imóvel'}</button></div></form></div>}
  </>
}

function Clients() {
  const [search, setSearch] = useState('')
  const [clients, setClients] = useLocalState<ClientRecord[]>('witcher-clients', isSupabaseConfigured ? [] : initialClients, !isSupabaseConfigured)
  const [selected, setSelected] = useState<ClientRecord | null>(null)
  const [editing, setEditing] = useState(false)
  const [clientError, setClientError] = useState('')
  const emptyClient: ClientRecord = { id: 0, name: '', email: '', phone: '', interest: '', observation: '', stage: 'Novo Lead', origin: '', value: '', activities: [], tasks: [] }
  const [draft, setDraft] = useState<ClientRecord>(emptyClient)
  const [taskText, setTaskText] = useState('')
  useEffect(() => {
    if (!supabase) return
    let active = true
    const load = async () => {
      const { data: userData, error: userError } = await supabase!.auth.getUser()
      if (userError || !userData.user) { if (active) setClientError(userError?.message || 'Sessão não encontrada.'); return }
      const { data: profile, error: profileError } = await supabase!.from('profiles').select('organization_id').eq('id', userData.user.id).single()
      if (profileError || !profile?.organization_id) { if (active) setClientError(profileError?.message || 'Organização do usuário não encontrada.'); return }
      const { data, error } = await supabase!.from('clients').select('id, name, email, phone, interest, observation, stage, origin, neighborhood, distribution_status, estimated_value, activities, tasks, assigned_to, created_at').eq('organization_id', profile.organization_id).order('updated_at', { ascending: false })
      if (!active) return
      if (error) setClientError(error.message)
      else setClients((data || []).map((item) => ({
        id: item.id, name: item.name, email: item.email, phone: item.phone, interest: item.interest,
        observation: item.observation, stage: item.stage, origin: item.origin, neighborhood: item.neighborhood,
        distributionStatus: item.distribution_status,
        assignedTo: item.assigned_to,
        createdAt: item.created_at,
        value: numberToMoney(item.estimated_value),
        activities: Array.isArray(item.activities) ? item.activities : [],
        tasks: Array.isArray(item.tasks) ? item.tasks : [],
      })))
    }
    void load()
    return () => { active = false }
  }, [])
  const save = async (event: FormEvent) => {
    event.preventDefault()
    setClientError('')
    const record: ClientRecord = {
      ...draft,
      id: draft.id || Date.now(),
      createdAt: draft.createdAt || (draft.id ? undefined : new Date().toISOString()),
    }
    record.name = record.name.trim()
    record.phone = record.phone.trim()
    if (!record.name || !record.phone) {
      setClientError('Informe nome e telefone do cliente.')
      return
    }
    if (record.value.trim() && moneyToNumber(record.value) === null) {
      setClientError('O valor estimado deve ser um valor monetário válido e maior que zero.')
      return
    }
    if (supabase) {
      const { data: userData, error: userError } = await supabase.auth.getUser()
      if (userError || !userData.user) { setClientError(userError?.message || 'Sessão não encontrada.'); return }
      const { data: profile, error: profileError } = await supabase.from('profiles').select('organization_id').eq('id', userData.user.id).single()
      if (profileError || !profile?.organization_id) { setClientError(profileError?.message || 'Organização do usuário não encontrada.'); return }
      const values = {
        organization_id: profile.organization_id,
        name: record.name,
        email: record.email,
        phone: record.phone,
        interest: record.interest,
        observation: record.observation,
        stage: record.stage,
        origin: record.origin,
        neighborhood: record.neighborhood || '',
        estimated_value: moneyToNumber(record.value),
        activities: record.activities,
        tasks: record.tasks,
      }
      const isNew = typeof record.id !== 'string'
      const result = !isNew
        ? await supabase.from('clients').update(values).eq('id', record.id).select('id, tasks, stage').single()
        : await supabase.from('clients').insert({ ...values, creation_method: 'manual', distribution_status: 'unassigned' }).select('id, tasks, stage').single()
      if (result.error) { setClientError(result.error.message); return }
      record.id = result.data.id
      record.stage = result.data.stage
      record.tasks = Array.isArray(result.data.tasks) ? result.data.tasks as string[] : record.tasks
      if (isNew) {
        const { data: distribution, error: distributionError } = await supabase.rpc('distribute_client_lead', {
          target_client: result.data.id,
          target_queue: null,
          manual_assignee: null,
        })
        if (distributionError) {
          setClientError(`Lead salvo, mas a distribuição falhou: ${distributionError.message}`)
        } else if (distribution?.status === 'unassigned') {
          setClientError(`Lead salvo sem atribuição: ${distribution.reason || 'não há fila ou membro elegível.'}`)
        }
        record.distributionStatus = distribution?.status || 'unassigned'
      }
    }
    setClients((items) => draft.id ? items.map((item) => item.id === draft.id ? record : item) : [...items, record])
    setEditing(false)
  }
  const addTask = async () => {
    if (!selected || !taskText.trim()) return
    const record = { ...selected, tasks: [...selected.tasks, taskText.trim()] }
    if (supabase && typeof record.id === 'string') {
      const { error } = await supabase.from('clients').update({ tasks: record.tasks }).eq('id', record.id)
      if (error) { setClientError(error.message); return }
    }
    setClients((items) => items.map((item) => item.id === record.id ? record : item))
    setSelected(record)
    setTaskText('')
  }
  return <>
    <PageHeader title="Clientes & leads" />
    {clientError && <div className="settings-error" role="alert">{clientError}</div>}
    <button className="primary-button page-action" onClick={() => { setDraft(emptyClient); setEditing(true) }}><Plus size={15} />Novo lead</button>
    <div className="toolbar"><label className="search-box"><Search size={15} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar cliente" /></label></div>
    <div className="table-panel"><table><thead><tr><th>Cliente</th><th>Telefone</th><th>Etapa</th><th>Origem</th><th>Distribuição</th><th>Valor</th></tr></thead><tbody>{clients.filter((item) => item.name.toLowerCase().includes(search.toLowerCase())).map((item) => <tr className="clickable-row" key={item.id} onClick={() => setSelected(item)}><td><strong>{item.name}</strong></td><td>{item.phone}</td><td><span className="tag">{item.stage}</span></td><td>{item.origin}</td><td>{item.distributionStatus || (typeof item.id === 'string' ? 'Sem processamento' : 'Local')}</td><td>{item.value}</td></tr>)}</tbody></table></div>
    {selected && <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && setSelected(null)}><section className="detail-modal"><div className="modal-header"><div><p className="eyebrow">Ficha do cliente</p><h2>{selected.name}</h2></div><button onClick={() => setSelected(null)}><X size={18} /></button></div><div className="detail-grid"><div><span>E-mail</span><strong>{selected.email}</strong></div><div><span>Celular</span><strong>{selected.phone}</strong></div><div><span>Etapa</span><strong>{selected.stage}</strong></div><div><span>Origem</span><strong>{selected.origin}</strong></div><div><span>Valor estimado</span><strong>{selected.value}</strong></div><div><span>Interesse</span><strong>{selected.interest}</strong></div></div><div className="detail-section"><h3>Observação</h3><p>{selected.observation || 'Sem observações.'}</p></div><div className="detail-section"><h3>Atividades</h3>{selected.activities.map((item, index) => <div className="activity-row" key={index}>• {item}</div>)}</div><div className="detail-section"><h3>Tarefas</h3>{selected.tasks.map((item, index) => <div className="activity-row" key={index}>☐ {item}</div>)}</div><div className="task-add"><input value={taskText} onChange={(e) => setTaskText(e.target.value)} placeholder="Nova tarefa, visita, ligação ou proposta" /><button onClick={addTask}>Adicionar tarefa</button></div><div className="modal-actions"><button className="secondary-button" onClick={() => setSelected(null)}>Fechar</button><button className="primary-button" onClick={() => { setDraft(selected); setEditing(true); setSelected(null) }}>Editar cliente</button></div></section></div>}
    {editing && <div className="modal-backdrop"><form className="detail-modal form-modal" onSubmit={save}><div className="modal-header"><div><p className="eyebrow">Cadastro completo</p><h2>{draft.id ? 'Editar cliente' : 'Novo cliente'}</h2></div><button type="button" onClick={() => setEditing(false)}><X size={18} /></button></div><div className="form-grid"><label>Nome<input required value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label><label>E-mail<input type="email" value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} /></label><label>Celular<input required value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} /></label><label>Origem<select value={draft.origin} onChange={(e) => setDraft({ ...draft, origin: e.target.value })}><option value="">Selecione</option><option>Site</option><option>WhatsApp</option><option>Instagram</option><option>Facebook</option><option>Google</option><option>Google Ads</option><option>Portais imobiliários</option><option>Formulário</option><option>Indicação</option><option>API</option><option>Importação</option><option>Imobiliária</option></select></label><label>Bairro de interesse<input value={draft.neighborhood || ''} onChange={(e) => setDraft({ ...draft, neighborhood: e.target.value })} /></label><label>Etapa<select value={draft.stage} onChange={(e) => setDraft({ ...draft, stage: e.target.value })}><option>Novo Lead</option><option>Contato Iniciado</option><option>Qualificado</option><option>Proposta</option><option>Negociação</option><option>Fechado</option></select></label><label>Valor estimado<input value={draft.value} onChange={(e) => setDraft({ ...draft, value: e.target.value })} /></label><label className="full-field">Interesse<textarea value={draft.interest} onChange={(e) => setDraft({ ...draft, interest: e.target.value })} /></label><label className="full-field">Observação<textarea value={draft.observation} onChange={(e) => setDraft({ ...draft, observation: e.target.value })} /></label></div><div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setEditing(false)}>Cancelar</button><button type="submit" className="primary-button">Salvar cliente</button></div></form></div>}
  </>
}

function Deals() {
  const stages = ['Qualificação', 'Visita', 'Proposta', 'Negociação', 'Fechamento']
  const proposalStages = ['Rascunho', 'Em elaboração', 'Enviada', 'Em análise', 'Contraproposta recebida', 'Em negociação', 'Aprovada', 'Recusada', 'Cancelada', 'Expirada']
  const paymentMethods = ['À vista', 'Financiamento bancário', 'Financiamento + FGTS', 'Consórcio', 'Parcelamento direto com o vendedor', 'Permuta', 'Outro']
  const emptyTaskDraft: DealTaskDraft = { type: 'Tarefa', title: '', date: '', time: '', completed: false, proposalStage: 'Rascunho', paymentMethod: 'À vista' }
  const [deals, setDeals] = useLocalState<DealRecord[]>('witcher-deals', isSupabaseConfigured ? [] : initialDeals, !isSupabaseConfigured)
  const [selected, setSelected] = useState<DealRecord | null>(null)
  const [editing, setEditing] = useState(false)
  const [taskModalOpen, setTaskModalOpen] = useState(false)
  const [taskDraft, setTaskDraft] = useState<DealTaskDraft>(emptyTaskDraft)
  const [taskError, setTaskError] = useState('')
  const [dealError, setDealError] = useState('')
  const emptyDeal: DealRecord = { id: 0, name: '', client: '', property: '', stage: 'Qualificação', value: '', probability: 50, broker: '', notes: '', tasks: [], history: [] }
  const [draft, setDraft] = useState<DealRecord>(emptyDeal)
  useEffect(() => {
    if (!supabase) return
    let active = true
    const load = async () => {
      const { data: userData, error: userError } = await supabase!.auth.getUser()
      if (userError || !userData.user) { if (active) setDealError(userError?.message || 'Sessão não encontrada.'); return }
      const { data: profile, error: profileError } = await supabase!.from('profiles').select('organization_id').eq('id', userData.user.id).single()
      if (profileError || !profile?.organization_id) { if (active) setDealError(profileError?.message || 'Organização do usuário não encontrada.'); return }
      const { data, error } = await supabase!.from('deals').select('id, name, client_id, client_name, property_title, stage, value, probability, broker_id, broker_name, notes, tasks, history, created_at').eq('organization_id', profile.organization_id).order('updated_at', { ascending: false })
      if (!active) return
      if (error) setDealError(error.message)
      else setDeals((data || []).map((item) => ({
        id: item.id, name: item.name, clientId: item.client_id, client: item.client_name, property: item.property_title,
        stage: item.stage, value: numberToMoney(item.value), probability: item.probability,
        broker: item.broker_name, brokerId: item.broker_id, createdAt: item.created_at, notes: item.notes,
        tasks: Array.isArray(item.tasks) ? item.tasks as DealTask[] : [],
        history: Array.isArray(item.history) ? item.history : [],
      })))
    }
    void load()
    return () => { active = false }
  }, [])
  const move = async (deal: DealRecord, stage: string) => {
    const record = { ...deal, stage, history: [...deal.history, `Mudou para ${stage} em ${new Date().toLocaleDateString('pt-BR')}`] }
    if (supabase && typeof record.id === 'string') {
      const { error } = await supabase.from('deals').update({ stage, history: record.history }).eq('id', record.id)
      if (error) { setDealError(error.message); return }
    }
    setDeals((items) => items.map((item) => item.id === deal.id ? record : item))
    if (selected?.id === deal.id) setSelected(record)
  }
  const save = async (event: FormEvent) => {
    event.preventDefault()
    setDealError('')
    const record: DealRecord = {
      ...draft,
      id: draft.id || Date.now(),
      createdAt: draft.createdAt || (draft.id ? undefined : new Date().toISOString()),
      history: draft.id ? draft.history : [...draft.history, 'Negociação criada'],
    }
    record.name = record.name.trim()
    record.client = record.client.trim()
    record.property = record.property.trim()
    if (!record.name || !record.client || !record.property) {
      setDealError('Informe título, cliente e imóvel para a negociação.')
      return
    }
    if (record.value.trim() && moneyToNumber(record.value) === null) {
      setDealError('O valor da negociação deve ser um valor monetário válido e maior que zero.')
      return
    }
    if (!Number.isInteger(record.probability) || record.probability < 0 || record.probability > 100) {
      setDealError('A probabilidade deve ser um número inteiro entre 0 e 100.')
      return
    }
    if (supabase) {
      const { data: userData, error: userError } = await supabase.auth.getUser()
      if (userError || !userData.user) { setDealError(userError?.message || 'Sessão não encontrada.'); return }
      const { data: profile, error: profileError } = await supabase.from('profiles').select('organization_id').eq('id', userData.user.id).single()
      if (profileError || !profile?.organization_id) { setDealError(profileError?.message || 'Organização do usuário não encontrada.'); return }
      const [clientResult, propertyResult, brokerResult] = await Promise.all([
        supabase.from('clients').select('id').eq('organization_id', profile.organization_id).eq('name', record.client).maybeSingle(),
        supabase.from('properties').select('id').eq('organization_id', profile.organization_id).eq('title', record.property).maybeSingle(),
        supabase.from('profiles').select('id').eq('organization_id', profile.organization_id).eq('full_name', record.broker).maybeSingle(),
      ])
      if (clientResult.error || propertyResult.error || brokerResult.error) { setDealError(clientResult.error?.message || propertyResult.error?.message || brokerResult.error?.message || 'Falha ao associar registros.'); return }
      record.clientId = clientResult.data?.id || null
      record.brokerId = brokerResult.data?.id || userData.user.id
      const values = {
        organization_id: profile.organization_id,
        name: record.name,
        client_id: clientResult.data?.id || null,
        client_name: record.client,
        property_id: propertyResult.data?.id || null,
        property_title: record.property,
        stage: record.stage,
        value: moneyToNumber(record.value),
        probability: record.probability,
        broker_id: brokerResult.data?.id || userData.user.id,
        broker_name: record.broker,
        notes: record.notes,
        tasks: record.tasks,
        history: record.history,
      }
      const result = typeof record.id === 'string'
        ? await supabase.from('deals').update(values).eq('id', record.id).select('id, client_id, broker_id, created_at').single()
        : await supabase.from('deals').insert(values).select('id, client_id, broker_id, created_at').single()
      if (result.error) { setDealError(result.error.message); return }
      record.id = result.data.id
      record.clientId = result.data.client_id
      record.brokerId = result.data.broker_id
      record.createdAt = result.data.created_at
    }
    setDeals((items) => draft.id ? items.map((item) => item.id === draft.id ? record : item) : [...items, record])
    setEditing(false)
  }
  const saveTask = async (event: FormEvent) => {
    event.preventDefault()
    setTaskError('')
    if (!selected) return
    const title = taskDraft.title.trim()
    if (!title) {
      setTaskError('Informe os detalhes da tarefa.')
      return
    }
    if (!taskDraft.completed && (!taskDraft.date || !taskDraft.time)) {
      setTaskError('Informe a data e a hora de realização.')
      return
    }
    const task: DealTask = {
      id: crypto.randomUUID(),
      type: taskDraft.type,
      title,
      completed: taskDraft.completed,
      ...(taskDraft.completed ? {} : { scheduledAt: `${taskDraft.date}T${taskDraft.time}` }),
      ...(taskDraft.type === 'Proposta' ? {
        proposalStage: taskDraft.proposalStage,
        paymentMethod: taskDraft.paymentMethod,
      } : {}),
    }
    const historyEntry = taskDraft.type === 'Proposta'
      ? `Proposta criada: ${title} (${taskDraft.proposalStage})`
      : `Tarefa criada: ${title}`
    let record = { ...selected, tasks: [...selected.tasks, task], history: [...selected.history, historyEntry] }
    if (supabase && typeof record.id === 'string') {
      const { data, error } = await supabase.from('deals').update({ tasks: record.tasks, history: record.history })
        .eq('id', record.id)
        .select('stage, history')
        .single()
      if (error) { setTaskError(error.message); return }
      record = {
        ...record,
        stage: data.stage,
        history: Array.isArray(data.history) ? data.history as string[] : record.history,
      }
    }
    setDeals((items) => items.map((item) => item.id === record.id ? record : item))
    setSelected(record)
    setTaskDraft(emptyTaskDraft)
    setTaskModalOpen(false)
  }
  return <>
    <PageHeader title="Negociações" />
    {dealError && <div className="settings-error" role="alert">{dealError}</div>}
    <button className="primary-button page-action" onClick={() => { setDraft(emptyDeal); setEditing(true) }}><Plus size={15} />Nova negociação</button>
    <div className="kanban">{stages.map((stage) => <section className="kanban-column" key={stage}><div className="kanban-header"><strong>{stage}</strong><span>{deals.filter((deal) => deal.stage === stage).length}</span></div>{deals.filter((deal) => deal.stage === stage).map((deal) => <article className="deal-card clickable" key={deal.id} onClick={() => setSelected(deal)}><h3>{deal.name}</h3><p>{deal.client}</p><strong>{deal.value}</strong><div className="deal-card-footer"><span>{deal.probability}%</span><select value={deal.stage} onClick={(event) => event.stopPropagation()} onChange={(event) => move(deal, event.target.value)} aria-label={`Mover ${deal.name}`}><option>Qualificação</option><option>Visita</option><option>Proposta</option><option>Negociação</option><option>Fechamento</option></select></div></article>)}</section>)}</div>
    {selected && !taskModalOpen && <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && setSelected(null)}><section className="detail-modal"><div className="modal-header"><div><p className="eyebrow">Negociação</p><h2>{selected.name}</h2></div><button type="button" onClick={() => setSelected(null)}><X size={18} /></button></div><div className="detail-grid"><div><span>Cliente</span><strong>{selected.client}</strong></div><div><span>Imóvel</span><strong>{selected.property}</strong></div><div><span>Etapa</span><strong>{selected.stage}</strong></div><div><span>Valor</span><strong>{selected.value}</strong></div><div><span>Probabilidade</span><strong>{selected.probability}%</strong></div><div><span>Corretor</span><strong>{selected.broker}</strong></div></div><div className="detail-section"><h3>Observações</h3><p>{selected.notes || 'Sem observações.'}</p></div><div className="detail-section"><h3>Tarefas e atividades</h3>{selected.tasks.length ? selected.tasks.map((item, index) => <div className="activity-row" key={typeof item === 'string' ? `${item}-${index}` : item.id}>{formatDealTask(item)}</div>) : <p>Nenhuma tarefa ou atividade cadastrada.</p>}<button type="button" className="primary-button deal-task-create" onClick={() => { setTaskDraft(emptyTaskDraft); setTaskError(''); setTaskModalOpen(true) }}><Plus size={14} />Criar tarefa</button></div><div className="detail-section"><h3>Histórico</h3>{selected.history.map((item, index) => <div className="activity-row" key={index}>{item}</div>)}</div><div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setSelected(null)}>Fechar</button><button type="button" className="primary-button" onClick={() => { setDraft(selected); setEditing(true); setSelected(null) }}>Editar negociação</button></div></section></div>}
    {taskModalOpen && selected && <div className="modal-backdrop task-modal-backdrop"><form className="detail-modal deal-task-modal" onSubmit={saveTask}><div className="modal-header"><div><p className="eyebrow">Negociação · {selected.name}</p><h2>Criar tarefa</h2></div><button type="button" onClick={() => setTaskModalOpen(false)} aria-label="Fechar"><X size={18} /></button></div><div className="deal-task-fields">
      <label>Tipo<select value={taskDraft.type} onChange={(event) => setTaskDraft({ ...taskDraft, type: event.target.value as DealTaskDraft['type'] })}><option>Tarefa</option><option>Agendar visita</option><option>Proposta</option><option>Outros</option></select></label>
      <label>{taskDraft.type === 'Agendar visita' ? 'Local ou detalhes da visita' : taskDraft.type === 'Proposta' ? 'Descrição da proposta' : 'Descrição'}<input required maxLength={240} value={taskDraft.title} onChange={(event) => setTaskDraft({ ...taskDraft, title: event.target.value })} placeholder={taskDraft.type === 'Agendar visita' ? 'Ex.: visita ao imóvel' : taskDraft.type === 'Proposta' ? 'Ex.: proposta de compra' : 'Descreva a atividade'} /></label>
      {taskDraft.type === 'Proposta' && <>
        <label>Etapa da proposta<select value={taskDraft.proposalStage} onChange={(event) => setTaskDraft({ ...taskDraft, proposalStage: event.target.value })}>{proposalStages.map((stage) => <option key={stage}>{stage}</option>)}</select></label>
        <label>Forma de pagamento<select value={taskDraft.paymentMethod} onChange={(event) => setTaskDraft({ ...taskDraft, paymentMethod: event.target.value })}>{paymentMethods.map((method) => <option key={method}>{method}</option>)}</select></label>
      </>}
      <label className="deal-task-completed"><input type="checkbox" checked={taskDraft.completed} onChange={(event) => setTaskDraft({ ...taskDraft, completed: event.target.checked, date: '', time: '' })} /><span>Já realizado</span></label>
      <label>Data<input type="date" required={!taskDraft.completed} disabled={taskDraft.completed} value={taskDraft.date} onChange={(event) => setTaskDraft({ ...taskDraft, date: event.target.value })} /></label>
      <label>Hora<input type="time" required={!taskDraft.completed} disabled={taskDraft.completed} value={taskDraft.time} onChange={(event) => setTaskDraft({ ...taskDraft, time: event.target.value })} /></label>
    </div>{taskError && <div className="settings-error" role="alert">{taskError}</div>}<div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setTaskModalOpen(false)}>Cancelar</button><button type="submit" className="primary-button">Salvar tarefa</button></div></form></div>}
    {editing && <div className="modal-backdrop"><form className="detail-modal form-modal" onSubmit={save}><div className="modal-header"><div><p className="eyebrow">Cadastro da negociação</p><h2>{draft.id ? 'Editar negociação' : 'Nova negociação'}</h2></div><button type="button" onClick={() => setEditing(false)}><X size={18} /></button></div><div className="form-grid"><label>Título<input required value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label><label>Cliente<input required value={draft.client} onChange={(e) => setDraft({ ...draft, client: e.target.value })} /></label><label>Imóvel<input required value={draft.property} onChange={(e) => setDraft({ ...draft, property: e.target.value })} /></label><label>Etapa<select value={draft.stage} onChange={(e) => setDraft({ ...draft, stage: e.target.value })}>{stages.map((stage) => <option key={stage}>{stage}</option>)}</select></label><label>Valor<input value={draft.value} onChange={(e) => setDraft({ ...draft, value: e.target.value })} /></label><label>Probabilidade (%)<input type="number" min="0" max="100" value={draft.probability} onChange={(e) => setDraft({ ...draft, probability: Number(e.target.value) })} /></label><label>Corretor<input value={draft.broker} onChange={(e) => setDraft({ ...draft, broker: e.target.value })} /></label><label className="full-field">Observações<textarea value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} /></label></div><div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setEditing(false)}>Cancelar</button><button type="submit" className="primary-button">Salvar negociação</button></div></form></div>}
  </>
}

function Agenda() {
  const [done, setDone] = useState<string[]>([])
  const [appointments, setAppointments] = useState([
    ['09:30', 'Visita', 'Cobertura Leblon', 'Fernanda Lima'],
    ['14:00', 'Reunião', 'Apresentação de proposta', 'Julio César'],
    ['16:30', 'Visita', 'Apartamento Ipanema', 'Ana Souza'],
  ])
  const [createOpen, setCreateOpen] = useState(false)
  const [draft, setDraft] = useState({ time: '', type: 'Visita', title: '', name: '' })
  const [error, setError] = useState('')
  const save = (event: FormEvent) => {
    event.preventDefault()
    setError('')
    if (!draft.title.trim()) {
      setError('Informe um título para o compromisso.')
      return
    }
    setAppointments((items) => [...items, [draft.time, draft.type, draft.title.trim(), draft.name.trim()]])
    setDraft({ time: '', type: 'Visita', title: '', name: '' })
    setCreateOpen(false)
  }
  return <>
    <PageHeader title="Agenda" action="Novo compromisso" onAction={() => setCreateOpen(true)} />
    <div className="agenda-page">{appointments.map(([time, type, title, name]) => <article className={`agenda-card ${done.includes(title) ? 'done' : ''}`} key={`${time}-${title}`}><div className="agenda-time">{time}</div><div className="agenda-info"><span>{type}</span><h3>{title}</h3><p>{name || 'Sem participante'}</p></div><button onClick={() => setDone((items) => items.includes(title) ? items.filter((item) => item !== title) : [...items, title])}>{done.includes(title) ? 'Concluído' : 'Concluir'}</button></article>)}</div>
    {createOpen && <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && setCreateOpen(false)}><form className="detail-modal form-modal small-modal" onSubmit={save}>
      <div className="modal-header"><div><p className="eyebrow">Agenda local de demonstração</p><h2>Novo compromisso</h2></div><button type="button" onClick={() => setCreateOpen(false)} aria-label="Fechar"><X size={18} /></button></div>
      {error && <div className="settings-error" role="alert">{error}</div>}
      <div className="form-grid">
        <label>Horário<input type="time" required value={draft.time} onChange={(event) => setDraft({ ...draft, time: event.target.value })} /></label>
        <label>Tipo<select value={draft.type} onChange={(event) => setDraft({ ...draft, type: event.target.value })}><option>Visita</option><option>Reunião</option><option>Ligação</option><option>Outro</option></select></label>
        <label className="full-field">Título<input required value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} /></label>
        <label className="full-field">Participante<input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></label>
      </div>
      <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setCreateOpen(false)}>Cancelar</button><button type="submit" className="primary-button">Adicionar compromisso</button></div>
    </form></div>}
  </>
}

function Assistant() {
  const [question, setQuestion] = useState('')
  const [messages, setMessages] = useState<{ role: 'user' | 'ana'; text: string }[]>([])
  const [properties] = useLocalState<PropertyRecord[]>('witcher-properties', initialProperties)
  const [clients] = useLocalState<ClientRecord[]>('witcher-clients', initialClients)
  const answer = (text: string) => {
    const lower = text.toLowerCase()
    if (lower.includes('leblon')) return 'No Leblon, o perfil predominante é de famílias de alta renda, executivos e investidores patrimoniais. Priorize apartamentos amplos, coberturas reformadas, 3–4 quartos e vagas. Argumentos comerciais: exclusividade, escassez, localização, preservação patrimonial e qualidade de vida. Imóveis disponíveis no CRM: ' + properties.filter((item) => item.neighborhood === 'Leblon').map((item) => `${item.name} — ${item.price}`).join('; ') + '.'
    if (lower.includes('ipanema')) return 'Ipanema combina lifestyle e investimento: empresários, profissionais de alta renda, estrangeiros e compradores de segunda residência. Destaque proximidade da praia, mobilidade, gastronomia, vida urbana e liquidez. Busque studios, 1–2 quartos e unidades reformadas. Imóveis disponíveis no CRM: ' + properties.filter((item) => item.neighborhood === 'Ipanema').map((item) => `${item.name} — ${item.price}`).join('; ') + '.'
    if (lower.includes('copacabana')) return 'Copacabana atende investidores de locação, compradores compactos, segunda residência e aposentados. Destaque infraestrutura, transporte, proximidade da praia e variedade de preços. Verifique as regras condominiais antes de tratar locação por temporada. Imóveis disponíveis no CRM: ' + properties.filter((item) => item.neighborhood === 'Copacabana').map((item) => `${item.name} — ${item.price}`).join('; ') + '.'
    if (lower.includes('invest')) return 'Para qualificar um investidor, identifique a finalidade: renda de longo prazo, temporada, valorização patrimonial ou segunda residência. Pergunte: capital disponível, horizonte, liquidez, tolerância a risco, renda desejada e região prioritária. Compare preço por m², condomínio, IPTU, vacância e potencial de locação sem prometer valorização garantida.'
    if (lower.includes('lead') || lower.includes('follow') || lower.includes('cliente')) return `Há ${clients.length} clientes cadastrados no CRM. Recomendo priorizar: ${clients.filter((item) => item.stage !== 'Fechado').slice(0, 3).map((item) => `${item.name} (${item.stage})`).join(', ')}. Antes do contato, revise interesse, origem, observações e tarefas pendentes.`
    if (lower.includes('mercado') || lower.includes('brasil') || lower.includes('demograf')) return 'Consulte dados oficiais do IBGE, Banco Central e instituições reconhecidas antes de afirmar demografia ou valorização. Classifique o imóvel por região, tipologia, finalidade e perfil de cliente: moradia, investidor patrimonial, renda, temporada ou lifestyle. Não prometa valorização futura, apresente cenários e separe preço anunciado de preço negociado.'
    if (lower.includes('document') || lower.includes('jurid') || lower.includes('financi')) return 'Para uma análise segura, verifique matrícula atualizada, registro de ônus, certidões, IPTU, condições condominiais, financiamento e documentação dos proprietários. Financiamento: confirme renda, entrada, prazo, CET, seguro e custos adicionais. Não substitua aconselhamento jurídico ou financeiro profissional.'
    if (lower.includes('obje')) return 'Para objeções, confirme a necessidade real do cliente, apresente comparativos de imóveis semelhantes, explicite custos totais — condomínio, IPTU e manutenção — e faça uma recomendação adequada ao orçamento e à finalidade. Evite pressão; transforme a objeção em uma próxima ação verificável.'
    return 'Vou analisar sua solicitação com base no CRM, no cadastro de imóveis e no repertório imobiliário disponível. Informe o bairro, perfil do cliente, finalidade da compra, faixa de orçamento ou cidade para uma recomendação contextualizada. Posso também consultar leads, negociações, mercado, demografia e documentação.'
  }
  const ask = () => {
    if (!question.trim()) return
    setMessages((items) => [...items, { role: 'user', text: question }, { role: 'ana', text: answer(question) }])
    setQuestion('')
  }
  return <><PageHeader title="ANA · Assistente IA" /><div className="assistant-layout"><aside className="assistant-side"><Sparkles size={28} /><h3>ANA</h3><p>Sistema central de inteligência imobiliária da Quintal Carioca.</p><button onClick={() => setQuestion('Quais leads precisam de follow-up hoje?')}>Leads para follow-up</button><button onClick={() => setQuestion('Analise oportunidades no Leblon')}>Analisar o Leblon</button></aside><section className="assistant-chat"><div className="assistant-messages">{messages.length === 0 ? <div className="empty-assistant"><Sparkles size={32} /><p>Como posso ajudar na operação comercial?</p></div> : messages.map((item, index) => <div className={`bubble ${item.role === 'user' ? 'sent' : 'received'}`} key={index}>{item.text}</div>)}</div><div className="chat-input"><input value={question} onChange={(e) => setQuestion(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && ask()} placeholder="Pergunte à ANA" /><button onClick={ask}>Enviar</button></div></section></div></>
}

function Alerts() {
  const [ignored, setIgnored] = useState<string[]>([])
  const alerts = ['Ana Souza — Proposta sem resposta há 8 dias', 'Pedro Alves — Qualificação há 6 dias', 'Marcos Rocha — Visita pendente há 5 dias']
  return <><PageHeader title="Alertas de funil" /><div className="alert-list">{alerts.map((alert) => <article className={`alert-card ${ignored.includes(alert) ? 'ignored' : ''}`} key={alert}><CircleAlert size={18} /><div><strong>{alert}</strong><p>{ignored.includes(alert) ? 'Alerta ignorado' : 'Lead identificado automaticamente'}</p></div><button onClick={() => setIgnored((items) => items.includes(alert) ? items.filter((item) => item !== alert) : [...items, alert])}>{ignored.includes(alert) ? 'Restaurar' : 'Ignorar'}</button></article>)}</div></>
}

function AccessRequests() {
  const [teams, setTeams] = useLocalState<TeamRecord[]>('witcher-teams', isSupabaseConfigured ? [] : initialTeams, !isSupabaseConfigured)
  const [, setUsers] = useLocalState<TeamUserRecord[]>('witcher-users', [], !isSupabaseConfigured)
  const [requests, setRequests] = useState<AccessRequestRecord[]>(isSupabaseConfigured ? [] : [
    { id: 1, name: 'Arthur Mendes', email: 'arthur.mendes@gmail.com', provider: 'Google', phone: '(21) 99621-4040', requestedRole: 'Corretor', requestedTeamId: 1, status: 'Pendente', createdAt: '02/12/2026 às 09:12' },
    { id: 2, name: 'Mariana Souza', email: 'mariana.souza@empresa.com', provider: 'E-mail', phone: '(21) 99783-2010', requestedRole: 'Administrativo', requestedTeamId: null, status: 'Pendente', createdAt: '01/12/2026 às 18:45' },
  ])
  const [error, setError] = useState('')
  const [modal, setModal] = useState(false)
  const [draft, setDraft] = useState<AccessRequestRecord>({
    id: 0,
    name: '',
    email: '',
    provider: 'E-mail',
    phone: '',
    requestedRole: 'Corretor',
    requestedTeamId: null,
    status: 'Pendente',
    createdAt: '',
  })

  const toDisplayStatus = (status: string): AccessRequestRecord['status'] => ({
    pending: 'Pendente', approved: 'Aprovado', rejected: 'Rejeitado',
  }[status] || 'Pendente') as AccessRequestRecord['status']

  useEffect(() => {
    if (!supabase) return
    let active = true
    const loadRequests = async () => {
      const { data: userData, error: userError } = await supabase!.auth.getUser()
      if (userError || !userData.user) {
        if (active) setError(userError?.message || 'Sessão administrativa não encontrada.')
        return
      }
      const { data: profile, error: profileError } = await supabase!.from('profiles').select('organization_id').eq('id', userData.user.id).single()
      if (profileError || !profile?.organization_id) {
        if (active) setError(profileError?.message || 'Usuário sem organização vinculada.')
        return
      }
      const [requestsResult, teamsResult] = await Promise.all([
        supabase!.from('access_requests').select('*').eq('organization_id', profile.organization_id).order('created_at', { ascending: false }),
        supabase!.from('teams').select('id, name, description, manager_id').eq('organization_id', profile.organization_id),
      ])
      if (!active) return
      if (requestsResult.error) setError(requestsResult.error.message)
      else setRequests((requestsResult.data || []).map((request) => ({
        id: request.id,
        name: request.full_name,
        email: request.email,
        provider: request.sign_in_provider === 'google' ? 'Google' : 'E-mail',
        phone: request.phone,
        requestedRole: roleFromDatabase(request.requested_role),
        requestedTeamId: request.requested_team_id,
        status: toDisplayStatus(request.status),
        createdAt: new Date(request.created_at).toLocaleString('pt-BR'),
      })))
      if (teamsResult.error) setError(teamsResult.error.message)
      else setTeams((teamsResult.data || []).map((team) => ({ id: team.id, name: team.name, description: team.description, managerId: team.manager_id })))
    }
    void loadRequests()
    return () => { active = false }
  }, [])

  const saveRequest = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    if (!draft.name.trim() || !draft.email.trim() || !draft.phone.trim()) {
      setError('Informe nome completo, e-mail e telefone para registrar a solicitação.')
      return
    }
    const request: AccessRequestRecord = {
      ...draft,
      name: draft.name.trim(),
      email: draft.email.trim().toLowerCase(),
      phone: draft.phone.trim(),
      id: Date.now(),
      status: 'Pendente',
      createdAt: new Date().toLocaleString('pt-BR'),
    }
    if (supabase) {
      const { data: userData, error: userError } = await supabase.auth.getUser()
      if (userError || !userData.user) { setError(userError?.message || 'Sessão administrativa não encontrada.'); return }
      const { data: profile, error: profileError } = await supabase.from('profiles').select('organization_id').eq('id', userData.user.id).single()
      if (profileError || !profile?.organization_id) { setError(profileError?.message || 'Usuário sem organização vinculada.'); return }
      const { data, error: insertError } = await supabase.from('access_requests').insert({
        organization_id: profile.organization_id,
        full_name: request.name,
        email: request.email,
        phone: request.phone,
        sign_in_provider: request.provider === 'Google' ? 'google' : 'email',
        requested_role: roleToDatabase(request.requestedRole),
        requested_team_id: request.requestedTeamId || null,
      }).select('*').single()
      if (insertError) { setError(insertError.message); return }
      request.id = data.id
      request.createdAt = new Date(data.created_at).toLocaleString('pt-BR')
    }
    setRequests((items) => [request, ...items])
    setModal(false)
  }

  const approveRequest = async (request: AccessRequestRecord) => {
    setError('')
    if (supabase) {
      const { error: functionError } = await supabase.functions.invoke('approve-access-request', { body: { requestId: request.id } })
      if (functionError) { setError(functionError.message); return }
      setRequests((items) => items.map((item) => item.id === request.id ? { ...item, status: 'Aprovado' } : item))
      return
    }
    setRequests((items) => items.map((item) => item.id === request.id ? { ...item, status: 'Aprovado' } : item))
    setUsers((items) => {
      if (items.some((item) => item.email.toLowerCase() === request.email.toLowerCase())) return items
      return [...items, {
        id: Date.now(),
        name: request.name,
        email: request.email,
        phone: request.phone,
        role: request.requestedRole,
        teamId: request.requestedTeamId,
        status: 'Ativo',
      }]
    })
  }

  const rejectRequest = async (request: AccessRequestRecord) => {
    setError('')
    if (supabase) {
      const { data: userData, error: userError } = await supabase.auth.getUser()
      if (userError || !userData.user) { setError(userError?.message || 'Sessão administrativa não encontrada.'); return }
      const { error: updateError } = await supabase.from('access_requests').update({
        status: 'rejected', reviewed_by: userData.user.id, reviewed_at: new Date().toISOString(),
      }).eq('id', request.id)
      if (updateError) { setError(updateError.message); return }
    }
    setRequests((items) => items.map((item) => item.id === request.id ? { ...item, status: 'Rejeitado' } : item))
  }

  return <>
    <PageHeader title="Solicitações de acesso" />
    {error && <div className="settings-error" role="alert">{error}</div>}
    <div className="teams-actions">
      <button className="primary-button" onClick={() => setModal(true)}><Plus size={15} />Registrar solicitação</button>
    </div>
    <section className="access-summary">
      <article className="panel"><p className="panel-label">Pendentes</p><strong>{requests.filter((item) => item.status === 'Pendente').length}</strong></article>
      <article className="panel"><p className="panel-label">Aprovadas</p><strong>{requests.filter((item) => item.status === 'Aprovado').length}</strong></article>
      <article className="panel"><p className="panel-label">Rejeitadas</p><strong>{requests.filter((item) => item.status === 'Rejeitado').length}</strong></article>
    </section>
    <div className="table-panel access-table">
      <table><thead><tr><th>Solicitante</th><th>Contato</th><th>Origem</th><th>Cargo solicitado</th><th>Equipe</th><th>Status</th><th>Ações</th></tr></thead><tbody>
        {requests.map((request) => <tr key={request.id}>
          <td><strong>{request.name}</strong><small className="request-date">{request.createdAt}</small></td>
          <td>{request.email}<small className="request-date">{request.phone}</small></td>
          <td><span className="provider-badge">{request.provider}</span></td>
          <td>{request.requestedRole}</td>
          <td>{teams.find((team) => team.id === request.requestedTeamId)?.name || 'Sem equipe'}</td>
          <td><span className={`status-badge ${request.status === 'Aprovado' ? 'active' : request.status === 'Pendente' ? 'pending' : 'inactive'}`}>{request.status}</span></td>
          <td>{request.status === 'Pendente' ? <div className="access-actions"><button className="approve-button" onClick={() => approveRequest(request)}>Liberar</button><button className="reject-button" onClick={() => rejectRequest(request)}>Rejeitar</button></div> : <span className="request-resolved">Concluída</span>}</td>
        </tr>)}
      </tbody></table>
    </div>

    {modal && <div className="modal-backdrop"><form className="detail-modal form-modal small-modal" onSubmit={saveRequest}>
      <div className="modal-header"><div><p className="eyebrow">Nova solicitação</p><h2>Solicitar acesso</h2></div><button type="button" onClick={() => setModal(false)}><X size={18} /></button></div>
      <div className="form-grid">
        <label>Nome completo<input required value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></label>
        <label>E-mail<input required type="email" value={draft.email} onChange={(event) => setDraft({ ...draft, email: event.target.value })} /></label>
        <label>Telefone<input type="tel" required value={draft.phone} onChange={(event) => setDraft({ ...draft, phone: event.target.value })} /></label>
        <label>Método de acesso<select value={draft.provider} onChange={(event) => setDraft({ ...draft, provider: event.target.value as AccessRequestRecord['provider'] })}><option>E-mail</option><option>Google</option></select></label>
        <label>Cargo solicitado<select value={draft.requestedRole === 'Executivo' ? 'Corretor' : draft.requestedRole} onChange={(event) => setDraft({ ...draft, requestedRole: event.target.value as TeamUserRecord['role'] })}><option>Administrativo</option><option>Gerente</option><option>Corretor</option></select></label>
        <label>Equipe<select value={draft.requestedTeamId ?? ''} onChange={(event) => setDraft({ ...draft, requestedTeamId: event.target.value || null })}><option value="">Sem equipe</option>{teams.map((team) => <option value={team.id} key={team.id}>{team.name}</option>)}</select></label>
      </div>
      <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setModal(false)}>Cancelar</button><button type="submit" className="primary-button">Enviar solicitação</button></div>
    </form></div>}
  </>
}

function LegacySettingsPage() {
  type SettingsRecord = {
    companyName: string
    tradeName: string
    cnpj: string
    phone: string
    email: string
    address: string
    accent: string
    compactMode: boolean
    emailAlerts: boolean
    browserAlerts: boolean
    funnelAlerts: boolean
    leadAlertDays: number
    anaEnabled: boolean
    anaTone: 'Profissional' | 'Consultivo' | 'Direto'
  }

  const [settings, setSettings] = useLocalState<SettingsRecord>('witcher-settings', {
    companyName: 'Quintal Carioca Imóveis',
    tradeName: 'Witcher CRM',
    cnpj: '',
    phone: '(21) 0000-0000',
    email: 'contato@quintalcarioca.com',
    address: 'Rio de Janeiro, RJ',
    accent: 'Ametista',
    compactMode: false,
    emailAlerts: true,
    browserAlerts: true,
    funnelAlerts: true,
    leadAlertDays: 5,
    anaEnabled: true,
    anaTone: 'Profissional',
  }, !isSupabaseConfigured)
  const [saved, setSaved] = useState(false)
  const [settingsError, setSettingsError] = useState('')
  const [settingsLoading, setSettingsLoading] = useState(isSupabaseConfigured)
  const [activeSection, setActiveSection] = useState<'empresa' | 'operacao' | 'notificacoes' | 'ana'>('empresa')

  useEffect(() => {
    const client = supabase
    if (!client) return
    let active = true
    const loadSettings = async () => {
      const { data: userData, error: userError } = await client.auth.getUser()
      if (userError || !userData.user) {
        if (active) {
          setSettingsError(userError?.message || 'Sessão administrativa não encontrada.')
          setSettingsLoading(false)
        }
        return
      }
      const { data: profile, error: profileError } = await client
        .from('profiles')
        .select('organization_id')
        .eq('id', userData.user.id)
        .single()
      if (profileError || !profile?.organization_id) {
        if (active) {
          setSettingsError(profileError?.message || 'Usuário sem organização vinculada.')
          setSettingsLoading(false)
        }
        return
      }
      const { data, error } = await client
        .from('organization_settings')
        .select('settings')
        .eq('organization_id', profile.organization_id)
        .eq('category', 'admin')
        .maybeSingle()
      if (active) {
        if (error) setSettingsError(error.message)
        else if (data?.settings) setSettings((current) => ({ ...current, ...data.settings }))
        setSettingsLoading(false)
      }
    }
    void loadSettings()
    return () => { active = false }
  }, [])

  const save = (event: FormEvent) => {
    event.preventDefault()
    setSettingsError('')
    if (!supabase) {
      setSaved(true)
      window.setTimeout(() => setSaved(false), 1800)
      return
    }
    void (async () => {
      const { data: userData, error: userError } = await supabase.auth.getUser()
      if (userError || !userData.user) {
        setSettingsError(userError?.message || 'Sessão administrativa não encontrada.')
        return
      }
      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('organization_id')
        .eq('id', userData.user.id)
        .single()
      if (profileError || !profile?.organization_id) {
        setSettingsError(profileError?.message || 'Usuário sem organização vinculada.')
        return
      }
      const { error } = await supabase.from('organization_settings').upsert({
        organization_id: profile.organization_id,
        category: 'admin',
        settings,
        updated_by: userData.user.id,
        updated_at: new Date().toISOString(),
      })
      if (error) setSettingsError(error.message)
      else {
        setSaved(true)
        window.setTimeout(() => setSaved(false), 1800)
      }
    })()
  }

  const sections = [
    { id: 'empresa' as const, label: 'Empresa', icon: Building2 },
    { id: 'operacao' as const, label: 'Operação', icon: ChartColumn },
    { id: 'notificacoes' as const, label: 'Notificações', icon: Bell },
    { id: 'ana' as const, label: 'ANA · Inteligência', icon: Sparkles },
  ]

  return <>
    <PageHeader title="Configurações" />
    <div className="settings-layout">
      <aside className="settings-nav">
        {sections.map((section) => {
          const Icon = section.icon
          return <button key={section.id} className={activeSection === section.id ? 'active' : ''} onClick={() => setActiveSection(section.id)}><Icon size={16} /><span>{section.label}</span></button>
        })}
      </aside>

      <form className="settings-content" onSubmit={save}>
        {settingsLoading && <div className="settings-loading">Carregando configurações do banco…</div>}
        {settingsError && <div className="settings-error" role="alert">{settingsError}</div>}
        {activeSection === 'empresa' && <>
          <div className="settings-heading"><p className="panel-label">Dados institucionais</p><h2>Perfil da imobiliária</h2><p>As informações aparecem em relatórios, documentos e identificação da operação.</p></div>
          <div className="form-grid">
            <label>Razão social<input value={settings.companyName} onChange={(event) => setSettings({ ...settings, companyName: event.target.value })} /></label>
            <label>Nome comercial<input value={settings.tradeName} onChange={(event) => setSettings({ ...settings, tradeName: event.target.value })} /></label>
            <label>CNPJ<input value={settings.cnpj} onChange={(event) => setSettings({ ...settings, cnpj: event.target.value })} placeholder="00.000.000/0000-00" /></label>
            <label>Telefone<input value={settings.phone} onChange={(event) => setSettings({ ...settings, phone: event.target.value })} /></label>
            <label>E-mail<input type="email" value={settings.email} onChange={(event) => setSettings({ ...settings, email: event.target.value })} /></label>
            <label>Cidade e estado<input value={settings.address} onChange={(event) => setSettings({ ...settings, address: event.target.value })} /></label>
          </div>
        </>}

        {activeSection === 'operacao' && <>
          <div className="settings-heading"><p className="panel-label">Interface e operação</p><h2>Personalização do CRM</h2><p>Defina preferências de visualização e comportamento da operação.</p></div>
          <div className="settings-options">
            <label><span><strong>Modo compacto</strong><small>Reduz espaçamentos em tabelas e cards.</small></span><input type="checkbox" checked={settings.compactMode} onChange={(event) => setSettings({ ...settings, compactMode: event.target.checked })} /></label>
            <label><span><strong>Cor principal</strong><small>Cor usada em destaques da interface.</small></span><select value={settings.accent} onChange={(event) => setSettings({ ...settings, accent: event.target.value })}><option>Ametista</option><option>Azul</option><option>Verde</option><option>Dourado</option></select></label>
          </div>
          <div className="operation-preview"><p className="panel-label">Visão da operação</p><div className="operation-preview-grid"><div><span>Imóveis</span><strong>48</strong></div><div><span>Leads</span><strong>184</strong></div><div><span>Negociações</span><strong>21</strong></div><div><span>Equipes</span><strong>2</strong></div></div></div>
        </>}

        {activeSection === 'notificacoes' && <>
          <div className="settings-heading"><p className="panel-label">Alertas</p><h2>Notificações da operação</h2><p>Controle como a equipe será avisada sobre tarefas e leads parados.</p></div>
          <div className="settings-options">
            <label><span><strong>Alertas por e-mail</strong><small>Enviar resumos para o e-mail cadastrado.</small></span><input type="checkbox" checked={settings.emailAlerts} onChange={(event) => setSettings({ ...settings, emailAlerts: event.target.checked })} /></label>
            <label><span><strong>Notificações no navegador</strong><small>Exibir avisos operacionais enquanto o sistema estiver aberto.</small></span><input type="checkbox" checked={settings.browserAlerts} onChange={(event) => setSettings({ ...settings, browserAlerts: event.target.checked })} /></label>
            <label><span><strong>Alertas de funil</strong><small>Detectar leads sem movimentação.</small></span><input type="checkbox" checked={settings.funnelAlerts} onChange={(event) => setSettings({ ...settings, funnelAlerts: event.target.checked })} /></label>
            <label><span><strong>Dias sem movimentação</strong><small>Período usado para criar um alerta automático.</small></span><input type="number" min="1" max="90" value={settings.leadAlertDays} onChange={(event) => setSettings({ ...settings, leadAlertDays: Number(event.target.value) })} /></label>
          </div>
        </>}

        {activeSection === 'ana' && <>
          <div className="settings-heading"><p className="panel-label">Assistente de inteligência</p><h2>Configuração da ANA</h2><p>Ajuste o comportamento e os limites da assistente virtual.</p></div>
          <div className="settings-options">
            <label><span><strong>ANA ativa</strong><small>Permitir consultas ao repertório imobiliário e ao CRM.</small></span><input type="checkbox" checked={settings.anaEnabled} onChange={(event) => setSettings({ ...settings, anaEnabled: event.target.checked })} /></label>
            <label><span><strong>Tom das respostas</strong><small>Define o estilo das recomendações.</small></span><select value={settings.anaTone} onChange={(event) => setSettings({ ...settings, anaTone: event.target.value as SettingsRecord['anaTone'] })}><option>Profissional</option><option>Consultivo</option><option>Direto</option></select></label>
          </div>
          <div className="ana-knowledge-status"><Sparkles size={22} /><div><strong>Repertório integrado</strong><p>Mercado brasileiro, Rio de Janeiro, São Paulo, perfis de compradores, documentação, negociação e dados do CRM local.</p></div></div>
        </>}

        <div className="settings-footer"><span className={saved ? 'saved visible' : 'saved'}>{saved ? 'Configurações salvas' : ''}</span><button type="submit" className="primary-button">Salvar alterações</button></div>
      </form>
    </div>
  </>
}

function SettingsPage() {
  return import.meta.env.VITE_USE_LEGACY_SETTINGS === 'true'
    ? <LegacySettingsPage />
    : <AdminSettings />
}

function TeamsAndAccesses() {
  const [teams, setTeams] = useLocalState<TeamRecord[]>('witcher-teams', isSupabaseConfigured ? [] : initialTeams, !isSupabaseConfigured)
  const [users, setUsers] = useLocalState<TeamUserRecord[]>('witcher-users', isSupabaseConfigured ? [] : initialUsers, !isSupabaseConfigured)
  const [teamError, setTeamError] = useState('')
  const [teamModal, setTeamModal] = useState(false)
  const [userModal, setUserModal] = useState(false)
  const [teamDraft, setTeamDraft] = useState<TeamRecord>({ id: 0, name: '', description: '', managerId: null })
  const emptyUser: TeamUserRecord = { id: 0, name: '', email: '', phone: '', role: 'Corretor', teamId: null, status: 'Ativo' }
  const [userDraft, setUserDraft] = useState<TeamUserRecord>(emptyUser)
  const [userAvatarFile, setUserAvatarFile] = useState<File | null>(null)
  const [userAvatarPreview, setUserAvatarPreview] = useState('')
  const userAvatarObjectUrl = useRef('')

  const clearAvatarPreview = () => {
    if (userAvatarObjectUrl.current) {
      URL.revokeObjectURL(userAvatarObjectUrl.current)
      userAvatarObjectUrl.current = ''
    }
    setUserAvatarPreview('')
  }
  const openUserModal = (user = emptyUser) => {
    if (userAvatarObjectUrl.current) URL.revokeObjectURL(userAvatarObjectUrl.current)
    userAvatarObjectUrl.current = ''
    setUserDraft(user)
    setUserAvatarFile(null)
    setUserAvatarPreview(user.avatarUrl || '')
    setTeamError('')
    setUserModal(true)
  }
  const closeUserModal = () => {
    setUserModal(false)
    setUserAvatarFile(null)
    clearAvatarPreview()
  }
  const resetUserAvatarSelection = () => {
    setUserAvatarFile(null)
    if (userAvatarObjectUrl.current) {
      URL.revokeObjectURL(userAvatarObjectUrl.current)
      userAvatarObjectUrl.current = ''
    }
    setUserAvatarPreview(userDraft.avatarUrl || '')
  }
  const selectUserAvatar = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(file.type)) {
      resetUserAvatarSelection()
      setTeamError('A foto deve estar no formato JPG, PNG, WebP ou AVIF.')
      return
    }
    if (file.size === 0 || file.size > 10 * 1024 * 1024) {
      resetUserAvatarSelection()
      setTeamError('A foto deve ter tamanho entre 1 byte e 10 MB.')
      return
    }
    setTeamError('')
    setUserAvatarFile(file)
    if (userAvatarObjectUrl.current) URL.revokeObjectURL(userAvatarObjectUrl.current)
    userAvatarObjectUrl.current = ''

    if (supabase) {
      const previewUrl = URL.createObjectURL(file)
      userAvatarObjectUrl.current = previewUrl
      setUserAvatarPreview(previewUrl)
      return
    }

    if (file.size > 512 * 1024) {
      resetUserAvatarSelection()
      setTeamError('No modo demonstração, selecione uma imagem de até 512 KB para salvar localmente.')
      return
    }
    setUserAvatarPreview('')
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') setUserAvatarPreview(reader.result)
      else setTeamError('Não foi possível ler a imagem selecionada.')
    }
    reader.onerror = () => setTeamError(`Não foi possível ler a imagem selecionada: ${reader.error?.message || 'erro desconhecido'}`)
    reader.readAsDataURL(file)
  }

  useEffect(() => () => {
    if (userAvatarObjectUrl.current) URL.revokeObjectURL(userAvatarObjectUrl.current)
  }, [])

  useEffect(() => {
    if (!supabase) return
    let active = true
    const loadTeamData = async () => {
      const { data: userData, error: userError } = await supabase!.auth.getUser()
      if (userError || !userData.user) {
        if (active) setTeamError(userError?.message || 'Sessão administrativa não encontrada.')
        return
      }
      const { data: profile, error: profileError } = await supabase!.from('profiles').select('organization_id').eq('id', userData.user.id).single()
      if (profileError || !profile?.organization_id) {
        if (active) setTeamError(profileError?.message || 'Usuário sem organização vinculada.')
        return
      }
      const [teamResult, userResult] = await Promise.all([
        supabase!.from('teams').select('id, name, description, manager_id').eq('organization_id', profile.organization_id),
        supabase!.from('profiles').select('id, email, full_name, phone, avatar_path, role, team_id, active').eq('organization_id', profile.organization_id),
      ])
      if (!active) return
      if (teamResult.error) setTeamError(teamResult.error.message)
      else setTeams((teamResult.data || []).map((team) => ({ id: team.id, name: team.name, description: team.description, managerId: team.manager_id })))
      if (userResult.error) setTeamError(userResult.error.message)
      else {
        const usersWithAvatars = await Promise.all((userResult.data || []).map(async (user) => {
          if (!user.avatar_path) return { ...user, avatarUrl: '', avatarError: undefined }
          const { data: signed, error: signedError } = await supabase!.storage
            .from('profile-avatars')
            .createSignedUrl(user.avatar_path, 3600)
          return { ...user, avatarUrl: signedError ? '' : signed.signedUrl, avatarError: signedError?.message }
        }))
        const avatarError = usersWithAvatars.find((user) => user.avatarError)?.avatarError
        if (avatarError) setTeamError(`Não foi possível carregar uma foto de perfil: ${avatarError}`)
        setUsers(usersWithAvatars.map((user) => ({
          id: user.id,
          name: user.full_name,
          email: user.email || '',
          phone: user.phone,
          avatarUrl: user.avatarUrl,
          avatarPath: user.avatar_path,
          role: roleFromDatabase(user.role),
          teamId: user.team_id,
          status: user.active ? 'Ativo' : 'Inativo',
        })))
      }
    }
    void loadTeamData()
    return () => { active = false }
  }, [])

  const saveTeam = async (event: FormEvent) => {
    event.preventDefault()
    setTeamError('')
    if (!teamDraft.name.trim()) {
      setTeamError('Informe o nome da equipe.')
      return
    }
    let id = teamDraft.id || Date.now()
    if (supabase) {
      const { data: userData, error: userError } = await supabase.auth.getUser()
      if (userError || !userData.user) { setTeamError(userError?.message || 'Sessão administrativa não encontrada.'); return }
      const { data: profile, error: profileError } = await supabase.from('profiles').select('organization_id').eq('id', userData.user.id).single()
      if (profileError || !profile?.organization_id) { setTeamError(profileError?.message || 'Usuário sem organização vinculada.'); return }
      const values = { organization_id: profile.organization_id, name: teamDraft.name, description: teamDraft.description, manager_id: teamDraft.managerId || null }
      const result = teamDraft.id
        ? await supabase.from('teams').update(values).eq('id', teamDraft.id).select('id').single()
        : await supabase.from('teams').insert(values).select('id').single()
      if (result.error) { setTeamError(result.error.message); return }
      id = result.data.id
    }
    const record = { ...teamDraft, id }
    setTeams((items) => teamDraft.id ? items.map((item) => item.id === teamDraft.id ? record : item) : [...items, record])
    setTeamModal(false)
  }

  const saveUser = async (event: FormEvent) => {
    event.preventDefault()
    setTeamError('')
    if (supabase) {
      const { data, error: functionError } = await supabase.functions.invoke('manage-team-user', {
        body: {
          userId: userDraft.id || undefined,
          name: userDraft.name,
          email: userDraft.email,
          phone: userDraft.phone,
          role: roleToDatabase(userDraft.role),
          teamId: userDraft.teamId || null,
          active: userDraft.status === 'Ativo',
        },
      })
      if (functionError) { setTeamError(functionError.message); return }
      if (data?.error) { setTeamError(data.error); return }
      let record: TeamUserRecord = { ...userDraft, id: data.user.id }
      setUserDraft(record)
      setUsers((items) => userDraft.id ? items.map((item) => item.id === userDraft.id ? record : item) : [...items, record])

      if (userAvatarFile) {
        const extensions: Record<string, string> = {
          'image/jpeg': 'jpg',
          'image/png': 'png',
          'image/webp': 'webp',
          'image/avif': 'avif',
        }
        const path = `${record.id}/${crypto.randomUUID()}.${extensions[userAvatarFile.type]}`
        const { error: uploadError } = await supabase.storage.from('profile-avatars').upload(path, userAvatarFile, {
          contentType: userAvatarFile.type,
          upsert: false,
        })
        if (uploadError) { setTeamError(`Usuário salvo, mas a foto não foi enviada: ${uploadError.message}`); return }

        const { error: profileError } = await supabase.from('profiles')
          .update({ avatar_path: path })
          .eq('id', record.id)
        if (profileError) {
          const { error: cleanupError } = await supabase.storage.from('profile-avatars').remove([path])
          setTeamError(cleanupError
            ? `Usuário salvo, mas não foi possível vincular a foto: ${profileError.message}. O arquivo enviado também não pôde ser removido: ${cleanupError.message}`
            : `Usuário salvo, mas não foi possível vincular a foto: ${profileError.message}`)
          return
        }

        const { data: signed, error: signedError } = await supabase.storage.from('profile-avatars').createSignedUrl(path, 3600)
        record = { ...record, avatarPath: path, avatarUrl: signed?.signedUrl || '' }
        setUserDraft(record)
        setUsers((items) => items.map((item) => item.id === record.id ? record : item))
        if (userDraft.avatarPath) {
          const { error: removeError } = await supabase.storage.from('profile-avatars').remove([userDraft.avatarPath])
          if (removeError) setTeamError(`Foto atualizada, mas a foto anterior não pôde ser removida: ${removeError.message}`)
        }
        if (signedError) setTeamError(`Foto salva, mas não foi possível gerar a prévia: ${signedError.message}`)
      }

      setUserModal(false)
      setUserAvatarFile(null)
      clearAvatarPreview()
      return
    }
    if (userAvatarFile && userAvatarPreview.startsWith('data:') === false) {
      setTeamError('Aguarde a leitura da foto antes de salvar o usuário.')
      return
    }
    const record = { ...userDraft, teamId: userDraft.teamId || null, avatarUrl: userAvatarPreview || userDraft.avatarUrl }
    setUsers((items) => userDraft.id ? items.map((item) => item.id === userDraft.id ? { ...record, id: userDraft.id } : item) : [...items, { ...record, id: Date.now() }])
    setUserModal(false)
    setUserAvatarFile(null)
    clearAvatarPreview()
  }

  const teamName = (id: string | number | null) => teams.find((team) => team.id === id)?.name || 'Sem equipe'

  return <>
    <PageHeader title="Equipes & acessos" />
    {teamError && <div className="settings-error" role="alert">{teamError}</div>}
    <div className="teams-actions">
      <button className="primary-button" onClick={() => { setTeamDraft({ id: 0, name: '', description: '', managerId: null }); setTeamModal(true) }}><Plus size={15} />Nova equipe</button>
      <button className="secondary-button" onClick={() => openUserModal()}><Plus size={15} />Novo usuário</button>
    </div>

    <section className="teams-grid">
      {teams.map((team) => {
        const manager = users.find((user) => user.id === team.managerId)
        const members = users.filter((user) => user.teamId === team.id)
        return <article className="panel team-card" key={team.id}>
          <div className="team-card-header"><div><p className="panel-label">Equipe</p><h3>{team.name}</h3></div><button onClick={() => { setTeamDraft(team); setTeamModal(true) }}>Editar</button></div>
          <p className="team-description">{team.description || 'Sem descrição.'}</p>
          <div className="team-summary"><div><span>Membros</span><strong>{members.length}</strong></div><div><span>Gerente</span><strong>{manager?.name || 'Não definido'}</strong></div></div>
          <div className="team-members">
            {members.map((member) => <button className="team-member" key={member.id} onClick={() => openUserModal(member)}><span className="member-avatar">{member.avatarUrl ? <img src={member.avatarUrl} alt="" /> : member.name.split(' ').map((part) => part[0]).slice(0, 2).join('')}</span><div><strong>{member.name}</strong><small>{member.role}</small></div><span className={`status-dot ${member.status === 'Ativo' ? 'active' : ''}`} /></button>)}
            {members.length === 0 && <p className="empty-team">Nenhum usuário alocado nesta equipe.</p>}
          </div>
        </article>
      })}
    </section>

    <section className="users-section">
      <div className="panel-header users-header"><div><p className="panel-label">Usuários</p><p className="panel-subtitle">{users.length} usuários cadastrados</p></div></div>
      <div className="table-panel"><table><thead><tr><th>Nome</th><th>E-mail</th><th>Cargo</th><th>Equipe</th><th>Status</th><th></th></tr></thead><tbody>
        {users.map((user) => <tr key={user.id}><td><div className="table-user-name"><span className="member-avatar">{user.avatarUrl ? <img src={user.avatarUrl} alt="" /> : user.name.split(' ').map((part) => part[0]).slice(0, 2).join('')}</span><strong>{user.name}</strong></div></td><td>{user.email}</td><td><span className="tag">{user.role}</span></td><td>{teamName(user.teamId)}</td><td><span className={`status-badge ${user.status === 'Ativo' ? 'active' : ''}`}>{user.status}</span></td><td><button className="row-edit" onClick={() => openUserModal(user)}>Editar</button></td></tr>)}
      </tbody></table></div>
    </section>

    {teamModal && <div className="modal-backdrop"><form className="detail-modal form-modal small-modal" onSubmit={saveTeam}><div className="modal-header"><div><p className="eyebrow">Equipe</p><h2>{teamDraft.id ? 'Editar equipe' : 'Nova equipe'}</h2></div><button type="button" onClick={() => setTeamModal(false)}><X size={18} /></button></div><div className="form-grid"><label>Nome da equipe<input required value={teamDraft.name} onChange={(event) => setTeamDraft({ ...teamDraft, name: event.target.value })} /></label><label>Gerente<select value={teamDraft.managerId ?? ''} onChange={(event) => setTeamDraft({ ...teamDraft, managerId: event.target.value || null })}><option value="">Selecione</option>{users.filter((user) => user.role === 'Gerente' || user.role === 'Executivo').map((user) => <option value={user.id} key={user.id}>{user.name}</option>)}</select></label><label className="full-field">Descrição<textarea value={teamDraft.description} onChange={(event) => setTeamDraft({ ...teamDraft, description: event.target.value })} /></label></div><div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setTeamModal(false)}>Cancelar</button><button type="submit" className="primary-button">Salvar equipe</button></div></form></div>}

    {userModal && <div className="modal-backdrop"><form className="detail-modal form-modal small-modal" onSubmit={saveUser}><div className="modal-header"><div><p className="eyebrow">Usuário</p><h2>{userDraft.id ? 'Editar usuário' : 'Novo usuário'}</h2></div><button type="button" onClick={closeUserModal}><X size={18} /></button></div><div className="form-grid"><label>Nome completo<input required value={userDraft.name} onChange={(event) => setUserDraft({ ...userDraft, name: event.target.value })} /></label><label>E-mail<input required type="email" value={userDraft.email} onChange={(event) => setUserDraft({ ...userDraft, email: event.target.value })} /></label><label>Telefone<input type="tel" required value={userDraft.phone} onChange={(event) => setUserDraft({ ...userDraft, phone: event.target.value })} /></label><label>Cargo<select value={userDraft.role} onChange={(event) => setUserDraft({ ...userDraft, role: event.target.value as TeamUserRecord['role'] })}><option>Executivo</option><option>Administrativo</option><option>Gerente</option><option>Corretor</option></select></label><label>Equipe<select value={userDraft.teamId ?? ''} onChange={(event) => setUserDraft({ ...userDraft, teamId: event.target.value || null })}><option value="">Sem equipe</option>{teams.map((team) => <option value={team.id} key={team.id}>{team.name}</option>)}</select></label><label>Status<select value={userDraft.status} onChange={(event) => setUserDraft({ ...userDraft, status: event.target.value as TeamUserRecord['status'] })}><option>Ativo</option><option>Inativo</option><option>Aguardando aprovação</option></select></label><label className="full-field user-avatar-field">Foto de perfil<input type="file" accept="image/jpeg,image/png,image/webp,image/avif" onChange={selectUserAvatar} /><small>JPG, PNG, WebP ou AVIF · até 10 MB. Selecione um arquivo para adicionar ou substituir a foto.</small></label>{userAvatarPreview && <div className="full-field user-avatar-preview"><img src={userAvatarPreview} alt="Prévia da foto de perfil" /><span>{userAvatarFile?.name || 'Foto atual'}</span></div>}</div>{teamError && <div className="settings-error" role="alert">{teamError}</div>}<div className="modal-actions"><button type="button" className="secondary-button" onClick={closeUserModal}>Cancelar</button><button type="submit" className="primary-button">Salvar usuário</button></div></form></div>}
  </>
}

function SimplePage({ title }: { title: Page }) {
  const descriptions: Partial<Record<Page, string>> = {
    Filas: 'A distribuição automática ainda não está ligada a filas persistentes, disponibilidade dos corretores ou eventos de aceitação.',
  }
  return <><PageHeader title={title} /><section className="panel module-status"><p className="panel-label">Integração pendente</p><h3>Este módulo ainda não está operacional</h3><p>{descriptions[title] || 'Este módulo não está conectado a uma fonte de dados operacional.'} A interface não exibe dados de demonstração como se fossem métricas reais.</p></section></>
}

export default function CRMIAPlatform() {
  const authProfile = useContext(AuthProfileContext)
  const [active, setActive] = useState<Page>('Painel do Usuário')
  const [menuOpen, setMenuOpen] = useState(false)
  const [tutorialOpen, setTutorialOpen] = useState(false)
  const [tutorialProfileOpen, setTutorialProfileOpen] = useState(false)
  const [tutorialProfile, setTutorialProfile] = useState({ experience: '', sector: '' })
  const [tutorialError, setTutorialError] = useState('')
  const [hiddenTabs, setHiddenTabs] = useState<TabAccessKey[]>([])
  const [tabAccessError, setTabAccessError] = useState('')
  const [tabAccessLoading, setTabAccessLoading] = useState(Boolean(supabase))
  useEffect(() => {
    if (!supabase) return
    void supabase.rpc('record_system_event', {
      action_value: 'page_view',
      resource_type_value: 'navigation',
      resource_id_value: active,
      old_values_value: {},
      new_values_value: { page: active },
      metadata_value: { surface: 'crm' },
      source_value: 'app',
    })
  }, [active])
  const hasTabAccess = (pageName: Page) => {
    const key = pageTabAccessKey[pageName]
    return !key || !hiddenTabs.includes(key)
  }
  const visibleOnboardingPages = onboardingPages.filter(hasTabAccess)

  useEffect(() => {
    if (!supabase) return
    let activeEffect = true
    const loadTabAccess = async () => {
      const { data: userData, error: userError } = await supabase!.auth.getUser()
      if (userError || !userData.user) {
        if (activeEffect) {
          setTabAccessError(userError?.message || 'Sessão não encontrada para carregar os acessos.')
          setTabAccessLoading(false)
        }
        return
      }
      const { data, error } = await supabase!.from('user_tab_access')
        .select('tab_key')
        .eq('profile_id', userData.user.id)
        .eq('can_access', false)
      if (!activeEffect) return
      if (error) {
        setTabAccessError(error.message)
        setTabAccessLoading(false)
        return
      }
      const blocked = (data || []).map((item) => item.tab_key as TabAccessKey)
      setHiddenTabs(blocked)
      const firstAllowed = onboardingPages.find((pageName) => {
        const key = pageTabAccessKey[pageName]
        return !key || !blocked.includes(key)
      })
      if (!firstAllowed || blocked.includes(pageTabAccessKey[active] as TabAccessKey)) {
        if (firstAllowed) setActive(firstAllowed)
      }
      setTabAccessLoading(false)
    }
    void loadTabAccess()
    return () => { activeEffect = false }
  }, [])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get('instagram_oauth') !== '1') return

    const code = params.get('code')
    const state = params.get('state')
    const expectedState = sessionStorage.getItem('instagram-oauth-state')
    const oauthError = params.get('error_description') || params.get('error')
    sessionStorage.removeItem('instagram-oauth-state')
    window.history.replaceState(null, '', window.location.pathname)

    const completeInstagramLogin = async () => {
      let message: string
      if (oauthError) {
        message = `A Meta não autorizou o Instagram: ${oauthError}`
      } else if (!code || !state || !expectedState || state !== expectedState) {
        message = 'A validação de segurança do login Instagram falhou. Tente conectar novamente.'
      } else if (!supabase) {
        message = 'Configure o Supabase antes de conectar contas.'
      } else {
        try {
          const { data, error } = await supabase.functions.invoke('link-meta-channel', {
            body: { provider: 'instagram', code },
          })
          message = error || data?.error
            ? data?.error || error?.message || 'Não foi possível conectar o Instagram.'
            : 'Instagram conectado à API oficial da Meta.'
        } catch (caught) {
          message = caught instanceof Error ? caught.message : 'Não foi possível conectar o Instagram.'
        }
      }
      sessionStorage.setItem('communication-oauth-notice', message)
      setActive('Mensagens')
    }
    void completeInstagramLogin()
  }, [])

  useEffect(() => {
    let activeEffect = true
    const checkTutorial = async () => {
      if (!supabase) {
        try {
          const savedProfile = localStorage.getItem('witcher-onboarding-profile')
          const answers = savedProfile
            ? JSON.parse(savedProfile) as { experience?: string; sector?: string }
            : {}
          setTutorialProfile({ experience: answers.experience || '', sector: answers.sector || '' })
          setTutorialProfileOpen(!answers.experience || !answers.sector)
          setTutorialOpen(localStorage.getItem('witcher-onboarding-complete') !== 'true')
        } catch (caught) {
          setTutorialError(caught instanceof Error ? caught.message : 'Não foi possível verificar o tutorial.')
        }
        return
      }
      const { data: userData, error: userError } = await supabase.auth.getUser()
      if (userError || !userData.user) {
        if (activeEffect) setTutorialError(userError?.message || 'Sessão não encontrada para carregar o tutorial.')
        return
      }
      const { data, error } = await supabase.from('profiles')
        .select('onboarding_completed_at, business_system_experience, business_sector')
        .eq('id', userData.user.id)
        .single()
      if (!activeEffect) return
      if (error) {
        setTutorialError(error.message)
        return
      }
      const experience = data.business_system_experience || ''
      const sector = data.business_sector || ''
      setTutorialProfile({ experience, sector })
      setTutorialProfileOpen(!experience || !sector)
      setTutorialOpen(!data.onboarding_completed_at)
    }
    void checkTutorial()
    return () => { activeEffect = false }
  }, [])

  const completeTutorial = async () => {
    setTutorialError('')
    if (supabase) {
      const { data: userData, error: userError } = await supabase.auth.getUser()
      if (userError || !userData.user) {
        setTutorialError(userError?.message || 'Sessão não encontrada para salvar o tutorial.')
        return
      }
      const { error } = await supabase.from('profiles')
        .update({ onboarding_completed_at: new Date().toISOString() })
        .eq('id', userData.user.id)
      if (error) {
        setTutorialError(error.message)
        return
      }
    } else {
      try {
        localStorage.setItem('witcher-onboarding-complete', 'true')
      } catch (caught) {
        setTutorialError(caught instanceof Error ? caught.message : 'Não foi possível salvar a conclusão do tutorial.')
        return
      }
    }
    setTutorialOpen(false)
  }

  const saveTutorialProfile = async (event: FormEvent) => {
    event.preventDefault()
    setTutorialError('')
    const experience = tutorialProfile.experience
    const sector = tutorialProfile.sector.trim()
    if (!experience || !sector) {
      setTutorialError('Informe seu nível de experiência e o ramo de atuação.')
      return
    }

    if (supabase) {
      const { data: userData, error: userError } = await supabase.auth.getUser()
      if (userError || !userData.user) {
        setTutorialError(userError?.message || 'Sessão não encontrada para salvar suas respostas.')
        return
      }
      const { error } = await supabase.from('profiles')
        .update({ business_system_experience: experience, business_sector: sector })
        .eq('id', userData.user.id)
      if (error) {
        setTutorialError(error.message)
        return
      }
    } else {
      try {
        localStorage.setItem('witcher-onboarding-profile', JSON.stringify({ experience, sector }))
      } catch (caught) {
        setTutorialError(caught instanceof Error ? caught.message : 'Não foi possível salvar suas respostas.')
        return
      }
    }
    setTutorialProfile({ experience, sector })
    setTutorialProfileOpen(false)
  }

  const renderPage = () => {
    if (tabAccessLoading) return <p className="settings-loading">Carregando permissões de acesso…</p>
    if (!hasTabAccess(active)) return <section className="panel module-status"><p className="panel-label">Acesso restrito</p><h3>Você não tem acesso a esta aba</h3><p>Peça a um administrador da imobiliária para ajustar suas permissões.</p></section>
    if (active === 'Painel do Usuário') return <Overview />
    if (active === 'Imóveis') return <Properties />
    if (active === 'Clientes & leads') return <Clients />
    if (active === 'Negociações') return <Deals />
    if (active === 'Mensagens' || active === 'Comunicação') return <Communication title={active} />
    if (active === 'Agenda') return <Agenda />
    if (active === 'ANA · Assistente IA') return <Assistant />
    if (active === 'Alertas de funil') return <Alerts />
    if (active === 'Filas' || active === 'Distribuição') return <DistributionQueues />
    if (active === 'Funil') return <Deals />
    if (active === 'Automações') return <AutomationManager />
    if (active === 'Marketing') return <MarketingIntegrations />
    if (active === 'Análises') return <AnalyticsDashboard />
    if (active === 'Equipes & acessos') return <TeamsAndAccesses />
    if (active === 'Solicitações de acesso') return <AccessRequests />
    if (active === 'Configurações') return <SettingsPage />
    return <SimplePage title={active} />
  }

  return (
    <div className="app-shell">
      <aside className="sidebar"><Sidebar active={active} setActive={setActive} hiddenTabs={hiddenTabs} accessLoading={tabAccessLoading} /></aside>
      {menuOpen && <div className="mobile-overlay"><button className="mobile-backdrop" onClick={() => setMenuOpen(false)} aria-label="Fechar" /><aside className="mobile-sidebar"><Sidebar active={active} setActive={setActive} hiddenTabs={hiddenTabs} accessLoading={tabAccessLoading} close={() => setMenuOpen(false)} /></aside></div>}
      <div className="main-column">
        <header className="topbar">
          <button className="menu-button" onClick={() => setMenuOpen(true)} aria-label="Abrir menu"><Menu size={20} /></button>
          <div className="page-heading"><p>Witcher CRM</p><h1>{active}</h1></div>
          {authProfile && <div className="profile">
            <button className="profile-avatar-button" onClick={authProfile.chooseAvatar} aria-label="Alterar foto de perfil">
              {authProfile.avatarUrl
                ? <img className="avatar" src={authProfile.avatarUrl} alt="Foto de perfil" />
                : <span className="avatar">{authProfile.fullName.split(' ').map((part) => part[0]).slice(0, 2).join('').toUpperCase() || 'U'}</span>}
            </button>
            <div className="profile-copy"><strong>{authProfile.fullName}</strong><small>{authProfile.role}</small></div>
            <button className="profile-sign-out" onClick={() => void authProfile.signOut()} aria-label="Sair">Sair</button>
          </div>}
        </header>
        <main className="content">{tabAccessError && <div className="settings-error" role="alert">Não foi possível carregar as permissões das abas: {tabAccessError}</div>}{renderPage()}</main>
      </div>
      {tutorialOpen && <aside className="onboarding-guide" role="dialog" aria-labelledby="onboarding-title">
        <div className="onboarding-guide-top"><span>{tutorialProfileOpen ? 'Primeiro acesso · perfil profissional' : `Primeiro acesso · ${visibleOnboardingPages.indexOf(active) + 1} de ${visibleOnboardingPages.length}`}</span><button type="button" onClick={() => void completeTutorial()} aria-label="Pular tutorial"><X size={16} /></button></div>
        {tutorialProfileOpen ? <>
          <h2 id="onboarding-title">Conte um pouco sobre você</h2>
          <p>Essas respostas ajudam a entender sua experiência e área de atuação.</p>
          <form className="onboarding-profile-form" onSubmit={(event) => void saveTutorialProfile(event)}>
            <label>Nível de experiência com sistemas usados em empresas (ex.: CRM ou ERP)
              <select required value={tutorialProfile.experience} onChange={(event) => setTutorialProfile({ ...tutorialProfile, experience: event.target.value })}>
                <option value="">Selecione</option>
                <option value="none">Ainda não usei</option>
                <option value="basic">Básico</option>
                <option value="intermediate">Intermediário</option>
                <option value="advanced">Avançado</option>
              </select>
            </label>
            <label>Ramo em que pretende trabalhar ou já trabalhou
              <input required maxLength={120} value={tutorialProfile.sector} onChange={(event) => setTutorialProfile({ ...tutorialProfile, sector: event.target.value })} placeholder="Ex.: imóveis residenciais, comerciais ou locação" />
            </label>
            {tutorialError && <p className="onboarding-error" role="alert">{tutorialError}</p>}
            <div className="onboarding-guide-actions">
              <button type="button" className="secondary-button" onClick={() => void completeTutorial()}>Pular tutorial</button>
              <button type="submit" className="primary-button">Salvar e continuar</button>
            </div>
          </form>
        </> : <>
          <h2 id="onboarding-title">{active}</h2>
          <p>{onboardingCopy[active].purpose}</p>
          <div className="onboarding-action"><strong>{onboardingCopy[active].action}</strong><span>{onboardingCopy[active].actionHelp}</span></div>
          {tutorialError && <p className="onboarding-error" role="alert">{tutorialError}</p>}
          <div className="onboarding-guide-actions">
            <button type="button" className="secondary-button" onClick={() => void completeTutorial()}>Pular tutorial</button>
            <button type="button" className="primary-button" onClick={() => {
              const currentIndex = visibleOnboardingPages.indexOf(active)
              if (currentIndex >= visibleOnboardingPages.length - 1) void completeTutorial()
              else {
                setActive(visibleOnboardingPages[currentIndex + 1])
                setTutorialError('')
              }
            }}>{visibleOnboardingPages.indexOf(active) >= visibleOnboardingPages.length - 1 ? 'Concluir' : 'Próxima aba'}</button>
          </div>
        </>}
      </aside>}
    </div>
  )
}
