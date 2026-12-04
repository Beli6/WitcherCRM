alter table public.deals
  add column if not exists stage_entered_at timestamptz not null default now(),
  add column if not exists stage_history jsonb not null default '[]'::jsonb;

update public.deals
set stage_history = jsonb_build_array(jsonb_build_object(
  'from', null,
  'to', stage,
  'changed_at', stage_entered_at,
  'baseline', true
))
where stage_history = '[]'::jsonb;

create index if not exists deals_org_created_idx
  on public.deals (organization_id, created_at desc);
create index if not exists clients_org_created_idx
  on public.clients (organization_id, created_at desc);

create or replace function public.track_deal_stage_changes()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    new.stage_entered_at := now();
    new.stage_history := jsonb_build_array(jsonb_build_object(
      'from', null,
      'to', new.stage,
      'changed_at', new.stage_entered_at
    ));
  elsif new.stage is distinct from old.stage then
    new.stage_entered_at := now();
    new.stage_history := coalesce(old.stage_history, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
      'from', old.stage,
      'to', new.stage,
      'changed_at', new.stage_entered_at
    ));
  else
    new.stage_entered_at := old.stage_entered_at;
    new.stage_history := old.stage_history;
  end if;
  return new;
end
$$;

create trigger track_deal_stage_changes
  before insert or update on public.deals
  for each row execute function public.track_deal_stage_changes();

revoke all on function public.track_deal_stage_changes() from public, anon;
grant execute on function public.track_deal_stage_changes() to authenticated, service_role;
