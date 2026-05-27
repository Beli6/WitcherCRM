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
  if (!url || !anonKey || !serviceKey) return respond({ error: 'Server-side Supabase configuration is incomplete' }, 500)
  const authorization = request.headers.get('Authorization')
  if (!authorization) return respond({ error: 'Authentication required' }, 401)

  const userClient = createClient(url, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data: authData, error: authError } = await userClient.auth.getUser()
  if (authError || !authData.user) return respond({ error: 'Invalid session' }, 401)

  let mediaId: string
  try {
    const body = await request.json()
    mediaId = body.mediaId
    if (typeof mediaId !== 'string' || !mediaId) throw new Error('Invalid media ID')
  } catch {
    return respond({ error: 'A valid mediaId is required' }, 400)
  }

  const { data: media, error: mediaError } = await admin.from('property_media')
    .select('id, organization_id, property_id, storage_path, media_type')
    .eq('id', mediaId)
    .maybeSingle()
  if (mediaError) return respond({ error: mediaError.message }, 500)
  if (!media) return respond({ error: 'Media record not found' }, 404)

  const { data: actor, error: actorError } = await admin.from('profiles')
    .select('organization_id, role, active')
    .eq('id', authData.user.id)
    .maybeSingle()
  if (actorError) return respond({ error: actorError.message }, 500)
  if (!actor?.active || actor.organization_id !== media.organization_id) return respond({ error: 'Organization access required' }, 403)
  const { data: permission, error: permissionError } = await admin.from('role_permissions')
    .select('can_edit')
    .eq('organization_id', media.organization_id)
    .eq('role', actor.role)
    .eq('module', 'properties')
    .maybeSingle()
  if (permissionError) return respond({ error: permissionError.message }, 500)
  if (!['ceo', 'admin'].includes(actor.role) && !permission?.can_edit) return respond({ error: 'Property edit permission required' }, 403)

  const { data: signed, error: signedError } = await admin.storage.from('property-media')
    .createSignedUrl(media.storage_path, 60)
  if (signedError || !signed?.signedUrl) return respond({ error: signedError?.message || 'Could not access uploaded media' }, 400)
  const response = await fetch(signed.signedUrl, { headers: { Range: 'bytes=0-31' } })
  if (!response.ok) return updateInvalid(`Storage validation returned HTTP ${response.status}`)
  const reader = response.body?.getReader()
  if (!reader) return updateInvalid('Could not read uploaded media.')
  const chunks: Uint8Array[] = []
  let total = 0
  while (total < 32) {
    const { done, value } = await reader.read()
    if (done || !value) break
    chunks.push(value)
    total += value.length
  }
  await reader.cancel()
  const bytes = new Uint8Array(Math.min(total, 32))
  let offset = 0
  for (const chunk of chunks) {
    const part = chunk.subarray(0, bytes.length - offset)
    bytes.set(part, offset)
    offset += part.length
    if (offset >= bytes.length) break
  }
  const validation = validateSignature(media.media_type, bytes)
  if (!validation.ok) return updateInvalid(validation.reason)

  const { error: updateError } = await admin.from('property_media').update({
    valid: true,
    processed: true,
    validation_note: '',
  }).eq('id', media.id).eq('organization_id', media.organization_id)
  if (updateError) return respond({ error: updateError.message }, 500)
  return respond({ valid: true, processed: true })

  async function updateInvalid(reason: string) {
    const { error: updateError } = await admin.from('property_media').update({
      valid: false,
      processed: true,
      validation_note: reason,
    }).eq('id', media.id).eq('organization_id', media.organization_id)
    if (updateError) return respond({ error: `${reason}; failed to record validation result: ${updateError.message}` }, 500)
    return respond({ error: reason, valid: false }, 422)
  }
})

function validateSignature(mediaType: string, bytes: Uint8Array): { ok: true } | { ok: false; reason: string } {
  if (mediaType === 'photo') {
    const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
    const png = startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const webp = ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP'
    const avif = ascii(bytes, 4, 4) === 'ftyp' && ['avif', 'avis'].includes(ascii(bytes, 8, 4))
    if (jpeg || png || webp || avif) return { ok: true }
    return { ok: false, reason: 'Arquivo não corresponde a JPEG, PNG, WebP ou AVIF válido.' }
  }
  if (mediaType === 'video') {
    const mp4 = ascii(bytes, 4, 4) === 'ftyp'
    const webm = startsWith(bytes, [0x1a, 0x45, 0xdf, 0xa3])
    if (mp4 || webm) return { ok: true }
    return { ok: false, reason: 'Arquivo não corresponde a MP4/MOV ou WebM válido.' }
  }
  return { ok: false, reason: 'Tipo de mídia não permitido.' }
}

function startsWith(bytes: Uint8Array, signature: number[]) {
  return signature.every((value, index) => bytes[index] === value)
}

function ascii(bytes: Uint8Array, offset: number, length: number) {
  return String.fromCharCode(...bytes.slice(offset, offset + length))
}

function respond(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}
