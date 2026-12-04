import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.120.0'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

type LinkRequest = {
  provider: 'whatsapp' | 'instagram'
  code: string
  wabaId?: string
  phoneNumberId?: string
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return respond({ ok: true })
  if (request.method !== 'POST') return respond({ error: 'Method not allowed' }, 405)

  const url = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const appId = Deno.env.get('META_APP_ID')
  const appSecret = Deno.env.get('META_APP_SECRET')
  if (!url || !anonKey || !serviceKey || !appId || !appSecret) {
    return respond({ error: 'Configuração de integração Meta incompleta no servidor.' }, 500)
  }
  const graphVersion = Deno.env.get('META_GRAPH_API_VERSION') || 'v27.0'
  if (!/^v\d+\.0$/.test(graphVersion)) return respond({ error: 'Versão da Graph API inválida.' }, 500)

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

  const { data: actor, error: actorError } = await admin.from('profiles')
    .select('id, organization_id, role, active')
    .eq('id', authData.user.id)
    .maybeSingle()
  if (actorError) return respond({ error: actorError.message }, 500)
  if (!actor?.active || !actor.organization_id) return respond({ error: 'Acesso à organização necessário.' }, 403)
  if (!['ceo', 'admin'].includes(actor.role)) return respond({ error: 'Somente administradores podem conectar canais.' }, 403)

  let input: LinkRequest
  try {
    input = await request.json()
  } catch {
    return respond({ error: 'Corpo da solicitação inválido.' }, 400)
  }
  if (!input || !['whatsapp', 'instagram'].includes(input.provider) || typeof input.code !== 'string' || !input.code.trim() || input.code.length > 4096) {
    return respond({ error: 'Provedor ou código de autorização inválido.' }, 400)
  }

  try {
    const linked = input.provider === 'whatsapp'
      ? await linkWhatsApp(input, appId, appSecret, graphVersion)
      : await linkInstagram(input.code, appId, appSecret, graphVersion)

    const { data: channel, error: channelError } = await admin.from('communication_channels')
      .upsert({
        organization_id: actor.organization_id,
        provider: input.provider,
        external_account_id: linked.externalAccountId,
        phone_number_id: linked.phoneNumberId,
        display_name: linked.displayName,
        status: 'active',
        connected_by: actor.id,
        connected_at: new Date().toISOString(),
      }, { onConflict: 'organization_id,provider,external_account_id' })
      .select('id, organization_id, provider, external_account_id, phone_number_id, display_name, status, connected_at')
      .single()
    if (channelError || !channel) throw new Error(channelError?.message || 'Não foi possível registrar o canal.')

    const { error: secretError } = await admin.from('communication_channel_secrets')
      .upsert({
        channel_id: channel.id,
        access_token: linked.accessToken,
        expires_at: linked.expiresAt,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'channel_id' })
    if (secretError) {
      const { error: statusError } = await admin.from('communication_channels')
        .update({ status: 'disconnected' })
        .eq('id', channel.id)
      throw new Error(statusError
        ? `${secretError.message}; failed to mark channel disconnected: ${statusError.message}`
        : secretError.message)
    }

    return respond({ channel })
  } catch (error) {
    return respond({ error: error instanceof Error ? error.message : 'Não foi possível conectar o canal.' }, 400)
  }
})

async function linkWhatsApp(input: LinkRequest, appId: string, appSecret: string, graphVersion: string) {
  const wabaId = input.wabaId?.trim() || ''
  const phoneNumberId = input.phoneNumberId?.trim() || ''
  if (!/^\d{5,32}$/.test(wabaId) || !/^\d{5,32}$/.test(phoneNumberId)) {
    throw new Error('A Meta não retornou identificadores válidos para o WhatsApp.')
  }

  const exchangeUrl = new URL(`https://graph.facebook.com/${graphVersion}/oauth/access_token`)
  exchangeUrl.search = new URLSearchParams({
    client_id: appId,
    client_secret: appSecret,
    code: input.code,
  }).toString()
  const tokenResult = await metaRequest(exchangeUrl, 'GET')
  const accessToken = tokenResult.access_token
  if (typeof accessToken !== 'string' || !accessToken) throw new Error('A Meta não retornou um token de acesso.')

  const accountUrl = new URL(`https://graph.facebook.com/${graphVersion}/${wabaId}/phone_numbers`)
  accountUrl.searchParams.set('fields', 'id,display_phone_number,verified_name')
  const phoneData = await metaRequest(accountUrl, 'GET', accessToken)
  const phone = Array.isArray(phoneData.data)
    ? phoneData.data.find((item: { id?: string }) => item.id === phoneNumberId)
    : null
  if (!phone) throw new Error('O número selecionado não pertence à conta WhatsApp autorizada.')

  await metaRequest(
    new URL(`https://graph.facebook.com/${graphVersion}/${wabaId}/subscribed_apps`),
    'POST',
    accessToken,
  )

  const expiresAt = Number.isFinite(Number(tokenResult.expires_in))
    ? new Date(Date.now() + Number(tokenResult.expires_in) * 1000).toISOString()
    : null
  return {
    accessToken,
    expiresAt,
    externalAccountId: wabaId,
    phoneNumberId,
    displayName: phone.verified_name || phone.display_phone_number || 'WhatsApp',
  }
}

async function linkInstagram(code: string, appId: string, appSecret: string, graphVersion: string) {
  const redirectUri = Deno.env.get('META_INSTAGRAM_REDIRECT_URI')
  if (!redirectUri) throw new Error('Defina META_INSTAGRAM_REDIRECT_URI nos segredos do Supabase.')

  const form = new FormData()
  form.set('client_id', appId)
  form.set('client_secret', appSecret)
  form.set('grant_type', 'authorization_code')
  form.set('redirect_uri', redirectUri)
  form.set('code', code)
  const shortTokenResponse = await fetch('https://api.instagram.com/oauth/access_token', {
    method: 'POST',
    body: form,
  })
  const shortToken = await readMetaResponse(shortTokenResponse)
  if (!shortTokenResponse.ok || typeof shortToken.access_token !== 'string' || !shortToken.access_token) {
    throw new Error(metaErrorMessage(shortToken, 'A autorização do Instagram falhou.'))
  }

  const exchangeUrl = new URL('https://graph.instagram.com/access_token')
  exchangeUrl.search = new URLSearchParams({
    grant_type: 'ig_exchange_token',
    client_secret: appSecret,
    access_token: shortToken.access_token,
  }).toString()
  const longToken = await metaRequest(exchangeUrl, 'GET')
  if (typeof longToken.access_token !== 'string' || !longToken.access_token) {
    throw new Error('A Meta não retornou um token de longa duração para o Instagram.')
  }
  const accountId = String(shortToken.user_id || '')
  if (!/^\d{5,32}$/.test(accountId)) throw new Error('A Meta não retornou um identificador válido para a conta Instagram.')

  const profileUrl = new URL(`https://graph.instagram.com/${graphVersion}/${accountId}`)
  profileUrl.searchParams.set('fields', 'user_id,username')
  const profile = await metaRequest(profileUrl, 'GET', longToken.access_token)
  await metaRequest(
    new URL(`https://graph.instagram.com/${graphVersion}/${accountId}/subscribed_apps?subscribed_fields=messages`),
    'POST',
    longToken.access_token,
  )

  const expiresAt = Number.isFinite(Number(longToken.expires_in))
    ? new Date(Date.now() + Number(longToken.expires_in) * 1000).toISOString()
    : null
  return {
    accessToken: longToken.access_token,
    expiresAt,
    externalAccountId: accountId,
    phoneNumberId: null,
    displayName: typeof profile.username === 'string' ? profile.username : 'Instagram',
  }
}

async function metaRequest(url: URL, method: 'GET' | 'POST', accessToken?: string) {
  const response = await fetch(url, {
    method,
    headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
  })
  const result = await readMetaResponse(response)
  if (!response.ok) throw new Error(metaErrorMessage(result, `A solicitação à Meta falhou (HTTP ${response.status}).`))
  return result
}

async function readMetaResponse(response: Response) {
  try {
    return await response.json()
  } catch {
    throw new Error(`A Meta retornou uma resposta inválida (HTTP ${response.status}).`)
  }
}

function metaErrorMessage(result: Record<string, unknown>, fallback: string) {
  const error = result.error
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') {
    return error.message
  }
  return fallback
}

function respond(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}
