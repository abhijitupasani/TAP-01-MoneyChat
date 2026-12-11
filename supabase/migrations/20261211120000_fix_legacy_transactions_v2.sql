-- Safe cleanup for existing v0 MoneyChat `transactions` tables when upgrading to v2.
-- Handles two v0 cases:
--   1) v0 `transactions.id` was integer/bigint -> renames legacy table to `transactions_legacy_v0` and creates v2 `transactions`.
--   2) v0 `transactions.id` was already uuid with a NOT NULL `amount` column -> drops NOT NULL on `amount` and backfills `amount_paise`.

do $$
declare
  v_id_type text;
begin
  select data_type into v_id_type
  from information_schema.columns
  where table_schema = 'public'
    and table_name = 'transactions'
    and column_name = 'id';

  if v_id_type is not null and v_id_type <> 'uuid' then
    alter table public.transactions rename to transactions_legacy_v0;

    create table public.transactions (
      id uuid primary key default gen_random_uuid(),
      user_id uuid not null references auth.users(id) on delete cascade,
      wallet_id uuid references public.wallets(id) on delete set null,
      amount_paise bigint not null check (amount_paise > 0),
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

    create unique index if not exists transactions_user_idempotency_idx
      on public.transactions (user_id, idempotency_key)
      where idempotency_key is not null;

    create index if not exists transactions_user_occurred_idx
      on public.transactions (user_id, occurred_at desc);

    alter table public.transactions enable row level security;
    revoke all on public.transactions from anon;
    drop policy if exists "transactions_all_own" on public.transactions;
    create policy "transactions_all_own"
      on public.transactions
      for all
      to authenticated
      using (user_id = auth.uid())
      with check (user_id = auth.uid());
  elsif exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'transactions'
      and column_name = 'amount'
  ) then
    alter table public.transactions alter column amount drop not null;
    alter table public.transactions alter column amount set default 0;

    update public.transactions
    set amount_paise = round(amount * 100)::bigint
    where amount_paise is null and amount is not null;
  end if;
end $$;
