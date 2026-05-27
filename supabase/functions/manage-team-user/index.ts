import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.120.0'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const allowedRoles = new Set(['admin', 'manager', 'broker', 'collaborator'])

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return respond({ ok: true })
  if (request.method !== 'POST') return respond({ error: 'Method not allowed' }, 405)

  const url = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !anonKey || !serviceRoleKey) return respond({ error: 'Server-side Supabase configuration is incomplete' }, 500)

  const authorization = request.headers.get('Authorization')
  if (!authorization) return respond({ error: 'Authentication required' }, 401)

  const userClient = createClient(url, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const serviceClient = createClient(url, serviceRoleKey, {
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
  if (!actor?.active || !actor.organization_id || !['ceo', 'admin'].includes(actor.role)) {
    return respond({ error: 'Administrator permission required' }, 403)
  }

  let input: {
    userId?: string
    name?: string
    email?: string
    phone?: string
    role?: string
    teamId?: string | null
    active?: boolean
  }
  try {
    input = await request.json()
  } catch {
    return respond({ error: 'Invalid JSON body' }, 400)
  }
  if (!input.name?.trim() || !input.email?.trim() || !input.phone?.trim() || !input.role || !allowedRoles.has(input.role)) {
    return respond({ error: 'Name, email, phone, and an assignable role are required' }, 400)
  }
  if (input.userId && input.userId === authData.user.id) {
    return respond({ error: 'You cannot change your own account from this screen' }, 400)
  }
  if (input.teamId) {
    const { data: team, error: teamError } = await serviceClient
      .from('teams')
      .select('id')
      .eq('id', input.teamId)
      .eq('organization_id', actor.organization_id)
      .maybeSingle()
    if (teamError) return respond({ error: teamError.message }, 500)
    if (!team) return respond({ error: 'Selected team does not belong to this organization' }, 400)
  }

  let userId = input.userId
  if (userId) {
    const { data: target, error: targetError } = await serviceClient
      .from('profiles')
      .select('id, role')
      .eq('id', userId)
      .eq('organization_id', actor.organization_id)
      .maybeSingle()
    if (targetError) return respond({ error: targetError.message }, 500)
    if (!target) return respond({ error: 'User not found in this organization' }, 404)
    if (target.role === 'ceo') return respond({ error: 'The executive account cannot be edited here' }, 403)
  } else {
    const { data: invitation, error: inviteError } = await serviceClient.auth.admin.inviteUserByEmail(
      input.email.trim(),
      { data: { full_name: input.name.trim() }, redirectTo: Deno.env.get('APP_URL') },
    )
    if (inviteError || !invitation.user) return respond({ error: inviteError?.message || 'Could not invite user' }, 400)
    userId = invitation.user.id
  }

  const { data: profile, error: profileError } = await serviceClient.from('profiles').upsert({
    id: userId,
    organization_id: actor.organization_id,
    team_id: input.teamId || null,
    email: input.email.trim().toLowerCase(),
    full_name: input.name.trim(),
    phone: input.phone?.trim() || '',
    role: input.role,
    active: input.active !== false,
    approved_at: input.active === false ? null : new Date().toISOString(),
  }).select('id, email, full_name, phone, role, team_id, active').single()
  if (profileError) return respond({ error: `User invitation may have been sent but profile update failed: ${profileError.message}` }, 500)

  const { error: auditError } = await serviceClient.from('audit_logs').insert({
    organization_id: actor.organization_id,
    actor_id: authData.user.id,
    action: input.userId ? 'update_team_user' : 'invite_team_user',
    resource_type: 'profile',
    resource_id: userId,
    new_values: { role: input.role, team_id: input.teamId || null, active: input.active !== false },
    source: 'edge_function',
  })
  if (auditError) console.error('Audit log write failed after user update:', auditError.message)

  return respond({ user: profile })
})

function respond(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}
