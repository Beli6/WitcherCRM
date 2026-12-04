import { useEffect, useState } from 'react'
import { Check, Play, Sparkles } from 'lucide-react'
import { isSupabaseConfigured, supabase } from './lib/supabase'

const automationSuggestions = [
  {
    key: 'visit_task_advances_deal',
    title: 'Avançar negociação após agendar visita',
    trigger: 'Uma tarefa “Agendar visita” é adicionada a uma negociação em Qualificação.',
    action: 'Muda a etapa da negociação para Visita e registra o evento no histórico.',
    category: 'Negociações',
  },
  {
    key: 'proposal_task_advances_deal',
    title: 'Avançar negociação após criar proposta',
    trigger: 'Uma tarefa do tipo Proposta é adicionada em Qualificação ou Visita.',
    action: 'Muda a etapa para Proposta sem regredir negociações mais avançadas.',
    category: 'Negociações',
  },
  {
    key: 'new_lead_first_contact_task',
    title: 'Criar tarefa para novo lead',
    trigger: 'Um novo cliente ou lead é cadastrado na etapa Novo Lead.',
    action: 'Adiciona “Fazer primeiro contato” à lista de tarefas.',
    category: 'Clientes',
  },
  {
    key: 'qualified_client_next_step_task',
    title: 'Preparar próximo passo do cliente qualificado',
    trigger: 'A etapa de um cliente muda para Qualificado.',
    action: 'Adiciona “Agendar apresentação de imóveis” à lista de tarefas.',
    category: 'Clientes',
  },
] as const

type AutomationKey = (typeof automationSuggestions)[number]['key']
type RuleState = Partial<Record<AutomationKey, boolean>>

export default function AutomationManager() {
  const [organizationId, setOrganizationId] = useState('')
  const [ruleState, setRuleState] = useState<RuleState>({})
  const [canManage, setCanManage] = useState(false)
  const [loading, setLoading] = useState(Boolean(supabase))
  const [savingKey, setSavingKey] = useState<AutomationKey | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    const load = async () => {
      if (!supabase) {
        try {
          const savedRules = localStorage.getItem('witcher-automation-rules')
          if (active && savedRules) setRuleState(JSON.parse(savedRules) as RuleState)
        } catch (caught) {
          if (active) setError(caught instanceof Error ? caught.message : 'Não foi possível carregar as automações locais.')
        } finally {
          if (active) setLoading(false)
        }
        return
      }

      const { data: userData, error: userError } = await supabase.auth.getUser()
      if (userError || !userData.user) {
        if (active) {
          setError(userError?.message || 'Sessão não encontrada.')
          setLoading(false)
        }
        return
      }
      const { data: profile, error: profileError } = await supabase.from('profiles')
        .select('organization_id, role')
        .eq('id', userData.user.id)
        .single()
      if (profileError || !profile?.organization_id) {
        if (active) {
          setError(profileError?.message || 'Organização do usuário não encontrada.')
          setLoading(false)
        }
        return
      }
      const { data, error: queryError } = await supabase.from('crm_automations')
        .select('automation_key, enabled')
        .eq('organization_id', profile.organization_id)
      if (!active) return
      if (queryError) setError(queryError.message)
      else {
        setOrganizationId(profile.organization_id)
        setCanManage(profile.role === 'ceo' || profile.role === 'admin')
        setRuleState(Object.fromEntries((data || []).map((rule) => [rule.automation_key, rule.enabled])) as RuleState)
      }
      setLoading(false)
    }
    void load()
    return () => { active = false }
  }, [])

  const toggleRule = async (key: AutomationKey) => {
    setError('')
    const enabled = !ruleState[key]
    setSavingKey(key)
    if (!supabase) {
      try {
        const nextState = { ...ruleState, [key]: enabled }
        localStorage.setItem('witcher-automation-rules', JSON.stringify(nextState))
        setRuleState(nextState)
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : 'Não foi possível salvar a automação localmente.')
      } finally {
        setSavingKey(null)
      }
      return
    }
    if (!canManage || !organizationId) {
      setError('Somente administradores podem ativar ou desativar automações.')
      setSavingKey(null)
      return
    }
    const { data: userData, error: userError } = await supabase.auth.getUser()
    if (userError || !userData.user) {
      setError(userError?.message || 'Sessão não encontrada.')
      setSavingKey(null)
      return
    }
    const { error: saveError } = await supabase.from('crm_automations').upsert({
      organization_id: organizationId,
      automation_key: key,
      enabled,
      updated_by: userData.user.id,
    }, { onConflict: 'organization_id,automation_key' })
    if (saveError) setError(saveError.message)
    else setRuleState((current) => ({ ...current, [key]: enabled }))
    setSavingKey(null)
  }

  return <>
    <div className="page-header automation-page-header">
      <div><p className="eyebrow">Witcher CRM</p><h2>Automações</h2></div>
      <span className="automation-count">{automationSuggestions.filter((rule) => ruleState[rule.key]).length} ativas</span>
    </div>
    <p className="automation-intro">Ative regras para automatizar tarefas e etapas de clientes e negociações. Cada regra pode ser ligada ou desligada individualmente.</p>
    {error && <div className="settings-error" role="alert">{error}</div>}
    {loading && <p className="settings-loading">Carregando automações…</p>}
    {!isSupabaseConfigured && <div className="quality-blocked"><Sparkles size={15} />Modo demonstração: as escolhas ficam salvas neste navegador; a execução automática exige Supabase configurado e a migração de automações aplicada.</div>}
    {isSupabaseConfigured && !canManage && !loading && <div className="quality-blocked">Você pode consultar as automações da imobiliária. Um administrador pode ativá-las ou desativá-las.</div>}
    <section className="automation-list" aria-label="Sugestões de automação">
      {automationSuggestions.map((rule) => {
        const enabled = Boolean(ruleState[rule.key])
        return <article className={`panel automation-card ${enabled ? 'enabled' : ''}`} key={rule.key}>
          <div className="automation-card-main">
            <div className="automation-card-title"><span className="automation-rule-icon">{enabled ? <Check size={16} /> : <Sparkles size={16} />}</span><div><span className="eyebrow">{rule.category}</span><h3>{rule.title}</h3></div></div>
            <dl className="automation-rule-details"><div><dt>Quando</dt><dd>{rule.trigger}</dd></div><div><dt>Então</dt><dd>{rule.action}</dd></div></dl>
          </div>
          <button type="button" className={enabled ? 'secondary-button' : 'primary-button'} onClick={() => void toggleRule(rule.key)} disabled={loading || savingKey !== null || (isSupabaseConfigured && !canManage)}>
            <Play size={14} />{savingKey === rule.key ? 'Salvando…' : enabled ? 'Desativar' : 'Ativar'}
          </button>
        </article>
      })}
    </section>
  </>
}
