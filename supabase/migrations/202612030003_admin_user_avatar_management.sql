drop policy if exists "organization admins upload member profile photos" on storage.objects;
create policy "organization admins upload member profile photos"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'profile-avatars'
    and exists (
      select 1
      from public.profiles target_profile
      where target_profile.id::text = (storage.foldername(name))[1]
        and target_profile.organization_id = public.current_org_id()
        and public.is_org_admin(target_profile.organization_id)
    )
  );

drop policy if exists "organization admins delete member profile photos" on storage.objects;
create policy "organization admins delete member profile photos"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'profile-avatars'
    and exists (
      select 1
      from public.profiles target_profile
      where target_profile.id::text = (storage.foldername(name))[1]
        and target_profile.organization_id = public.current_org_id()
        and public.is_org_admin(target_profile.organization_id)
    )
  );
