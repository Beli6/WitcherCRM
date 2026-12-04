create table public.communication_channels (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  provider text not null check (provider in ('whatsapp', 'instagram')),
  external_account_id text not null,
  phone_number_id text,
  display_name text not null default '',
  status text not null default 'active' check (status in ('active', 'disconnected')),
  connected_by uuid references public.profiles(id) on delete set null,
  connected_at timestamptz not null default now(),
  unique (organization_id, provider, external_account_id)
);

create table public.communication_channel_secrets (
  channel_id uuid primary key references public.communication_channels(id) on delete cascade,
  access_token text not null,
  expires_at timestamptz,
  updated_at timestamptz not null default now()
);

create table public.communication_conversations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  channel_id uuid not null references public.communication_channels(id) on delete cascade,
  external_id text not null,
  display_name text not null default '',
  last_message_preview text not null default '',
  last_message_at timestamptz not null default now(),
  last_inbound_at timestamptz,
  created_at timestamptz not null default now(),
  unique (channel_id, external_id)
);

create table public.communication_messages (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  conversation_id uuid not null references public.communication_conversations(id) on delete cascade,
  external_message_id text unique,
  direction text not null check (direction in ('inbound', 'outbound')),
  message_type text not null default 'text',
  body text not null default '',
  status text not null default 'received',
  occurred_at timestamptz not null default now(),
  sent_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index communication_channels_org_provider_idx
  on public.communication_channels (organization_id, provider, status);
create index communication_conversations_org_recent_idx
  on public.communication_conversations (organization_id, last_message_at desc);
create index communication_messages_conversation_time_idx
  on public.communication_messages (conversation_id, occurred_at);

alter table public.communication_channels enable row level security;
alter table public.communication_channel_secrets enable row level security;
alter table public.communication_conversations enable row level security;
alter table public.communication_messages enable row level security;

revoke all on public.communication_channels, public.communication_channel_secrets,
  public.communication_conversations, public.communication_messages
  from public, anon, authenticated;
grant select on public.communication_channels,
  public.communication_conversations, public.communication_messages to authenticated;
grant all on public.communication_channels, public.communication_channel_secrets,
  public.communication_conversations, public.communication_messages to service_role;

create policy "Organization members can view communication channels"
  on public.communication_channels for select to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission(organization_id, 'messages', 'view')
  );

create policy "Organization members can view communication conversations"
  on public.communication_conversations for select to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission(organization_id, 'messages', 'view')
  );

create policy "Organization members can view communication messages"
  on public.communication_messages for select to authenticated
  using (
    organization_id = public.current_org_id()
    and public.has_module_permission(organization_id, 'messages', 'view')
  );
