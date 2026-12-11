-- MoneyChat v2: Multi-User Personal + Social Chat Ledger Schema
-- Safe to apply on a fresh Supabase project or an existing v0 MoneyChat project.

create extension if not exists pgcrypto;

-- 1. User Profiles (multi-tenant replacement for legacy single-row profile)
create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  email text not null default '',
  currency text not null default 'INR',
  currency_symbol text not null default '₹',
  timezone text not null default 'Asia/Kolkata',
  opening_balance_paise bigint not null default 0 check (opening_balance_paise >= 0),
  onboarded boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Wallets / Accounts (Cash, Bank, UPI, Card)
create table if not exists public.wallets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  kind text not null default 'other' check (kind in ('cash', 'bank', 'upi', 'card', 'other')),
  opening_balance_paise bigint not null default 0,
  is_default boolean not null default false,
  created_at timestamptz not null default now()
);

create unique index if not exists wallets_user_lower_name_idx
  on public.wallets (user_id, lower(name));

-- 3. Server-side Security Settings (Argon2 PIN hash, lockout tracking)
-- Intentionally NOT granted to anon/authenticated clients so pin_hash never leaks.
create table if not exists public.security_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  pin_hash text not null,
  pin_failed_attempts integer not null default 0 check (pin_failed_attempts >= 0),
  pin_locked_until timestamptz,
  unlock_duration_seconds integer not null default 120 check (unlock_duration_seconds between 30 and 3600),
  updated_at timestamptz not null default now()
);

-- 4. Contacts (lightweight friend entries that can later link to real auth.users)
create table if not exists public.contacts (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  email text,
  linked_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create unique index if not exists contacts_owner_lower_name_idx
  on public.contacts (owner_user_id, lower(name));

-- 5. Groups & Group Members (shared trip / flat / couple ledgers)
create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references auth.users(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.group_members (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  contact_id uuid references public.contacts(id) on delete cascade,
  display_name text not null,
  role text not null default 'member' check (role in ('owner', 'member')),
  created_at timestamptz not null default now()
);

create index if not exists group_members_group_idx on public.group_members (group_id);
create index if not exists group_members_user_idx on public.group_members (user_id);

-- 6. Persistent Chat Messages (with idempotency and structured UI card payloads)
create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  group_id uuid references public.groups(id) on delete cascade,
  sender text not null check (sender in ('user', 'assistant', 'system')),
  content text not null,
  card_type text,
  card_payload jsonb not null default '{}'::jsonb,
  client_message_id uuid,
  created_at timestamptz not null default now()
);

create unique index if not exists chat_messages_user_client_msg_idx
  on public.chat_messages (user_id, client_message_id)
  where client_message_id is not null;

create index if not exists chat_messages_user_created_idx
  on public.chat_messages (user_id, created_at desc);

-- 7. Splits & Split Participants
create table if not exists public.splits (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references auth.users(id) on delete cascade,
  group_id uuid references public.groups(id) on delete set null,
  description text not null,
  category text not null default 'Other',
  total_amount_paise bigint not null check (total_amount_paise > 0),
  split_mode text not null default 'equal' check (split_mode in ('equal', 'exact', 'percent')),
  share_token text not null unique,
  occurred_at timestamptz not null default now(),
  is_reversed boolean not null default false,
  idempotency_key uuid,
  created_at timestamptz not null default now()
);

create unique index if not exists splits_creator_idempotency_idx
  on public.splits (created_by, idempotency_key)
  where idempotency_key is not null;

create table if not exists public.split_participants (
  id uuid primary key default gen_random_uuid(),
  split_id uuid not null references public.splits(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  contact_id uuid references public.contacts(id) on delete set null,
  display_name text not null,
  is_payer boolean not null default false,
  paid_paise bigint not null default 0 check (paid_paise >= 0),
  owed_paise bigint not null check (owed_paise >= 0),
  settled_paise bigint not null default 0 check (settled_paise >= 0),
  created_at timestamptz not null default now()
);

create index if not exists split_participants_split_idx on public.split_participants (split_id);
create index if not exists split_participants_user_idx on public.split_participants (user_id);

-- 8. Transactions (supports upgrading legacy v0 table if it already existed)
create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  wallet_id uuid references public.wallets(id) on delete set null,
  amount_paise bigint,
  type text not null check (type in ('income', 'expense')),
  category text not null default 'Other',
  description text not null default '',
  occurred_at timestamptz not null default now(),
  split_id uuid references public.splits(id) on delete set null,
  idempotency_key uuid,
  is_reversed boolean not null default false,
  reversed_by_id uuid,
  source_message_id uuid references public.chat_messages(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.transactions add column if not exists user_id uuid references auth.users(id) on delete cascade;
alter table public.transactions add column if not exists wallet_id uuid references public.wallets(id) on delete set null;
alter table public.transactions add column if not exists amount_paise bigint;
alter table public.transactions add column if not exists occurred_at timestamptz not null default now();
alter table public.transactions add column if not exists split_id uuid references public.splits(id) on delete set null;
alter table public.transactions add column if not exists idempotency_key uuid;
alter table public.transactions add column if not exists is_reversed boolean not null default false;
alter table public.transactions add column if not exists reversed_by_id uuid;
alter table public.transactions add column if not exists source_message_id uuid references public.chat_messages(id) on delete set null;

create unique index if not exists transactions_user_idempotency_idx
  on public.transactions (user_id, idempotency_key)
  where idempotency_key is not null;

create index if not exists transactions_user_occurred_idx
  on public.transactions (user_id, occurred_at desc);

-- 9. Direct IOUs (Lent / Borrowed / Khata)
create table if not exists public.ious (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  contact_id uuid references public.contacts(id) on delete set null,
  counterparty_user_id uuid references auth.users(id) on delete set null,
  counterparty_name text not null,
  direction text not null check (direction in ('lent', 'borrowed')),
  amount_paise bigint not null check (amount_paise > 0),
  settled_paise bigint not null default 0 check (settled_paise >= 0),
  note text not null default '',
  status text not null default 'open' check (status in ('open', 'partial', 'settled', 'reversed')),
  idempotency_key uuid,
  created_at timestamptz not null default now()
);

create unique index if not exists ious_user_idempotency_idx
  on public.ious (user_id, idempotency_key)
  where idempotency_key is not null;

create index if not exists ious_user_status_idx on public.ious (user_id, status);

-- 10. Settlements
create table if not exists public.settlements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  contact_id uuid references public.contacts(id) on delete set null,
  counterparty_name text not null,
  direction text not null check (direction in ('received', 'paid')),
  amount_paise bigint not null check (amount_paise > 0),
  split_id uuid references public.splits(id) on delete set null,
  iou_id uuid references public.ious(id) on delete set null,
  idempotency_key uuid,
  created_at timestamptz not null default now()
);

create unique index if not exists settlements_user_idempotency_idx
  on public.settlements (user_id, idempotency_key)
  where idempotency_key is not null;

-- 11. Audit Logs
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists audit_logs_user_created_idx on public.audit_logs (user_id, created_at desc);

-- Non-recursive SECURITY DEFINER helpers for RLS policies
create or replace function public.is_group_member(p_group_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.groups g
    where g.id = p_group_id and g.created_by = auth.uid()
  ) or exists (
    select 1 from public.group_members gm
    where gm.group_id = p_group_id and gm.user_id = auth.uid()
  );
$$;

create or replace function public.is_split_owner(p_split_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.splits s
    where s.id = p_split_id and s.created_by = auth.uid()
  );
$$;

create or replace function public.is_split_member(p_split_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select public.is_split_owner(p_split_id) or exists (
    select 1 from public.split_participants sp
    where sp.split_id = p_split_id and sp.user_id = auth.uid()
  );
$$;

-- Trigger to provision profile + default wallet when a new user signs up
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (user_id, display_name, email)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', split_part(coalesce(new.email, ''), '@', 1)),
    coalesce(new.email, '')
  )
  on conflict (user_id) do nothing;

  insert into public.wallets (user_id, name, kind, opening_balance_paise, is_default)
  values (new.id, 'Main', 'bank', 0, true)
  on conflict do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- Enable RLS across all tables and enforce strict multi-tenant isolation
alter table public.profiles enable row level security;
alter table public.wallets enable row level security;
alter table public.security_settings enable row level security;
alter table public.contacts enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.chat_messages enable row level security;
alter table public.splits enable row level security;
alter table public.split_participants enable row level security;
alter table public.transactions enable row level security;
alter table public.ious enable row level security;
alter table public.settlements enable row level security;
alter table public.audit_logs enable row level security;

-- Revoke anon access on all multi-user tables
revoke all on public.profiles, public.wallets, public.security_settings, public.contacts,
  public.groups, public.group_members, public.chat_messages, public.splits,
  public.split_participants, public.transactions, public.ious, public.settlements,
  public.audit_logs from anon;

-- Profiles policies
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles for select to authenticated using (user_id = auth.uid());
drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Wallets policies
drop policy if exists "wallets_all_own" on public.wallets;
create policy "wallets_all_own" on public.wallets for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Security settings: deny direct client reads/writes; managed by server-side Django service
revoke all on public.security_settings from authenticated;

-- Contacts policies
drop policy if exists "contacts_all_own" on public.contacts;
create policy "contacts_all_own" on public.contacts for all to authenticated using (owner_user_id = auth.uid()) with check (owner_user_id = auth.uid());

-- Groups policies
drop policy if exists "groups_select_member" on public.groups;
create policy "groups_select_member" on public.groups for select to authenticated using (public.is_group_member(id));
drop policy if exists "groups_insert_own" on public.groups;
create policy "groups_insert_own" on public.groups for insert to authenticated with check (created_by = auth.uid());
drop policy if exists "groups_update_own" on public.groups;
create policy "groups_update_own" on public.groups for update to authenticated using (created_by = auth.uid()) with check (created_by = auth.uid());

-- Group members policies
drop policy if exists "group_members_select_member" on public.group_members;
create policy "group_members_select_member" on public.group_members for select to authenticated using (public.is_group_member(group_id));
drop policy if exists "group_members_manage_owner" on public.group_members;
create policy "group_members_manage_owner" on public.group_members for all to authenticated
  using (exists (select 1 from public.groups g where g.id = group_id and g.created_by = auth.uid()))
  with check (exists (select 1 from public.groups g where g.id = group_id and g.created_by = auth.uid()));

-- Chat messages policies
drop policy if exists "chat_messages_all_own" on public.chat_messages;
create policy "chat_messages_all_own" on public.chat_messages for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Splits policies
drop policy if exists "splits_select_member" on public.splits;
create policy "splits_select_member" on public.splits for select to authenticated using (public.is_split_member(id));
drop policy if exists "splits_insert_own" on public.splits;
create policy "splits_insert_own" on public.splits for insert to authenticated with check (created_by = auth.uid());
drop policy if exists "splits_update_own" on public.splits;
create policy "splits_update_own" on public.splits for update to authenticated using (created_by = auth.uid()) with check (created_by = auth.uid());

-- Split participants policies
drop policy if exists "split_participants_select_member" on public.split_participants;
create policy "split_participants_select_member" on public.split_participants for select to authenticated using (public.is_split_member(split_id));
drop policy if exists "split_participants_manage_owner" on public.split_participants;
create policy "split_participants_manage_owner" on public.split_participants for all to authenticated
  using (public.is_split_owner(split_id))
  with check (public.is_split_owner(split_id));

-- Transactions policies
drop policy if exists "transactions_all_own" on public.transactions;
create policy "transactions_all_own" on public.transactions for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- IOUs policies
drop policy if exists "ious_select_involved" on public.ious;
create policy "ious_select_involved" on public.ious for select to authenticated using (user_id = auth.uid() or counterparty_user_id = auth.uid());
drop policy if exists "ious_manage_own" on public.ious;
create policy "ious_manage_own" on public.ious for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Settlements policies
drop policy if exists "settlements_all_own" on public.settlements;
create policy "settlements_all_own" on public.settlements for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Audit logs policies (read-only for owning user, written server-side)
drop policy if exists "audit_logs_select_own" on public.audit_logs;
create policy "audit_logs_select_own" on public.audit_logs for select to authenticated using (user_id = auth.uid());

-- Enable Realtime on splits and chat_messages for live multi-user sync
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.splits;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.split_participants;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.chat_messages;
    exception when duplicate_object then null;
    end;
  end if;
end $$;
