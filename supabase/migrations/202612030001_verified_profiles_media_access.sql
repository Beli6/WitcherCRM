create or replace function public.is_email_verified()
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select exists (
    select 1
    from auth.users u
    where u.id = auth.uid()
      and (
        u.email_confirmed_at is not null
        or exists (
          select 1
          from auth.identities i
          where i.user_id = u.id and i.provider = 'google'
        )
      )
  )
$$;

create or replace function public.current_org_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select organization_id
  from public.profiles
  where id = auth.uid()
    and active = true
    and public.is_email_verified()
$$;

create or replace function public.current_app_role()
returns public.app_role
language sql
stable
security definer
set search_path = public
as $$
  select role
  from public.profiles
  where id = auth.uid()
    and active = true
    and public.is_email_verified()
$$;

create or replace function public.is_org_admin(target_org uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_email_verified() and exists (
    select 1
    from public.profiles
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
  select public.is_email_verified() and (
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

alter function public.bootstrap_organization(text)
  rename to bootstrap_organization_unchecked;
revoke all on function public.bootstrap_organization_unchecked(text) from public, anon, authenticated;

create function public.bootstrap_organization(org_name text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_email_verified() then
    raise exception 'A confirmed email or Google sign-in is required';
  end if;
  return public.bootstrap_organization_unchecked(org_name);
end;
$$;
revoke all on function public.bootstrap_organization(text) from public, anon;
grant execute on function public.bootstrap_organization(text) to authenticated;

alter table public.profiles
  add column if not exists avatar_path text,
  add column if not exists onboarding_completed_at timestamptz;
grant update (avatar_path, onboarding_completed_at) on public.profiles to authenticated;

drop policy if exists "users can update own contact profile" on public.profiles;
create policy "users can update own contact profile"
  on public.profiles for update to authenticated
  using (id = auth.uid())
  with check (
    id = auth.uid()
    and role = public.current_app_role()
    and organization_id = public.current_org_id()
    and (
      avatar_path is null
      or left(avatar_path, length(auth.uid()::text) + 1) = (auth.uid()::text || '/')
    )
  );

drop policy if exists "members read property media" on public.property_media;
drop policy if exists "authorized users manage property media" on public.property_media;

create or replace function public.can_view_property_media(
  target_property uuid,
  target_organization uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.properties p
    where p.id = target_property
      and p.organization_id = target_organization
      and target_organization = public.current_org_id()
      and public.has_module_permission(target_organization, 'properties', 'view')
      and (
        public.current_app_role() in ('ceo', 'admin')
        or p.broker_id = auth.uid()
        or exists (
          select 1
          from public.profiles member
          where member.id = auth.uid()
            and member.organization_id = target_organization
            and member.team_id is not null
        )
      )
  )
$$;

create or replace function public.can_edit_property_media(
  target_property uuid,
  target_organization uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.properties p
    where p.id = target_property
      and p.organization_id = target_organization
      and target_organization = public.current_org_id()
      and public.has_module_permission(target_organization, 'properties', 'edit')
  )
$$;

revoke all on function public.is_email_verified() from public, anon;
revoke all on function public.can_view_property_media(uuid, uuid) from public, anon;
revoke all on function public.can_edit_property_media(uuid, uuid) from public, anon;
grant execute on function public.is_email_verified() to authenticated;
grant execute on function public.can_view_property_media(uuid, uuid) to authenticated;
grant execute on function public.can_edit_property_media(uuid, uuid) to authenticated;

create policy "members read permitted property media"
  on public.property_media for select to authenticated
  using (public.can_view_property_media(property_id, organization_id));

create policy "authorized users insert property media"
  on public.property_media for insert to authenticated
  with check (public.can_edit_property_media(property_id, organization_id));

create policy "authorized users update property media"
  on public.property_media for update to authenticated
  using (public.can_edit_property_media(property_id, organization_id))
  with check (public.can_edit_property_media(property_id, organization_id));

create policy "authorized users delete property media"
  on public.property_media for delete to authenticated
  using (public.can_edit_property_media(property_id, organization_id));

drop policy if exists "organization members read property media objects" on storage.objects;
create policy "members read permitted property media objects"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'property-media'
    and exists (
      select 1
      from public.property_media m
      where m.storage_path = storage.objects.name
        and public.can_view_property_media(m.property_id, m.organization_id)
    )
  );

drop policy if exists "organization members upload property media" on storage.objects;
create policy "authorized users upload property media"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'property-media'
    and exists (
      select 1
      from public.properties p
      where p.id::text = (storage.foldername(name))[1]
        and public.can_edit_property_media(p.id, p.organization_id)
    )
  );

drop policy if exists "authorized users delete property media objects" on storage.objects;
create policy "authorized users delete property media objects"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'property-media'
    and exists (
      select 1
      from public.properties p
      where p.id::text = (storage.foldername(name))[1]
        and public.can_edit_property_media(p.id, p.organization_id)
    )
  );

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'profile-avatars',
  'profile-avatars',
  false,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp', 'image/avif']
)
on conflict (id) do update
set public = false,
    file_size_limit = 10485760,
    allowed_mime_types = excluded.allowed_mime_types;

create policy "users upload their own profile photo"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'profile-avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.current_org_id() is not null
  );

create policy "organization members view profile photos"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'profile-avatars'
    and exists (
      select 1
      from public.profiles owner_profile
      where owner_profile.id::text = (storage.foldername(name))[1]
        and owner_profile.organization_id = public.current_org_id()
    )
  );

create policy "users delete their own profile photo"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'profile-avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
