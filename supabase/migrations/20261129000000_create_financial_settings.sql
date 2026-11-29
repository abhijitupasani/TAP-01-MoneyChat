create table if not exists public.settings (
  id integer primary key check (id = 1),
  pin text not null check (pin ~ '^[0-9]{4}$')
);

alter table public.settings enable row level security;

revoke all on table public.settings from anon, authenticated;
grant select on table public.settings to anon;

drop policy if exists "Allow anon to read PIN setting" on public.settings;
create policy "Allow anon to read PIN setting"
  on public.settings
  for select
  to anon
  using (id = 1);
