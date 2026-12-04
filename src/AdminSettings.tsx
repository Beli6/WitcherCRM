import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  Bell, Building2, ChevronDown, ChevronRight, CircleDollarSign,
  Code2, FileCheck2, Image, KeyRound, Link2, LockKeyhole, Megaphone, Network,
  Palette, Plus, Plug, Radio, ReceiptText, Settings2, ShieldCheck, Users, X,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { supabase } from './lib/supabase'
import UserTabAccessSettings from './UserTabAccessSettings'
import SystemExecution from './SystemExecution'

type Field = {
  key: string
  label: string
  description?: string
  type: 'text' | 'email' | 'number' | 'textarea' | 'toggle' | 'select'
  options?: string[]
}

type SettingPage = {
  id: string
  label: string
  icon: LucideIcon
  description: string
  fields: Field[]
}

type SettingCategory = { label: string; icon: LucideIcon; pages: SettingPage[] }
type Values = Record<string, string | number | boolean>

const page = (id: string, label: string, icon: LucideIcon, description: string, fields: Field[]): SettingPage =>
  ({ id, label, icon, description, fields })
const text = (key: string, label: string, description?: string): Field => ({ key, label, description, type: 'text' })
const toggle = (key: string, label: string, description?: string): Field => ({ key, label, description, type: 'toggle' })
const select = (key: string, label: string, options: string[], description?: string): Field =>
  ({ key, label, options, description, type: 'select' })

const categories: SettingCategory[] = [
  { label: 'Preferências', icon: Palette, pages: [
    page('profile', 'Perfil', Users, 'Dados do perfil administrativo e preferências pessoais.', [text('displayName', 'Nome de exibição'), text('phone', 'Telefone'), text('language', 'Idioma', 'Idioma padrão da interface.'), select('theme', 'Tema', ['Escuro', 'Claro', 'Sistema'])]),
    page('security', 'Segurança', LockKeyhole, 'Políticas administrativas de acesso e proteção da conta.', [toggle('mfaRequired', 'Exigir autenticação em dois fatores'), text('sessionDuration', 'Duração da sessão'), toggle('notifyNewLogin', 'Notificar novos acessos')]),
    page('notifications', 'Notificações', Bell, 'Preferências persistentes para alertas operacionais.', [toggle('emailAlerts', 'Alertas por e-mail'), toggle('browserAlerts', 'Notificações no navegador'), toggle('slaAlerts', 'Alertas de SLA'), text('digestTime', 'Horário do resumo diário')]),
    page('referrals', 'Indicações', Megaphone, 'Regras e acompanhamento de indicações de clientes.', [toggle('enabled', 'Programa de indicações ativo'), text('reward', 'Benefício oferecido'), text('terms', 'Termos do programa')]),
  ]},
  { label: 'Conta', icon: Building2, pages: [
    page('company', 'Imobiliária', Building2, 'Identificação e contatos oficiais da imobiliária.', [text('legalName', 'Razão social'), text('tradeName', 'Nome comercial'), text('phone', 'Telefone'), { key: 'email', label: 'E-mail', type: 'email' }, text('address', 'Endereço'), text('website', 'Site')]),
    page('subscription', 'Assinatura', CircleDollarSign, 'Parâmetros do plano contratado e limites da conta.', [select('plan', 'Plano', ['Essencial', 'Profissional', 'Enterprise']), { key: 'seats', label: 'Usuários contratados', type: 'number' }, { key: 'properties', label: 'Limite de imóveis', type: 'number' }]),
    page('tax', 'Dados fiscais', ReceiptText, 'Dados fiscais usados em documentos e faturamento.', [text('cnpj', 'CNPJ'), text('municipalRegistration', 'Inscrição municipal'), text('billingEmail', 'E-mail de faturamento'), text('billingAddress', 'Endereço de cobrança')]),
  ]},
  { label: 'Acesso', icon: ShieldCheck, pages: [
    page('users', 'Usuários', Users, 'Gerencie convites, usuários e status de acesso.', [toggle('inviteRequiresApproval', 'Exigir aprovação antes de ativar convites'), text('defaultRole', 'Cargo padrão dos novos convites')]),
    page('payments', 'Pagamentos', CircleDollarSign, 'Contatos e preferências de cobrança da conta.', [text('billingContact', 'Responsável financeiro'), text('billingEmail', 'E-mail de cobrança'), select('invoiceDelivery', 'Envio da fatura', ['E-mail', 'Portal'])]),
    page('permissions', 'Permissões', ShieldCheck, 'Política de concessão de permissões e publicação.', [toggle('publicationApprovalRequired', 'Exigir aprovação para publicar imóveis'), toggle('restrictExports', 'Restringir exportações a administradores'), text('approverRoles', 'Cargos autorizados a aprovar')]),
    page('teams', 'Equipes', Users, 'Regras gerais para organização de equipes e responsáveis.', [toggle('requireTeamAssignment', 'Exigir equipe para corretores'), text('defaultTeam', 'Equipe padrão'), select('assignmentMode', 'Modo de alocação', ['Manual', 'Automático'])]),
  ]},
  { label: 'Operação', icon: Network, pages: [
    page('structure', 'Estrutura', Network, 'Parâmetros de organização dos funis e filas.', [text('pipelineStages', 'Etapas do funil', 'Informe as etapas separadas por vírgula.'), { key: 'slaHours', label: 'SLA padrão (horas)', type: 'number' }, toggle('enableQueues', 'Habilitar filas de distribuição')]),
    page('images', 'Imagens', Image, 'Políticas de mídia e requisitos obrigatórios para publicação.', [{ key: 'minimumPhotos', label: 'Mínimo de fotografias', description: 'Regra fixa do sistema: 15 fotos validadas.', type: 'number' }, { key: 'minimumVideos', label: 'Mínimo de vídeos', description: 'Regra fixa do sistema: 1 vídeo validado.', type: 'number' }, toggle('requireProcessedMedia', 'Exigir mídia validada antes da aprovação')]),
    page('quality', 'Qualidade e publicação', FileCheck2, 'Fila de aprovação, mídia e histórico de qualidade dos imóveis.', []),
    page('contracts', 'Contratos', FileCheck2, 'Parâmetros para documentos e fluxos contratuais.', [text('defaultTemplate', 'Modelo padrão'), toggle('requireSignature', 'Exigir assinatura eletrônica'), text('retentionYears', 'Prazo de retenção (anos)')]),
    page('partnerships', 'Parcerias', Link2, 'Gestão dos parâmetros de parceiros e indicações.', [toggle('enabled', 'Parcerias ativas'), text('commissionModel', 'Modelo de comissão'), text('partnerContact', 'Contato responsável')]),
  ]},
  { label: 'Canais', icon: Radio, pages: [
    page('communications', 'Comunicação', Radio, 'Canais, respostas e parâmetros de atendimento.', [toggle('whatsappEnabled', 'WhatsApp conectado'), toggle('emailEnabled', 'E-mail conectado'), { key: 'responseTargetMinutes', label: 'Meta de primeira resposta (minutos)', type: 'number' }, text('templatePrefix', 'Prefixo dos templates')]),
    page('websites', 'Sites', Building2, 'Configuração de sites e regras de exposição de imóveis.', [text('primaryDomain', 'Domínio principal'), toggle('showPrices', 'Exibir preços'), toggle('publishOnlyApproved', 'Exibir somente imóveis aprovados')]),
    page('integrations', 'Integrações', Plug, 'Conectores externos disponíveis para configuração.', [text('xmlEndpoint', 'Endpoint XML'), text('apiBaseUrl', 'URL base da API'), toggle('syncApprovedOnly', 'Sincronizar somente cadastros aprovados')]),
    page('sharing', 'Compartilhamentos', Link2, 'Políticas de compartilhamento de imóveis e leads.', [toggle('publicLinks', 'Permitir links públicos'), { key: 'linkExpirationDays', label: 'Validade do link (dias)', type: 'number' }]),
    page('investments', 'Investimentos', CircleDollarSign, 'Parâmetros de campanhas e orçamento por canal.', [{ key: 'monthlyBudget', label: 'Orçamento mensal', type: 'number' }, text('costCenter', 'Centro de custo'), text('campaignOwner', 'Responsável pelas campanhas')]),
  ]},
  { label: 'Sistema', icon: Code2, pages: [
    page('execution', 'Execução do sistema', Code2, 'Auditoria integral restrita ao executivo autorizado.', []),
    page('resources', 'Recursos', Settings2, 'Controle de recursos habilitados para a organização.', [toggle('anaEnabled', 'Assistente ANA habilitada'), toggle('automationEnabled', 'Automações habilitadas'), toggle('auditEnabled', 'Auditoria habilitada')]),
    page('credentials', 'Credenciais', KeyRound, 'Status de credenciais. Segredos devem ser armazenados no servidor.', [text('credentialOwner', 'Responsável técnico'), text('rotationPolicy', 'Política de rotação'), toggle('requireSecretRotation', 'Exigir rotação periódica')]),
    page('advanced', 'Parâmetros avançados', Code2, 'Parâmetros técnicos não secretos da organização.', [text('timezone', 'Fuso horário'), text('locale', 'Localidade'), { key: 'apiRateLimit', label: 'Limite de API por minuto', type: 'number' }, toggle('maintenanceMode', 'Modo de manutenção')]),
  ]},
]

const defaults: Record<string, Values> = {
  images: { minimumPhotos: 15, minimumVideos: 1, requireProcessedMedia: true },
}

type QualityProperty = {
  id: string
  title: string
  owner_name: string
  broker_id: string | null
  publication_status: string
  publication_version: number
  publication_approved_by: string | null
  publication_channels: string[]
  address: Record<string, string>
}
type Media = { id: string; property_id: string; storage_path: string; media_type: 'photo' | 'video'; valid: boolean; processed: boolean; validation_note: string }
type QualityUser = { id: string; full_name: string; team_id: string | null }
type QualityTeam = { id: string; name: string }
type Review = { id: string; property_id: string; property_version: number; decision: string; note: string; reviewer_id: string; reviewed_at: string }
type AccessTeam = { id: string | number; name: string }
type AccessRequest = {
  id: string | number
  name: string
  email: string
  phone: string
  provider: 'E-mail' | 'Google'
  role: 'Administrativo' | 'Gerente' | 'Corretor'
  teamId: string | number | null
  status: 'Pendente' | 'Aprovado' | 'Rejeitado'
  createdAt: string
}

function QualityDashboard() {
  const [properties, setProperties] = useState<QualityProperty[]>([])
  const [media, setMedia] = useState<Media[]>([])
  const [users, setUsers] = useState<QualityUser[]>([])
  const [teams, setTeams] = useState<QualityTeam[]>([])
  const [reviews, setReviews] = useState<Review[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [filterBroker, setFilterBroker] = useState('')
  const [filterTeam, setFilterTeam] = useState('')
  const [filterReviewer, setFilterReviewer] = useState('')
  const [filterStatus, setFilterStatus] = useState('all')
  const [uploadFiles, setUploadFiles] = useState<FileList | null>(null)
  const [approvalChannels, setApprovalChannels] = useState<string[]>(['website'])
  const [previewUrls, setPreviewUrls] = useState<Record<string, string>>({})
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const refresh = async () => {
    if (!supabase) return
    const [propertyResult, mediaResult, userResult, teamResult, reviewResult] = await Promise.all([
      supabase.from('properties').select('id, title, owner_name, broker_id, publication_status, publication_version, publication_approved_by, publication_channels, address').order('updated_at', { ascending: false }),
      supabase.from('property_media').select('id, property_id, storage_path, media_type, valid, processed, validation_note'),
      supabase.from('profiles').select('id, full_name, team_id').eq('active', true),
      supabase.from('teams').select('id, name').order('name'),
      supabase.from('property_publication_reviews').select('id, property_id, property_version, decision, note, reviewer_id, reviewed_at').order('reviewed_at', { ascending: false }),
    ])
    if (propertyResult.error || mediaResult.error || userResult.error || teamResult.error || reviewResult.error) {
      setError(propertyResult.error?.message || mediaResult.error?.message || userResult.error?.message || teamResult.error?.message || reviewResult.error?.message || 'Não foi possível carregar a fila de qualidade.')
      return
    }
    const nextProperties = (propertyResult.data || []) as QualityProperty[]
    const nextMedia = (mediaResult.data || []) as Media[]
    setProperties(nextProperties)
    setMedia(nextMedia)
    setUsers((userResult.data || []) as QualityUser[])
    setTeams((teamResult.data || []) as QualityTeam[])
    setReviews((reviewResult.data || []) as Review[])
    setSelectedId((current) => current && nextProperties.some((item) => item.id === current) ? current : nextProperties[0]?.id || '')
  }

  useEffect(() => {
    if (!supabase) return
    void refresh()
  }, [])

  const qualityByProperty = useMemo(() => properties.map((property) => {
    const items = media.filter((item) => item.property_id === property.id && item.valid && item.processed)
    const photos = items.filter((item) => item.media_type === 'photo').length
    const videos = items.filter((item) => item.media_type === 'video').length
    const missing: string[] = []
    if (photos < 15) missing.push(`Faltam ${15 - photos} ${15 - photos === 1 ? 'fotografia' : 'fotografias'}`)
    if (videos < 1) missing.push('Falta 1 vídeo')
    return { ...property, photos, videos, missing }
  }), [properties, media])
  const visible = qualityByProperty.filter((item) =>
    (!filterBroker || item.broker_id === filterBroker)
    && (!filterTeam || users.some((user) => user.id === item.broker_id && user.team_id === filterTeam))
    && (!filterReviewer || item.publication_approved_by === filterReviewer)
    && (filterStatus === 'all' || item.publication_status === filterStatus))
  const selected = qualityByProperty.find((item) => item.id === selectedId)
  const selectedMedia = media.filter((item) => item.property_id === selectedId)
  const summary = ['pending_approval', 'approved', 'rejected', 'incomplete', 'published', 'suspended']
  const labels: Record<string, string> = {
    pending_approval: 'Aguardando aprovação', approved: 'Aprovados', rejected: 'Reprovados',
    incomplete: 'Pendentes de complementação', published: 'Publicados', suspended: 'Suspensos',
  }
  const countStatus = (status: string) => properties.filter((item) => item.publication_status === status).length

  const upload = async (event: FormEvent) => {
    event.preventDefault()
    const client = supabase
    if (!client || !selected || !uploadFiles?.length) return
    setBusy(true); setError(''); setMessage('')
    try {
      for (const file of Array.from(uploadFiles)) {
        const type = file.type.startsWith('video/') ? 'video' : file.type.startsWith('image/') ? 'photo' : null
        if (!type) throw new Error(`${file.name}: formato não reconhecido como imagem ou vídeo.`)
        const objectPath = `${selected.id}/${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`
        const { error: storageError } = await client.storage.from('property-media').upload(objectPath, file, { contentType: file.type, upsert: false })
        if (storageError) throw storageError
        const { data: userData, error: userError } = await client.auth.getUser()
        if (userError || !userData.user) throw new Error(userError?.message || 'Sessão não encontrada.')
        const { data: profile, error: profileError } = await client.from('profiles').select('organization_id').eq('id', userData.user.id).single()
        if (profileError || !profile?.organization_id) throw new Error(profileError?.message || 'Organização do usuário não encontrada.')
        const { error: rowError } = await client.from('property_media').insert({
          organization_id: profile.organization_id,
          property_id: selected.id,
          storage_path: objectPath,
          media_type: type,
          content_hash: await crypto.subtle.digest('SHA-256', await file.arrayBuffer()).then((buffer) => Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, '0')).join('')),
          valid: false,
          processed: false,
          validation_note: '',
          created_by: userData.user.id,
        })
        if (rowError) {
          await client.storage.from('property-media').remove([objectPath])
          throw rowError
        }
        const { data: mediaRow, error: mediaReadError } = await client.from('property_media').select('id').eq('property_id', selected.id).eq('storage_path', objectPath).single()
        if (mediaReadError || !mediaRow) throw new Error(mediaReadError?.message || 'Registro de mídia não encontrado.')
        const { data: validationData, error: validationError } = await client.functions.invoke('validate-property-media', { body: { mediaId: mediaRow.id } })
        if (validationError) throw new Error(validationData?.error || validationError.message)
      }
      setUploadFiles(null)
      setMessage('Mídia enviada. A aprovação anterior foi invalidada; solicite nova revisão.')
      await refresh()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Falha ao enviar mídia.')
      await refresh()
    } finally { setBusy(false) }
  }

  const requestApproval = async () => {
    if (!supabase || !selected) return
    setBusy(true); setError(''); setMessage('')
    const { data, error: rpcError } = await supabase.rpc('request_property_publication', { target_property: selected.id })
    if (rpcError) setError(rpcError.message)
    else {
      const validation = data?.validation as { missing_fields?: string[] } | undefined
      setMessage(data?.status === 'pending_approval'
        ? 'Imóvel enviado à fila de aprovação.'
        : `Publicação bloqueada. ${selected.missing.join('; ')}${validation?.missing_fields?.length ? `; completar: ${validation.missing_fields.join(', ')}` : ''}.`)
      await refresh()
    }
    setBusy(false)
  }

  const decide = async (decision: 'approved' | 'rejected' | 'changes_requested') => {
    if (!supabase || !selected) return
    const note = window.prompt(decision === 'approved' ? 'Observação da aprovação (opcional):' : 'Informe o motivo ou as correções necessárias:')
    if (note === null) return
    if (decision !== 'approved' && !note.trim()) { setError('Descreva o motivo da decisão.'); return }
    setBusy(true); setError(''); setMessage('')
    const { error: rpcError } = await supabase.rpc('review_property_publication', {
      target_property: selected.id, decision_value: decision, note_value: note.trim(), allowed_channels: decision === 'approved' ? approvalChannels : [],
    })
    if (rpcError) setError(rpcError.message)
    else { setMessage('Decisão registrada no histórico de auditoria.'); await refresh() }
    setBusy(false)
  }

  const preview = async (item: Media) => {
    if (!supabase) return
    const { data, error: signedError } = await supabase.storage.from('property-media').createSignedUrl(item.storage_path, 300)
    if (signedError) { setError(signedError.message); return }
    setPreviewUrls((current) => ({ ...current, [item.id]: data.signedUrl }))
  }

  const removeMedia = async (item: Media) => {
    if (!supabase || !window.confirm('Remover esta mídia? A publicação aprovada será invalidada e precisará ser revisada novamente.')) return
    setBusy(true); setError(''); setMessage('')
    const { error: rowError } = await supabase.from('property_media').delete().eq('id', item.id)
    if (rowError) { setError(rowError.message); setBusy(false); return }
    const { error: storageError } = await supabase.storage.from('property-media').remove([item.storage_path])
    if (storageError) setError(`Mídia removida do cadastro, mas o arquivo não pôde ser apagado do armazenamento: ${storageError.message}`)
    else setMessage('Mídia removida. A aprovação anterior foi invalidada.')
    await refresh()
    setBusy(false)
  }

  const publishOnWebsite = async () => {
    if (!supabase || !selected || !window.confirm('Registrar a publicação autorizada no canal Site? Isso não sincroniza com um site externo sem integração configurada.')) return
    setBusy(true); setError(''); setMessage('')
    const { error: publishError } = await supabase.rpc('publish_approved_property', { target_property: selected.id, channels_value: selected.publication_channels })
    if (publishError) setError(publishError.message)
    else {
      const channelLabels: Record<string, string> = { website: 'site', portals: 'portais', api: 'XML/API' }
      setMessage(`Autorização registrada para ${selected.publication_channels.map((channel) => channelLabels[channel] || channel).join(', ')}. A sincronização externa depende de conectores configurados.`)
      await refresh()
    }
    setBusy(false)
  }

  if (!supabase) return <div className="settings-error">Configure o Supabase para usar a fila persistente de qualidade.</div>
  return <div className="quality-panel">
    <div className="quality-summary">
      {summary.map((status) => <article className="panel" key={status}><span>{labels[status]}</span><strong>{countStatus(status)}</strong></article>)}
    </div>
    <div className="quality-filters">
      <label>Corretor<select value={filterBroker} onChange={(event) => setFilterBroker(event.target.value)}><option value="">Todos</option>{users.filter((user) => properties.some((item) => item.broker_id === user.id)).map((user) => <option key={user.id} value={user.id}>{user.full_name || user.id}</option>)}</select></label>
      <label>Equipe<select value={filterTeam} onChange={(event) => setFilterTeam(event.target.value)}><option value="">Todas</option>{teams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}</select></label>
      <label>Aprovador<select value={filterReviewer} onChange={(event) => setFilterReviewer(event.target.value)}><option value="">Todos</option>{users.filter((user) => properties.some((item) => item.publication_approved_by === user.id)).map((user) => <option key={user.id} value={user.id}>{user.full_name || user.id}</option>)}</select></label>
      <label>Status<select value={filterStatus} onChange={(event) => setFilterStatus(event.target.value)}><option value="all">Todos</option>{summary.map((status) => <option key={status} value={status}>{labels[status]}</option>)}</select></label>
    </div>
    {error && <div className="settings-error" role="alert">{error}</div>}
    {message && <div className="quality-message" role="status">{message}</div>}
    <div className="quality-workspace">
      <div className="quality-list">
        {visible.map((item) => <button key={item.id} className={selectedId === item.id ? 'selected' : ''} onClick={() => setSelectedId(item.id)}>
          <strong>{item.title}</strong><span>{labels[item.publication_status] || item.publication_status}</span>
          <small>{item.photos}/15 fotos · {item.videos}/1 vídeo</small>
          {item.missing.length > 0 && <small className="quality-missing">{item.missing.join(' · ')}</small>}
        </button>)}
        {visible.length === 0 && <p className="empty-team">Nenhum imóvel encontrado para esse filtro.</p>}
      </div>
      {selected && <section className="quality-detail">
        <div className="quality-detail-heading"><div><p className="eyebrow">Versão {selected.publication_version}</p><h3>{selected.title}</h3><p>{selected.address?.street || 'Endereço pendente'} · {selected.owner_name}</p></div><span className="status">{labels[selected.publication_status] || selected.publication_status}</span></div>
        <p className={selected.missing.length ? 'quality-blocked' : 'quality-ready'}>{selected.missing.length ? `Publicação bloqueada: ${selected.missing.join('; ')}.` : 'Mídia mínima completa. Pode ser enviada para aprovação.'}</p>
        <form className="quality-upload" onSubmit={upload}><label>Adicionar fotos e vídeos (limite 100 MB por arquivo)<input type="file" multiple accept="image/*,video/*" onChange={(event) => setUploadFiles(event.target.files)} /></label><button className="primary-button" disabled={busy || !uploadFiles?.length}>{busy ? 'Processando…' : 'Enviar arquivos'}</button></form>
        <div className="quality-media">{selectedMedia.map((item) => <div key={item.id} className="quality-media-item"><span>{item.media_type === 'photo' ? 'Foto' : 'Vídeo'} · {item.valid && item.processed ? 'validado' : item.validation_note || 'aguardando validação'}</span><button disabled={busy} onClick={() => void preview(item)}>Visualizar</button><button disabled={busy} onClick={() => void removeMedia(item)}>Remover</button>{previewUrls[item.id] && (item.media_type === 'photo' ? <img src={previewUrls[item.id]} alt="Mídia do imóvel" /> : <video src={previewUrls[item.id]} controls />)}</div>)}</div>
        <div className="quality-history"><h4>Histórico de aprovação</h4>{reviews.filter((review) => review.property_id === selected.id).map((review) => <article key={review.id}><strong>{review.decision === 'approved' ? 'Aprovado' : review.decision === 'rejected' ? 'Reprovado' : 'Correções solicitadas'} · versão {review.property_version}</strong><span>{users.find((user) => user.id === review.reviewer_id)?.full_name || review.reviewer_id} · {new Date(review.reviewed_at).toLocaleString('pt-BR')}</span>{review.note && <p>{review.note}</p>}</article>)}{reviews.every((review) => review.property_id !== selected.id) && <p className="empty-team">Nenhuma decisão registrada.</p>}</div>
        {selected.publication_status === 'pending_approval' && <>
          <div className="quality-channel-options"><strong>Canais aprovados</strong>{[['website', 'Site'], ['portals', 'Portais'], ['api', 'XML/API']].map(([value, label]) => <label key={value}><input type="checkbox" checked={approvalChannels.includes(value)} onChange={(event) => setApprovalChannels((current) => event.target.checked ? [...current, value] : current.filter((channel) => channel !== value))} />{label}</label>)}</div>
          <div className="quality-actions"><button disabled={busy || approvalChannels.length === 0} onClick={() => void decide('approved')}>Aprovar</button><button disabled={busy} onClick={() => void decide('changes_requested')}>Solicitar correções</button><button disabled={busy} onClick={() => void decide('rejected')}>Reprovar</button></div>
        </>}
        {selected.publication_status === 'approved'
          ? <button className="primary-button" disabled={busy} onClick={() => void publishOnWebsite()}>Publicar no site</button>
          : selected.publication_status !== 'pending_approval' && <button className="primary-button" disabled={busy} onClick={() => void requestApproval()}>Solicitar aprovação</button>}
      </section>}
    </div>
  </div>
}

export default function AdminSettings() {
  const [activePage, setActivePage] = useState('company')
  const [expanded, setExpanded] = useState('Conta')
  const [organizationId, setOrganizationId] = useState('')
  const [values, setValues] = useState<Values>({})
  const [loading, setLoading] = useState(Boolean(supabase))
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState('')
  const [error, setError] = useState('')
  const [accessModal, setAccessModal] = useState(false)
  const [accessTeams, setAccessTeams] = useState<AccessTeam[]>([])
  const [accessRequests, setAccessRequests] = useState<AccessRequest[]>([])
  const [accessDraft, setAccessDraft] = useState({
    name: '',
    email: '',
    phone: '',
    provider: 'E-mail' as AccessRequest['provider'],
    role: 'Corretor' as AccessRequest['role'],
    teamId: '' as string,
  })

  const current = useMemo(() => categories.flatMap((category) => category.pages).find((item) => item.id === activePage), [activePage])

  useEffect(() => {
    const client = supabase
    if (!client) return
    let active = true
    const load = async () => {
      const { data: userData, error: userError } = await client.auth.getUser()
      if (userError || !userData.user) { setError(userError?.message || 'Sessão não encontrada.'); setLoading(false); return }
      const { data: profile, error: profileError } = await client.from('profiles').select('organization_id').eq('id', userData.user.id).single()
      if (profileError || !profile?.organization_id) { setError(profileError?.message || 'Organização do usuário não encontrada.'); setLoading(false); return }
      if (active) { setOrganizationId(profile.organization_id); setLoading(false) }
    }
    void load()
    return () => { active = false }
  }, [])

  useEffect(() => {
    const client = supabase
    if (!client || !organizationId || !current || current.id === 'quality') return
    let active = true
    setLoading(true); setError('')
    client.from('organization_settings').select('settings').eq('organization_id', organizationId).eq('category', `admin.${current.id}`).maybeSingle()
      .then(({ data, error: queryError }) => {
        if (!active) return
        if (queryError) setError(queryError.message)
        const initial = { ...defaults[current.id], ...data?.settings } as Values
        setValues(initial)
        setLoading(false)
      })
    return () => { active = false }
  }, [organizationId, current])

  useEffect(() => {
    const client = supabase
    if (!client || !organizationId || activePage !== 'users') return
    let active = true
    const loadAccessData = async () => {
      const [teamResult, requestResult] = await Promise.all([
        client.from('teams').select('id, name').eq('organization_id', organizationId).order('name'),
        client.from('access_requests').select('*').eq('organization_id', organizationId).order('created_at', { ascending: false }),
      ])
      if (!active) return
      if (teamResult.error) setError(teamResult.error.message)
      else setAccessTeams((teamResult.data || []) as AccessTeam[])
      if (requestResult.error) setError(requestResult.error.message)
      else setAccessRequests((requestResult.data || []).map((request) => ({
        id: request.id,
        name: request.full_name,
        email: request.email,
        phone: request.phone || '',
        provider: request.sign_in_provider === 'google' ? 'Google' : 'E-mail',
        role: request.requested_role === 'admin' ? 'Administrativo' : request.requested_role === 'manager' ? 'Gerente' : 'Corretor',
        teamId: request.requested_team_id,
        status: request.status === 'approved' ? 'Aprovado' : request.status === 'rejected' ? 'Rejeitado' : 'Pendente',
        createdAt: new Date(request.created_at).toLocaleString('pt-BR'),
      })))
    }
    void loadAccessData()
    return () => { active = false }
  }, [organizationId, activePage])

  const save = async (event: FormEvent) => {
    event.preventDefault()
    const client = supabase
    if (!client || !organizationId || !current) {
      setError('Conecte o Supabase e selecione uma organização para salvar configurações persistentes.')
      return
    }
    const invalidNumber = current.fields.find((field) => {
      if (field.type !== 'number') return false
      const value = values[field.key]
      if (value === undefined || value === '') return false
      const numericValue = typeof value === 'number' ? value : Number(value)
      return !Number.isFinite(numericValue) || numericValue < 0
    })
    if (invalidNumber) {
      setError(`${invalidNumber.label} deve ser um número não negativo.`)
      return
    }
    setSaving(true); setError(''); setSaved('')
    const { data: userData, error: userError } = await client.auth.getUser()
    if (userError || !userData.user) { setError(userError?.message || 'Sessão não encontrada.'); setSaving(false); return }
    const { error: saveError } = await client.from('organization_settings').upsert({
      organization_id: organizationId,
      category: `admin.${current.id}`,
      settings: values,
      updated_by: userData.user.id,
      updated_at: new Date().toISOString(),
    })
    if (saveError) setError(saveError.message)
    else setSaved('Configurações salvas no banco.')
    setSaving(false)
  }

  const createAccessRequest = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    setSaved('')
    if (!accessDraft.name.trim() || !accessDraft.email.trim() || !accessDraft.phone.trim()) {
      setError('Informe nome completo, e-mail e telefone para criar a solicitação.')
      return
    }
    const roleToDatabase = accessDraft.role === 'Administrativo'
      ? 'admin'
      : accessDraft.role === 'Gerente'
        ? 'manager'
        : 'broker'
    const now = new Date()
    const localRequest: AccessRequest = {
      id: Date.now(),
      name: accessDraft.name.trim(),
      email: accessDraft.email.trim().toLowerCase(),
      phone: accessDraft.phone.trim(),
      provider: accessDraft.provider,
      role: accessDraft.role,
      teamId: accessDraft.teamId || null,
      status: 'Pendente',
      createdAt: now.toLocaleString('pt-BR'),
    }

    if (supabase) {
      if (!organizationId) {
        setError('Organização não encontrada para criar a solicitação.')
        return
      }
      const { data, error: insertError } = await supabase
        .from('access_requests')
        .insert({
          organization_id: organizationId,
          full_name: accessDraft.name.trim(),
          email: accessDraft.email.trim().toLowerCase(),
          phone: accessDraft.phone.trim(),
          sign_in_provider: accessDraft.provider === 'Google' ? 'google' : 'email',
          requested_role: roleToDatabase,
          requested_team_id: accessDraft.teamId || null,
        })
        .select('*')
        .single()
      if (insertError) {
        setError(insertError.message)
        return
      }
      localRequest.id = data.id
      localRequest.createdAt = new Date(data.created_at).toLocaleString('pt-BR')
    }

    setAccessRequests((items) => [localRequest, ...items])
    setAccessDraft({ name: '', email: '', phone: '', provider: 'E-mail', role: 'Corretor', teamId: '' })
    setAccessModal(false)
    setSaved('Solicitação de acesso criada.')
  }

  return <div className="admin-settings-layout">
    <aside className="admin-settings-nav" aria-label="Categorias de configuração">
      {categories.map((category) => {
        const CategoryIcon = category.icon
        const isExpanded = expanded === category.label
        return <div className="admin-settings-category" key={category.label}>
          <button className="admin-settings-category-button" onClick={() => setExpanded(isExpanded ? '' : category.label)} aria-expanded={isExpanded}>
            <CategoryIcon size={16} /><span>{category.label}</span>{isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
          {isExpanded && <div className="admin-settings-subnav">{category.pages.map((item) => {
            const ItemIcon = item.icon
            return <button key={item.id} className={item.id === activePage ? 'active' : ''} onClick={() => setActivePage(item.id)}><ItemIcon size={14} /><span>{item.label}</span></button>
          })}</div>}
        </div>
      })}
    </aside>
    <section className="admin-settings-content">
      {current && <><header className="admin-settings-heading"><div><p className="eyebrow">{categories.find((category) => category.pages.some((item) => item.id === current.id))?.label}</p><h2>{current.label}</h2><p>{current.description}</p></div>{current.id === 'users' && <button type="button" className="primary-button" onClick={() => setAccessModal(true)}><Plus size={15} />Nova solicitação</button>}</header>
        {loading && <p className="settings-loading">Carregando configurações…</p>}
        {error && <div className="settings-error" role="alert">{error}</div>}
        {current.id === 'users' && <section className="access-request-manager">
          <div className="access-summary">
            <article className="panel"><p className="panel-label">Pendentes</p><strong>{accessRequests.filter((item) => item.status === 'Pendente').length}</strong></article>
            <article className="panel"><p className="panel-label">Aprovadas</p><strong>{accessRequests.filter((item) => item.status === 'Aprovado').length}</strong></article>
            <article className="panel"><p className="panel-label">Rejeitadas</p><strong>{accessRequests.filter((item) => item.status === 'Rejeitado').length}</strong></article>
          </div>
          {accessRequests.length > 0 && <div className="table-panel access-table"><table><thead><tr><th>Solicitante</th><th>Contato</th><th>Origem</th><th>Cargo</th><th>Equipe</th><th>Status</th></tr></thead><tbody>
            {accessRequests.map((request) => <tr key={request.id}>
              <td><strong>{request.name}</strong><small className="request-date">{request.createdAt}</small></td>
              <td>{request.email}<small className="request-date">{request.phone}</small></td>
              <td><span className="provider-badge">{request.provider}</span></td>
              <td>{request.role}</td>
              <td>{accessTeams.find((team) => String(team.id) === String(request.teamId))?.name || 'Sem equipe'}</td>
              <td><span className={`status-badge ${request.status === 'Aprovado' ? 'active' : request.status === 'Pendente' ? 'pending' : 'inactive'}`}>{request.status}</span></td>
            </tr>)}
          </tbody></table></div>}
        </section>}
        {current.id === 'quality' ? <QualityDashboard /> : current.id === 'execution' ? <SystemExecution /> : <>
          <form onSubmit={save}>
            <div className="admin-settings-fields">{current.fields.map((field) => <label key={field.key} className={field.type === 'toggle' ? 'admin-setting-toggle' : ''}>
              <span><strong>{field.label}</strong>{field.description && <small>{field.description}</small>}</span>
              {field.type === 'toggle'
                ? <input type="checkbox" checked={Boolean(values[field.key])} onChange={(event) => setValues((state) => ({ ...state, [field.key]: event.target.checked }))} />
                : field.type === 'select'
                  ? <select value={String(values[field.key] || field.options?.[0] || '')} onChange={(event) => setValues((state) => ({ ...state, [field.key]: event.target.value }))}>{field.options?.map((option) => <option key={option}>{option}</option>)}</select>
                  : field.type === 'textarea'
                    ? <textarea value={String(values[field.key] || '')} onChange={(event) => setValues((state) => ({ ...state, [field.key]: event.target.value }))} />
                    : <input type={field.type} min={field.type === 'number' ? 0 : undefined} step={field.type === 'number' ? 'any' : undefined} value={String(values[field.key] ?? '')} disabled={current.id === 'images' && ['minimumPhotos', 'minimumVideos'].includes(field.key)} onChange={(event) => setValues((state) => ({ ...state, [field.key]: field.type === 'number' ? event.target.value === '' ? '' : Number(event.target.value) : event.target.value }))} />}
            </label>)}</div>
            {current.id === 'credentials' && <p className="quality-blocked"><KeyRound size={15} /> Não armazene chaves secretas nesta tela. Use Supabase Edge Function Secrets ou um cofre de segredos.</p>}
            <footer className="admin-settings-footer"><span role="status">{saved}</span><button className="primary-button" disabled={saving || loading}>{saving ? 'Salvando…' : 'Salvar alterações'}</button></footer>
          </form>
          {current.id === 'permissions' && <UserTabAccessSettings organizationId={organizationId} />}
        </>}
      </>}
    </section>
    {accessModal && current?.id === 'users' && <div className="modal-backdrop"><form className="detail-modal form-modal small-modal" onSubmit={createAccessRequest}>
      <div className="modal-header"><div><p className="eyebrow">Nova solicitação</p><h2>Criar solicitação de acesso</h2></div><button type="button" onClick={() => setAccessModal(false)} aria-label="Fechar"><X size={18} /></button></div>
      <div className="form-grid">
        <label>Nome completo<input required value={accessDraft.name} onChange={(event) => setAccessDraft((draft) => ({ ...draft, name: event.target.value }))} /></label>
        <label>E-mail<input required type="email" value={accessDraft.email} onChange={(event) => setAccessDraft((draft) => ({ ...draft, email: event.target.value }))} /></label>
        <label>Telefone<input type="tel" required value={accessDraft.phone} onChange={(event) => setAccessDraft((draft) => ({ ...draft, phone: event.target.value }))} /></label>
        <label>Método de acesso<select value={accessDraft.provider} onChange={(event) => setAccessDraft((draft) => ({ ...draft, provider: event.target.value as AccessRequest['provider'] }))}><option>E-mail</option><option>Google</option></select></label>
        <label>Cargo solicitado<select value={accessDraft.role} onChange={(event) => setAccessDraft((draft) => ({ ...draft, role: event.target.value as AccessRequest['role'] }))}><option>Administrativo</option><option>Gerente</option><option>Corretor</option></select></label>
        <label>Equipe<select value={accessDraft.teamId} onChange={(event) => setAccessDraft((draft) => ({ ...draft, teamId: event.target.value }))}><option value="">Sem equipe</option>{accessTeams.map((team) => <option value={team.id} key={team.id}>{team.name}</option>)}</select></label>
      </div>
      <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setAccessModal(false)}>Cancelar</button><button type="submit" className="primary-button">Criar solicitação</button></div>
    </form></div>}
  </div>
}
