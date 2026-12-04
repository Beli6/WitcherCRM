import { createClient } from 'npm:@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    const resendApiKey = Deno.env.get('RESEND_API_KEY')
    const fromAddress = Deno.env.get('SYSTEM_EMAIL_FROM') || 'Witcher CRM <auditoria@resend.dev>'
    if (!supabaseUrl || !serviceRoleKey) throw new Error('Supabase service environment is not configured.')
    if (!resendApiKey) throw new Error('RESEND_API_KEY is not configured.')

    const service = createClient(supabaseUrl, serviceRoleKey)
    const { data: queued, error: queueError } = await service
      .from('email_notification_queue')
      .select('*')
      .in('status', ['pending', 'failed'])
      .lt('attempts', 5)
      .order('created_at', { ascending: true })
      .limit(50)
    if (queueError) throw queueError

    const results: Array<{ id: number; status: 'sent' | 'failed'; error?: string }> = []
    for (const notification of queued || []) {
      await service.from('email_notification_queue')
        .update({ status: 'sending', attempts: Number(notification.attempts || 0) + 1 })
        .eq('id', notification.id)

      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromAddress,
          to: [notification.recipient || 'witcherbruno300@gmail.com'],
          subject: notification.subject,
          text: notification.body,
        }),
      })
      const responseBody = await response.text()
      if (!response.ok) {
        await service.from('email_notification_queue')
          .update({
            status: 'failed',
            last_error: responseBody.slice(0, 1000),
          })
          .eq('id', notification.id)
        results.push({ id: notification.id, status: 'failed', error: responseBody.slice(0, 300) })
      } else {
        await service.from('email_notification_queue')
          .update({
            status: 'sent',
            sent_at: new Date().toISOString(),
            last_error: '',
          })
          .eq('id', notification.id)
        results.push({ id: notification.id, status: 'sent' })
      }
    }
    return new Response(JSON.stringify({ processed: results.length, results }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  } catch (error) {
    return new Response(JSON.stringify({ error: error instanceof Error ? error.message : 'Unknown error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})
