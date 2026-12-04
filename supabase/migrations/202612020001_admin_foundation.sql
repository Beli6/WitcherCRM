create extension if not exists pgcrypto;

create type public.app_role as enum (
  'ceo',
  'admin',
  'manager',
  'broker',
  'collaborator'
);

create type public.access_request_status as enum (
  'pending',
  'approved',
  'rejected'
);

create type public.publication_status as enum (
  'incomplete',
  'pending_approval',
  'approved',
  'rejected',
  'published',
  'suspended'
);

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  legal_name text,
  cnpj text,
  creci text,
  logo_url text,
  address jsonb not null default '{}'::jsonb,
  contacts jsonb not null default '{}'::jsonb,
  preferences jsonb not null default '{"timezone":"America/Sao_Paulo","language":"pt-BR"}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  description text not null default '',
  manager_id uuid,
  distribution_limit integer check (distribution_limit is null or distribution_limit >= 0),
  distribution_rules jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, name)
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  organization_id uuid references public.organizations(id) on delete set null,
  team_id uuid references public.teams(id) on delete set null,
  manager_id uuid references public.profiles(id) on delete set null,
  email text not null default '',
  full_name text not null default '',
  phone text not null default '',
  role public.app_role not null default 'collaborator',
  job_title text not null default '',
  active boolean not null default true,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.bootstrap_admin_allowlist (
  email text primary key,
  consumed_at timestamptz,
  added_at timestamptz not null default now()
);

alter table public.teams
  add constraint teams_manager_id_fkey
  foreign key (manager_id) references public.profiles(id) on delete set null;

create table public.access_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade,
  full_name text not null,
  email text not null,
  phone text not null default '',
  sign_in_provider text not null check (sign_in_provider in ('google', 'email')),
  requested_role public.app_role not null default 'broker',
  requested_team_id uuid references public.teams(id) on delete set null,
  status public.access_request_status not null default 'pending',
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  review_note text not null default '',
  created_at timestamptz not null default now()
);

create unique index access_requests_one_pending_per_email
  on public.access_requests (lower(email))
  where status = 'pending';

create table public.role_permissions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  role public.app_role not null,
  module text not null,
  can_view boolean not null default false,
  can_create boolean not null default false,
  can_edit boolean not null default false,
  can_delete boolean not null default false,
  can_export boolean not null default false,
  can_approve boolean not null default false,
  can_administer boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, role, module)
);

create table public.organization_settings (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  category text not null,
  settings jsonb not null default '{}'::jsonb,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (organization_id, category)
);

create table public.integration_credentials (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  provider text not null,
  display_name text not null,
  status text not null default 'disconnected'
    check (status in ('disconnected', 'connected', 'error', 'expired')),
  secret_ciphertext text,
  public_config jsonb not null default '{}'::jsonb,
  last_tested_at timestamptz,
  last_error text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, provider, display_name)
);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  organization_id uuid references public.organizations(id) on delete set null,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  resource_type text not null,
  resource_id text,
  old_values jsonb,
  new_values jsonb,
  source text not null default 'app',
  result text not null default 'success',
  created_at timestamptz not null default now()
);

create table public.properties (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  title text not null,
  address jsonb not null default '{}'::jsonb,
  property_type text not null default '',
  purpose text not null default '',
  sale_price numeric(14,2),
  rental_price numeric(14,2),
  area_m2 numeric(10,2),
  bedrooms integer not null default 0,
  bathrooms integer not null default 0,
  parking_spaces integer not null default 0,
  iptu numeric(12,2),
  condo_fee numeric(12,2),
  owner_name text not null default '',
  broker_id uuid references public.profiles(id) on delete set null,
  listing_authorization boolean not null default false,
  listing_authorization_reference text,
  status text not null default 'available',
  publication_status public.publication_status not null default 'incomplete',
  publication_version integer not null default 1,
  publication_approved_version integer,
  publication_approved_by uuid references public.profiles(id) on delete set null,
  publication_approved_at timestamptz,
  publication_channels text[] not null default '{}',
  publication_note text not null default '',
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.property_media (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  property_id uuid not null references public.properties(id) on delete cascade,
  storage_path text not null,
  media_type text not null check (media_type in ('photo', 'video')),
  content_hash text not null,
  valid boolean not null default false,
  processed boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (organization_id, content_hash)
);

create table public.property_publication_reviews (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  property_id uuid not null references public.properties(id) on delete cascade,
  property_version integer not null,
  decision text not null check (decision in ('approved', 'rejected', 'changes_requested')),
  note text not null default '',
  channels text[] not null default '{}',
  reviewer_id uuid not null references public.profiles(id),
  reviewed_at timestamptz not null default now()
);

create table public.publication_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  property_id uuid not null references public.properties(id) on delete cascade,
  channel text not null,
  event text not null,
  result text not null,
  response jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create or replace function public.current_org_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select organization_id from public.profiles where id = auth.uid() and active = true
$$;

create or replace function public.current_app_role()
returns public.app_role
language sql
stable
security definer
set search_path = public
as $$
  select role from public.profiles where id = auth.uid() and active = true
$$;

create or replace function public.is_org_admin(target_org uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid()
      and organization_id = target_org
      and active = true
      and role in ('ceo', 'admin')
  )
$$;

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
  select public.is_org_admin(target_org)
    or exists (
      select 1 from public.profiles p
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
$$;

create or replace function public.bootstrap_organization(org_name text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  new_org_id uuid;
  allowed_email text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select email into allowed_email
  from public.bootstrap_admin_allowlist
  where lower(email) = lower(auth.jwt()->>'email')
    and consumed_at is null
  for update;
  if allowed_email is null then
    raise exception 'This account is not authorized to initialize the organization';
  end if;

  if exists (select 1 from public.profiles where id = auth.uid()) then
    raise exception 'A profile is already registered for this account';
  end if;

  insert into public.organizations (name) values (org_name)
  returning id into new_org_id;

  insert into public.profiles (id, organization_id, email, full_name, role, approved_at)
  values (
    auth.uid(),
    new_org_id,
    lower(coalesce(auth.jwt()->>'email', '')),
    coalesce(auth.jwt()->'user_metadata'->>'full_name', ''),
    'ceo',
    now()
  );

  insert into public.audit_logs (organization_id, actor_id, action, resource_type, resource_id)
  values (new_org_id, auth.uid(), 'bootstrap', 'organization', new_org_id::text);

  update public.bootstrap_admin_allowlist set consumed_at = now()
  where lower(email) = lower(allowed_email);

  insert into public.role_permissions (
    organization_id, role, module, can_view, can_create, can_edit, can_delete,
    can_export, can_approve, can_administer
  )
  select new_org_id, defaults.role, defaults.module, defaults.can_view,
    defaults.can_create, defaults.can_edit, defaults.can_delete,
    defaults.can_export, defaults.can_approve, defaults.can_administer
  from (values
    ('admin'::public.app_role, 'properties', true, true, true, true, true, true, true),
    ('admin'::public.app_role, 'clients', true, true, true, true, true, false, true),
    ('admin'::public.app_role, 'deals', true, true, true, true, true, false, true),
    ('admin'::public.app_role, 'teams', true, true, true, true, true, false, true),
    ('admin'::public.app_role, 'settings', true, true, true, true, true, false, true),
    ('admin'::public.app_role, 'audit', true, false, false, false, true, false, true),
    ('manager'::public.app_role, 'properties', true, true, true, false, true, true, false),
    ('manager'::public.app_role, 'clients', true, true, true, false, true, false, false),
    ('manager'::public.app_role, 'deals', true, true, true, false, true, false, false),
    ('manager'::public.app_role, 'teams', true, false, false, false, true, false, false),
    ('broker'::public.app_role, 'properties', true, true, true, false, false, false, false),
    ('broker'::public.app_role, 'clients', true, true, true, false, false, false, false),
    ('broker'::public.app_role, 'deals', true, true, true, false, false, false, false),
    ('collaborator'::public.app_role, 'properties', true, false, false, false, false, false, false),
    ('collaborator'::public.app_role, 'clients', true, false, false, false, false, false, false)
  ) as defaults(role, module, can_view, can_create, can_edit, can_delete, can_export, can_approve, can_administer);

  return new_org_id;
end;
$$;

create or replace function public.validate_property_publication(target_property uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'eligible',
    p.listing_authorization
      and length(trim(p.title)) > 0
      and coalesce(p.sale_price, p.rental_price) is not null
      and coalesce(p.address->>'street', '') <> ''
      and coalesce(p.address->>'neighborhood', '') <> ''
      and count(m.id) filter (where m.media_type = 'photo' and m.valid and m.processed) >= 15
      and count(m.id) filter (where m.media_type = 'video' and m.valid and m.processed) >= 1,
    'valid_photos', count(m.id) filter (where m.media_type = 'photo' and m.valid and m.processed),
    'valid_videos', count(m.id) filter (where m.media_type = 'video' and m.valid and m.processed),
    'listing_authorized', p.listing_authorization,
    'missing_fields', jsonb_build_array(
      case when not p.listing_authorization then 'listing_authorization' end,
      case when coalesce(p.sale_price, p.rental_price) is null then 'price' end,
      case when coalesce(p.address->>'street', '') = '' then 'address.street' end,
      case when coalesce(p.address->>'neighborhood', '') = '' then 'address.neighborhood' end
    )
  )
  from public.properties p
  left join public.property_media m on m.property_id = p.id and m.organization_id = p.organization_id
  where p.id = target_property
  group by p.id
$$;

create or replace function public.request_property_publication(target_property uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  validation jsonb;
  next_status public.publication_status;
begin
  if not public.has_module_permission(public.current_org_id(), 'properties', 'edit') then
    raise exception 'Not authorized';
  end if;

  validation := public.validate_property_publication(target_property);
  next_status := case when (validation->>'eligible')::boolean then 'pending_approval' else 'incomplete' end;

  update public.properties
    set publication_status = next_status,
        publication_note = case when next_status = 'incomplete' then validation::text else '' end,
        updated_at = now()
    where id = target_property and organization_id = public.current_org_id();

  insert into public.audit_logs (organization_id, actor_id, action, resource_type, resource_id, new_values)
  values (public.current_org_id(), auth.uid(), 'request_publication', 'property', target_property::text,
          jsonb_build_object('status', next_status, 'validation', validation));

  return jsonb_build_object('status', next_status, 'validation', validation);
end;
$$;

create or replace function public.review_property_publication(
  target_property uuid,
  decision_value text,
  note_value text,
  allowed_channels text[] default '{}'
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  target public.properties%rowtype;
begin
  if decision_value not in ('approved', 'rejected', 'changes_requested') then
    raise exception 'Invalid publication decision';
  end if;
  if not public.has_module_permission(public.current_org_id(), 'properties', 'approve') then
    raise exception 'Not authorized to approve property publication';
  end if;

  select * into target from public.properties
    where id = target_property and organization_id = public.current_org_id()
    for update;
  if target.id is null or target.publication_status <> 'pending_approval' then
    raise exception 'Property is not awaiting approval';
  end if;

  insert into public.property_publication_reviews (
    organization_id, property_id, property_version, decision, note, channels, reviewer_id
  ) values (
    target.organization_id, target.id, target.publication_version, decision_value, note_value,
    case when decision_value = 'approved' then allowed_channels else '{}' end, auth.uid()
  );

  update public.properties set
    publication_status = case decision_value
      when 'approved' then 'approved'::public.publication_status
      when 'rejected' then 'rejected'::public.publication_status
      else 'incomplete'::public.publication_status
    end,
    publication_approved_version = case when decision_value = 'approved' then target.publication_version else null end,
    publication_approved_by = case when decision_value = 'approved' then auth.uid() else null end,
    publication_approved_at = case when decision_value = 'approved' then now() else null end,
    publication_channels = case when decision_value = 'approved' then allowed_channels else '{}' end,
    publication_note = note_value,
    updated_at = now()
  where id = target.id;

  insert into public.audit_logs (organization_id, actor_id, action, resource_type, resource_id, old_values, new_values)
  values (target.organization_id, auth.uid(), 'publication_' || decision_value, 'property', target.id::text,
    jsonb_build_object('status', target.publication_status, 'version', target.publication_version),
    jsonb_build_object('status', case when decision_value = 'approved' then 'approved' else decision_value end, 'note', note_value));
end;
$$;

create or replace function public.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  old_json jsonb;
  new_json jsonb;
  org_id uuid;
  record_id text;
begin
  if tg_op = 'DELETE' then
    old_json := to_jsonb(old);
  else
    new_json := to_jsonb(new);
  end if;
  if tg_op = 'UPDATE' then old_json := to_jsonb(old); end if;
  org_id := coalesce((new_json->>'organization_id')::uuid, (old_json->>'organization_id')::uuid);
  record_id := coalesce(new_json->>'id', old_json->>'id');

  insert into public.audit_logs (organization_id, actor_id, action, resource_type, resource_id, old_values, new_values)
  values (
    org_id,
    case when exists (select 1 from public.profiles where id = auth.uid()) then auth.uid() else null end,
    lower(tg_op),
    tg_table_name,
    record_id,
    old_json,
    new_json
  );

  if org_id is not null then
    insert into public.system_execution_events (
      organization_id, actor_id, actor_name, actor_email, category,
      action, resource_type, resource_id, old_values, new_values,
      metadata, source, result
    )
    select
      org_id,
      case when exists (select 1 from public.profiles where id = auth.uid()) then auth.uid() else null end,
      coalesce(p.full_name, ''),
      coalesce(p.email, ''),
      public.classify_system_action(lower(tg_op), tg_table_name, old_json, new_json),
      lower(tg_op),
      tg_table_name,
      record_id,
      old_json,
      new_json,
      jsonb_build_object('database_event', true, 'operation', lower(tg_op)),
      'database',
      'success'
    from public.profiles p
    where p.id = auth.uid();

    if auth.uid() is null then
      insert into public.system_execution_events (
        organization_id, actor_id, actor_name, actor_email, category,
        action, resource_type, resource_id, old_values, new_values,
        metadata, source, result
      ) values (
        org_id, null, 'Sistema', '', public.classify_system_action(lower(tg_op), tg_table_name, old_json, new_json),
        lower(tg_op), tg_table_name, record_id, old_json, new_json,
        jsonb_build_object('database_event', true, 'operation', lower(tg_op)),
        'database', 'success'
      );
    end if;
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create trigger audit_organizations after insert or update or delete on public.organizations
  for each row execute function public.audit_row_change();
create trigger audit_teams after insert or update or delete on public.teams
  for each row execute function public.audit_row_change();
create trigger audit_profiles after insert or update or delete on public.profiles
  for each row execute function public.audit_row_change();
create trigger audit_permissions after insert or update or delete on public.role_permissions
  for each row execute function public.audit_row_change();
create trigger audit_settings after insert or update or delete on public.organization_settings
  for each row execute function public.audit_row_change();
create trigger audit_properties after insert or update or delete on public.properties
  for each row execute function public.audit_row_change();
create trigger audit_integration_credentials after insert or update or delete on public.integration_credentials
  for each row execute function public.audit_row_change();
create trigger audit_property_media after insert or update or delete on public.property_media
  for each row execute function public.audit_row_change();

create or replace function public.bump_property_version()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if row(
    new.title, new.address, new.property_type, new.purpose, new.sale_price,
    new.rental_price, new.area_m2, new.bedrooms, new.bathrooms, new.parking_spaces,
    new.iptu, new.condo_fee, new.owner_name, new.listing_authorization
  ) is distinct from row(
    old.title, old.address, old.property_type, old.purpose, old.sale_price,
    old.rental_price, old.area_m2, old.bedrooms, old.bathrooms, old.parking_spaces,
    old.iptu, old.condo_fee, old.owner_name, old.listing_authorization
  ) then
    new.publication_version := old.publication_version + 1;
    new.publication_status := 'incomplete';
    new.publication_approved_version := null;
    new.publication_approved_by := null;
    new.publication_approved_at := null;
    new.publication_channels := '{}';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger property_version_guard before update on public.properties
  for each row execute function public.bump_property_version();

create or replace function public.invalidate_publication_on_media_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  target_property uuid;
begin
  target_property := coalesce(new.property_id, old.property_id);
  update public.properties set
    publication_version = publication_version + 1,
    publication_status = 'incomplete',
    publication_approved_version = null,
    publication_approved_by = null,
    publication_approved_at = null,
    publication_channels = '{}',
    updated_at = now()
  where id = target_property;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create trigger property_media_invalidates_approval
  after insert or update or delete on public.property_media
  for each row execute function public.invalidate_publication_on_media_change();

create or replace function public.prevent_unapproved_publication()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.publication_status = 'published'
    and (new.publication_approved_version is distinct from new.publication_version
      or new.publication_approved_at is null
      or cardinality(new.publication_channels) = 0) then
    raise exception 'Publication requires approval for the current property version';
  end if;
  return new;
end;
$$;

create trigger property_publication_guard before insert or update on public.properties
  for each row execute function public.prevent_unapproved_publication();

alter table public.organizations enable row level security;
alter table public.bootstrap_admin_allowlist enable row level security;
alter table public.teams enable row level security;
alter table public.profiles enable row level security;
alter table public.access_requests enable row level security;
alter table public.role_permissions enable row level security;
alter table public.organization_settings enable row level security;
alter table public.integration_credentials enable row level security;
alter table public.audit_logs enable row level security;
alter table public.properties enable row level security;
alter table public.property_media enable row level security;
alter table public.property_publication_reviews enable row level security;
alter table public.publication_events enable row level security;

revoke all on public.bootstrap_admin_allowlist from anon, authenticated;

create policy "organization members can read their organization"
  on public.organizations for select to authenticated
  using (id = public.current_org_id());
create policy "organization admins can update their organization"
  on public.organizations for update to authenticated
  using (public.is_org_admin(id)) with check (public.is_org_admin(id));

create policy "team members can read teams in their organization"
  on public.teams for select to authenticated
  using (organization_id = public.current_org_id());
create policy "admins manage teams"
  on public.teams for all to authenticated
  using (public.is_org_admin(organization_id))
  with check (public.is_org_admin(organization_id));

create policy "members can read profiles in their organization"
  on public.profiles for select to authenticated
  using (organization_id = public.current_org_id());
create policy "admins manage profiles"
  on public.profiles for all to authenticated
  using (public.is_org_admin(organization_id))
  with check (public.is_org_admin(organization_id));
create policy "users can update own contact profile"
  on public.profiles for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid() and role = public.current_app_role() and organization_id = public.current_org_id());

create policy "anyone can submit an access request"
  on public.access_requests for insert to anon, authenticated
  with check (status = 'pending' and reviewed_by is null and reviewed_at is null);
create policy "admins manage access requests"
  on public.access_requests for all to authenticated
  using (organization_id = public.current_org_id() and public.is_org_admin(organization_id))
  with check (organization_id = public.current_org_id() and public.is_org_admin(organization_id));

create policy "members can read role permissions"
  on public.role_permissions for select to authenticated
  using (organization_id = public.current_org_id());
create policy "admins manage role permissions"
  on public.role_permissions for all to authenticated
  using (public.is_org_admin(organization_id))
  with check (public.is_org_admin(organization_id));

create policy "members can read settings"
  on public.organization_settings for select to authenticated
  using (organization_id = public.current_org_id());
create policy "admins manage settings"
  on public.organization_settings for all to authenticated
  using (public.is_org_admin(organization_id))
  with check (public.is_org_admin(organization_id));

create policy "admins can view integration status"
  on public.integration_credentials for select to authenticated
  using (public.is_org_admin(organization_id));
create policy "service role manages integration credentials"
  on public.integration_credentials for all to service_role
  using (true) with check (true);

create policy "admins can read audit history"
  on public.audit_logs for select to authenticated
  using (public.is_org_admin(organization_id));
create policy "service role writes audit history"
  on public.audit_logs for insert to service_role
  with check (true);

create policy "members can read authorized properties"
  on public.properties for select to authenticated
  using (
    organization_id = public.current_org_id()
    and (
      public.has_module_permission(organization_id, 'properties', 'view')
      and (
        public.current_app_role() in ('ceo', 'admin')
        or broker_id = auth.uid()
        or exists (select 1 from public.profiles p where p.id = auth.uid() and p.organization_id = organization_id and p.team_id is not null)
      )
    )
  );
create policy "authorized users create properties"
  on public.properties for insert to authenticated
  with check (organization_id = public.current_org_id() and public.has_module_permission(organization_id, 'properties', 'create'));
create policy "authorized users update properties"
  on public.properties for update to authenticated
  using (organization_id = public.current_org_id() and public.has_module_permission(organization_id, 'properties', 'edit'))
  with check (organization_id = public.current_org_id() and public.has_module_permission(organization_id, 'properties', 'edit'));
create policy "admins delete properties"
  on public.properties for delete to authenticated
  using (public.is_org_admin(organization_id));

create policy "members read property media"
  on public.property_media for select to authenticated
  using (organization_id = public.current_org_id());
create policy "authorized users manage property media"
  on public.property_media for all to authenticated
  using (organization_id = public.current_org_id() and public.has_module_permission(organization_id, 'properties', 'edit'))
  with check (organization_id = public.current_org_id() and public.has_module_permission(organization_id, 'properties', 'edit'));

create policy "members read publication reviews"
  on public.property_publication_reviews for select to authenticated
  using (organization_id = public.current_org_id());
create policy "authorized approvers review publications"
  on public.property_publication_reviews for insert to authenticated
  with check (
    organization_id = public.current_org_id()
    and reviewer_id = auth.uid()
    and public.has_module_permission(organization_id, 'properties', 'approve')
  );

create policy "admins read publication events"
  on public.publication_events for select to authenticated
  using (organization_id = public.current_org_id() and public.is_org_admin(organization_id));
create policy "service role writes publication events"
  on public.publication_events for insert to service_role
  with check (true);

revoke update on public.profiles from authenticated;
grant update (full_name, phone) on public.profiles to authenticated;

revoke update on public.properties from authenticated;
grant update (
  title, address, property_type, purpose, sale_price, rental_price, area_m2,
  bedrooms, bathrooms, parking_spaces, iptu, condo_fee, owner_name, broker_id,
  listing_authorization, listing_authorization_reference, status
) on public.properties to authenticated;

revoke all on public.bootstrap_admin_allowlist from anon, authenticated;
grant select, insert, update, delete on public.bootstrap_admin_allowlist to service_role;

revoke all on function public.bootstrap_organization(text) from public, anon;
grant execute on function public.bootstrap_organization(text) to authenticated;
grant execute on function public.validate_property_publication(uuid) to authenticated;
grant execute on function public.request_property_publication(uuid) to authenticated;
grant execute on function public.review_property_publication(uuid, text, text, text[]) to authenticated;
