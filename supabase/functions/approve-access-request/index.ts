import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.120.0'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return respond({ error: 'Method not allowed' }, 405)

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return respond({ error: 'Server-side Supabase configuration is incomplete' }, 500)
  }

  const authorization = request.headers.get('Authorization')
  if (!authorization) return respond({ error: 'Authentication required' }, 401)

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const { data: authData, error: authError } = await userClient.auth.getUser()
  if (authError || !authData.user) return respond({ error: 'Invalid session' }, 401)

  const { data: actor, error: actorError } = await serviceClient
    .from('profiles')
    .select('organization_id, role, active')
    .eq('id', authData.user.id)
    .maybeSingle()
  if (actorError) return respond({ error: actorError.message }, 500)
  if (!actor || !actor.active || !['ceo', 'admin'].includes(actor.role)) {
    return respond({ error: 'Administrator permission required' }, 403)
  }

  let requestId: string
  try {
    const body = await request.json()
    requestId = body.requestId
    if (typeof requestId !== 'string' || !requestId) throw new Error('Invalid request ID')
  } catch {
    return respond({ error: 'A valid requestId is required' }, 400)
  }

  const { data: accessRequest, error: requestError } = await serviceClient
    .from('access_requests')
    .select('*')
    .eq('id', requestId)
    .eq('organization_id', actor.organization_id)
    .eq('status', 'pending')
    .maybeSingle()
  if (requestError) return respond({ error: requestError.message }, 500)
  if (!accessRequest) return respond({ error: 'Pending access request not found' }, 404)
  if (!accessRequest.full_name?.trim() || !accessRequest.email?.trim() || !accessRequest.phone?.trim()) {
    return respond({ error: 'The request must include a name, email, and phone number before approval' }, 400)
  }
  if (!['admin', 'manager', 'broker', 'collaborator'].includes(accessRequest.requested_role)) {
    return respond({ error: 'This role cannot be granted through an access request' }, 400)
  }
  if (accessRequest.requested_team_id) {
    const { data: team, error: teamError } = await serviceClient
      .from('teams')
      .select('id')
      .eq('id', accessRequest.requested_team_id)
      .eq('organization_id', actor.organization_id)
      .maybeSingle()
    if (teamError) return respond({ error: teamError.message }, 500)
    if (!team) return respond({ error: 'Requested team does not belong to this organization' }, 400)
  }

  const { data: invitation, error: invitationError } = await serviceClient.auth.admin.inviteUserByEmail(
    accessRequest.email,
    {
      data: { full_name: accessRequest.full_name },
      redirectTo: Deno.env.get('APP_URL'),
    },
  )
  if (invitationError || !invitation.user) {
    return respond({ error: invitationError?.message ?? 'Could not invite user' }, 400)
  }

  const { error: profileError } = await serviceClient.from('profiles').upsert({
    id: invitation.user.id,
    organization_id: accessRequest.organization_id,
    team_id: accessRequest.requested_team_id,
    email: accessRequest.email.toLowerCase(),
    full_name: accessRequest.full_name,
    phone: accessRequest.phone,
    role: accessRequest.requested_role,
    active: true,
    approved_at: new Date().toISOString(),
  })
  if (profileError) return respond({ error: `Invitation sent but profile creation failed: ${profileError.message}` }, 500)

  const { error: reviewError } = await serviceClient.from('access_requests').update({
    status: 'approved',
    reviewed_by: authData.user.id,
    reviewed_at: new Date().toISOString(),
  }).eq('id', accessRequest.id)
  if (reviewError) return respond({ error: `User invited but request update failed: ${reviewError.message}` }, 500)

  const { error: auditError } = await serviceClient.from('audit_logs').insert({
    organization_id: actor.organization_id,
    actor_id: authData.user.id,
    action: 'approve_access_request',
    resource_type: 'access_request',
    resource_id: accessRequest.id,
    new_values: { user_id: invitation.user.id, role: accessRequest.requested_role, team_id: accessRequest.requested_team_id },
    source: 'edge_function',
  })
  if (auditError) console.error('Audit log write failed after approval:', auditError.message)

  return respond({ ok: true, invitedUserId: invitation.user.id })
})

function respond(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}
