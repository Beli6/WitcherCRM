alter table public.clients
  add column if not exists creation_method text not null default 'manual'
    check (creation_method in ('manual', 'integration', 'import', 'agent')),
  add column if not exists distribution_queue_id uuid,
  add column if not exists distribution_status text not null default 'unassigned'
    check (distribution_status in ('unassigned', 'pending', 'offered', 'accepted', 'declined', 'expired')),
  add column if not exists neighborhood text not null default '',
  add column if not exists property_id uuid references public.properties(id) on delete set null;

create table public.distribution_queues (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  description text not null default '',
  scope text not null default 'negotiation' check (scope in ('negotiation', 'property', 'messages')),
  status text not null default 'active' check (status in ('active', 'paused', 'disabled')),
  trigger_mode text not null default 'channel' check (trigger_mode in ('channel', 'manual')),
  strategy text not null default 'round_robin' check (strategy in ('round_robin', 'weighted', 'least_load', 'manual')),
  acceptance_mode text not null default 'automatic' check (acceptance_mode in ('automatic', 'timed')),
  acceptance_seconds integer not null default 300 check (acceptance_seconds between 10 and 86400),
  maximum_attempts integer not null default 3 check (maximum_attempts between 1 and 20),
  priority integer not null default 100,
  source_channels text[] not null default '{}',
  excluded_roles public.app_role[] not null default '{}',
  criteria jsonb not null default '{}'::jsonb,
  settings jsonb not null default '{"exclude_manual":false,"require_check_in":true}'::jsonb,
  always_open boolean not null default true,
  timezone text not null default 'America/Sao_Paulo',
  open_days smallint[] not null default '{1,2,3,4,5,6,7}',
  opens_at time not null default '00:00',
  closes_at time not null default '23:59',
  fallback_queue_id uuid references public.distribution_queues(id) on delete set null,
  round_robin_cursor bigint not null default 0,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, name),
  check (cardinality(open_days) > 0 and open_days <@ array[1,2,3,4,5,6,7]::smallint[]),
  check (closes_at > opens_at)
);

create table public.distribution_queue_members (
  queue_id uuid not null references public.distribution_queues(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  weight integer not null default 1 check (weight between 1 and 100),
  max_active integer check (max_active is null or max_active >= 0),
  max_daily_leads integer check (max_daily_leads is null or max_daily_leads >= 0),
  created_at timestamptz not null default now(),
  primary key (queue_id, profile_id)
);

create table public.distribution_queue_teams (
  queue_id uuid not null references public.distribution_queues(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  team_id uuid not null references public.teams(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (queue_id, team_id)
);

create table public.distribution_queue_exclusions (
  queue_id uuid not null references public.distribution_queues(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  profile_id uuid references public.profiles(id) on delete cascade,
  role public.app_role,
  created_at timestamptz not null default now(),
  check ((profile_id is not null) <> (role is not null))
);
create unique index distribution_queue_excluded_profile
  on public.distribution_queue_exclusions (queue_id, profile_id) where profile_id is not null;
create unique index distribution_queue_excluded_role
  on public.distribution_queue_exclusions (queue_id, role) where role is not null;

create table public.agent_presence (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'offline' check (status in ('available', 'busy', 'unavailable', 'absent', 'break', 'offline')),
  checked_in_at timestamptz,
  checked_out_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (organization_id, profile_id)
);

create table public.lead_distribution_assignments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  queue_id uuid not null references public.distribution_queues(id) on delete restrict,
  assigned_to uuid references public.profiles(id) on delete set null,
  assigned_by uuid references public.profiles(id) on delete set null,
  status text not null check (status in ('pending', 'accepted', 'declined', 'expired', 'unassigned')),
  attempt_number integer not null default 1,
  offered_at timestamptz not null default now(),
  expires_at timestamptz,
  responded_at timestamptz,
  response_note text not null default '',
  resolution_processed_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.clients
  add constraint clients_distribution_queue_fk
  foreign key (distribution_queue_id) references public.distribution_queues(id) on delete set null;
create unique index lead_distribution_one_pending_per_client
  on public.lead_distribution_assignments (client_id) where status = 'pending';
create index lead_distribution_org_status_created
  on public.lead_distribution_assignments (organization_id, status, created_at desc);
create index lead_distribution_assignee_status
  on public.lead_distribution_assignments (assigned_to, status, created_at desc);

create index distribution_queues_org_priority on public.distribution_queues (organization_id, priority desc, created_at);
create index distribution_queue_members_profile on public.distribution_queue_members (profile_id, queue_id);
create index distribution_queue_teams_team on public.distribution_queue_teams (team_id, queue_id);

grant select, insert, update, delete on public.distribution_queues to authenticated;
grant select, insert, update, delete on public.distribution_queue_members to authenticated;
grant select, insert, update, delete on public.distribution_queue_teams to authenticated;
grant select, insert, update, delete on public.distribution_queue_exclusions to authenticated;
grant select on public.agent_presence to authenticated;
grant select on public.lead_distribution_assignments to authenticated;

alter table public.distribution_queues enable row level security;
alter table public.distribution_queue_members enable row level security;
alter table public.distribution_queue_teams enable row level security;
alter table public.distribution_queue_exclusions enable row level security;
alter table public.agent_presence enable row level security;
alter table public.lead_distribution_assignments enable row level security;

create policy "organization members view assigned distribution queues"
  on public.distribution_queues for select to authenticated
  using (
    organization_id = public.current_org_id()
    and (
      public.has_module_permission(organization_id, 'teams', 'administer')
      or exists (select 1 from public.distribution_queue_members m where m.queue_id = id and m.profile_id = auth.uid())
      or exists (
        select 1 from public.distribution_queue_teams qt
        join public.profiles p on p.team_id = qt.team_id and p.id = auth.uid()
        where qt.queue_id = id
      )
    )
  );
create policy "authorized managers manage distribution queues"
  on public.distribution_queues for all to authenticated
  using (organization_id = public.current_org_id() and public.has_module_permission(organization_id, 'teams', 'administer'))
  with check (organization_id = public.current_org_id() and public.has_module_permission(organization_id, 'teams', 'administer'));

create policy "organization members view queue membership"
  on public.distribution_queue_members for select to authenticated
  using (organization_id = public.current_org_id());
create policy "authorized managers manage queue membership"
  on public.distribution_queue_members for all to authenticated
  using (organization_id = public.current_org_id() and public.has_module_permission(organization_id, 'teams', 'administer'))
  with check (
    organization_id = public.current_org_id()
    and public.has_module_permission(organization_id, 'teams', 'administer')
    and exists (
      select 1 from public.distribution_queues q
    where q.id = distribution_queue_members.queue_id
      and q.organization_id = distribution_queue_members.organization_id
    )
    and exists (
      select 1 from public.profiles p
    where p.id = distribution_queue_members.profile_id
      and p.organization_id = distribution_queue_members.organization_id
    )
  );

create policy "organization members view queue teams"
  on public.distribution_queue_teams for select to authenticated
  using (organization_id = public.current_org_id());
create policy "authorized managers manage queue teams"
  on public.distribution_queue_teams for all to authenticated
  using (organization_id = public.current_org_id() and public.has_module_permission(organization_id, 'teams', 'administer'))
  with check (
    organization_id = public.current_org_id()
    and public.has_module_permission(organization_id, 'teams', 'administer')
    and exists (
      select 1 from public.distribution_queues q
      where q.id = distribution_queue_teams.queue_id
        and q.organization_id = distribution_queue_teams.organization_id
    )
    and exists (
      select 1 from public.teams t
      where t.id = distribution_queue_teams.team_id
        and t.organization_id = distribution_queue_teams.organization_id
    )
  );

create policy "authorized managers manage queue exclusions"
  on public.distribution_queue_exclusions for all to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission(organization_id, 'teams', 'administer')
  )
  with check (
    organization_id = public.current_org_id()
    and public.has_module_permission(organization_id, 'teams', 'administer')
    and exists (
      select 1 from public.distribution_queues q
      where q.id = distribution_queue_exclusions.queue_id
        and q.organization_id = distribution_queue_exclusions.organization_id
    )
    and (
      profile_id is null
      or exists (
        select 1 from public.profiles p
        where p.id = distribution_queue_exclusions.profile_id
          and p.organization_id = distribution_queue_exclusions.organization_id
      )
    )
  );
create policy "organization members read presence"
  on public.agent_presence for select to authenticated
  using (organization_id = public.current_org_id());
create policy "members read own or assigned lead distribution"
  on public.lead_distribution_assignments for select to authenticated
  using (
    organization_id = public.current_org_id()
    and (
      assigned_to = auth.uid()
      or public.has_module_permission(organization_id, 'teams', 'administer')
    )
  );

create trigger audit_distribution_queues after insert or update or delete on public.distribution_queues
  for each row execute function public.audit_row_change();
create trigger audit_distribution_members after insert or update or delete on public.distribution_queue_members
  for each row execute function public.audit_row_change();
create trigger audit_distribution_queue_teams after insert or update or delete on public.distribution_queue_teams
  for each row execute function public.audit_row_change();
create trigger audit_distribution_assignments after insert or update or delete on public.lead_distribution_assignments
  for each row execute function public.audit_row_change();
create trigger audit_agent_presence after insert or update or delete on public.agent_presence
  for each row execute function public.audit_row_change();

create or replace function public.distribution_queue_is_open(target_queue public.distribution_queues)
returns boolean
language plpgsql
stable
set search_path = public
as $$
declare
  local_time timestamp;
begin
  if target_queue.always_open then return true; end if;
  if not exists (select 1 from pg_timezone_names where name = target_queue.timezone) then
    return false;
  end if;
  local_time := now() at time zone target_queue.timezone;
  return extract(isodow from local_time)::smallint = any(target_queue.open_days)
    and local_time::time >= target_queue.opens_at
    and local_time::time < target_queue.closes_at;
end;
$$;

create or replace function public.save_distribution_queue(queue_data jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  organization uuid := public.current_org_id();
  actor uuid := auth.uid();
  queue_uuid uuid := nullif(queue_data->>'id', '')::uuid;
  fallback_uuid uuid := nullif(queue_data->>'fallback_queue_id', '')::uuid;
  channels text[];
  roles public.app_role[];
  member_count integer;
  team_count integer;
  exclusion_count integer;
begin
  if actor is null or organization is null
    or not public.has_module_permission(organization, 'teams', 'administer') then
    raise exception 'Queue administrator permission required';
  end if;
  if length(trim(coalesce(queue_data->>'name', ''))) = 0 then
    raise exception 'Queue name is required';
  end if;
  if not exists (
    select 1 from pg_timezone_names
    where name = coalesce(queue_data->>'timezone', 'America/Sao_Paulo')
  ) then
    raise exception 'Invalid queue timezone';
  end if;
  if fallback_uuid = queue_uuid then raise exception 'A queue cannot be its own fallback'; end if;

  select coalesce(array_agg(value), '{}') into channels
    from jsonb_array_elements_text(coalesce(queue_data->'source_channels', '[]'::jsonb)) as channel(value);
  select coalesce(array_agg(value::public.app_role), '{}') into roles
    from jsonb_array_elements_text(coalesce(queue_data->'excluded_roles', '[]'::jsonb)) as role_name(value);

  select count(*) into member_count
    from jsonb_to_recordset(coalesce(queue_data->'members', '[]'::jsonb))
      as member_item(profile_id uuid, weight integer, max_active integer, max_daily_leads integer)
    join public.profiles p on p.id = member_item.profile_id and p.organization_id = organization;
  if member_count <> jsonb_array_length(coalesce(queue_data->'members', '[]'::jsonb)) then
    raise exception 'Queue members must belong to this organization';
  end if;
  select count(*) into team_count
    from jsonb_array_elements_text(coalesce(queue_data->'team_ids', '[]'::jsonb)) as team_id(value)
    join public.teams t on t.id = team_id.value::uuid and t.organization_id = organization;
  if team_count <> jsonb_array_length(coalesce(queue_data->'team_ids', '[]'::jsonb)) then
    raise exception 'Queue teams must belong to this organization';
  end if;
  select count(*) into exclusion_count
    from jsonb_array_elements_text(coalesce(queue_data->'excluded_profile_ids', '[]'::jsonb)) as profile_id(value)
    join public.profiles p on p.id = profile_id.value::uuid and p.organization_id = organization;
  if exclusion_count <> jsonb_array_length(coalesce(queue_data->'excluded_profile_ids', '[]'::jsonb)) then
    raise exception 'Excluded users must belong to this organization';
  end if;
  if coalesce(queue_data->>'status', 'active') = 'active'
    and coalesce(queue_data->>'scope', 'negotiation') = 'negotiation'
    and not exists (
      select 1 from public.profiles p
      where p.organization_id = organization and p.active
        and p.role <> all(roles)
        and not (p.id = any(coalesce((
          select array_agg(value::uuid)
          from jsonb_array_elements_text(coalesce(queue_data->'excluded_profile_ids', '[]'::jsonb)) as excluded(value)
        ), '{}')))
        and (
          exists (
            select 1 from jsonb_to_recordset(coalesce(queue_data->'members', '[]'::jsonb))
              as member_item(profile_id uuid)
            where member_item.profile_id = p.id
          )
          or exists (
            select 1 from jsonb_array_elements_text(coalesce(queue_data->'team_ids', '[]'::jsonb)) as team_id(value)
            where team_id.value::uuid = p.team_id
          )
        )
    ) then
    raise exception 'An active negotiation queue requires at least one active, non-excluded member';
  end if;

  if fallback_uuid is not null and not exists (
    select 1 from public.distribution_queues q
    where q.id = fallback_uuid and q.organization_id = organization
  ) then
    raise exception 'Fallback queue must belong to this organization';
  end if;

  if queue_uuid is null then
    insert into public.distribution_queues (
      organization_id, name, description, scope, status, trigger_mode, strategy,
      acceptance_mode, acceptance_seconds, maximum_attempts, priority,
      source_channels, excluded_roles, criteria, settings, always_open,
      timezone, open_days, opens_at, closes_at, fallback_queue_id, created_by
    ) values (
      organization, trim(queue_data->>'name'), coalesce(queue_data->>'description', ''),
      coalesce(queue_data->>'scope', 'negotiation'), coalesce(queue_data->>'status', 'active'),
      coalesce(queue_data->>'trigger_mode', 'channel'), coalesce(queue_data->>'strategy', 'round_robin'),
      coalesce(queue_data->>'acceptance_mode', 'automatic'),
      coalesce((queue_data->>'acceptance_seconds')::integer, 300),
      coalesce((queue_data->>'maximum_attempts')::integer, 3),
      coalesce((queue_data->>'priority')::integer, 100),
      channels, roles, coalesce(queue_data->'criteria', '{}'::jsonb),
      coalesce(queue_data->'settings', '{"exclude_manual":false,"require_check_in":true}'::jsonb),
      coalesce((queue_data->>'always_open')::boolean, true),
      coalesce(queue_data->>'timezone', 'America/Sao_Paulo'),
      coalesce((select array_agg(open_day.value::smallint) from jsonb_array_elements_text(coalesce(queue_data->'open_days', '[1,2,3,4,5,6,7]'::jsonb)) as open_day(value)), '{1,2,3,4,5,6,7}'),
      coalesce((queue_data->>'opens_at')::time, '00:00'),
      coalesce((queue_data->>'closes_at')::time, '23:59'),
      fallback_uuid, actor
    ) returning id into queue_uuid;
  else
    update public.distribution_queues set
      name = trim(queue_data->>'name'),
      description = coalesce(queue_data->>'description', ''),
      scope = coalesce(queue_data->>'scope', 'negotiation'),
      status = coalesce(queue_data->>'status', 'active'),
      trigger_mode = coalesce(queue_data->>'trigger_mode', 'channel'),
      strategy = coalesce(queue_data->>'strategy', 'round_robin'),
      acceptance_mode = coalesce(queue_data->>'acceptance_mode', 'automatic'),
      acceptance_seconds = coalesce((queue_data->>'acceptance_seconds')::integer, 300),
      maximum_attempts = coalesce((queue_data->>'maximum_attempts')::integer, 3),
      priority = coalesce((queue_data->>'priority')::integer, 100),
      source_channels = channels,
      excluded_roles = roles,
      criteria = coalesce(queue_data->'criteria', '{}'::jsonb),
      settings = coalesce(queue_data->'settings', '{"exclude_manual":false,"require_check_in":true}'::jsonb),
      always_open = coalesce((queue_data->>'always_open')::boolean, true),
      timezone = coalesce(queue_data->>'timezone', 'America/Sao_Paulo'),
      open_days = coalesce((select array_agg(open_day.value::smallint) from jsonb_array_elements_text(coalesce(queue_data->'open_days', '[1,2,3,4,5,6,7]'::jsonb)) as open_day(value)), '{1,2,3,4,5,6,7}'),
      opens_at = coalesce((queue_data->>'opens_at')::time, '00:00'),
      closes_at = coalesce((queue_data->>'closes_at')::time, '23:59'),
      fallback_queue_id = fallback_uuid,
      updated_at = now()
    where id = queue_uuid and organization_id = organization;
    if not found then raise exception 'Queue not found'; end if;
  end if;

  delete from public.distribution_queue_members where queue_id = queue_uuid;
  insert into public.distribution_queue_members (queue_id, organization_id, profile_id, weight, max_active, max_daily_leads)
    select queue_uuid, organization, member_item.profile_id, coalesce(member_item.weight, 1),
      member_item.max_active, member_item.max_daily_leads
    from jsonb_to_recordset(coalesce(queue_data->'members', '[]'::jsonb))
      as member_item(profile_id uuid, weight integer, max_active integer, max_daily_leads integer);

  delete from public.distribution_queue_teams where queue_id = queue_uuid;
  insert into public.distribution_queue_teams (queue_id, organization_id, team_id)
    select queue_uuid, organization, team_id.value::uuid
    from jsonb_array_elements_text(coalesce(queue_data->'team_ids', '[]'::jsonb)) as team_id(value);

  delete from public.distribution_queue_exclusions where queue_id = queue_uuid;
  insert into public.distribution_queue_exclusions (queue_id, organization_id, profile_id)
    select queue_uuid, organization, profile_id.value::uuid
    from jsonb_array_elements_text(coalesce(queue_data->'excluded_profile_ids', '[]'::jsonb)) as profile_id(value);
  insert into public.distribution_queue_exclusions (queue_id, organization_id, role)
    select queue_uuid, organization, role_name.value::public.app_role
    from jsonb_array_elements_text(coalesce(queue_data->'excluded_roles', '[]'::jsonb)) as role_name(value);

  return queue_uuid;
end;
$$;

create or replace function public.queue_eligible_members(target_queue uuid, target_client uuid, excluded_profiles uuid[] default '{}')
returns table (profile_id uuid, weight integer, active_load bigint, last_assigned_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, max(coalesce(m.weight, 1))::integer,
    (select count(*) from public.deals d
      where d.organization_id = q.organization_id
        and d.broker_id = p.id
        and lower(d.stage) not in ('fechamento', 'perdido', 'desistência', 'desistencia', 'fechado', 'ganho', 'won', 'lost', 'closed'))
    + (select count(*) from public.lead_distribution_assignments a
      join public.clients c on c.id = a.client_id
      where a.organization_id = q.organization_id and a.assigned_to = p.id
        and a.status = 'pending'
        and lower(c.stage) not in ('perdido', 'desistência', 'desistencia', 'fechado', 'ganho', 'won', 'lost', 'closed'))
    + (select count(*) from public.lead_distribution_assignments a
      join public.clients c on c.id = a.client_id
      where a.organization_id = q.organization_id and a.assigned_to = p.id
        and a.status = 'accepted'
        and lower(c.stage) not in ('perdido', 'desistência', 'desistencia', 'fechado', 'ganho', 'won', 'lost', 'closed')
        and not exists (
          select 1 from public.deals d
          where d.organization_id = q.organization_id and d.client_id = c.id
            and lower(d.stage) not in ('fechamento', 'perdido', 'desistência', 'desistencia', 'fechado', 'ganho', 'won', 'lost', 'closed')
        )) as active_load,
    (select max(a.created_at) from public.lead_distribution_assignments a
      where a.queue_id = q.id and a.assigned_to = p.id) as last_assigned_at
  from public.distribution_queues q
  join public.profiles p on p.organization_id = q.organization_id and p.active
  join public.agent_presence ap on ap.organization_id = q.organization_id
    and ap.profile_id = p.id and ap.status = 'available'
    and ap.checked_in_at is not null and ap.checked_out_at is null
  left join public.distribution_queue_members m on m.queue_id = q.id and m.profile_id = p.id
  where q.id = target_queue
    and q.status = 'active'
    and public.distribution_queue_is_open(q)
    and (m.profile_id is not null or exists (
      select 1 from public.distribution_queue_teams qt
      where qt.queue_id = q.id and qt.team_id = p.team_id
    ))
    and not (p.id = any(coalesce(excluded_profiles, '{}')))
    and p.role <> all(q.excluded_roles)
    and not exists (
      select 1 from public.distribution_queue_exclusions x
      where x.queue_id = q.id and (x.profile_id = p.id or x.role = p.role)
    )
    and (
      coalesce((q.settings->>'require_check_in')::boolean, true) = false
      or (ap.checked_in_at is not null and ap.checked_out_at is null)
    )
    and (
      coalesce((q.settings->>'require_team_presence')::boolean, false) = false
      or p.team_id is not null
    )
    and (
      m.max_active is null
      or (select count(*) from public.deals d
        where d.organization_id = q.organization_id and d.broker_id = p.id
          and lower(d.stage) not in ('fechamento', 'perdido', 'desistência', 'desistencia', 'fechado', 'ganho', 'won', 'lost', 'closed'))
        + (select count(*) from public.lead_distribution_assignments a
          join public.clients c on c.id = a.client_id
          where a.organization_id = q.organization_id and a.assigned_to = p.id
            and a.status = 'pending'
            and lower(c.stage) not in ('perdido', 'desistência', 'desistencia', 'fechado', 'ganho', 'won', 'lost', 'closed'))
        + (select count(*) from public.lead_distribution_assignments a
          join public.clients c on c.id = a.client_id
          where a.organization_id = q.organization_id and a.assigned_to = p.id
            and a.status = 'accepted'
            and lower(c.stage) not in ('perdido', 'desistência', 'desistencia', 'fechado', 'ganho', 'won', 'lost', 'closed')
            and not exists (
              select 1 from public.deals d
              where d.organization_id = q.organization_id and d.client_id = c.id
                and lower(d.stage) not in ('fechamento', 'perdido', 'desistência', 'desistencia', 'fechado', 'ganho', 'won', 'lost', 'closed')
            )) < m.max_active
    )
    and (
      m.max_daily_leads is null
      or (select count(*) from public.lead_distribution_assignments a
        where a.queue_id = q.id and a.assigned_to = p.id
          and a.status in ('pending', 'accepted', 'declined', 'expired')
          and a.offered_at >= date_trunc('day', now())) < m.max_daily_leads
    )
    and not exists (
      select 1 from public.lead_distribution_assignments previous
      where previous.client_id = target_client
        and previous.assigned_to = p.id
        and previous.status in ('pending', 'accepted', 'declined', 'expired')
    )
  group by q.id, q.organization_id, p.id, m.weight;
$$;

create or replace function public.distribute_client_lead(
  target_client uuid,
  target_queue uuid default null,
  manual_assignee uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  lead public.clients%rowtype;
  q public.distribution_queues%rowtype;
  queue_id uuid;
  visited uuid[] := '{}';
  chosen uuid;
  candidate_count bigint;
  weight_total bigint;
  cursor_value bigint;
  attempt_value integer;
  assignment_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;

  select * into lead from public.clients
    where id = target_client and organization_id = public.current_org_id()
    for update;
  if lead.id is null then raise exception 'Lead not found'; end if;
  if not (
    public.has_module_permission(public.current_org_id(), 'clients', 'create')
    or public.has_module_permission(public.current_org_id(), 'clients', 'edit')
    or public.has_module_permission(public.current_org_id(), 'teams', 'administer')
    or exists (
      select 1 from public.lead_distribution_assignments a
      where a.client_id = lead.id and a.assigned_to = auth.uid() and a.status = 'declined'
    )
  ) then
    raise exception 'Not authorized to distribute leads';
  end if;
  if target_queue is not null and not public.has_module_permission(public.current_org_id(), 'teams', 'administer')
    and not exists (
      select 1 from public.distribution_queue_members m
      where m.queue_id = target_queue and m.profile_id = auth.uid()
      union all
      select 1 from public.distribution_queue_teams qt
      join public.profiles p on p.team_id = qt.team_id and p.id = auth.uid()
      where qt.queue_id = target_queue
    ) then
    raise exception 'Not authorized to use this queue';
  end if;
  if manual_assignee is not null
    and not public.has_module_permission(public.current_org_id(), 'teams', 'administer') then
    raise exception 'Only a queue administrator can assign a specific member';
  end if;
  if lower(lead.stage) in ('fechado', 'perdido', 'ganho', 'won', 'lost', 'closed') then
    raise exception 'Closed leads cannot be distributed; reopen the lead first';
  end if;

  if exists (
    select 1 from public.lead_distribution_assignments
    where client_id = lead.id and status in ('pending', 'accepted')
  ) then
    return jsonb_build_object('status', lead.distribution_status, 'reason', 'Lead already has an active assignment');
  end if;

  if target_queue is null then
    select id into queue_id
      from public.distribution_queues
      where organization_id = lead.organization_id
        and scope = 'negotiation'
        and status = 'active'
        and trigger_mode = 'channel'
        and (cardinality(source_channels) = 0 or lead.origin = any(source_channels))
        and (not coalesce((settings->>'exclude_manual')::boolean, false) or lead.creation_method <> 'manual')
        and (not (criteria ? 'origins') or coalesce(criteria->'origins', '[]'::jsonb) = '[]'::jsonb or criteria->'origins' ? lead.origin)
        and (not (criteria ? 'neighborhoods') or coalesce(criteria->'neighborhoods', '[]'::jsonb) = '[]'::jsonb or criteria->'neighborhoods' ? lead.neighborhood)
      order by priority desc, created_at, id
      limit 1;
  else
    queue_id := target_queue;
  end if;

  while queue_id is not null and not (queue_id = any(visited)) and cardinality(visited) < 10 loop
    visited := array_append(visited, queue_id);
    select * into q from public.distribution_queues
      where id = queue_id and organization_id = lead.organization_id
      for update;
    if q.id is null then exit; end if;
    if q.status <> 'active' or q.scope <> 'negotiation'
      or (target_queue is null and q.trigger_mode <> 'channel')
      or not public.distribution_queue_is_open(q) then
      queue_id := q.fallback_queue_id;
      continue;
    end if;
    if target_queue is null and (q.settings->>'exclude_manual')::boolean is true and lead.creation_method = 'manual' then
      queue_id := q.fallback_queue_id;
      continue;
    end if;
    if (coalesce(q.criteria->'origins', '[]'::jsonb) <> '[]'::jsonb and not (q.criteria->'origins' ? lead.origin))
      or (coalesce(q.criteria->'neighborhoods', '[]'::jsonb) <> '[]'::jsonb and not (q.criteria->'neighborhoods' ? lead.neighborhood)) then
      queue_id := q.fallback_queue_id;
      continue;
    end if;

    perform ap.profile_id
      from public.agent_presence ap
      join public.profiles p on p.id = ap.profile_id and p.organization_id = lead.organization_id and p.active
      where ap.organization_id = lead.organization_id
        and (
          exists (
            select 1 from public.distribution_queue_members m
            where m.queue_id = q.id and m.profile_id = p.id
          )
          or exists (
            select 1 from public.distribution_queue_teams qt
            where qt.queue_id = q.id and qt.team_id = p.team_id
          )
        )
      order by ap.profile_id
      for update of ap;

    if q.strategy = 'manual' and manual_assignee is null then
      update public.clients set distribution_status = 'unassigned', distribution_queue_id = q.id where id = lead.id;
      return jsonb_build_object('status', 'unassigned', 'queue_id', q.id, 'reason', 'This queue requires a manual assignee');
    end if;

    select count(*) into candidate_count
      from public.queue_eligible_members(q.id, lead.id) eligible
      where manual_assignee is null or eligible.profile_id = manual_assignee;
    if candidate_count = 0 then
      queue_id := q.fallback_queue_id;
      continue;
    end if;

    select round_robin_cursor into cursor_value from public.distribution_queues where id = q.id;
    if manual_assignee is not null then
      select profile_id into chosen from public.queue_eligible_members(q.id, lead.id)
        where profile_id = manual_assignee limit 1;
    elsif q.strategy = 'least_load' then
      select profile_id into chosen from public.queue_eligible_members(q.id, lead.id)
        order by active_load, last_assigned_at nulls first, profile_id limit 1;
    elsif q.strategy = 'weighted' then
      select sum(weight) into weight_total from public.queue_eligible_members(q.id, lead.id);
      select profile_id into chosen
        from (
          select profile_id, weight, sum(weight) over (order by profile_id) as cumulative_weight
          from public.queue_eligible_members(q.id, lead.id)
        ) weighted
        where weighted.cumulative_weight > (cursor_value % weight_total)
        order by weighted.profile_id limit 1;
    else
      select profile_id into chosen from public.queue_eligible_members(q.id, lead.id)
        order by profile_id
        offset (cursor_value % candidate_count) limit 1;
    end if;

    update public.distribution_queues
      set round_robin_cursor = round_robin_cursor + 1, updated_at = now()
      where id = q.id;
    select coalesce(max(attempt_number), 0) + 1 into attempt_value
      from public.lead_distribution_assignments where client_id = lead.id;
    if attempt_value > q.maximum_attempts then
      queue_id := q.fallback_queue_id;
      continue;
    end if;

    insert into public.lead_distribution_assignments (
      organization_id, client_id, queue_id, assigned_to, assigned_by, status,
      attempt_number, expires_at
    ) values (
      lead.organization_id, lead.id, q.id, chosen, auth.uid(),
      case when q.acceptance_mode = 'automatic' then 'accepted' else 'pending' end,
      attempt_value,
      case when q.acceptance_mode = 'timed' then now() + make_interval(secs => q.acceptance_seconds) else null end
    ) returning id into assignment_id;

    update public.clients set
      distribution_queue_id = q.id,
      distribution_status = case when q.acceptance_mode = 'automatic' then 'accepted' else 'offered' end,
      assigned_to = case when q.acceptance_mode = 'automatic' then chosen else null end
    where id = lead.id;
    if q.acceptance_mode = 'automatic' then
      update public.deals d set broker_id = chosen, broker_name = p.full_name
        from public.profiles p
        where p.id = chosen and d.organization_id = lead.organization_id
          and d.client_id = lead.id and d.broker_id is null;
    end if;

    return jsonb_build_object(
      'status', case when q.acceptance_mode = 'automatic' then 'accepted' else 'offered' end,
      'assignment_id', assignment_id, 'queue_id', q.id, 'assigned_to', chosen, 'attempt', attempt_value
    );
  end loop;

  update public.clients set
    distribution_status = 'unassigned',
    distribution_queue_id = case when cardinality(visited) > 0 then visited[cardinality(visited)] else distribution_queue_id end
  where id = lead.id;
  return jsonb_build_object('status', 'unassigned', 'reason', 'No eligible queue member or fallback was available');
end;
$$;

create or replace function public.accept_lead_distribution(target_assignment uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  assignment public.lead_distribution_assignments%rowtype;
begin
  select * into assignment from public.lead_distribution_assignments
    where id = target_assignment and organization_id = public.current_org_id()
    for update;
  if assignment.id is null or assignment.assigned_to <> auth.uid() or assignment.status <> 'pending' then
    raise exception 'Pending assignment not found for this user';
  end if;
  if exists (
    select 1 from public.clients c
    where c.id = assignment.client_id
      and lower(c.stage) in ('fechado', 'perdido', 'ganho', 'won', 'lost', 'closed')
  ) then
    update public.lead_distribution_assignments
      set status = 'expired', responded_at = now(), response_note = 'Lead closed before acceptance'
      where id = assignment.id;
    update public.clients set distribution_status = 'expired'
      where id = assignment.client_id;
    return 'expired';
  end if;
  if assignment.expires_at <= now() then
    update public.lead_distribution_assignments
      set status = 'expired', responded_at = now(), response_note = 'Acceptance deadline passed'
      where id = assignment.id;
    update public.clients set distribution_status = 'expired'
      where id = assignment.client_id;
    return 'expired';
  end if;
  update public.lead_distribution_assignments
    set status = 'accepted', responded_at = now()
    where id = assignment.id;
  update public.clients set assigned_to = auth.uid(), distribution_status = 'accepted'
    where id = assignment.client_id;
  update public.deals d set broker_id = assignment.assigned_to, broker_name = p.full_name
    from public.profiles p
    where p.id = assignment.assigned_to and d.organization_id = assignment.organization_id
      and d.client_id = assignment.client_id and d.broker_id is null;
  return 'accepted';
end;
$$;

create or replace function public.decline_lead_distribution(target_assignment uuid, reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  assignment public.lead_distribution_assignments%rowtype;
begin
  if length(trim(coalesce(reason, ''))) = 0 then raise exception 'A decline reason is required'; end if;
  select * into assignment from public.lead_distribution_assignments
    where id = target_assignment and organization_id = public.current_org_id()
    for update;
  if assignment.id is null or assignment.assigned_to <> auth.uid() or assignment.status <> 'pending' then
    raise exception 'Pending assignment not found for this user';
  end if;
  update public.lead_distribution_assignments
    set status = 'declined', responded_at = now(), response_note = trim(reason)
    where id = assignment.id;
  if exists (
    select 1 from public.clients c
    where c.id = assignment.client_id
      and lower(c.stage) in ('fechado', 'perdido', 'ganho', 'won', 'lost', 'closed')
  ) then
    update public.clients set distribution_status = 'expired' where id = assignment.client_id;
    return jsonb_build_object('status', 'unassigned', 'reason', 'The lead was closed before redistribution');
  end if;
  update public.clients set distribution_status = 'declined' where id = assignment.client_id;
  return public.distribute_client_lead(assignment.client_id, assignment.queue_id);
end;
$$;

create or replace function public.update_agent_presence(next_status text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  organization uuid := public.current_org_id();
begin
  if next_status not in ('available', 'busy', 'unavailable', 'absent', 'break', 'offline') then
    raise exception 'Invalid presence status';
  end if;
  if organization is null or auth.uid() is null then raise exception 'Authenticated organization member required'; end if;
  insert into public.agent_presence (organization_id, profile_id, status, checked_in_at, checked_out_at, updated_at)
  values (
    organization, auth.uid(), next_status,
    case when next_status = 'offline' then null else now() end,
    case when next_status = 'offline' then now() else null end,
    now()
  )
  on conflict (organization_id, profile_id) do update set
    status = excluded.status,
    checked_in_at = case when excluded.status = 'offline' then agent_presence.checked_in_at else now() end,
    checked_out_at = case when excluded.status = 'offline' then now() else null end,
    updated_at = now();
end;
$$;

create or replace function public.get_distribution_queue_health()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  organization uuid := public.current_org_id();
  health jsonb;
begin
  if auth.uid() is null or organization is null
    or not (
      public.has_module_permission(organization, 'clients', 'view')
      or public.has_module_permission(organization, 'teams', 'view')
      or public.has_module_permission(organization, 'teams', 'administer')
    ) then
    raise exception 'Not authorized to view distribution health';
  end if;

  select jsonb_build_object(
    'pending', (
      select count(*) from public.clients c
      where c.organization_id = organization
        and c.distribution_status in ('unassigned', 'offered', 'expired', 'declined')
        and lower(c.stage) not in ('fechado', 'perdido', 'ganho', 'won', 'lost', 'closed')
    ),
    'available', (
      select count(*) from public.agent_presence ap
      join public.profiles p on p.id = ap.profile_id and p.organization_id = organization and p.active
      where ap.organization_id = organization and ap.status = 'available'
        and ap.checked_in_at is not null and ap.checked_out_at is null
    ),
    'absent', (
      select count(*) from public.profiles p
      where p.organization_id = organization and p.active
        and not exists (
          select 1 from public.agent_presence ap
          where ap.organization_id = organization and ap.profile_id = p.id
            and ap.status = 'available' and ap.checked_in_at is not null and ap.checked_out_at is null
        )
    ),
    'accepted_7d', (
      select count(*) from public.lead_distribution_assignments a
      where a.organization_id = organization and a.status = 'accepted'
        and a.created_at >= now() - interval '7 days'
    ),
    'queues', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', q.id,
        'member_count', (
          select count(distinct p.id) from public.profiles p
          where p.organization_id = organization and p.active
            and (exists (
              select 1 from public.distribution_queue_members m
              where m.queue_id = q.id and m.profile_id = p.id
            ) or exists (
              select 1 from public.distribution_queue_teams qt
              where qt.queue_id = q.id and qt.team_id = p.team_id
            ))
        ),
        'available_count', (select count(*) from public.queue_eligible_members(q.id, null::uuid)),
        'pending_count', (
          select count(*) from public.clients c
          where c.organization_id = organization and c.distribution_queue_id = q.id
            and c.distribution_status in ('unassigned', 'offered', 'expired', 'declined')
            and lower(c.stage) not in ('fechado', 'perdido', 'ganho', 'won', 'lost', 'closed')
        ),
        'accepted_count', (
          select count(*) from public.lead_distribution_assignments a
          where a.organization_id = organization and a.queue_id = q.id and a.status = 'accepted'
        ),
        'acceptance_rate', (
          select case when count(*) filter (where a.status in ('accepted', 'declined', 'expired')) = 0 then 0
            else round(100.0 * count(*) filter (where a.status = 'accepted')
              / count(*) filter (where a.status in ('accepted', 'declined', 'expired'))) end
          from public.lead_distribution_assignments a
          where a.organization_id = organization and a.queue_id = q.id
        ),
        'last_activity', (
          select max(a.offered_at) from public.lead_distribution_assignments a
          where a.organization_id = organization and a.queue_id = q.id
        )
      ) order by q.priority desc, q.created_at, q.id)
      from public.distribution_queues q
      where q.organization_id = organization
        and (
          public.has_module_permission(organization, 'teams', 'administer')
          or exists (
            select 1 from public.distribution_queue_members m
            where m.queue_id = q.id and m.profile_id = auth.uid()
          )
          or exists (
            select 1 from public.distribution_queue_teams qt
            join public.profiles p on p.team_id = qt.team_id and p.id = auth.uid()
            where qt.queue_id = q.id
          )
        )
    ), '[]'::jsonb)
  ) into health;
  return health;
end;
$$;

create or replace function public.process_expired_lead_distributions()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  expired record;
  processed integer := 0;
begin
  if not public.has_module_permission(public.current_org_id(), 'teams', 'administer') then
    raise exception 'Queue administrator permission required';
  end if;
  for expired in
    select id, client_id, queue_id from public.lead_distribution_assignments
    where organization_id = public.current_org_id()
      and resolution_processed_at is null
      and (
        (status = 'pending' and expires_at <= now())
        or (status = 'expired' and response_note = 'Acceptance deadline passed')
      )
    order by expires_at
    for update
  loop
    update public.lead_distribution_assignments
      set status = 'expired', responded_at = coalesce(responded_at, now()),
        response_note = 'Acceptance deadline passed', resolution_processed_at = now()
      where id = expired.id;
    update public.clients set distribution_status = 'expired' where id = expired.client_id;
    if not exists (
      select 1 from public.clients c
      where c.id = expired.client_id
        and lower(c.stage) in ('fechado', 'perdido', 'ganho', 'won', 'lost', 'closed')
    ) then
      perform public.distribute_client_lead(expired.client_id, expired.queue_id);
    end if;
    processed := processed + 1;
  end loop;
  return processed;
end;
$$;

revoke all on function public.distribution_queue_is_open(public.distribution_queues) from public, anon, authenticated;
revoke all on function public.save_distribution_queue(jsonb) from public, anon;
revoke all on function public.queue_eligible_members(uuid, uuid, uuid[]) from public, anon, authenticated;
revoke all on function public.distribute_client_lead(uuid, uuid, uuid) from public, anon;
revoke all on function public.accept_lead_distribution(uuid) from public, anon;
revoke all on function public.decline_lead_distribution(uuid, text) from public, anon;
revoke all on function public.update_agent_presence(text) from public, anon;
revoke all on function public.get_distribution_queue_health() from public, anon;
revoke all on function public.process_expired_lead_distributions() from public, anon;
grant execute on function public.distribute_client_lead(uuid, uuid, uuid) to authenticated;
grant execute on function public.save_distribution_queue(jsonb) to authenticated;
grant execute on function public.accept_lead_distribution(uuid) to authenticated;
grant execute on function public.decline_lead_distribution(uuid, text) to authenticated;
grant execute on function public.update_agent_presence(text) to authenticated;
grant execute on function public.get_distribution_queue_health() to authenticated;
grant execute on function public.process_expired_lead_distributions() to authenticated;
