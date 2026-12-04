create table public.user_tab_access (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  tab_key text not null check (tab_key in (
    'overview', 'properties', 'clients', 'deals', 'agenda', 'messages',
    'assistant', 'alerts', 'queues', 'automations', 'analytics', 'marketing',
    'teams', 'access_requests', 'settings'
  )),
  can_access boolean not null default true,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (organization_id, profile_id, tab_key)
);

alter table public.user_tab_access enable row level security;
grant select, insert, update, delete on public.user_tab_access to authenticated;

create policy "members read own tab access"
  on public.user_tab_access for select to authenticated
  using (
    organization_id = public.current_org_id()
    and (profile_id = auth.uid() or public.is_org_admin(organization_id))
  );
create policy "admins manage tab access"
  on public.user_tab_access for all to authenticated
  using (organization_id = public.current_org_id() and public.is_org_admin(organization_id))
  with check (
    organization_id = public.current_org_id()
    and public.is_org_admin(organization_id)
    and exists (
      select 1 from public.profiles p
      where p.id = profile_id and p.organization_id = organization_id
    )
    and (
      tab_key <> 'settings'
      or can_access
      or not exists (
        select 1 from public.profiles p
        where p.id = profile_id
          and p.organization_id = organization_id
          and p.role in ('ceo', 'admin')
      )
    )
    and (updated_by is null or updated_by = auth.uid())
  );

create table public.crm_automations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  automation_key text not null check (automation_key in (
    'visit_task_advances_deal',
    'proposal_task_advances_deal',
    'new_lead_first_contact_task',
    'qualified_client_next_step_task'
  )),
  enabled boolean not null default false,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (organization_id, automation_key)
);

alter table public.crm_automations enable row level security;
grant select, insert, update, delete on public.crm_automations to authenticated;

create policy "members read organization automations"
  on public.crm_automations for select to authenticated
  using (organization_id = public.current_org_id());
create policy "admins manage organization automations"
  on public.crm_automations for all to authenticated
  using (organization_id = public.current_org_id() and public.is_org_admin(organization_id))
  with check (
    organization_id = public.current_org_id()
    and public.is_org_admin(organization_id)
    and (updated_by is null or updated_by = auth.uid())
  );

create or replace function public.apply_deal_crm_automations()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.tasks is not distinct from old.tasks
     or jsonb_typeof(coalesce(new.tasks, '[]'::jsonb)) <> 'array' then
    return new;
  end if;

  if new.stage = 'Qualificação'
     and exists (
       select 1 from public.crm_automations a
       where a.organization_id = new.organization_id
         and a.automation_key = 'visit_task_advances_deal'
         and a.enabled
     )
     and exists (
       select 1
       from jsonb_array_elements(coalesce(new.tasks, '[]'::jsonb)) task
       where task ->> 'type' = 'Agendar visita'
         and task ->> 'id' is not null
         and not exists (
           select 1
           from jsonb_array_elements(coalesce(old.tasks, '[]'::jsonb)) previous_task
           where previous_task ->> 'id' = task ->> 'id'
         )
     ) then
    new.stage := 'Visita';
    new.history := coalesce(new.history, '[]'::jsonb) || jsonb_build_array(
      'Automação: etapa alterada para Visita após agendamento em ' ||
      to_char(now() at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI')
    );
  elsif new.stage in ('Qualificação', 'Visita')
     and exists (
       select 1 from public.crm_automations a
       where a.organization_id = new.organization_id
         and a.automation_key = 'proposal_task_advances_deal'
         and a.enabled
     )
     and exists (
       select 1
       from jsonb_array_elements(coalesce(new.tasks, '[]'::jsonb)) task
       where task ->> 'type' = 'Proposta'
         and task ->> 'id' is not null
         and not exists (
           select 1
           from jsonb_array_elements(coalesce(old.tasks, '[]'::jsonb)) previous_task
           where previous_task ->> 'id' = task ->> 'id'
         )
     ) then
    new.stage := 'Proposta';
    new.history := coalesce(new.history, '[]'::jsonb) || jsonb_build_array(
      'Automação: etapa alterada para Proposta após criação de proposta em ' ||
      to_char(now() at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI')
    );
  end if;

  return new;
end
$$;

create trigger apply_deal_crm_automations
  before update of tasks on public.deals
  for each row execute function public.apply_deal_crm_automations();

create or replace function public.apply_client_crm_automations()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if jsonb_typeof(coalesce(new.tasks, '[]'::jsonb)) <> 'array' then
    return new;
  end if;

  if tg_op = 'INSERT'
     and new.stage = 'Novo Lead'
     and exists (
       select 1 from public.crm_automations a
       where a.organization_id = new.organization_id
         and a.automation_key = 'new_lead_first_contact_task'
         and a.enabled
     )
     and not coalesce(new.tasks, '[]'::jsonb) @> '["Fazer primeiro contato"]'::jsonb then
    new.tasks := coalesce(new.tasks, '[]'::jsonb) || '["Fazer primeiro contato"]'::jsonb;
  elsif tg_op = 'UPDATE'
     and new.stage = 'Qualificado'
     and old.stage is distinct from new.stage
     and exists (
       select 1 from public.crm_automations a
       where a.organization_id = new.organization_id
         and a.automation_key = 'qualified_client_next_step_task'
         and a.enabled
     )
     and not coalesce(new.tasks, '[]'::jsonb) @> '["Agendar apresentação de imóveis"]'::jsonb then
    new.tasks := coalesce(new.tasks, '[]'::jsonb) || '["Agendar apresentação de imóveis"]'::jsonb;
  end if;

  return new;
end
$$;

create trigger apply_client_crm_automations
  before insert or update of stage, tasks on public.clients
  for each row execute function public.apply_client_crm_automations();

create or replace function public.has_module_permission(
  target_org uuid,
  target_module text,
  requested_action text
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_email_verified()
    and not exists (
      select 1
      from public.user_tab_access a
      where a.organization_id = target_org
        and a.profile_id = auth.uid()
        and not a.can_access
        and a.tab_key = case target_module
          when 'properties' then 'properties'
          when 'clients' then 'clients'
          when 'deals' then 'deals'
          when 'teams' then 'teams'
          when 'settings' then 'settings'
          when 'communications' then 'messages'
          when 'automation' then 'automations'
          else null
        end
    )
    and (
      public.is_org_admin(target_org)
      or exists (
        select 1
        from public.profiles p
        join public.role_permissions rp
          on rp.organization_id = p.organization_id and rp.role = p.role
        where p.id = auth.uid()
          and p.active = true
          and p.organization_id = target_org
          and rp.module = target_module
          and case requested_action
            when 'view' then rp.can_view
            when 'create' then rp.can_create
            when 'edit' then rp.can_edit
            when 'delete' then rp.can_delete
            when 'export' then rp.can_export
            when 'approve' then rp.can_approve
            when 'administer' then rp.can_administer
            else false
          end
      )
    )
$$;

revoke all on function public.apply_deal_crm_automations() from public, anon;
revoke all on function public.apply_client_crm_automations() from public, anon;
revoke all on function public.has_module_permission(uuid, text, text) from public, anon;
grant execute on function public.apply_deal_crm_automations() to authenticated;
grant execute on function public.apply_client_crm_automations() to authenticated;
grant execute on function public.has_module_permission(uuid, text, text) to authenticated;
