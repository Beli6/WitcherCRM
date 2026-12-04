alter table public.profiles
  add column if not exists business_system_experience text,
  add column if not exists business_sector text;

alter table public.profiles
  drop constraint if exists profiles_business_system_experience_check,
  add constraint profiles_business_system_experience_check
    check (
      business_system_experience is null
      or business_system_experience in ('none', 'basic', 'intermediate', 'advanced')
    ),
  drop constraint if exists profiles_business_sector_check,
  add constraint profiles_business_sector_check
    check (
      business_sector is null
      or length(btrim(business_sector)) between 1 and 120
    );

grant update (business_system_experience, business_sector)
  on public.profiles to authenticated;
