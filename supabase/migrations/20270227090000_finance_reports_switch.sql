-- 0215 · Who reads the finance reports. The owner (2026-12-01): "the staff members who don't have
-- superior powers like managers and authorised doctors must not be able to see the reports for
-- finance in their reports tab".
--   * a managed feature, reports.finance — "Read the finance reports" — the manager and the
--     cashier (the accountant) at first; the manager gives it to a role or to one person in
--     Settings › What each role may do, like every other switch. The report centre shows the
--     finance reports only to those who have it; each report's own rights stay as they were.
--   * the managed features are listed once (managed_permissions()); my_permissions() answers
--     from that list, so it also knows "Let a patient go with money due" (0144) and "Set up a
--     waiting-room TV" (0158), which it had never listed; it ends with the mark
--     '@reports.finance', by which the screens know this database has the new switch (a database
--     without it keeps the reports as they were).

create or replace function managed_permissions()
returns text[]
language sql immutable
as $$
  select array['payment.take', 'visit.start', 'vitals.write', 'charge.write', 'clinical.write',
               'orders.write', 'appointment.approve', 'stock.write', 'records.approve', 'stock.sell_walkin',
               'charge.override', 'visit.leave_owing', 'display.setup', 'reports.finance']
$$;
revoke all on function managed_permissions() from public, anon;
grant execute on function managed_permissions() to authenticated;

create or replace function managed_permission(p text)
returns boolean
language sql immutable
as $$
  select p = any (managed_permissions())
$$;

insert into role_permissions (role, permission)
values ('manager', 'reports.finance'), ('cashier', 'reports.finance')
on conflict do nothing;

create or replace function my_permissions()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(p), '[]'::jsonb) || '["@reports.finance"]'::jsonb
  from unnest(managed_permissions()) as p
  where has_perm(p)
$$;
revoke all on function my_permissions() from public, anon;
grant execute on function my_permissions() to authenticated;
