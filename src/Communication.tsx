import { useEffect, useRef, useState, type FormEvent } from 'react'
import { MessageSquare, RefreshCw, Send } from 'lucide-react'
import { isSupabaseConfigured, supabase } from './lib/supabase'

type Channel = {
  id: string
  provider: 'whatsapp' | 'instagram'
  external_account_id: string
  phone_number_id: string | null
  display_name: string
  status: string
}

type Conversation = {
  id: string
  channel_id: string
  external_id: string
  display_name: string
  last_message_preview: string
  last_message_at: string
}

type ChatMessage = {
  id: string
  conversation_id: string
  direction: 'inbound' | 'outbound'
  message_type: string
  body: string
  status: string
  occurred_at: string
  sent_by: string | null
}

type EmbeddedSignupAssets = { wabaId: string; phoneNumberId: string }
type MetaLoginResponse = { authResponse?: { code?: string } }
type FacebookSdk = {
  init: (options: { appId: string; autoLogAppEvents: boolean; xfbml: boolean; version: string }) => void
  login: (
    callback: (response: MetaLoginResponse) => void,
    options: {
      config_id: string
      response_type: 'code'
      override_default_response_type: boolean
      extras: { setup: Record<string, never>; version: string }
    },
  ) => void
}

declare global {
  interface Window {
    FB?: FacebookSdk
    fbAsyncInit?: () => void
  }
}

const graphVersion = import.meta.env.VITE_META_GRAPH_API_VERSION || 'v27.0'
let facebookSdkPromise: Promise<FacebookSdk> | null = null

function loadFacebookSdk(appId: string) {
  if (!facebookSdkPromise) {
    facebookSdkPromise = new Promise((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error('O SDK da Meta demorou para carregar.')), 15000)
      const initialize = () => {
        if (!window.FB) {
          window.clearTimeout(timeout)
          reject(new Error('O SDK da Meta não ficou disponível.'))
          return
        }
        window.FB.init({ appId, autoLogAppEvents: true, xfbml: true, version: graphVersion })
        window.clearTimeout(timeout)
        resolve(window.FB)
      }

      window.fbAsyncInit = initialize
      if (!document.getElementById('facebook-jssdk')) {
        const script = document.createElement('script')
        script.id = 'facebook-jssdk'
        script.async = true
        script.defer = true
        script.crossOrigin = 'anonymous'
        script.src = 'https://connect.facebook.net/en_US/sdk.js'
        script.onerror = () => {
          window.clearTimeout(timeout)
          reject(new Error('Não foi possível carregar o SDK da Meta.'))
        }
        document.head.appendChild(script)
      } else if (window.FB) {
        initialize()
      }
    })
  }
  return facebookSdkPromise
}

export default function Communication({ title = 'Mensagens' }: { title?: string }) {
  const [channels, setChannels] = useState<Channel[]>([])
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [draft, setDraft] = useState('')
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [connecting, setConnecting] = useState<'whatsapp' | 'instagram' | ''>('')
  const [metaSdkReady, setMetaSdkReady] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const waAssets = useRef<EmbeddedSignupAssets | null>(null)
  const waCode = useRef('')
  const activeConversation = conversations.find((item) => item.id === selectedId)
  const activeChannel = channels.find((item) => item.id === activeConversation?.channel_id)

  const loadData = async () => {
    if (!supabase) {
      setLoading(false)
      return
    }
    setLoading(true)
    setError('')
    const { data: userData, error: userError } = await supabase.auth.getUser()
    if (userError || !userData.user) {
      setError(userError?.message || 'Entre na sua conta para acessar as mensagens.')
      setLoading(false)
      return
    }
    const { data: profile, error: profileError } = await supabase.from('profiles')
      .select('organization_id')
      .eq('id', userData.user.id)
      .maybeSingle()
    if (profileError || !profile?.organization_id) {
      setError(profileError?.message || 'Organização do usuário não encontrada.')
      setLoading(false)
      return
    }
    const [channelResult, conversationResult] = await Promise.all([
      supabase.from('communication_channels')
        .select('id, provider, external_account_id, phone_number_id, display_name, status')
        .eq('organization_id', profile.organization_id)
        .order('connected_at', { ascending: false }),
      supabase.from('communication_conversations')
        .select('id, channel_id, external_id, display_name, last_message_preview, last_message_at')
        .eq('organization_id', profile.organization_id)
        .order('last_message_at', { ascending: false })
        .limit(200),
    ])
    if (channelResult.error || conversationResult.error) {
      setError(channelResult.error?.message || conversationResult.error?.message || 'Não foi possível carregar as conversas.')
      setLoading(false)
      return
    }
    const nextChannels = (channelResult.data || []) as Channel[]
    const nextConversations = (conversationResult.data || []) as Conversation[]
    setChannels(nextChannels)
    setConversations(nextConversations)
    setSelectedId((current) => nextConversations.some((item) => item.id === current) ? current : nextConversations[0]?.id || '')
    setLoading(false)
  }

  useEffect(() => {
    const storedNotice = sessionStorage.getItem('communication-oauth-notice')
    if (storedNotice) {
      setNotice(storedNotice)
      sessionStorage.removeItem('communication-oauth-notice')
    }
    void loadData()
  }, [])

  useEffect(() => {
    const appId = import.meta.env.VITE_META_APP_ID
    if (!appId) return
    void loadFacebookSdk(appId)
      .then(() => setMetaSdkReady(true))
      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Não foi possível carregar o SDK da Meta.'))
  }, [])

  useEffect(() => {
    const client = supabase
    if (!client || !selectedId) {
      setMessages([])
      return
    }
    let active = true
    const refreshConversation = async () => {
      const [messageResult, conversationResult] = await Promise.all([
        client.from('communication_messages')
        .select('id, conversation_id, direction, message_type, body, status, occurred_at, sent_by')
        .eq('conversation_id', selectedId)
        .order('occurred_at', { ascending: true })
        .limit(200),
        client.from('communication_conversations')
          .select('id, channel_id, external_id, display_name, last_message_preview, last_message_at')
          .order('last_message_at', { ascending: false })
          .limit(200),
      ])
      if (!active) return
      if (messageResult.error || conversationResult.error) {
        setError(messageResult.error?.message || conversationResult.error?.message || 'Não foi possível atualizar a conversa.')
        return
      }
      setMessages((messageResult.data || []) as ChatMessage[])
      setConversations((conversationResult.data || []) as Conversation[])
    }
    void refreshConversation()
    const refreshTimer = window.setInterval(() => void refreshConversation(), 15000)
    return () => {
      active = false
      window.clearInterval(refreshTimer)
    }
  }, [selectedId])

  useEffect(() => {
    const onMetaMessage = (event: MessageEvent) => {
      let host = ''
      try {
        host = new URL(event.origin).hostname
      } catch {
        return
      }
      if (host !== 'facebook.com' && !host.endsWith('.facebook.com')) return

      let payload: unknown = event.data
      if (typeof payload === 'string') {
        try {
          payload = JSON.parse(payload)
        } catch {
          return
        }
      }
      if (!isRecord(payload) || payload.type !== 'WA_EMBEDDED_SIGNUP' || !isRecord(payload.data)) return
      const messagingAccounts = payload.data.messaging_account_ids
      const wabaId = Array.isArray(messagingAccounts) && typeof messagingAccounts[0] === 'string'
        ? messagingAccounts[0]
        : payload.data.waba_id
      const phoneNumberId = payload.data.phone_number_id
      if (typeof wabaId !== 'string' || typeof phoneNumberId !== 'string') return
      waAssets.current = { wabaId, phoneNumberId }
      if (waCode.current) void finishWhatsAppConnection(waCode.current, waAssets.current)
    }
    window.addEventListener('message', onMetaMessage)
    return () => window.removeEventListener('message', onMetaMessage)
  }, [])

  const finishWhatsAppConnection = async (code: string, assets: EmbeddedSignupAssets) => {
    if (!supabase) return
    waCode.current = ''
    waAssets.current = null
    setConnecting('whatsapp')
    setError('')
    try {
      const { data, error: functionError } = await supabase.functions.invoke('link-meta-channel', {
        body: { provider: 'whatsapp', code, wabaId: assets.wabaId, phoneNumberId: assets.phoneNumberId },
      })
      if (functionError || data?.error) setError(data?.error || functionError?.message || 'Não foi possível conectar o WhatsApp.')
      else {
        setNotice('WhatsApp conectado à API oficial da Meta.')
        await loadData()
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Não foi possível conectar o WhatsApp.')
    } finally {
      setConnecting('')
    }
  }

  const connectWhatsApp = async () => {
    if (!supabase) {
      setError('Configure o Supabase antes de conectar contas.')
      return
    }
    const appId = import.meta.env.VITE_META_APP_ID
    const configId = import.meta.env.VITE_META_WHATSAPP_CONFIG_ID
    if (!appId || !configId) {
      setError('Configure VITE_META_APP_ID e VITE_META_WHATSAPP_CONFIG_ID após criar a configuração Embedded Signup v5 no painel da Meta.')
      return
    }
    setError('')
    setNotice('')
    setConnecting('whatsapp')
    waAssets.current = null
    waCode.current = ''
    try {
      const sdk = await loadFacebookSdk(appId)
      sdk.login((response) => {
        if (!response.authResponse?.code) {
          setConnecting('')
          setError('A conexão do WhatsApp foi cancelada ou não retornou um código de autorização.')
          return
        }
        waCode.current = response.authResponse.code
        if (waAssets.current) void finishWhatsAppConnection(waCode.current, waAssets.current)
        else {
          const currentCode = waCode.current
          window.setTimeout(() => {
            if (waCode.current !== currentCode) return
            waCode.current = ''
            setConnecting('')
            setError('A Meta não retornou os identificadores da conta. Verifique a configuração Embedded Signup v5 e tente novamente.')
          }, 15000)
        }
      }, {
        config_id: configId,
        response_type: 'code',
        override_default_response_type: true,
        extras: { setup: {}, version: 'v5' },
      })
    } catch (caught) {
      setConnecting('')
      setError(caught instanceof Error ? caught.message : 'Não foi possível iniciar o cadastro WhatsApp.')
    }
  }

  const connectInstagram = () => {
    if (!supabase) {
      setError('Configure o Supabase antes de conectar contas.')
      return
    }
    const appId = import.meta.env.VITE_META_APP_ID
    const redirectUri = import.meta.env.VITE_META_INSTAGRAM_REDIRECT_URI
    if (!appId || !redirectUri) {
      setError('Configure VITE_META_APP_ID e VITE_META_INSTAGRAM_REDIRECT_URI após habilitar Instagram Login no app Meta.')
      return
    }
    const state = crypto.randomUUID()
    sessionStorage.setItem('instagram-oauth-state', state)
    const url = new URL('https://www.instagram.com/oauth/authorize')
    url.search = new URLSearchParams({
      client_id: appId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'instagram_business_basic,instagram_business_manage_messages',
      state,
    }).toString()
    window.location.assign(url)
  }

  const sendMessage = async (event: FormEvent) => {
    event.preventDefault()
    if (!supabase || !selectedId || !draft.trim() || sending) return
    setSending(true)
    setError('')
    try {
      const { data, error: functionError } = await supabase.functions.invoke('send-communication-message', {
        body: { conversationId: selectedId, text: draft.trim() },
      })
      if (functionError || data?.error) {
        setError(data?.error || functionError?.message || 'Não foi possível enviar a mensagem.')
      } else {
        setDraft('')
        if (data?.message) setMessages((items) => [...items, data.message as ChatMessage])
        await loadData()
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Não foi possível enviar a mensagem.')
    } finally {
      setSending(false)
    }
  }

  return (
    <>
      <header className="page-header"><div><p className="eyebrow">Atendimento integrado</p><h2>{title}</h2></div><button type="button" className="secondary-button communication-refresh" onClick={() => void loadData()} disabled={loading}><RefreshCw size={14} />Atualizar</button></header>
      <section className="communication-connectors">
        <div><span className="communication-brand whatsapp">WA</span><div><strong>WhatsApp Business</strong><small>{channels.some((item) => item.provider === 'whatsapp' && item.status === 'active') ? 'Conectado à Cloud API' : 'API oficial · Embedded Signup'}</small></div><button type="button" className="secondary-button" onClick={() => void connectWhatsApp()} disabled={Boolean(connecting) || (Boolean(import.meta.env.VITE_META_APP_ID) && !metaSdkReady)}>{connecting === 'whatsapp' ? 'Conectando...' : 'Conectar WhatsApp'}</button></div>
        <div><span className="communication-brand instagram">IG</span><div><strong>Instagram Direct</strong><small>{channels.some((item) => item.provider === 'instagram' && item.status === 'active') ? 'Conta profissional conectada' : 'Instagram Login · conta profissional'}</small></div><button type="button" className="secondary-button" onClick={connectInstagram} disabled={Boolean(connecting)}>{connecting === 'instagram' ? 'Conectando...' : 'Conectar Instagram'}</button></div>
      </section>
      {!isSupabaseConfigured && <div className="settings-error" role="alert">Configure o Supabase para armazenar conversas com segurança e receber webhooks.</div>}
      {error && <div className="settings-error" role="alert">{error}</div>}
      {notice && <div className="communication-notice" role="status">{notice}</div>}
      <div className="messages-layout connected-messages">
        <aside className="conversation-list">
          {channels.length === 0 && !loading && <p className="communication-empty">Conecte um canal oficial para começar.</p>}
          {conversations.map((item) => {
            const channel = channels.find((record) => record.id === item.channel_id)
            return <button key={item.id} className={selectedId === item.id ? 'selected' : ''} onClick={() => setSelectedId(item.id)}>
              <span className={`conversation-avatar ${channel?.provider || ''}`}>{item.display_name.slice(0, 1).toUpperCase() || <MessageSquare size={15} />}</span>
              <div><strong>{item.display_name || item.external_id}</strong><small>{channel?.provider === 'instagram' ? 'Instagram' : 'WhatsApp'} · {item.last_message_preview || 'Sem mensagens'}</small></div>
            </button>
          })}
          {loading && <p className="communication-empty">Carregando conversas...</p>}
        </aside>
        <section className="chat-panel">
          {activeConversation ? <>
            <div className="chat-header"><div><strong>{activeConversation.display_name || activeConversation.external_id}</strong><small>{activeChannel?.display_name || activeChannel?.provider}</small></div><span>{activeChannel?.provider === 'instagram' ? 'Instagram Direct' : 'WhatsApp'}</span></div>
            <div className="chat-body">
              {messages.length === 0 && <p className="communication-empty">As mensagens recebidas aparecerão aqui após a configuração do webhook.</p>}
              {messages.map((item) => <div className={`bubble ${item.direction === 'outbound' ? 'sent' : 'received'}`} key={item.id}>
                <p>{item.body}</p><small>{new Date(item.occurred_at).toLocaleString('pt-BR')}{item.direction === 'outbound' ? ` · ${item.status}` : ''}</small>
              </div>)}
            </div>
            <form className="chat-input" onSubmit={(event) => void sendMessage(event)}>
              <input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Digite uma mensagem" maxLength={4096} aria-label="Mensagem" />
              <button type="submit" disabled={sending || !draft.trim()} aria-label="Enviar mensagem">{sending ? 'Enviando...' : <><Send size={15} />Enviar</>}</button>
            </form>
            <p className="communication-window-note">O envio de texto livre só fica disponível dentro da janela de atendimento de 24 horas da Meta.</p>
          </> : <div className="communication-no-selection"><MessageSquare size={25} /><p>{loading ? 'Carregando...' : 'Selecione uma conversa recebida para iniciar o atendimento.'}</p></div>}
        </section>
      </div>
    </>
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
