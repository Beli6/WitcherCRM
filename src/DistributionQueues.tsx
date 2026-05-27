import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Plus, RefreshCw, Users, UserCheck, UserX, AlertTriangle, Clock3, Check, X } from 'lucide-react'
import { supabase } from './lib/supabase'
import './DistributionQueues.css'

type Queue = {
  id: string
  name: string
  description: string
  scope: 'negotiation' | 'property' | 'messages'
  status: 'active' | 'paused' | 'disabled'
  trigger_mode: 'channel' | 'manual'
  strategy: 'round_robin' | 'weighted' | 'least_load' | 'manual'
  acceptance_mode: 'automatic' | 'timed'
  acceptance_seconds: number
  maximum_attempts: number
  priority: number
  source_channels: string[]
  excluded_roles: string[]
  criteria: { neighborhoods?: string[]; origins?: string[] }
  settings: { exclude_manual?: boolean; require_check_in?: boolean }
  always_open: boolean
  timezone: string
  open_days: number[]
  opens_at: string
  closes_at: string
  fallback_queue_id: string | null
}

type Profile = { id: string; full_name: string; email: string; role: string; team_id: string | null; active: boolean }
type Team = { id: string; name: string }
type Member = { queue_id: string; profile_id: string; weight: number; max_active: number | null; max_daily_leads: number | null }
type Presence = { profile_id: string; status: string; checked_in_at: string | null; checked_out_at: string | null }
type Lead = {
  id: string
  name: string
  phone: string
  origin: string
  neighborhood: string
  stage: string
  distribution_status: string
  distribution_queue_id: string | null
  created_at: string
}
type Assignment = {
  id: string
  client_id: string
  queue_id: string
  assigned_to: string | null
  status: string
  attempt_number: number
  offered_at: string
  expires_at: string | null
  responded_at: string | null
  response_note: string
}
type MemberConfig = { profile_id: string; weight: number; max_active: number | null; max_daily_leads: number | null }
type QueueHealthRow = {
  id: string
  member_count: number
  available_count: number
  pending_count: number
  accepted_count: number
  acceptance_rate: number
  last_activity: string | null
}
type QueueHealth = { pending: number; available: number; absent: number; accepted_7d: number; queues: QueueHealthRow[] }

const channels = ['Site', 'WhatsApp', 'Instagram', 'Facebook', 'Google', 'Google Ads', 'Portais imobiliários', 'Formulário', 'Indicação', 'API', 'Importação', 'Imobiliária']
const roles = [
  { value: 'ceo', label: 'Executivo' },
  { value: 'admin', label: 'Administrativo' },
  { value: 'manager', label: 'Gerente' },
  { value: 'broker', label: 'Corretor' },
  { value: 'collaborator', label: 'Colaborador' },
]
const weekdays = [
  { value: 1, label: 'Seg' }, { value: 2, label: 'Ter' }, { value: 3, label: 'Qua' },
  { value: 4, label: 'Qui' }, { value: 5, label: 'Sex' }, { value: 6, label: 'Sáb' }, { value: 7, label: 'Dom' },
]

const emptyDraft = (): Partial<Queue> => ({
  name: '', description: '', scope: 'negotiation', status: 'active', trigger_mode: 'channel',
  strategy: 'round_robin', acceptance_mode: 'automatic', acceptance_seconds: 300,
  maximum_attempts: 3, priority: 100, source_channels: [], excluded_roles: [],
  criteria: { neighborhoods: [], origins: [] }, settings: { exclude_manual: false, require_check_in: true },
  always_open: true, timezone: 'America/Sao_Paulo', open_days: [1, 2, 3, 4, 5],
  opens_at: '09:00', closes_at: '18:00', fallback_queue_id: null,
})

function PageHeader({ onCreate, onRefresh, loading }: { onCreate: () => void; onRefresh: () => void; loading: boolean }) {
  return <div className="page-header"><div><p className="eyebrow">Operação · Distribuição</p><h2>Filas de atendimento</h2></div><div className="queue-header-actions"><button className="secondary-button" onClick={onRefresh} disabled={loading}><RefreshCw size={14} />Atualizar</button><button className="primary-button" onClick={onCreate}><Plus size={15} />Nova fila</button></div></div>
}

export default function DistributionQueues() {
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [organizationId, setOrganizationId] = useState('')
  const [currentUserId, setCurrentUserId] = useState('')
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [teams, setTeams] = useState<Team[]>([])
  const [queues, setQueues] = useState<Queue[]>([])
  const [members, setMembers] = useState<Member[]>([])
  const [queueTeams, setQueueTeams] = useState<{ queue_id: string; team_id: string }[]>([])
  const [excludedProfiles, setExcludedProfiles] = useState<{ queue_id: string; profile_id: string }[]>([])
  const [presence, setPresence] = useState<Presence[]>([])
  const [leads, setLeads] = useState<Lead[]>([])
  const [assignments, setAssignments] = useState<Assignment[]>([])
  const [health, setHealth] = useState<QueueHealth>({ pending: 0, available: 0, absent: 0, accepted_7d: 0, queues: [] })
  const [selectedQueue, setSelectedQueue] = useState<string | null>(null)
  const [leadQueueChoices, setLeadQueueChoices] = useState<Record<string, string>>({})
  const [leadAssigneeChoices, setLeadAssigneeChoices] = useState<Record<string, string>>({})
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<Partial<Queue>>(emptyDraft())
  const [selectedMembers, setSelectedMembers] = useState<MemberConfig[]>([])
  const [selectedTeams, setSelectedTeams] = useState<string[]>([])
  const [excludedUsers, setExcludedUsers] = useState<string[]>([])
  const [neighborhoodText, setNeighborhoodText] = useState('')

  const load = useCallback(async () => {
    const client = supabase
    if (!client) {
      setLoading(false)
      setError('Configure o Supabase e aplique a migração de distribuição para ativar filas persistentes.')
      return
    }
    setLoading(true)
    setError('')
    const { data: authData, error: authError } = await client.auth.getUser()
    if (authError || !authData.user) {
      setError(authError?.message || 'Sessão não encontrada.')
      setLoading(false)
      return
    }
    setCurrentUserId(authData.user.id)
    const { data: profile, error: profileError } = await client.from('profiles')
      .select('organization_id').eq('id', authData.user.id).single()
    if (profileError || !profile?.organization_id) {
      setError(profileError?.message || 'Usuário sem organização vinculada.')
      setLoading(false)
      return
    }
    setOrganizationId(profile.organization_id)

    const results = await Promise.all([
      client.from('profiles').select('id, full_name, email, role, team_id, active').eq('organization_id', profile.organization_id).order('full_name'),
      client.from('teams').select('id, name').eq('organization_id', profile.organization_id).order('name'),
      client.from('distribution_queues').select('*').eq('organization_id', profile.organization_id).order('priority', { ascending: false }),
      client.from('distribution_queue_members').select('queue_id, profile_id, weight, max_active, max_daily_leads').eq('organization_id', profile.organization_id),
      client.from('distribution_queue_teams').select('queue_id, team_id').eq('organization_id', profile.organization_id),
      client.from('distribution_queue_exclusions').select('queue_id, profile_id').eq('organization_id', profile.organization_id).not('profile_id', 'is', null),
      client.from('agent_presence').select('profile_id, status, checked_in_at, checked_out_at').eq('organization_id', profile.organization_id),
      client.from('clients').select('id, name, phone, origin, neighborhood, stage, distribution_status, distribution_queue_id, created_at').eq('organization_id', profile.organization_id).order('created_at', { ascending: false }).limit(500),
      client.from('lead_distribution_assignments').select('id, client_id, queue_id, assigned_to, status, attempt_number, offered_at, expires_at, responded_at, response_note').eq('organization_id', profile.organization_id).order('created_at', { ascending: false }).limit(1000),
      client.rpc('get_distribution_queue_health'),
    ])
    const failure = results.find((result) => result.error)
    if (failure?.error) {
      setError(failure.error.message)
      setLoading(false)
      return
    }
    setProfiles((results[0].data || []) as Profile[])
    setTeams((results[1].data || []) as Team[])
    setQueues((results[2].data || []) as Queue[])
    setMembers((results[3].data || []) as Member[])
    setQueueTeams((results[4].data || []) as { queue_id: string; team_id: string }[])
    setExcludedProfiles((results[5].data || []) as { queue_id: string; profile_id: string }[])
    setPresence((results[6].data || []) as Presence[])
    setLeads((results[7].data || []) as Lead[])
    setAssignments((results[8].data || []) as Assignment[])
    setHealth(results[9].data as QueueHealth)
    setLoading(false)
  }, [])

  useEffect(() => { void load() }, [load])

  const availableIds = useMemo(() => new Set(
    presence.filter((item) => item.status === 'available' && item.checked_in_at && !item.checked_out_at)
      .map((item) => item.profile_id),
  ), [presence])
  const activeProfiles = profiles.filter((profile) => profile.active)
  const openNew = () => {
    setDraft(emptyDraft())
    setSelectedMembers([])
    setSelectedTeams([])
    setExcludedUsers([])
    setNeighborhoodText('')
    setEditing(true)
  }

  const openEdit = (queue: Queue) => {
    setDraft({ ...queue, criteria: queue.criteria || { neighborhoods: [], origins: [] }, settings: queue.settings || {} })
    setSelectedMembers(members.filter((member) => member.queue_id === queue.id).map(({ profile_id, weight, max_active, max_daily_leads }) => ({ profile_id, weight, max_active, max_daily_leads })))
    setSelectedTeams(queueTeams.filter((item) => item.queue_id === queue.id).map((item) => item.team_id))
    setExcludedUsers(excludedProfiles.filter((item) => item.queue_id === queue.id).map((item) => item.profile_id))
    setNeighborhoodText((queue.criteria?.neighborhoods || []).join(', '))
    setEditing(true)
  }

  const saveQueue = async (event: FormEvent) => {
    event.preventDefault()
    if (!supabase || !organizationId) return
    setSaving(true)
    setError('')
    const queueData = {
      ...draft,
      source_channels: draft.trigger_mode === 'channel' ? draft.source_channels || [] : [],
      criteria: {
        neighborhoods: neighborhoodText.split(',').map((item) => item.trim()).filter(Boolean),
        origins: [],
      },
      settings: { ...draft.settings, require_check_in: true },
      members: selectedMembers,
      team_ids: selectedTeams,
      excluded_profile_ids: excludedUsers,
    }
    const { error: saveError } = await supabase.rpc('save_distribution_queue', { queue_data: queueData })
    if (saveError) {
      setError(saveError.message)
      setSaving(false)
      return
    }
    setEditing(false)
    setSaving(false)
    setNotice('Fila salva. As regras serão utilizadas nas próximas distribuições.')
    await load()
  }

  const distribute = async (lead: Lead, queueId: string, assigneeId?: string) => {
    if (!supabase) return
    setError('')
    setNotice('')
    const { data, error: distributionError } = await supabase.rpc('distribute_client_lead', {
      target_client: lead.id, target_queue: queueId, manual_assignee: assigneeId || null,
    })
    if (distributionError) { setError(distributionError.message); return }
    setNotice(data?.status === 'unassigned'
      ? `Não foi possível atribuir ${lead.name}: ${data.reason || 'nenhum membro elegível.'}`
      : `Lead ${lead.name} ${data?.status === 'offered' ? 'oferecido para aceite' : 'atribuído'} com sucesso.`)
    await load()
  }

  const updatePresence = async () => {
    if (!supabase) return
    const isAvailable = availableIds.has(currentUserId)
    const { error: presenceError } = await supabase.rpc('update_agent_presence', {
      next_status: isAvailable ? 'offline' : 'available',
    })
    if (presenceError) { setError(presenceError.message); return }
    setNotice(isAvailable ? 'Check-out registrado.' : 'Check-in registrado. Você está disponível para distribuição.')
    await load()
  }

  const accept = async (assignmentId: string) => {
    if (!supabase) return
    const { data, error: acceptError } = await supabase.rpc('accept_lead_distribution', { target_assignment: assignmentId })
    if (acceptError) setError(acceptError.message)
    else setNotice(data === 'expired' ? 'A oferta já expirou. Um administrador poderá processar a redistribuição.' : 'Oferta aceita.')
    await load()
  }

  const decline = async (assignmentId: string) => {
    if (!supabase) return
    const reason = window.prompt('Informe o motivo da recusa:')
    if (!reason?.trim()) return
    const { data, error: declineError } = await supabase.rpc('decline_lead_distribution', {
      target_assignment: assignmentId, reason: reason.trim(),
    })
    if (declineError) setError(declineError.message)
    else setNotice(data?.status === 'offered' || data?.status === 'accepted'
      ? 'Oferta recusada e lead encaminhado ao próximo membro disponível.'
      : 'Oferta recusada. Não havia outro membro elegível.')
    await load()
  }

  const processExpired = async () => {
    if (!supabase) return
    const { data, error: expiryError } = await supabase.rpc('process_expired_lead_distributions')
    if (expiryError) { setError(expiryError.message); return }
    setNotice(`${data || 0} oferta(s) expirada(s) processada(s).`)
    await load()
  }

  const selectedAssignments = assignments.filter((item) => !selectedQueue || item.queue_id === selectedQueue)
  const unassignedLeads = leads.filter((lead) => lead.distribution_status === 'unassigned' || lead.distribution_status === 'expired' || lead.distribution_status === 'declined')
  const pendingForMe = assignments.filter((item) => item.assigned_to === currentUserId && item.status === 'pending')

  return <>
    <PageHeader onCreate={openNew} onRefresh={() => void load()} loading={loading} />
    {error && <div className="settings-error" role="alert">{error}</div>}
    {notice && <div className="queue-notice" role="status">{notice}<button onClick={() => setNotice('')} aria-label="Fechar"><X size={14} /></button></div>}
    <div className="queue-presence panel">
      <div><p className="panel-label">Sua disponibilidade</p><strong>{availableIds.has(currentUserId) ? 'Disponível · check-in ativo' : 'Fora da distribuição'}</strong></div>
      <button className={availableIds.has(currentUserId) ? 'secondary-button' : 'primary-button'} onClick={() => void updatePresence()}>{availableIds.has(currentUserId) ? 'Fazer check-out' : 'Fazer check-in'}</button>
    </div>
    <section className="queue-stats">
      <article className="stat-card"><span className="stat-icon"><AlertTriangle size={17} /></span><p className="stat-label">Pendências</p><strong className="stat-value">{health.pending}</strong><p className="stat-hint">Leads sem atribuição ou ofertas abertas</p></article>
      <article className="stat-card"><span className="stat-icon"><UserCheck size={17} /></span><p className="stat-label">Disponível agora</p><strong className="stat-value">{health.available}</strong><p className="stat-hint">Check-in ativo e status disponível</p></article>
      <article className="stat-card"><span className="stat-icon"><UserX size={17} /></span><p className="stat-label">Ausentes</p><strong className="stat-value">{health.absent}</strong><p className="stat-hint">Usuários ativos sem disponibilidade</p></article>
      <article className="stat-card"><span className="stat-icon"><Check size={17} /></span><p className="stat-label">Leads aceitos · 7 dias</p><strong className="stat-value">{health.accepted_7d}</strong><p className="stat-hint">Aceites registrados no período</p></article>
    </section>

    {pendingForMe.length > 0 && <section className="panel queue-section">
      <div className="panel-header"><div><p className="panel-label">Ação necessária</p><p className="panel-subtitle">Ofertas aguardando seu aceite</p></div></div>
      {pendingForMe.map((assignment) => {
        const lead = leads.find((item) => item.id === assignment.client_id)
        const seconds = assignment.expires_at ? Math.max(0, Math.ceil((new Date(assignment.expires_at).getTime() - Date.now()) / 1000)) : null
        return <article className="queue-assignment" key={assignment.id}>
          <div><strong>{lead?.name || 'Lead'}</strong><span>{lead?.phone || 'Sem telefone'} · {lead?.origin || 'Origem não informada'}</span></div>
          <small>{seconds === null ? 'Prazo não definido' : seconds > 0 ? `Expira em ${seconds}s` : 'Prazo expirado'}</small>
          <div className="queue-row-actions"><button className="primary-button" onClick={() => void accept(assignment.id)}>Aceitar</button><button className="secondary-button" onClick={() => void decline(assignment.id)}>Recusar</button></div>
        </article>
      })}
    </section>}

    <section className="panel queue-section">
      <div className="panel-header"><div><p className="panel-label">Atividade por fila</p><p className="panel-subtitle">Dados persistidos, ordenados por prioridade.</p></div>
        <button className="secondary-button" onClick={() => void processExpired()}><Clock3 size={14} />Processar expiradas</button>
      </div>
      {queues.length === 0 && !loading && <div className="queue-empty"><Users size={20} /><p>Nenhuma fila configurada.</p><span>Crie uma fila, selecione membros e configure suas regras para começar.</span></div>}
      <div className="queue-list">
        {queues.map((queue) => {
          const directIds = members.filter((member) => member.queue_id === queue.id).map((member) => member.profile_id)
          const teamIds = queueTeams.filter((item) => item.queue_id === queue.id).map((item) => item.team_id)
          const queueMemberProfiles = activeProfiles.filter((profile) => directIds.includes(profile.id) || teamIds.includes(profile.team_id || ''))
          const availableInQueue = queueMemberProfiles.filter((profile) => availableIds.has(profile.id)).length
          const stats = health.queues.find((item) => item.id === queue.id)
          const accepted = stats?.accepted_count || 0
          const rate = stats?.acceptance_rate || 0
          const last = stats?.last_activity
          return <article className={`queue-row ${selectedQueue === queue.id ? 'selected' : ''}`} key={queue.id}>
            <button className="queue-row-main" onClick={() => setSelectedQueue(selectedQueue === queue.id ? null : queue.id)}>
              <span className={`queue-status ${queue.status}`}>{queue.status === 'active' ? 'Ativa' : queue.status === 'paused' ? 'Pausada' : 'Desativada'}</span>
              <strong>{queue.name}</strong><small>{queue.strategy === 'round_robin' ? 'Rodízio' : queue.strategy === 'weighted' ? 'Rodízio com peso' : queue.strategy === 'least_load' ? 'Menor carga' : 'Manual'} · prioridade {queue.priority}</small>
            </button>
            <div className="queue-row-metric"><span>Membros disponíveis</span><strong>{stats?.available_count ?? availableInQueue}/{stats?.member_count ?? queueMemberProfiles.length}</strong></div>
            <div className="queue-row-metric"><span>Pendentes / aceites</span><strong>{stats?.pending_count ?? 0} / {accepted}</strong></div>
            <div className="queue-row-metric"><span>Aceitação</span><strong>{rate}%</strong></div>
            <div className="queue-row-metric"><span>Última atividade</span><strong>{last ? new Date(last).toLocaleString('pt-BR') : '—'}</strong></div>
            <div className="queue-row-actions"><button className="secondary-button" onClick={() => openEdit(queue)}>Configurar</button></div>
          </article>
        })}
      </div>
    </section>

    <section className="queue-two-column">
      <div className="panel queue-section">
        <div className="panel-header"><div><p className="panel-label">Leads pendentes</p><p className="panel-subtitle">Distribuição manual respeitando as regras de elegibilidade.</p></div></div>
        {unassignedLeads.length === 0 && <p className="queue-muted">Nenhum lead pendente no momento.</p>}
        {unassignedLeads.slice(0, 12).map((lead) => {
          const chosenQueue = queues.find((queue) => queue.id === leadQueueChoices[lead.id])
          const directIds = members.filter((member) => member.queue_id === chosenQueue?.id).map((member) => member.profile_id)
          const teamIds = queueTeams.filter((item) => item.queue_id === chosenQueue?.id).map((item) => item.team_id)
          const queueProfiles = activeProfiles.filter((profile) => directIds.includes(profile.id) || teamIds.includes(profile.team_id || ''))
          return <article className="queue-lead" key={lead.id}>
          <div><strong>{lead.name}</strong><span>{lead.origin || 'Sem origem'}{lead.neighborhood ? ` · ${lead.neighborhood}` : ''}</span></div>
          <div className="queue-lead-selectors">
            <select aria-label={`Selecionar fila para ${lead.name}`} value={leadQueueChoices[lead.id] || ''} onChange={(event) => {
              setLeadQueueChoices((choices) => ({ ...choices, [lead.id]: event.target.value }))
              setLeadAssigneeChoices((choices) => ({ ...choices, [lead.id]: '' }))
            }}>
              <option value="" disabled>Fila...</option>{queues.filter((queue) => queue.status === 'active' && queue.scope === 'negotiation').map((queue) => <option key={queue.id} value={queue.id}>{queue.name}</option>)}
            </select>
            {chosenQueue?.strategy === 'manual' && <select aria-label={`Selecionar corretor para ${lead.name}`} value={leadAssigneeChoices[lead.id] || ''} onChange={(event) => setLeadAssigneeChoices((choices) => ({ ...choices, [lead.id]: event.target.value }))}>
              <option value="" disabled>Corretor...</option>{queueProfiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.full_name}</option>)}
            </select>}
          </div>
          <button className="secondary-button" onClick={() => {
            const queueId = leadQueueChoices[lead.id]
            const assigneeId = leadAssigneeChoices[lead.id]
            if (!queueId) setError('Selecione uma fila ativa para distribuir este lead.')
            else if (chosenQueue?.strategy === 'manual' && !assigneeId) setError('Selecione um corretor elegível para a distribuição manual.')
            else void distribute(lead, queueId, assigneeId)
          }}>Distribuir</button>
        </article>
        })}
      </div>
      <div className="panel queue-section">
        <div className="panel-header"><div><p className="panel-label">{selectedQueue ? 'Histórico da fila' : 'Histórico recente'}</p><p className="panel-subtitle">Tentativas e resultados reais de distribuição.</p></div></div>
        {selectedAssignments.length === 0 && <p className="queue-muted">Ainda não há movimentações registradas.</p>}
        {selectedAssignments.slice(0, 15).map((assignment) => {
          const lead = leads.find((item) => item.id === assignment.client_id)
          const queue = queues.find((item) => item.id === assignment.queue_id)
          const member = profiles.find((item) => item.id === assignment.assigned_to)
          return <article className="queue-history-row" key={assignment.id}>
            <span className={`queue-status ${assignment.status}`}>{assignment.status}</span>
            <div><strong>{lead?.name || 'Lead removido'}</strong><small>{queue?.name || 'Fila removida'} · {member?.full_name || 'Sem membro'} · tentativa {assignment.attempt_number}</small></div>
            <time>{new Date(assignment.offered_at).toLocaleString('pt-BR')}</time>
          </article>
        })}
      </div>
    </section>

    {editing && <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && setEditing(false)}>
      <form className="detail-modal form-modal queue-editor" onSubmit={(event) => void saveQueue(event)}>
        <div className="modal-header"><div><p className="eyebrow">Configuração persistente</p><h2>{draft.id ? 'Editar fila' : 'Nova fila'}</h2></div><button type="button" onClick={() => setEditing(false)} aria-label="Fechar"><X size={18} /></button></div>
        <section className="queue-editor-section"><h3>Escopo e gatilho</h3><div className="form-grid">
          <label>Nome da fila<input required maxLength={100} value={draft.name || ''} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></label>
          <label>Escopo<select value={draft.scope || 'negotiation'} onChange={(event) => setDraft({ ...draft, scope: event.target.value as Queue['scope'] })}><option value="negotiation">Negociações e leads (ativo)</option><option value="property" disabled>Imóveis (motor em etapa posterior)</option><option value="messages" disabled>Mensagens (motor em etapa posterior)</option></select></label>
          <label>Status<select value={draft.status || 'active'} onChange={(event) => setDraft({ ...draft, status: event.target.value as Queue['status'] })}><option value="active">Ativa</option><option value="paused">Pausada</option><option value="disabled">Desativada</option></select></label>
          <label>Gatilho<select value={draft.trigger_mode || 'channel'} onChange={(event) => setDraft({ ...draft, trigger_mode: event.target.value as Queue['trigger_mode'] })}><option value="channel">Origem/canal do lead</option><option value="manual">Acionamento manual</option></select></label>
          <label>Prioridade<input type="number" min="0" max="10000" value={draft.priority ?? 100} onChange={(event) => setDraft({ ...draft, priority: Number(event.target.value) })} /></label>
          <label className="full-field">Descrição<textarea value={draft.description || ''} onChange={(event) => setDraft({ ...draft, description: event.target.value })} /></label>
        </div>
        {draft.trigger_mode === 'channel' && <div className="queue-option-grid"><strong>Canais/origens aceitos</strong>{channels.map((channel) => <label key={channel}><input type="checkbox" checked={(draft.source_channels || []).includes(channel)} onChange={(event) => setDraft({ ...draft, source_channels: event.target.checked ? [...(draft.source_channels || []), channel] : (draft.source_channels || []).filter((item) => item !== channel) })} />{channel}</label>)}<p>O valor precisa corresponder exatamente à origem registrada no lead.</p></div>}
      </section>
      <section className="queue-editor-section"><h3>Critérios e processamento</h3><div className="form-grid">
        <label>Estratégia<select value={draft.strategy || 'round_robin'} onChange={(event) => setDraft({ ...draft, strategy: event.target.value as Queue['strategy'] })}><option value="round_robin">Rodízio simples</option><option value="weighted">Rodízio com peso</option><option value="least_load">Menor carga ativa</option><option value="manual">Somente seleção manual</option></select></label>
        <label>Aceitação<select value={draft.acceptance_mode || 'automatic'} onChange={(event) => setDraft({ ...draft, acceptance_mode: event.target.value as Queue['acceptance_mode'] })}><option value="automatic">Atribuição automática</option><option value="timed">Aceitar dentro do prazo</option></select></label>
        {draft.acceptance_mode === 'timed' && <label>Prazo de aceite (segundos)<input type="number" min="10" max="86400" value={draft.acceptance_seconds || 300} onChange={(event) => setDraft({ ...draft, acceptance_seconds: Number(event.target.value) })} /></label>}
        <label>Tentativas máximas<input type="number" min="1" max="20" value={draft.maximum_attempts || 3} onChange={(event) => setDraft({ ...draft, maximum_attempts: Number(event.target.value) })} /></label>
        <label>Fila de contingência<select value={draft.fallback_queue_id || ''} onChange={(event) => setDraft({ ...draft, fallback_queue_id: event.target.value || null })}><option value="">Sem contingência</option>{queues.filter((queue) => queue.id !== draft.id && queue.scope === 'negotiation').map((queue) => <option key={queue.id} value={queue.id}>{queue.name}</option>)}</select></label>
        <label className="full-field">Bairros atendidos<input value={neighborhoodText} onChange={(event) => setNeighborhoodText(event.target.value)} placeholder="Copacabana, Ipanema, Leblon" /><small>Separe os bairros por vírgula; deixe vazio para não filtrar por bairro.</small></label>
      </div>
      <label className="queue-check"><input type="checkbox" checked={Boolean(draft.settings?.exclude_manual)} onChange={(event) => setDraft({ ...draft, settings: { ...draft.settings, exclude_manual: event.target.checked } })} /><span>Não distribuir leads cadastrados manualmente por este gatilho automático</span></label>
      </section>
      <section className="queue-editor-section"><h3>Membros, equipes e exclusões</h3>
        <p className="queue-editor-hint">Somente usuários ativos, com check-in disponível e dentro dos limites configurados podem receber leads.</p>
        <div className="queue-select-grid">{profiles.filter((profile) => profile.active).map((profile) => {
          const member = selectedMembers.find((item) => item.profile_id === profile.id)
          return <label className="queue-user-choice" key={profile.id}>
            <input type="checkbox" checked={Boolean(member)} onChange={(event) => setSelectedMembers((items) => event.target.checked
              ? [...items, { profile_id: profile.id, weight: 1, max_active: null, max_daily_leads: null }]
              : items.filter((item) => item.profile_id !== profile.id))} />
            <span><strong>{profile.full_name}</strong><small>{roles.find((role) => role.value === profile.role)?.label || profile.role} · {teams.find((team) => team.id === profile.team_id)?.name || 'Sem equipe'} · {availableIds.has(profile.id) ? 'Disponível' : 'Fora'}</small></span>
            {member && <span className="queue-member-limits">
              <small>Peso</small><input type="number" min="1" max="100" aria-label={`Peso ${profile.full_name}`} value={member.weight} onChange={(event) => setSelectedMembers((items) => items.map((item) => item.profile_id === profile.id ? { ...item, weight: Number(event.target.value) } : item))} />
              <small>Limite ativo</small><input type="number" min="0" aria-label={`Limite ativo ${profile.full_name}`} placeholder="∞" value={member.max_active ?? ''} onChange={(event) => setSelectedMembers((items) => items.map((item) => item.profile_id === profile.id ? { ...item, max_active: event.target.value === '' ? null : Number(event.target.value) } : item))} />
              <small>Limite/dia</small><input type="number" min="0" aria-label={`Limite diário ${profile.full_name}`} placeholder="∞" value={member.max_daily_leads ?? ''} onChange={(event) => setSelectedMembers((items) => items.map((item) => item.profile_id === profile.id ? { ...item, max_daily_leads: event.target.value === '' ? null : Number(event.target.value) } : item))} />
            </span>}
          </label>
        })}</div>
        {teams.length > 0 && <div className="queue-option-grid"><strong>Incluir equipes</strong>{teams.map((team) => <label key={team.id}><input type="checkbox" checked={selectedTeams.includes(team.id)} onChange={(event) => setSelectedTeams((items) => event.target.checked ? [...items, team.id] : items.filter((item) => item !== team.id))} />{team.name}</label>)}</div>}
        <div className="queue-option-grid"><strong>Excluir cargos da distribuição</strong>{roles.map((role) => <label key={role.value}><input type="checkbox" checked={(draft.excluded_roles || []).includes(role.value)} onChange={(event) => setDraft({ ...draft, excluded_roles: event.target.checked ? [...(draft.excluded_roles || []), role.value] : (draft.excluded_roles || []).filter((item) => item !== role.value) })} />{role.label}</label>)}</div>
        {profiles.filter((profile) => profile.active).length > 0 && <label className="queue-exclusion-select">Excluir usuários específicos<select multiple value={excludedUsers} onChange={(event) => setExcludedUsers(Array.from(event.target.selectedOptions, (option) => option.value))}>{profiles.filter((profile) => profile.active).map((profile) => <option key={profile.id} value={profile.id}>{profile.full_name}</option>)}</select></label>}
      </section>
      <section className="queue-editor-section"><h3>Horário de funcionamento</h3>
        <label className="queue-check"><input type="checkbox" checked={Boolean(draft.always_open)} onChange={(event) => setDraft({ ...draft, always_open: event.target.checked })} /><span>Funcionamento 24 horas</span></label>
        {!draft.always_open && <div className="form-grid queue-hours">
          <label>Dias de funcionamento<div className="queue-weekdays">{weekdays.map((day) => <label key={day.value}><input type="checkbox" checked={(draft.open_days || []).includes(day.value)} onChange={(event) => setDraft({ ...draft, open_days: event.target.checked ? [...(draft.open_days || []), day.value].sort() : (draft.open_days || []).filter((item) => item !== day.value) })} />{day.label}</label>)}</div></label>
          <label>Início<input type="time" value={draft.opens_at || '09:00'} onChange={(event) => setDraft({ ...draft, opens_at: event.target.value })} /></label>
          <label>Encerramento<input type="time" value={draft.closes_at || '18:00'} onChange={(event) => setDraft({ ...draft, closes_at: event.target.value })} /></label>
          <label>Fuso horário<input required value={draft.timezone || 'America/Sao_Paulo'} onChange={(event) => setDraft({ ...draft, timezone: event.target.value })} /></label>
        </div>}
      </section>
      <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setEditing(false)}>Cancelar</button><button type="submit" className="primary-button" disabled={saving}>{saving ? 'Salvando...' : 'Salvar fila'}</button></div>
    </form></div>}
  </>
}
