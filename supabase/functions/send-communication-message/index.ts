import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.120.0'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return respond({ ok: true })
  if (request.method !== 'POST') return respond({ error: 'Method not allowed' }, 405)

  const url = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !anonKey || !serviceKey) return respond({ error: 'Server-side Supabase configuration is incomplete.' }, 500)

  const authorization = request.headers.get('Authorization')
  if (!authorization) return respond({ error: 'Autenticação necessária.' }, 401)
  const userClient = createClient(url, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data: authData, error: authError } = await userClient.auth.getUser()
  if (authError || !authData.user) return respond({ error: 'Sessão inválida.' }, 401)
  const { data: identityVerified, error: identityError } = await userClient.rpc('is_email_verified')
  if (identityError) return respond({ error: identityError.message }, 500)
  if (!identityVerified) return respond({ error: 'Confirme seu e-mail ou use uma identidade Google verificada.' }, 403)

  let input: unknown
  try {
    input = await request.json()
  } catch {
    return respond({ error: 'Corpo da solicitação inválido.' }, 400)
  }
  if (!isRecord(input)) return respond({ error: 'Corpo da solicitação inválido.' }, 400)
  const conversationId = typeof input.conversationId === 'string' ? input.conversationId : ''
  const text = typeof input.text === 'string' ? input.text.trim() : ''
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(conversationId)) {
    return respond({ error: 'Conversa inválida.' }, 400)
  }
  if (!text || Array.from(text).length > 4096) return respond({ error: 'A mensagem deve ter de 1 a 4096 caracteres.' }, 400)

  const { data: actor, error: actorError } = await admin.from('profiles')
    .select('id, organization_id, role, active')
    .eq('id', authData.user.id)
    .maybeSingle()
  if (actorError) return respond({ error: actorError.message }, 500)
  if (!actor?.active || !actor.organization_id) return respond({ error: 'Acesso à organização necessário.' }, 403)
  if (!['ceo', 'admin'].includes(actor.role)) {
    const { data: permission, error: permissionError } = await admin.from('role_permissions')
      .select('can_create')
      .eq('organization_id', actor.organization_id)
      .eq('role', actor.role)
      .eq('module', 'messages')
      .maybeSingle()
    if (permissionError) return respond({ error: permissionError.message }, 500)
    if (!permission?.can_create) return respond({ error: 'Sem permissão para enviar mensagens.' }, 403)
  }

  const { data: conversation, error: conversationError } = await admin.from('communication_conversations')
    .select('id, organization_id, channel_id, external_id, last_inbound_at')
    .eq('id', conversationId)
    .eq('organization_id', actor.organization_id)
    .maybeSingle()
  if (conversationError) return respond({ error: conversationError.message }, 500)
  if (!conversation) return respond({ error: 'Conversa não encontrada nesta organização.' }, 404)

  const { data: channel, error: channelError } = await admin.from('communication_channels')
    .select('id, provider, external_account_id, phone_number_id, status')
    .eq('id', conversation.channel_id)
    .eq('organization_id', actor.organization_id)
    .maybeSingle()
  if (channelError) return respond({ error: channelError.message }, 500)
  if (!channel || channel.status !== 'active') return respond({ error: 'Canal desconectado.' }, 409)

  const lastInboundAt = conversation.last_inbound_at ? new Date(conversation.last_inbound_at).getTime() : NaN
  if (!Number.isFinite(lastInboundAt) || Date.now() - lastInboundAt > 24 * 60 * 60 * 1000) {
    return respond({
      error: 'A janela de atendimento de 24 horas expirou. Para iniciar ou retomar o contato, use um modelo aprovado pela Meta.',
    }, 409)
  }
  if (channel.provider === 'instagram' && Array.from(text).length > 1000) {
    return respond({ error: 'Mensagens do Instagram devem ter até 1000 caracteres.' }, 400)
  }

  const { data: secret, error: secretError } = await admin.from('communication_channel_secrets')
    .select('access_token, expires_at')
    .eq('channel_id', channel.id)
    .maybeSingle()
  if (secretError) return respond({ error: secretError.message }, 500)
  if (!secret?.access_token) return respond({ error: 'Token do canal ausente. Reconecte a conta.' }, 409)
  if (secret.expires_at && new Date(secret.expires_at).getTime() <= Date.now()) {
    return respond({ error: 'A autorização da Meta expirou. Reconecte o canal.' }, 409)
  }

  const graphVersion = Deno.env.get('META_GRAPH_API_VERSION') || 'v27.0'
  if (!/^v\d+\.0$/.test(graphVersion)) return respond({ error: 'Versão da Graph API inválida.' }, 500)
  const endpoint = channel.provider === 'whatsapp'
    ? channel.phone_number_id
      ? `https://graph.facebook.com/${graphVersion}/${channel.phone_number_id}/messages`
      : ''
    : `https://graph.instagram.com/${graphVersion}/${channel.external_account_id}/messages`
  if (!endpoint) return respond({ error: 'Número comercial do WhatsApp não configurado.' }, 409)

  const payload = channel.provider === 'whatsapp'
    ? { messaging_product: 'whatsapp', recipient_type: 'individual', to: conversation.external_id, type: 'text', text: { body: text } }
    : { recipient: { id: conversation.external_id }, message: { text } }

  let metaResult: Record<string, unknown>
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secret.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000),
    })
    metaResult = await readJson(response)
    if (!response.ok) return respond({ error: readError(metaResult, `A Meta recusou o envio (HTTP ${response.status}).`) }, 502)
  } catch (error) {
    return respond({ error: error instanceof Error ? `Falha ao contatar a Meta: ${error.message}` : 'Falha ao contatar a Meta.' }, 502)
  }

  const remoteMessageId = getSentMessageId(metaResult)
  const sentAt = new Date().toISOString()
  const { data: message, error: messageError } = await admin.from('communication_messages')
    .insert({
      organization_id: actor.organization_id,
      conversation_id: conversation.id,
      external_message_id: remoteMessageId,
      direction: 'outbound',
      message_type: 'text',
      body: text,
      status: 'sent',
      occurred_at: sentAt,
      sent_by: actor.id,
    })
    .select('id, conversation_id, external_message_id, direction, message_type, body, status, occurred_at, sent_by')
    .single()
  if (messageError || !message) {
    return respond({
      error: `A Meta aceitou a mensagem, mas não foi possível salvar o histórico. Verifique a conversa antes de tentar enviar novamente. ${messageError?.message || ''}`.trim(),
    }, 502)
  }

  const { error: updateError } = await admin.from('communication_conversations')
    .update({ last_message_preview: text.slice(0, 180), last_message_at: sentAt })
    .eq('id', conversation.id)
    .eq('organization_id', actor.organization_id)
  if (updateError) return respond({ message, warning: 'Mensagem enviada; não foi possível atualizar a lista de conversas.' }, 200)
  return respond({ message })
})

async function readJson(response: Response): Promise<Record<string, unknown>> {
  try {
    const result: unknown = await response.json()
    return isRecord(result) ? result : {}
  } catch {
    throw new Error(`Resposta inválida da Meta (HTTP ${response.status}).`)
  }
}

function getSentMessageId(result: Record<string, unknown>) {
  if (Array.isArray(result.messages) && isRecord(result.messages[0]) && typeof result.messages[0].id === 'string') {
    return result.messages[0].id
  }
  return typeof result.message_id === 'string' ? result.message_id : null
}

function readError(result: Record<string, unknown>, fallback: string) {
  if (isRecord(result.error) && typeof result.error.message === 'string') return result.error.message
  return fallback
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function respond(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}
