import { useEffect, useMemo, useState } from 'react'
import {
  CalendarCheck2, ChartColumn, CircleAlert, Clock3,
  Handshake, Users,
} from 'lucide-react'
import { supabase } from './lib/supabase'

type ClientRow = {
  id: string | number
  name: string
  stage: string
  created_at: string
  assigned_to: string | null
  tasks: unknown
}

type DealRow = {
  id: string | number
  client_id: string | null
  client_name: string
  stage: string
  broker_id: string | null
  created_at: string
  stage_entered_at: string
  stage_history: unknown
  tasks: unknown
}

type TeamRow = { id: string | number; name: string }
type ProfileRow = { id: string; full_name: string; team_id: string | null }
type TeamMetrics = {
  id: string
  name: string
  leads: number
  visits: number
  proposals: number
  deals: number
  movements: number
  stageLeads: Record<string, Set<string>>
}
type AnalyticsData = {
  clients: ClientRow[]
  deals: DealRow[]
  teams: TeamRow[]
  profiles: ProfileRow[]
  demo: boolean
}
type StageEvent = { from: string | null; to: string; changed_at: string; baseline?: boolean }

const stages = ['Qualificação', 'Visita', 'Proposta', 'Negociação', 'Fechamento']
const periods = [
  { key: '30', label: '30 dias', days: 30 },
  { key: '90', label: '90 dias', days: 90 },
  { key: '365', label: '12 meses', days: 365 },
  { key: 'all', label: 'Todo o período', days: null },
] as const

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()
const emptyStageLeads = () => Object.fromEntries(stages.map((stage) => [stage, new Set<string>()])) as Record<string, Set<string>>
const demoData: AnalyticsData = {
  demo: true,
  teams: [
    { id: 'south', name: 'Equipe Zona Sul' },
    { id: 'west', name: 'Equipe Barra & Oeste' },
  ],
  profiles: [
    { id: 'camila', full_name: 'Camila Rocha', team_id: 'south' },
    { id: 'bruno', full_name: 'Bruno Lima', team_id: 'south' },
    { id: 'juliana', full_name: 'Juliana Alves', team_id: 'west' },
  ],
  clients: [
    { id: 'client-fernanda', name: 'Fernanda Lima', stage: 'Qualificado', created_at: daysAgo(5), assigned_to: 'camila', tasks: [] },
    { id: 'client-julio', name: 'Julio César', stage: 'Proposta', created_at: daysAgo(16), assigned_to: 'bruno', tasks: ['Proposta enviada'] },
    { id: 'client-ana', name: 'Ana Souza', stage: 'Negociação', created_at: daysAgo(32), assigned_to: 'juliana', tasks: ['Visita realizada'] },
    { id: 'client-carlos', name: 'Carlos Henrique', stage: 'Novo Lead', created_at: daysAgo(2), assigned_to: null, tasks: ['Fazer primeiro contato'] },
  ],
  deals: [
    {
      id: 'deal-fernanda', client_id: 'client-fernanda', client_name: 'Fernanda Lima',
      stage: 'Visita', broker_id: 'camila', created_at: daysAgo(4), stage_entered_at: daysAgo(3),
      stage_history: [{ from: 'Qualificação', to: 'Visita', changed_at: daysAgo(3) }],
      tasks: [{ id: 'demo-visit', type: 'Agendar visita', title: 'Visita ao imóvel', completed: false }],
    },
    {
      id: 'deal-julio', client_id: 'client-julio', client_name: 'Julio César',
      stage: 'Proposta', broker_id: 'bruno', created_at: daysAgo(14), stage_entered_at: daysAgo(8),
      stage_history: [{ from: 'Visita', to: 'Proposta', changed_at: daysAgo(8) }],
      tasks: [{ id: 'demo-proposal', type: 'Proposta', title: 'Proposta de compra', completed: false }],
    },
    {
      id: 'deal-ana', client_id: 'client-ana', client_name: 'Ana Souza',
      stage: 'Negociação', broker_id: 'juliana', created_at: daysAgo(27), stage_entered_at: daysAgo(18),
      stage_history: [
        { from: 'Qualificação', to: 'Visita', changed_at: daysAgo(24) },
        { from: 'Visita', to: 'Proposta', changed_at: daysAgo(21) },
        { from: 'Proposta', to: 'Negociação', changed_at: daysAgo(18) },
      ],
      tasks: ['Enviar documentação'],
    },
  ],
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function taskMatches(tasks: unknown, type: 'visit' | 'proposal') {
  if (!Array.isArray(tasks)) return false
  return tasks.some((task) => {
    const text = typeof task === 'string'
      ? task
      : isRecord(task) ? `${String(task.type || '')} ${String(task.title || '')}` : ''
    const normalized = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    return type === 'visit'
      ? normalized.includes('visita') || normalized.includes('agendar visita')
      : normalized.includes('proposta')
  })
}

function normalizedName(value: string) {
  return value.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

function stageEvents(value: unknown): StageEvent[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    if (!isRecord(item) || typeof item.to !== 'string' || typeof item.changed_at !== 'string') return []
    return [{
      from: typeof item.from === 'string' ? item.from : null,
      to: item.to,
      changed_at: item.changed_at,
      baseline: item.baseline === true,
    }]
  })
}

function formatPercent(numerator: number, denominator: number) {
  if (denominator === 0) return '—'
  return `${Math.round((numerator / denominator) * 100)}%`
}

function daysInStage(date: string) {
  const timestamp = new Date(date).getTime()
  if (!Number.isFinite(timestamp)) return 0
  return Math.max(0, (Date.now() - timestamp) / 86_400_000)
}

function formatDays(days: number) {
  if (!Number.isFinite(days)) return '—'
  return `${Math.round(days)} ${Math.round(days) === 1 ? 'dia' : 'dias'}`
}

function buildDealClientMap(clients: ClientRow[], deals: DealRow[]) {
  const clientByName = new Map(clients.map((client) => [normalizedName(client.name), String(client.id)]))
  const byClient = new Map<string, DealRow[]>()
  for (const deal of deals) {
    const clientId = deal.client_id || clientByName.get(normalizedName(deal.client_name))
    if (!clientId) continue
    byClient.set(clientId, [...(byClient.get(clientId) || []), deal])
  }
  return byClient
}

function currentStageIsVisit(stage: string) {
  return ['visita', 'visita agendada', 'visita realizada'].includes(normalizedName(stage))
}

function currentStageHasProposal(stage: string) {
  return ['proposta', 'negociacao', 'fechado', 'fechamento'].includes(normalizedName(stage))
}

export default function AnalyticsDashboard() {
  const [data, setData] = useState<AnalyticsData | null>(null)
  const [period, setPeriod] = useState<(typeof periods)[number]['key']>('30')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    const load = async () => {
      if (!supabase) {
        setData(demoData)
        setLoading(false)
        return
      }

      const { data: userData, error: userError } = await supabase.auth.getUser()
      if (userError || !userData.user) {
        if (active) {
          setError(userError?.message || 'Entre na sua conta para carregar as análises.')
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
      const [clientsResult, dealsResult, profilesResult, teamsResult] = await Promise.all([
        supabase.from('clients')
          .select('id, name, stage, created_at, assigned_to, tasks')
          .eq('organization_id', profile.organization_id),
        supabase.from('deals')
          .select('id, client_id, client_name, stage, broker_id, created_at, stage_entered_at, stage_history, tasks')
          .eq('organization_id', profile.organization_id),
        supabase.from('profiles')
          .select('id, full_name, team_id')
          .eq('organization_id', profile.organization_id),
        supabase.from('teams')
          .select('id, name')
          .eq('organization_id', profile.organization_id),
      ])
      if (!active) return
      const queryError = clientsResult.error || dealsResult.error || profilesResult.error || teamsResult.error
      if (queryError) {
        const missingStageTracking = dealsResult.error?.message.match(/stage_entered_at|stage_history/i)
        setError(missingStageTracking
          ? `Aplique a migração 202612030006_analytics_stage_tracking.sql para habilitar o histórico do funil. ${queryError.message}`
          : queryError.message)
        setLoading(false)
        return
      }
      setData({
        clients: (clientsResult.data || []) as ClientRow[],
        deals: (dealsResult.data || []) as DealRow[],
        profiles: (profilesResult.data || []) as ProfileRow[],
        teams: (teamsResult.data || []) as TeamRow[],
        demo: false,
      })
      setLoading(false)
    }
    void load()
    return () => { active = false }
  }, [])

  const metrics = useMemo(() => {
    if (!data) return null
    const selectedPeriod = periods.find((item) => item.key === period)
    const cutoff = selectedPeriod?.days === null || selectedPeriod?.days === undefined
      ? 0
      : Date.now() - selectedPeriod.days * 86_400_000
    const inPeriod = (value: string) => {
      const timestamp = new Date(value).getTime()
      return Number.isFinite(timestamp) && timestamp >= cutoff
    }
    const leads = data.clients.filter((client) => inPeriod(client.created_at))
    const createdDeals = data.deals.filter((deal) => inPeriod(deal.created_at))
    const dealsByClient = buildDealClientMap(data.clients, data.deals)
    const leadVisitIds = new Set<string>()
    const leadProposalIds = new Set<string>()
    for (const lead of leads) {
      const linkedDeals = dealsByClient.get(String(lead.id)) || []
      if (currentStageIsVisit(lead.stage) || taskMatches(lead.tasks, 'visit') || linkedDeals.some((deal) =>
        currentStageIsVisit(deal.stage) || taskMatches(deal.tasks, 'visit'))) {
        leadVisitIds.add(String(lead.id))
      }
      if (currentStageHasProposal(lead.stage) || taskMatches(lead.tasks, 'proposal') || linkedDeals.some((deal) =>
        currentStageHasProposal(deal.stage) || taskMatches(deal.tasks, 'proposal'))) {
        leadProposalIds.add(String(lead.id))
      }
    }

    const profileById = new Map(data.profiles.map((profile) => [profile.id, profile]))
    const teamNameById = new Map(data.teams.map((team) => [String(team.id), team.name]))
    const teamKeyForProfile = (profileId: string | null) => {
      const teamId = profileId ? profileById.get(profileId)?.team_id : null
      return teamId && teamNameById.has(String(teamId)) ? String(teamId) : 'unassigned'
    }
    const teamRows = new Map<string, TeamMetrics>()
    for (const team of data.teams) {
      teamRows.set(String(team.id), {
        id: String(team.id), name: team.name, leads: 0, visits: 0, proposals: 0, deals: 0, movements: 0,
        stageLeads: emptyStageLeads(),
      })
    }
    const ensureTeam = (key: string) => {
      if (!teamRows.has(key)) {
        teamRows.set(key, {
          id: key, name: key === 'unassigned' ? 'Sem equipe' : teamNameById.get(key) || 'Equipe sem cadastro',
          leads: 0, visits: 0, proposals: 0, deals: 0, movements: 0, stageLeads: emptyStageLeads(),
        })
      }
      return teamRows.get(key)!
    }
    const teamForClient = (client: ClientRow) => {
      const assignedTeam = teamKeyForProfile(client.assigned_to)
      if (assignedTeam !== 'unassigned') return assignedTeam
      const linkedDeal = (dealsByClient.get(String(client.id)) || []).find((deal) => teamKeyForProfile(deal.broker_id) !== 'unassigned')
      return linkedDeal ? teamKeyForProfile(linkedDeal.broker_id) : 'unassigned'
    }
    for (const lead of leads) {
      const teamKey = teamForClient(lead)
      const stats = ensureTeam(teamKey)
      const leadId = String(lead.id)
      stats.leads += 1
      if (leadVisitIds.has(leadId)) stats.visits += 1
      if (leadProposalIds.has(leadId)) stats.proposals += 1
    }
    for (const deal of createdDeals) ensureTeam(teamKeyForProfile(deal.broker_id)).deals += 1
    for (const deal of data.deals) {
      if (!stages.includes(deal.stage)) continue
      const leadKey = deal.client_id || normalizedName(deal.client_name)
      ensureTeam(teamKeyForProfile(deal.broker_id)).stageLeads[deal.stage].add(leadKey)
    }

    const stageRows = stages.map((stage) => {
      const currentDeals = data.deals.filter((deal) => deal.stage === stage)
      const leadCount = new Set(currentDeals.map((deal) =>
        deal.client_id || normalizedName(deal.client_name))).size
      const exits = data.deals.flatMap((deal) => stageEvents(deal.stage_history))
        .filter((event) => event.from === stage && !event.baseline && inPeriod(event.changed_at)).length
      const averageDays = currentDeals.length
        ? currentDeals.reduce((total, deal) => total + daysInStage(deal.stage_entered_at), 0) / currentDeals.length
        : 0
      return { stage, count: currentDeals.length, leads: leadCount, exits, averageDays }
    })
    let movementCount = 0
    for (const deal of data.deals) {
      const dealMovementCount = stageEvents(deal.stage_history)
        .filter((event) => !event.baseline && inPeriod(event.changed_at)).length
      if (dealMovementCount > 0) {
        const teamKey = teamKeyForProfile(deal.broker_id)
        ensureTeam(teamKey).movements += dealMovementCount
      }
      movementCount += dealMovementCount
    }
    const bottleneck = stageRows
      .filter((item) => item.count > 0)
      .map((item) => ({ ...item, score: item.count * (item.averageDays + 1) / (item.exits + 1) }))
      .sort((left, right) => right.score - left.score)[0] || null
    const maxStageCount = Math.max(1, ...stageRows.map((item) => item.count))
    const sortedTeams = [...teamRows.values()]
      .map((team) => ({
        ...team,
        stageCounts: Object.fromEntries(stages.map((stage) => [stage, team.stageLeads[stage].size])) as Record<string, number>,
      }))
      .sort((left, right) => right.leads + right.deals - (left.leads + left.deals))

    return {
      leads: leads.length,
      deals: createdDeals.length,
      visits: leadVisitIds.size,
      proposals: leadProposalIds.size,
      visitRate: formatPercent(leadVisitIds.size, leads.length),
      proposalRate: formatPercent(leadProposalIds.size, leads.length),
      stageRows,
      bottleneck,
      maxStageCount,
      teams: sortedTeams,
      movementCount,
    }
  }, [data, period])

  return <>
    <header className="page-header analytics-heading">
      <div><p className="eyebrow">Witcher CRM</p><h2>Análises</h2></div>
      <div className="analytics-period" role="group" aria-label="Período das análises">
        {periods.map((item) => <button key={item.key} className={period === item.key ? 'active' : ''} onClick={() => setPeriod(item.key)}>{item.label}</button>)}
      </div>
    </header>
    {data?.demo && <div className="analytics-demo-note">Dados demonstrativos para visualizar o painel. Conecte o Supabase para analisar os cadastros reais da imobiliária.</div>}
    {error && <div className="settings-error" role="alert">{error}</div>}
    {loading && <p className="settings-loading">Carregando leads, negociações e equipes…</p>}
    {!loading && !error && metrics && <>
      <section className="analytics-kpis">
        <article className="panel analytics-kpi"><span><Users size={15} />Leads recebidos</span><strong>{metrics.leads}</strong><small>no período selecionado</small></article>
        <article className="panel analytics-kpi"><span><CalendarCheck2 size={15} />Leads com visita agendada</span><strong>{metrics.visits}</strong><small>Conversão: {metrics.visitRate}</small></article>
        <article className="panel analytics-kpi"><span><ChartColumn size={15} />Leads com proposta</span><strong>{metrics.proposals}</strong><small>Conversão: {metrics.proposalRate}</small></article>
        <article className="panel analytics-kpi"><span><Handshake size={15} />Negociações criadas</span><strong>{metrics.deals}</strong><small>no período selecionado</small></article>
        <article className="panel analytics-kpi analytics-cost-kpi"><span><CircleAlert size={15} />Custo real por lead</span><strong>Aguardando integração</strong><small>Exibiremos o CPL quando houver gasto real sincronizado.</small></article>
      </section>

      <div className="analytics-section-heading"><div><p className="panel-label">Negociações por etapa</p><h3>Funil de vendas</h3></div><span>{metrics.movementCount} movimentações no período</span></div>
      <section className="panel analytics-funnel">
        {metrics.stageRows.map((item) => <div className="analytics-funnel-row" key={item.stage}>
          <strong>{item.stage}</strong>
          <div className="analytics-funnel-bar"><span style={{ width: `${(item.count / metrics.maxStageCount) * 100}%` }} /></div>
          <b>{item.count}</b>
          <small>{item.leads} leads</small>
          <small>{formatDays(item.averageDays)} em média</small>
          <small>{item.exits} saídas</small>
        </div>)}
      </section>

      <section className="panel analytics-bottleneck">
        <CircleAlert size={18} />
        <div><p className="panel-label">Maior gargalo identificado</p>{metrics.bottleneck
          ? <><strong>{metrics.bottleneck.stage}</strong><p>{metrics.bottleneck.count} negócios e {metrics.bottleneck.leads} leads nesta etapa, média de {formatDays(metrics.bottleneck.averageDays)} e {metrics.bottleneck.exits} movimentações para fora no período.</p></>
          : <p>Ainda não há negociações suficientes para identificar um gargalo.</p>}</div>
        <small>Critério: volume atual, tempo médio na etapa e saídas registradas.</small>
      </section>

      <div className="analytics-section-heading"><div><p className="panel-label">Comparativo</p><h3>Desempenho das equipes</h3></div><span>Leads únicos por etapa atual</span></div>
      <section className="table-panel analytics-team-table"><table><thead>
        <tr><th rowSpan={2}>Equipe</th><th rowSpan={2}>Leads recebidos</th><th rowSpan={2}>Visitas</th><th rowSpan={2}>Conversão em visita</th><th rowSpan={2}>Propostas</th><th rowSpan={2}>Negociações criadas</th><th colSpan={stages.length}>Leads no funil atual</th><th rowSpan={2}>Movimentações</th></tr>
        <tr>{stages.map((stage) => <th key={stage}>{stage}</th>)}</tr>
      </thead><tbody>
        {metrics.teams.map((team) => <tr key={team.id}>
          <td><strong>{team.name}</strong></td><td>{team.leads}</td><td>{team.visits}</td><td>{formatPercent(team.visits, team.leads)}</td><td>{team.proposals}</td><td>{team.deals}</td>
          {stages.map((stage) => <td key={stage}>{team.stageCounts[stage] || 0}</td>)}
          <td>{team.movements}</td>
        </tr>)}
        {metrics.teams.length === 0 && <tr><td colSpan={12}>Nenhuma equipe cadastrada.</td></tr>}
      </tbody></table></section>
      <p className="analytics-method-note"><Clock3 size={13} />As conversões consideram leads recebidos no período com visita ou proposta registrada na etapa atual ou em tarefas vinculadas. O tempo na etapa começa a ser medido após a migração de histórico; negócios anteriores usam a data de ativação como referência. O custo por lead só será exibido quando houver investimento real sincronizado.</p>
    </>}
  </>
}
