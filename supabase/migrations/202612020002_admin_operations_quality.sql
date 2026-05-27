alter table public.properties
  add column if not exists description text not null default '';
grant update (description) on public.properties to authenticated;

create table if not exists public.clients (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  email text not null default '',
  phone text not null default '',
  interest text not null default '',
  observation text not null default '',
  stage text not null default 'Novo Lead',
  origin text not null default '',
  estimated_value numeric(14,2),
  assigned_to uuid references public.profiles(id) on delete set null,
  activities jsonb not null default '[]'::jsonb,
  tasks jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.deals (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  client_id uuid references public.clients(id) on delete set null,
  client_name text not null default '',
  property_id uuid references public.properties(id) on delete set null,
  property_title text not null default '',
  stage text not null default 'Qualificação',
  value numeric(14,2),
  probability integer not null default 50 check (probability between 0 and 100),
  broker_id uuid references public.profiles(id) on delete set null,
  broker_name text not null default '',
  notes text not null default '',
  tasks jsonb not null default '[]'::jsonb,
  history jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists clients_org_stage_updated_idx on public.clients (organization_id, stage, updated_at desc);
create index if not exists deals_org_stage_updated_idx on public.deals (organization_id, stage, updated_at desc);
alter table public.clients enable row level security;
alter table public.deals enable row level security;

create policy "authorized users read clients"
  on public.clients for select to authenticated
  using (organization_id = public.current_org_id() and public.has_module_permission(organization_id, 'clients', 'view'));
create policy "authorized users create clients"
  on public.clients for insert to authenticated
  with check (organization_id = public.current_org_id() and public.has_module_permission(organization_id, 'clients', 'create'));
create policy "authorized users update clients"
  on public.clients for update to authenticated
  using (organization_id = public.current_org_id() and public.has_module_permission(organization_id, 'clients', 'edit'))
  with check (organization_id = public.current_org_id() and public.has_module_permission(organization_id, 'clients', 'edit'));
create policy "authorized users delete clients"
  on public.clients for delete to authenticated
  using (organization_id = public.current_org_id() and public.has_module_permission(organization_id, 'clients', 'delete'));

create policy "authorized users read deals"
  on public.deals for select to authenticated
  using (organization_id = public.current_org_id() and public.has_module_permission(organization_id, 'deals', 'view'));
create policy "authorized users create deals"
  on public.deals for insert to authenticated
  with check (organization_id = public.current_org_id() and public.has_module_permission(organization_id, 'deals', 'create'));
create policy "authorized users update deals"
  on public.deals for update to authenticated
  using (organization_id = public.current_org_id() and public.has_module_permission(organization_id, 'deals', 'edit'))
  with check (organization_id = public.current_org_id() and public.has_module_permission(organization_id, 'deals', 'edit'));
create policy "authorized users delete deals"
  on public.deals for delete to authenticated
  using (organization_id = public.current_org_id() and public.has_module_permission(organization_id, 'deals', 'delete'));

create trigger audit_clients after insert or update or delete on public.clients
  for each row execute function public.audit_row_change();
create trigger audit_deals after insert or update or delete on public.deals
  for each row execute function public.audit_row_change();

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
create trigger clients_touch_updated_at before update on public.clients
  for each row execute function public.touch_updated_at();
create trigger deals_touch_updated_at before update on public.deals
  for each row execute function public.touch_updated_at();
alter table public.property_media
  add column if not exists validation_note text not null default '',
  add column if not exists sort_order integer not null default 0,
  add column if not exists is_primary boolean not null default false;
alter table public.property_media
  drop constraint if exists property_media_organization_id_content_hash_key;
create unique index if not exists property_media_property_content_hash_key
  on public.property_media (property_id, content_hash);

with ranked_photos as (
  select id,
         row_number() over (partition by property_id order by created_at, id) - 1 as photo_order,
         row_number() over (partition by property_id order by created_at, id) = 1 as primary_photo
  from public.property_media
  where media_type = 'photo'
)
update public.property_media m
set sort_order = ranked_photos.photo_order,
    is_primary = ranked_photos.primary_photo
from ranked_photos
where m.id = ranked_photos.id;

create unique index if not exists property_media_one_primary_photo
  on public.property_media (property_id)
  where is_primary;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'property_media_primary_must_be_photo'
  ) then
    alter table public.property_media
      add constraint property_media_primary_must_be_photo
      check (not is_primary or media_type = 'photo');
  end if;
end
$$;

drop policy if exists "authorized users manage property media" on public.property_media;
create policy "authorized users add property media"
  on public.property_media for insert to authenticated
  with check (
    organization_id = public.current_org_id()
    and valid = false
    and processed = false
    and public.has_module_permission(organization_id, 'properties', 'edit')
    and exists (
      select 1 from public.properties p
      where p.id = property_id and p.organization_id = organization_id
    )
  );
create policy "authorized users remove property media"
  on public.property_media for delete to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission(organization_id, 'properties', 'edit')
  );
create policy "service role manages validated property media"
  on public.property_media for all to service_role
  using (true) with check (true);

create or replace function public.reset_media_validation_on_insert()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.valid := false;
  new.processed := false;
  new.validation_note := '';
  if new.media_type = 'photo' then
    select coalesce(max(sort_order), -1) + 1
      into new.sort_order
      from public.property_media
      where property_id = new.property_id and media_type = 'photo';
    new.is_primary := not exists (
      select 1 from public.property_media
      where property_id = new.property_id and media_type = 'photo' and is_primary
    );
  else
    new.is_primary := false;
  end if;
  return new;
end;
$$;
create trigger property_media_initial_validation
  before insert on public.property_media
  for each row execute function public.reset_media_validation_on_insert();

create or replace function public.set_property_media_primary(target_property uuid, target_media uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.has_module_permission(public.current_org_id(), 'properties', 'edit')
    or not exists (
      select 1 from public.properties
      where id = target_property and organization_id = public.current_org_id()
    ) then
    raise exception 'Not authorized to edit this property';
  end if;
  if not exists (
    select 1 from public.property_media
    where id = target_media and property_id = target_property
      and organization_id = public.current_org_id() and media_type = 'photo'
  ) then
    raise exception 'A photo belonging to this property is required';
  end if;

  update public.property_media
    set is_primary = false
    where property_id = target_property and organization_id = public.current_org_id()
      and media_type = 'photo' and is_primary;
  update public.property_media
    set is_primary = true
    where id = target_media and property_id = target_property
      and organization_id = public.current_org_id();
end;
$$;

create or replace function public.reorder_property_photos(target_property uuid, photo_order uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  photo_count integer;
  unique_photo_count integer;
begin
  if not public.has_module_permission(public.current_org_id(), 'properties', 'edit')
    or not exists (
      select 1 from public.properties
      where id = target_property and organization_id = public.current_org_id()
    ) then
    raise exception 'Not authorized to edit this property';
  end if;
  select count(*) into photo_count from public.property_media
    where property_id = target_property and organization_id = public.current_org_id()
      and media_type = 'photo';
  select count(distinct supplied.id) into unique_photo_count
    from unnest(coalesce(photo_order, '{}')) as supplied(id);
  if cardinality(coalesce(photo_order, '{}')) <> photo_count
    or unique_photo_count <> photo_count
    or exists (
      select 1 from unnest(photo_order) supplied(id)
      where not exists (
        select 1 from public.property_media m
        where m.id = supplied.id and m.property_id = target_property
          and m.organization_id = public.current_org_id() and m.media_type = 'photo'
      )
    ) then
    raise exception 'The order must contain every photo for this property exactly once';
  end if;
  update public.property_media m
    set sort_order = array_position(photo_order, m.id) - 1
    where m.property_id = target_property and m.organization_id = public.current_org_id()
      and m.media_type = 'photo';
end;
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'property-media',
  'property-media',
  false,
  104857600,
  array['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'video/mp4', 'video/quicktime', 'video/webm']
)
on conflict (id) do update
set public = false,
    file_size_limit = 104857600,
    allowed_mime_types = excluded.allowed_mime_types;

create policy "organization members upload property media"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'property-media'
    and exists (
      select 1 from public.properties p
      where p.id::text = (storage.foldername(name))[1]
        and p.organization_id = public.current_org_id()
        and public.has_module_permission(p.organization_id, 'properties', 'edit')
    )
  );

create policy "organization members read property media objects"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'property-media'
    and exists (
      select 1 from public.properties p
      where p.id::text = (storage.foldername(name))[1]
        and p.organization_id = public.current_org_id()
    )
  );

create policy "authorized users delete property media objects"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'property-media'
    and exists (
      select 1 from public.properties p
      where p.id::text = (storage.foldername(name))[1]
        and p.organization_id = public.current_org_id()
        and public.has_module_permission(p.organization_id, 'properties', 'edit')
    )
  );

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
    'required_photos', 15,
    'valid_videos', count(m.id) filter (where m.media_type = 'video' and m.valid and m.processed),
    'required_videos', 1,
    'listing_authorized', p.listing_authorization,
    'missing_fields', to_jsonb(array_remove(array[
      case when not p.listing_authorization then 'listing_authorization' end,
      case when length(trim(p.title)) = 0 then 'title' end,
      case when coalesce(p.sale_price, p.rental_price) is null then 'price' end,
      case when coalesce(p.address->>'street', '') = '' then 'address.street' end,
      case when coalesce(p.address->>'neighborhood', '') = '' then 'address.neighborhood' end,
      case when count(m.id) filter (where m.media_type = 'photo' and m.valid and m.processed) < 15 then
        'photos_missing:' || greatest(15 - count(m.id) filter (where m.media_type = 'photo' and m.valid and m.processed), 0)::text end,
      case when count(m.id) filter (where m.media_type = 'video' and m.valid and m.processed) < 1 then 'video_missing:1' end
    ], null))
  )
  from public.properties p
  left join public.property_media m on m.property_id = p.id and m.organization_id = p.organization_id
  where p.id = target_property and p.organization_id = public.current_org_id()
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
  if not exists (
    select 1 from public.properties
    where id = target_property and organization_id = public.current_org_id()
  ) then
    raise exception 'Property not found';
  end if;

  validation := public.validate_property_publication(target_property);
  next_status := case when coalesce((validation->>'eligible')::boolean, false)
    then 'pending_approval'::public.publication_status else 'incomplete'::public.publication_status end;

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
  validation jsonb;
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
  if decision_value = 'approved' then
    validation := public.validate_property_publication(target.id);
    if not coalesce((validation->>'eligible')::boolean, false) then
      raise exception 'Property no longer meets publication requirements: %', validation;
    end if;
    if cardinality(coalesce(allowed_channels, '{}')) = 0 then
      raise exception 'Select at least one approved publication channel';
    end if;
  end if;

  insert into public.property_publication_reviews (
    organization_id, property_id, property_version, decision, note, channels, reviewer_id
  ) values (
    target.organization_id, target.id, target.publication_version, decision_value, coalesce(note_value, ''),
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
    publication_note = coalesce(note_value, ''),
    updated_at = now()
  where id = target.id;

  insert into public.audit_logs (organization_id, actor_id, action, resource_type, resource_id, old_values, new_values)
  values (target.organization_id, auth.uid(), 'publication_' || decision_value, 'property', target.id::text,
    jsonb_build_object('status', target.publication_status, 'version', target.publication_version),
    jsonb_build_object('status', case when decision_value = 'approved' then 'approved' else decision_value end,
      'version', target.publication_version, 'note', coalesce(note_value, ''), 'validation', validation));
end;
$$;

create or replace function public.publish_approved_property(target_property uuid, channels_value text[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  target public.properties%rowtype;
  validation jsonb;
begin
  if not public.has_module_permission(public.current_org_id(), 'properties', 'approve') then
    raise exception 'Not authorized to publish properties';
  end if;
  select * into target from public.properties
    where id = target_property and organization_id = public.current_org_id()
    for update;
  if target.id is null or target.publication_status <> 'approved'
    or target.publication_approved_version is distinct from target.publication_version then
    raise exception 'Property is not approved for the current version';
  end if;
  validation := public.validate_property_publication(target.id);
  if not coalesce((validation->>'eligible')::boolean, false) then
    raise exception 'Property no longer meets publication requirements: %', validation;
  end if;
  if cardinality(coalesce(channels_value, '{}')) = 0
    or not (channels_value <@ target.publication_channels) then
    raise exception 'Requested channels are not included in the approval';
  end if;
  update public.properties set publication_status = 'published', updated_at = now()
    where id = target.id;
  insert into public.publication_events (organization_id, property_id, channel, event, result, response)
  select target.organization_id, target.id, channel, 'publish_authorized', 'recorded',
    jsonb_build_object('version', target.publication_version, 'note', 'Authorization recorded; external synchronization requires a configured connector.')
  from unnest(channels_value) channel;
  insert into public.audit_logs (organization_id, actor_id, action, resource_type, resource_id, old_values, new_values)
  values (target.organization_id, auth.uid(), 'publish_approved_property', 'property', target.id::text,
    jsonb_build_object('status', target.publication_status),
    jsonb_build_object('status', 'published', 'channels', channels_value, 'version', target.publication_version));
end;
$$;

revoke all on function public.validate_property_publication(uuid) from public, anon;
revoke all on function public.request_property_publication(uuid) from public, anon;
revoke all on function public.review_property_publication(uuid, text, text, text[]) from public, anon;
revoke all on function public.publish_approved_property(uuid, text[]) from public, anon;
revoke all on function public.set_property_media_primary(uuid, uuid) from public, anon;
revoke all on function public.reorder_property_photos(uuid, uuid[]) from public, anon;
grant execute on function public.validate_property_publication(uuid) to authenticated;
grant execute on function public.request_property_publication(uuid) to authenticated;
grant execute on function public.review_property_publication(uuid, text, text, text[]) to authenticated;
grant execute on function public.publish_approved_property(uuid, text[]) to authenticated;
grant execute on function public.set_property_media_primary(uuid, uuid) to authenticated;
grant execute on function public.reorder_property_photos(uuid, uuid[]) to authenticated;
