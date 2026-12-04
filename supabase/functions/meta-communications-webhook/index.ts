import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.120.0'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, x-hub-signature-256',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return respond({ ok: true })

  if (request.method === 'GET') {
    const url = new URL(request.url)
    const mode = url.searchParams.get('hub.mode')
    const token = url.searchParams.get('hub.verify_token')
    const challenge = url.searchParams.get('hub.challenge')
    const expectedToken = Deno.env.get('META_WEBHOOK_VERIFY_TOKEN')
    if (mode === 'subscribe' && token && expectedToken && safeEqual(token, expectedToken) && challenge) {
      return new Response(challenge, { status: 200, headers: corsHeaders })
    }
    return respond({ error: 'Webhook verification failed.' }, 403)
  }

  if (request.method !== 'POST') return respond({ error: 'Method not allowed' }, 405)
  const appSecret = Deno.env.get('META_APP_SECRET')
  const url = Deno.env.get('SUPABASE_URL')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!appSecret || !url || !serviceKey) return respond({ error: 'Webhook server configuration is incomplete.' }, 500)

  const rawBody = await request.text()
  const signature = request.headers.get('x-hub-signature-256') || ''
  if (!await verifySignature(rawBody, signature, appSecret)) {
    return respond({ error: 'Invalid webhook signature.' }, 401)
  }

  let payload: Record<string, unknown>
  try {
    payload = JSON.parse(rawBody)
  } catch {
    return respond({ error: 'Invalid webhook payload.' }, 400)
  }

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  try {
    if (payload.object === 'whatsapp_business_account' && Array.isArray(payload.entry)) {
      for (const entry of payload.entry) await processWhatsAppEntry(admin, entry)
    } else if (payload.object === 'instagram' && Array.isArray(payload.entry)) {
      for (const entry of payload.entry) await processInstagramEntry(admin, entry)
    }
    return respond({ received: true })
  } catch (error) {
    console.error('Meta webhook processing failed:', error)
    return respond({ error: 'Could not process webhook event.' }, 500)
  }
})

async function processWhatsAppEntry(admin: ReturnType<typeof createClient>, rawEntry: unknown) {
  if (!isRecord(rawEntry) || !Array.isArray(rawEntry.changes)) return
  const wabaId = typeof rawEntry.id === 'string' ? rawEntry.id : ''
  for (const rawChange of rawEntry.changes) {
    if (!isRecord(rawChange) || !isRecord(rawChange.value)) continue
    const value = rawChange.value
    const phoneNumberId = isRecord(value.metadata) && typeof value.metadata.phone_number_id === 'string'
      ? value.metadata.phone_number_id
      : ''
    const channel = await findChannel(admin, 'whatsapp', wabaId, phoneNumberId)
    if (!channel) continue

    if (Array.isArray(value.messages)) {
      const contacts = Array.isArray(value.contacts) ? value.contacts : []
      for (const rawMessage of value.messages) {
        if (!isRecord(rawMessage) || typeof rawMessage.id !== 'string') continue
        const externalId = typeof rawMessage.from === 'string'
          ? rawMessage.from
          : typeof rawMessage.user_id === 'string' ? rawMessage.user_id : ''
        if (!externalId) continue
        const contact = contacts.find((item) =>
          isRecord(item) && (item.wa_id === externalId || item.user_id === externalId),
        )
        const profileName = isRecord(contact) && isRecord(contact.profile) && typeof contact.profile.name === 'string'
          ? contact.profile.name
          : isRecord(contact) && isRecord(contact.profile) && typeof contact.profile.username === 'string'
            ? contact.profile.username
            : externalId
        const { type, body } = describeWhatsAppMessage(rawMessage, 'inbound')
        await saveMessage(admin, channel, externalId, profileName, rawMessage.id, 'inbound', type, body, rawMessage.timestamp)
      }
    }

    if (Array.isArray(value.message_echoes)) {
      const contacts = Array.isArray(value.contacts) ? value.contacts : []
      for (const rawEcho of value.message_echoes) {
        if (!isRecord(rawEcho) || typeof rawEcho.id !== 'string') continue
        const externalId = typeof rawEcho.to === 'string'
          ? rawEcho.to
          : typeof rawEcho.to_user_id === 'string' ? rawEcho.to_user_id : ''
        if (!externalId) continue
        const contact = contacts.find((item) =>
          isRecord(item) && (item.wa_id === externalId || item.user_id === externalId),
        )
        const profileName = isRecord(contact) && isRecord(contact.profile) && typeof contact.profile.name === 'string'
          ? contact.profile.name
          : isRecord(contact) && isRecord(contact.profile) && typeof contact.profile.username === 'string'
            ? contact.profile.username
            : externalId
        const { type, body } = describeWhatsAppMessage(rawEcho, 'outbound')
        await saveMessage(admin, channel, externalId, profileName, rawEcho.id, 'outbound', type, body, rawEcho.timestamp)
      }
    }

    if (Array.isArray(value.statuses)) {
      for (const status of value.statuses) {
        if (!isRecord(status) || typeof status.id !== 'string' || typeof status.status !== 'string') continue
        const { error } = await admin.from('communication_messages')
          .update({ status: status.status })
          .eq('external_message_id', status.id)
          .eq('organization_id', channel.organization_id)
        if (error) throw error
      }
    }
  }
}

async function processInstagramEntry(admin: ReturnType<typeof createClient>, rawEntry: unknown) {
  if (!isRecord(rawEntry) || typeof rawEntry.id !== 'string' || !Array.isArray(rawEntry.messaging)) return
  const channel = await findChannel(admin, 'instagram', rawEntry.id)
  if (!channel) return

  for (const rawEvent of rawEntry.messaging) {
    if (!isRecord(rawEvent) || !isRecord(rawEvent.sender) || typeof rawEvent.sender.id !== 'string') continue
    if (!isRecord(rawEvent.message) || typeof rawEvent.message.mid !== 'string') continue
    if (rawEvent.message.is_echo === true) continue
    const message = rawEvent.message
    const senderId = rawEvent.sender.id
    const type = typeof message.attachments === 'object' && message.attachments !== null
      ? 'attachment'
      : 'text'
    const body = typeof message.text === 'string'
      ? message.text
      : type === 'attachment' ? '[Mídia recebida]' : '[Mensagem recebida]'
    const timestamp = typeof rawEvent.timestamp === 'number'
      ? String(Math.floor(rawEvent.timestamp / 1000))
      : undefined
    await saveMessage(admin, channel, senderId, senderId, message.mid, 'inbound', type, body, timestamp)
  }
}

async function findChannel(
  admin: ReturnType<typeof createClient>,
  provider: 'whatsapp' | 'instagram',
  externalAccountId: string,
  phoneNumberId?: string,
) {
  let query = admin.from('communication_channels')
    .select('id, organization_id, provider, external_account_id, phone_number_id, display_name')
    .eq('provider', provider)
    .eq('status', 'active')
  if (externalAccountId) query = query.eq('external_account_id', externalAccountId)
  else if (phoneNumberId) query = query.eq('phone_number_id', phoneNumberId)
  else return null

  let { data, error } = await query.maybeSingle()
  if (error) throw error
  if (!data && phoneNumberId) {
    const fallback = await admin.from('communication_channels')
      .select('id, organization_id, provider, external_account_id, phone_number_id, display_name')
      .eq('provider', provider)
      .eq('status', 'active')
      .eq('phone_number_id', phoneNumberId)
      .maybeSingle()
    data = fallback.data
    error = fallback.error
    if (error) throw error
  }
  return data
}

async function saveMessage(
  admin: ReturnType<typeof createClient>,
  channel: { id: string; organization_id: string },
  externalId: string,
  displayName: string,
  messageId: string,
  direction: 'inbound' | 'outbound',
  messageType: string,
  body: string,
  timestamp: unknown,
) {
  const occurredAt = parseTimestamp(timestamp)
  const conversationData: Record<string, unknown> = {
    organization_id: channel.organization_id,
    channel_id: channel.id,
    external_id: externalId,
    display_name: displayName,
    last_message_preview: body.slice(0, 180),
    last_message_at: occurredAt,
  }
  if (direction === 'inbound') conversationData.last_inbound_at = occurredAt
  const { data: conversation, error: conversationError } = await admin.from('communication_conversations')
    .upsert(conversationData, { onConflict: 'channel_id,external_id' })
    .select('id')
    .single()
  if (conversationError || !conversation) throw conversationError || new Error('Could not store conversation.')

  const { error: messageError } = await admin.from('communication_messages').insert({
    organization_id: channel.organization_id,
    conversation_id: conversation.id,
    external_message_id: messageId,
    direction,
    message_type: messageType,
    body,
    status: 'received',
    occurred_at: occurredAt,
  })
  if (messageError && messageError.code !== '23505') throw messageError
}

function describeWhatsAppMessage(message: Record<string, unknown>, direction: 'inbound' | 'outbound') {
  const type = typeof message.type === 'string' ? message.type : 'unknown'
  if (type === 'revoke') return { type, body: '[Mensagem removida no WhatsApp Business App]' }
  if (type === 'edit') return { type, body: '[Mensagem editada no WhatsApp Business App]' }
  const content = isRecord(message[type]) ? message[type] : null
  const text = content && typeof content.body === 'string' ? content.body : null
  const caption = content && typeof content.caption === 'string' ? content.caption : null
  const label = type === 'image' ? 'Imagem'
    : type === 'video' ? 'Vídeo'
      : type === 'audio' ? 'Áudio'
        : type === 'document' ? 'Documento'
          : type === 'sticker' ? 'Figurinha'
            : type === 'location' ? 'Localização'
              : type === 'contacts' ? 'Contato'
                : 'Mensagem'
  const body = text || caption || (type === 'text' ? '[Mensagem recebida]' : `[${label} ${direction === 'inbound' ? 'recebida' : 'enviada'}]`)
  return { type, body }
}

function parseTimestamp(value: unknown) {
  const numeric = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN
  const date = Number.isFinite(numeric) ? new Date(numeric * 1000) : new Date()
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString()
}

async function verifySignature(body: string, signature: string, appSecret: string) {
  if (!/^sha256=[a-f0-9]{64}$/i.test(signature)) return false
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(appSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const digest = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body)))
  const expected = `sha256=${Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('')}`
  return safeEqual(expected.toLowerCase(), signature.toLowerCase())
}

function safeEqual(left: string, right: string) {
  if (left.length !== right.length) return false
  let difference = 0
  for (let index = 0; index < left.length; index += 1) difference |= left.charCodeAt(index) ^ right.charCodeAt(index)
  return difference === 0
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
