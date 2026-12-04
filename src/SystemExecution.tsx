import { useCallback, useEffect, useMemo, useState } from 'react'
import { Activity, AlertTriangle, Mail, RefreshCw, ShieldCheck } from 'lucide-react'
import { supabase } from './lib/supabase'

type ExecutionEvent = {
  id: number
  actor_name: string
  actor_email: string
  category: string
  action: string
  resource_type: string
  resource_id: string | null
  metadata: Record<string, unknown>
  source: string
  result: string
  created_at: string
}

type Health = {
  authorized: boolean
  total?: number
  today?: number
  pending_emails?: number
  failed_emails?: number
}

const categories: Array<{ value: string | null; label: string }> = [
  { value: null, label: 'Todas as ações' },
  { value: 'operation', label: 'Operação' },
  { value: 'negotiation', label: 'Negociações e propostas' },
  { value: 'visit', label: 'Visitas' },
  { value: 'people_access', label: 'Usuários e acessos' },
  { value: 'important', label: 'Financeiro e marketing' },
]

export default function SystemExecution() {
  const [events, setEvents] = useState<ExecutionEvent[]>([])
  const [health, setHealth] = useState<Health>({ authorized: false })
  const [category, setCategory] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    if (!supabase) {
      setError('Conecte o Supabase para consultar a execução do sistema.')
      setLoading(false)
      return
    }
    setLoading(true)
    setError('')
    const [healthResult, eventResult] = await Promise.all([
      supabase.rpc('get_system_execution_health'),
      supabase.rpc('list_system_execution_events', { limit_value: 500, category_value: category }),
    ])
    if (healthResult.error) setError(healthResult.error.message)
    else setHealth((healthResult.data || { authorized: false }) as Health)
    if (eventResult.error) setError(eventResult.error.message)
    else setEvents((eventResult.data || []) as ExecutionEvent[])
    setLoading(false)
  }, [category])

  useEffect(() => { void load() }, [load])

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase()
    if (!term) return events
    return events.filter((event) =>
      [event.actor_name, event.actor_email, event.action, event.resource_type, event.resource_id, event.category, event.source]
        .some((value) => String(value || '').toLowerCase().includes(term)))
  }, [events, search])

  if (health.authorized === false && !loading) {
    return <section className="panel module-status"><ShieldCheck size={22} /><h3>Acesso restrito</h3><p>Esta execução do sistema só pode ser visualizada pelo usuário executivo autorizado Bruno Elias Martins Ribeiro.</p></section>
  }

  return <div className="execution-page">
    <div className="execution-heading">
      <div><p className="eyebrow">Sistema · auditoria integral</p><h2>Execução do sistema</h2><p>Registro server-side de ações, alterações e eventos operacionais.</p></div>
      <button className="secondary-button execution-refresh" onClick={() => void load()} disabled={loading}><RefreshCw size={14} />Atualizar</button>
    </div>
    {error && <div className="settings-error" role="alert">{error}</div>}
    <section className="execution-summary">
      <article className="panel"><Activity size={16} /><span>Eventos totais</span><strong>{health.total ?? 0}</strong></article>
      <article className="panel"><Activity size={16} /><span>Eventos hoje</span><strong>{health.today ?? 0}</strong></article>
      <article className="panel"><Mail size={16} /><span>E-mails pendentes</span><strong>{health.pending_emails ?? 0}</strong></article>
      <article className="panel"><AlertTriangle size={16} /><span>Notificações com falha</span><strong>{health.failed_emails ?? 0}</strong></article>
    </section>
    <section className="execution-toolbar">
      <label><span>Categoria</span><select value={category || ''} onChange={(event) => setCategory(event.target.value || null)}>{categories.map((item) => <option key={item.label} value={item.value || ''}>{item.label}</option>)}</select></label>
      <label className="search-box"><span>Buscar</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Usuário, ação ou recurso" /></label>
    </section>
    <section className="panel execution-table">
      {loading ? <p className="queue-muted">Carregando execução do sistema…</p> : <>
        {visible.length === 0 && <p className="queue-muted">Nenhuma ação registrada para este filtro.</p>}
        {visible.length > 0 && <div className="table-panel"><table><thead><tr><th>Data e hora</th><th>Usuário</th><th>Categoria</th><th>Ação</th><th>Recurso</th><th>Origem</th><th>Resultado</th></tr></thead><tbody>
          {visible.map((event) => <tr key={event.id}>
            <td>{new Date(event.created_at).toLocaleString('pt-BR')}</td>
            <td><strong>{event.actor_name || 'Sistema'}</strong><small className="execution-email">{event.actor_email || '—'}</small></td>
            <td><span className="status">{event.category}</span></td>
            <td>{event.action}</td>
            <td><strong>{event.resource_type}</strong>{event.resource_id && <small className="execution-email">#{event.resource_id}</small>}</td>
            <td>{event.source}</td>
            <td><span className={`status-badge ${event.result === 'success' ? 'active' : 'inactive'}`}>{event.result}</span></td>
          </tr>)}
        </tbody></table></div>}
      </>}
    </section>
  </div>
}
