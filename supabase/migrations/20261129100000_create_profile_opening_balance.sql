create table if not exists public.profile (
  id integer primary key check (id = 1),
  opening_balance numeric not null check (opening_balance >= 0)
);

alter table public.profile enable row level security;

revoke all on table public.profile from anon, authenticated;
grant select, insert, update on table public.profile to anon;

drop policy if exists "Allow anon to read profile" on public.profile;
create policy "Allow anon to read profile"
  on public.profile
  for select
  to anon
  using (id = 1);

drop policy if exists "Allow anon to create profile" on public.profile;
create policy "Allow anon to create profile"
  on public.profile
  for insert
  to anon
  with check (id = 1);

drop policy if exists "Allow anon to update profile" on public.profile;
create policy "Allow anon to update profile"
  on public.profile
  for update
  to anon
  using (id = 1)
  with check (id = 1);
