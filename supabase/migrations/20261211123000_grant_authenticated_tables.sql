-- Ensure authenticated users have explicit table privileges alongside RLS policies.
-- security_settings remains revoked from anon and authenticated (server-only).

grant usage on schema public to authenticated;

grant select, insert, update on public.profiles to authenticated;
grant select, insert, update, delete on
  public.wallets,
  public.contacts,
  public.groups,
  public.group_members,
  public.chat_messages,
  public.splits,
  public.split_participants,
  public.transactions,
  public.ious,
  public.settlements
to authenticated;
grant select on public.audit_logs to authenticated;
