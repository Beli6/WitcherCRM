create table if not exists public.system_execution_events (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  actor_name text not null default '',
  actor_email text not null default '',
  category text not null default 'operation',
  action text not null,
  resource_type text not null,
  resource_id text,
  old_values jsonb,
  new_values jsonb,
  metadata jsonb not null default '{}'::jsonb,
  ip_address text,
  user_agent text,
  source text not null default 'database',
  result text not null default 'success',
  created_at timestamptz not null default now()
);

create index if not exists system_execution_events_org_created
  on public.system_execution_events (organization_id, created_at desc);
create index if not exists system_execution_events_actor_created
  on public.system_execution_events (actor_id, created_at desc);
create index if not exists system_execution_events_category_created
  on public.system_execution_events (category, created_at desc);

create table if not exists public.email_notification_queue (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  execution_event_id bigint references public.system_execution_events(id) on delete cascade,
  recipient text not null default 'witcherbruno300@gmail.com',
  subject text not null,
  body text not null,
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed')),
  attempts integer not null default 0,
  last_error text not null default '',
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists email_notification_queue_status_created
  on public.email_notification_queue (status, created_at);

alter table public.system_execution_events enable row level security;
alter table public.email_notification_queue enable row level security;

create or replace function public.is_executive_audit_owner(target_org uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.organization_id = target_org
      and p.active
      and p.role = 'ceo'
      and lower(p.email) = 'witcherbruno300@gmail.com'
      and lower(trim(p.full_name)) = 'bruno elias martins ribeiro'
  )
$$;

revoke all on function public.is_executive_audit_owner(uuid) from public, anon;
grant execute on function public.is_executive_audit_owner(uuid) to authenticated;

create policy "only executive reads system execution"
  on public.system_execution_events for select to authenticated
  using (public.is_executive_audit_owner(organization_id));
create policy "only executive reads notification queue"
  on public.email_notification_queue for select to authenticated
  using (public.is_executive_audit_owner(organization_id));

create or replace function public.classify_system_action(
  action_value text,
  resource_type_value text,
  old_values_value jsonb,
  new_values_value jsonb
)
returns text
language sql
immutable
set search_path = public
as $$
  select case
    when lower(resource_type_value) in ('deal', 'deals', 'negotiation', 'proposta', 'proposal')
      or lower(coalesce(action_value, '')) like '%proposal%'
      or lower(coalesce(action_value, '')) like '%proposta%'
      then 'negotiation'
    when lower(resource_type_value) in ('visit', 'visits', 'agenda', 'appointment')
      or lower(coalesce(action_value, '')) like '%visit%'
      or lower(coalesce(action_value, '')) like '%visita%'
      then 'visit'
    when lower(resource_type_value) in ('profile', 'profiles', 'team', 'teams', 'access_request', 'access_requests')
      or lower(coalesce(action_value, '')) like '%access%'
      or lower(coalesce(action_value, '')) like '%user%'
      then 'people_access'
    when lower(resource_type_value) in ('marketing', 'campaign', 'campaigns', 'investment', 'investments', 'survey', 'poll')
      or lower(coalesce(action_value, '')) like '%campaign%'
      or lower(coalesce(action_value, '')) like '%marketing%'
      or lower(coalesce(action_value, '')) like '%payment%'
      or lower(coalesce(action_value, '')) like '%finance%'
      or lower(coalesce(action_value, '')) like '%survey%'
      then 'important'
    else 'operation'
  end
$$;

create or replace function public.queue_important_system_email()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  subject_text text;
  body_text text;
begin
  if new.category not in ('negotiation', 'visit', 'people_access', 'important') then
    return new;
  end if;
  subject_text := '[Witcher CRM] ' ||
    case new.category
      when 'negotiation' then 'Proposta ou negociação'
      when 'visit' then 'Visita'
      when 'people_access' then 'Usuário ou acesso'
      else 'Evento importante'
    end ||
    ' - ' || new.action;
  body_text := 'Evento registrado no Witcher CRM' || E'\n\n'
    || 'Usuário: ' || nullif(new.actor_name, '') || ' <' || nullif(new.actor_email, '') || '>' || E'\n'
    || 'Ação: ' || new.action || E'\n'
    || 'Categoria: ' || new.category || E'\n'
    || 'Recurso: ' || new.resource_type || coalesce(' #' || new.resource_id, '') || E'\n'
    || 'Origem: ' || new.source || E'\n'
    || 'Data/hora: ' || to_char(new.created_at at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI:SS') || E'\n'
    || 'Resultado: ' || new.result || E'\n\n'
    || 'Detalhes JSON:' || E'\n'
    || coalesce(new.new_values::text, '{}');

  insert into public.email_notification_queue (
    organization_id, execution_event_id, subject, body
  ) values (
    new.organization_id, new.id, subject_text, body_text
  );
  return new;
end;
$$;

create trigger queue_important_system_event_email
  after insert on public.system_execution_events
  for each row execute function public.queue_important_system_email();

do $$
declare
  target record;
  trigger_name text;
begin
  for target in
    select table_name
    from information_schema.columns
    where table_schema = 'public'
      and column_name = 'organization_id'
    group by table_name
  loop
    if target.table_name not in (
      'audit_logs',
      'system_execution_events',
      'email_notification_queue',
      'organizations',
      'teams',
      'profiles',
      'role_permissions',
      'organization_settings',
      'integration_credentials',
      'properties',
      'property_media',
      'property_publication_reviews',
      'publication_events',
      'clients',
      'deals',
      'distribution_queues',
      'distribution_queue_members',
      'distribution_queue_teams',
      'distribution_queue_exclusions',
      'lead_distribution_assignments',
      'agent_presence'
    ) then
      trigger_name := 'audit_system_' || substr(md5(target.table_name), 1, 18);
      execute format(
        'drop trigger if exists %I on public.%I',
        trigger_name,
        target.table_name
      );
      execute format(
        'create trigger %I after insert or update or delete on public.%I '
        || 'for each row execute function public.audit_row_change()',
        trigger_name,
        target.table_name
      );
    end if;
  end loop;
end;
$$;

create or replace function public.record_system_event(
  action_value text,
  resource_type_value text,
  resource_id_value text default null,
  old_values_value jsonb default '{}'::jsonb,
  new_values_value jsonb default '{}'::jsonb,
  metadata_value jsonb default '{}'::jsonb,
  source_value text default 'app'
)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  organization uuid := public.current_org_id();
  profile public.profiles%rowtype;
  event_id bigint;
  category text;
begin
  if auth.uid() is null or organization is null then
    raise exception 'Authenticated organization member required';
  end if;
  if length(trim(coalesce(action_value, ''))) = 0
    or length(trim(coalesce(resource_type_value, ''))) = 0 then
    raise exception 'Action and resource type are required';
  end if;
  select * into profile from public.profiles
    where id = auth.uid() and organization_id = organization;
  if profile.id is null then raise exception 'Profile not found'; end if;

  category := public.classify_system_action(
    action_value, resource_type_value, old_values_value, new_values_value
  );
  insert into public.system_execution_events (
    organization_id, actor_id, actor_name, actor_email, category,
    action, resource_type, resource_id, old_values, new_values,
    metadata, source, result
  ) values (
    organization, auth.uid(), coalesce(profile.full_name, ''), coalesce(profile.email, ''),
    category, trim(action_value), trim(resource_type_value), resource_id_value,
    coalesce(old_values_value, '{}'::jsonb), coalesce(new_values_value, '{}'::jsonb),
    coalesce(metadata_value, '{}'::jsonb), coalesce(source_value, 'app'), 'success'
  ) returning id into event_id;
  return event_id;
end;
$$;
revoke all on function public.record_system_event(text, text, text, jsonb, jsonb, jsonb, text) from public, anon;
grant execute on function public.record_system_event(text, text, text, jsonb, jsonb, jsonb, text) to authenticated;

create or replace function public.list_system_execution_events(
  limit_value integer default 500,
  category_value text default null
)
returns setof public.system_execution_events
language sql
stable
security definer
set search_path = public
as $$
  select event.*
  from public.system_execution_events event
  where event.organization_id = public.current_org_id()
    and public.is_executive_audit_owner(event.organization_id)
    and (category_value is null or event.category = category_value)
  order by event.created_at desc
  limit greatest(1, least(coalesce(limit_value, 500), 5000));
$$;
revoke all on function public.list_system_execution_events(integer, text) from public, anon;
grant execute on function public.list_system_execution_events(integer, text) to authenticated;

create or replace function public.get_system_execution_health()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case
    when not public.is_executive_audit_owner(public.current_org_id()) then
      jsonb_build_object('authorized', false)
    else jsonb_build_object(
      'authorized', true,
      'total', (select count(*) from public.system_execution_events e where e.organization_id = public.current_org_id()),
      'today', (select count(*) from public.system_execution_events e where e.organization_id = public.current_org_id() and e.created_at >= date_trunc('day', now())),
      'pending_emails', (select count(*) from public.email_notification_queue q where q.organization_id = public.current_org_id() and q.status = 'pending'),
      'failed_emails', (select count(*) from public.email_notification_queue q where q.organization_id = public.current_org_id() and q.status = 'failed')
    )
  end;
$$;
revoke all on function public.get_system_execution_health() from public, anon;
grant execute on function public.get_system_execution_health() to authenticated;
