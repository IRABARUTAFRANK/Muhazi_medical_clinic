-- 0239 · A standard exam that is on none of the clinic's lists. The owner (2026-12-04): "when
-- those [exams] are not found anywhere on the official lists that we uploaded and tests we
-- added manually in our system, the system must alert the staff … those exams are shown in the
-- catalogue in the kind of list that says that those exams [are not] on an official list but
-- standard to be used, and when a granted access is given they may be used then; but when
-- linking the clinic tests to them you may see it and you link it to the exam, no problem, and
-- it is used".
-- The catalogue holds every exam with its result form. An exam is "on a list" when
--   * a test the clinic sells opens it (made by hand or from a list, with a price), or
--   * a line of a list the clinic uploaded bears its Ministry code or one of its names, or
--   * a test made from an uploaded list opens it (even without a price).
-- Any other exam is a STANDARD exam on none of the clinic's lists:
--   * lab_standard_exams() gives them; unpriced_tests() marks them ("standard") for whoever
--     asks for tests, unpriced_orders() for the laboratory's worklist;
--   * asking for one needs a new switch of "Who may do what": orders.unlisted — "Order an exam
--     that is on none of the clinic's lists" — the manager alone at first. exam_test() and a
--     guard on the orders refuse the others, with words that say why;
--   * linking a test of the clinic to such an exam stays free (set_lab_link): from then on a
--     test the clinic sells opens it, and it is no longer a standard exam apart.
-- my_permissions() ends with the mark '@orders.unlisted' too, by which the screens know this
-- database has the switch (a database without it keeps ordering as it was).

create or replace function managed_permissions()
returns text[]
language sql immutable
as $$
  select array['payment.take', 'visit.start', 'vitals.write', 'charge.write', 'clinical.write',
               'orders.write', 'appointment.approve', 'stock.write', 'records.approve', 'stock.sell_walkin',
               'charge.override', 'visit.leave_owing', 'display.setup', 'reports.finance', 'orders.unlisted']
$$;
revoke all on function managed_permissions() from public, anon;
grant execute on function managed_permissions() to authenticated;

create or replace function managed_permission(p text)
returns boolean
language sql immutable
as $$
  select p = any (managed_permissions())
$$;

-- asking for tests is treating work: never reception's, the cashier's or the administrator's
create or replace function clinical_only_permission(p_permission text)
returns boolean
language sql immutable
as $$
  select p_permission in ('clinical.write', 'charge.write', 'orders.write', 'charge.manual', 'orders.unlisted')
$$;

insert into role_permissions (role, permission)
values ('manager', 'orders.unlisted')
on conflict do nothing;

create or replace function my_permissions()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(p), '[]'::jsonb) || '["@reports.finance", "@orders.unlisted"]'::jsonb
  from unnest(managed_permissions()) as p
  where has_perm(p)
$$;
revoke all on function my_permissions() from public, anon;
grant execute on function my_permissions() to authenticated;

-- The exams found on a list the clinic uploaded: by a line's code or name, or because a test
-- made from a list opens them.
create or replace function lab_exams_on_lists()
returns setof uuid
language sql stable security definer set search_path = public
as $$
  with live as (
    select upper(trim(l.code)) as code, lab_fold(l.name) as name
    from tariff_line l
    join tariff_version v on v.id = l.version_id and v.status = 'current'
    join tariff_book b on b.id = v.book_id and b.deleted_at is null and b.kind = 'treatments'
    where l.removed_at is null
  ), names as (
    select e.id, lab_fold(e.name) as name from lab_exam e where e.active
    union
    select e.id, lab_fold(e.name_fr) from lab_exam e where e.active and coalesce(e.name_fr, '') <> ''
    union
    select e.id, lab_fold(a) from lab_exam e cross join lateral unnest(e.aliases) a where e.active
    union
    select t.exam_id, lab_fold(t.name) from lab_exam_tariff t where coalesce(t.name, '') <> ''
  )
  select t.exam_id from lab_exam_tariff t join live l on l.code = t.code
  union
  select n.id from names n join live l on l.name = n.name where n.name <> ''
  union
  select k.exam_id
  from service s
  join tariff_book b on b.id = s.list_book_id and b.deleted_at is null
  cross join lateral lab_exam_link(s.id) k
  where s.deleted_at is null and s.service_group = 'lab' and k.exam_id is not null
$$;
revoke all on function lab_exams_on_lists() from public, anon, authenticated;

-- The standard exams on none of the clinic's lists: no test the clinic sells opens them and no
-- uploaded list has them.
create or replace function lab_standard_exams()
returns setof uuid
language sql stable security definer set search_path = public
as $$
  select e.id
  from lab_exam e
  where e.active
    and e.id not in (select k.exam_id
                     from service s
                     cross join lateral lab_exam_link(s.id) k
                     where s.deleted_at is null and s.active and s.service_group = 'lab' and k.exam_id is not null)
    and e.id not in (select x from lab_exams_on_lists() x where x is not null)
$$;
revoke all on function lab_standard_exams() from public, anon, authenticated;

create or replace function lab_exam_standard(p_exam uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from lab_standard_exams() x where x = p_exam)
$$;
revoke all on function lab_exam_standard(uuid) from public, anon, authenticated;

-- What may be asked for beyond the tests the clinic sells: one line per exam, each marked when
-- it is a standard exam on none of the clinic's lists.
create or replace function unpriced_tests()
returns jsonb
language sql stable security definer set search_path = public
as $$
  with sold as (
    -- the exams a test the clinic sells already opens
    select distinct k.exam_id
    from service s
    cross join lateral lab_exam_link(s.id) k
    where s.deleted_at is null and s.active and s.service_group = 'lab' and k.exam_id is not null
  ), listed as (
    select x as exam_id from lab_exams_on_lists() x where x is not null
  ), cand as (
    select s.id, s.code, s.name_en, s.name_fr, s.name_kin, s.tariff_code, b.name as list, s.created_at,
           coalesce(c.order_station::text,
                    case s.service_group when 'lab' then 'laboratory' when 'imaging' then 'ultrasound' end) as station,
           case when s.service_group = 'lab' then (lab_exam_link(s.id)).exam_id end as exam_id
    from service s
    left join tariff_book b on b.id = s.list_book_id and b.deleted_at is null
    left join service_category c on c.id = s.category_id
    left join own_cash_prices(current_date) own on own.service_id = s.id
    left join clinic_list_prices(current_date) lp on lp.service_id = s.id
    where s.deleted_at is null and not s.active
      and (b.id is not null or s.catalogue_exam is not null)
      and coalesce(c.order_station::text, case when s.service_group in ('lab', 'imaging') then 'desk' end) is not null
      and own.price is null and lp.price is null
  ), kept as (
    -- one test per exam (one of a list first, then the oldest), and never one whose exam is sold
    select distinct on (coalesce(x.exam_id::text, x.id::text)) x.*
    from cand x
    where x.exam_id is null or x.exam_id not in (select exam_id from sold)
    order by coalesce(x.exam_id::text, x.id::text), (x.list is null), x.created_at, x.name_en
  ), rows as (
    select jsonb_build_object(
             'id', k.id, 'code', k.code, 'nameEn', k.name_en, 'nameFr', k.name_fr, 'nameKin', k.name_kin,
             'tariffCode', k.tariff_code, 'list', k.list, 'station', k.station,
             'exam', e.code, 'examName', e.name, 'examNameFr', e.name_fr,
             'standard', k.exam_id is not null and k.exam_id not in (select exam_id from listed)) as j,
           k.name_en as sort
    from kept k
    left join lab_exam e on e.id = k.exam_id
    union all
    -- an exam no test leads to: asked for as itself
    select jsonb_build_object(
             'id', null, 'code', e.code, 'nameEn', e.name, 'nameFr', e.name_fr, 'nameKin', null,
             'tariffCode', null, 'list', null, 'station', 'laboratory',
             'exam', e.code, 'examName', e.name, 'examNameFr', e.name_fr,
             'standard', e.id not in (select exam_id from listed)),
           e.name
    from lab_exam e
    where e.active
      and e.id not in (select exam_id from sold)
      and e.id not in (select exam_id from cand where exam_id is not null)
  )
  select coalesce(jsonb_agg(r.j order by r.sort), '[]'::jsonb)
  from rows r
  where exists (select 1 from profiles p where p.id = auth.uid() and p.deleted_at is null and p.active)
$$;

-- The test to ask for an exam of the catalogue: the one that opens it already (a sold one
-- first), else a new test made for it. A standard exam on none of the clinic's lists is for
-- those the manager allows.
create or replace function exam_test(p_exam text)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_e lab_exam%rowtype;
  v_id uuid;
  v_active boolean;
  v_code text;
begin
  if not has_perm('orders.write') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into v_e from lab_exam where code = upper(trim(coalesce(p_exam, ''))) and active;
  if not found then
    raise exception 'this exam is not in the catalogue' using errcode = 'P0002';
  end if;
  select s.id, s.active into v_id, v_active
  from service s
  where s.deleted_at is null and s.service_group = 'lab'
    and (s.active or test_to_price(s.id))
    and (lab_exam_link(s.id)).exam_id = v_e.id
  order by s.active desc, s.created_at
  limit 1;
  if not coalesce(v_active, false) and not has_perm('orders.unlisted') then
    if lab_exam_standard(v_e.id) then
      raise exception 'this exam is on none of the lists of the clinic: the manager must allow you to order it'
        using errcode = '42501', hint = 'unlisted_exam';
    end if;
  end if;
  if v_id is not null then
    return v_id;
  end if;
  v_code := left('LABX-' || v_e.code, 40);
  if exists (select 1 from service s where s.code = v_code) then
    v_code := left('LABX-' || v_e.code, 33) || '-' || upper(substr(md5(v_e.code || clock_timestamp()::text), 1, 6));
  end if;
  insert into service (code, name_en, name_fr, service_group, category_id, active, catalogue_exam)
  values (v_code, left(v_e.name, 200), nullif(left(coalesce(v_e.name_fr, ''), 200), ''), 'lab',
          (select c.id from service_category c where c.kind = 'lab' and c.deleted_at is null order by c.created_at limit 1),
          false, v_e.code)
  returning id into v_id;
  -- its form is this exam, whatever its name becomes later
  insert into lab_service_exam (service_id, exam_id, set_by) values (v_id, v_e.id, auth.uid())
  on conflict (service_id) do update set exam_id = excluded.exam_id;
  return v_id;
end
$$;
revoke all on function exam_test(text) from public, anon;
grant execute on function exam_test(text) to authenticated;

-- The same rule on the order itself: the test made for a standard exam is asked for only by
-- those the manager allows, as long as the exam is on none of the clinic's lists. The order
-- keeps the fact (service_request.unlisted), for the laboratory's worklist.
alter table service_request add column if not exists unlisted boolean not null default false;
comment on column service_request.unlisted is 'Asked for while its exam was a standard exam on none of the lists of the clinic (0239).';

create or replace function service_request_standard_guard()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_exam uuid;
begin
  if auth.uid() is null or new.service_id is null then
    return new;
  end if;
  select e.id into v_exam
  from service s
  join lab_exam e on e.code = s.catalogue_exam
  where s.id = new.service_id and not s.active and s.catalogue_exam is not null;
  if v_exam is null then
    return new;
  end if;
  if not lab_exam_standard(v_exam) then
    return new;
  end if;
  if not has_perm('orders.unlisted') then
    raise exception 'this exam is on none of the lists of the clinic: the manager must allow you to order it'
      using errcode = '42501', hint = 'unlisted_exam';
  end if;
  new.unlisted := true;
  return new;
end
$$;
drop trigger if exists service_request_standard_guard on service_request;
create trigger service_request_standard_guard
  before insert on service_request
  for each row execute function service_request_standard_guard();

-- The orders asked for without a price and still off the bill (of one visit, or all the open
-- ones); "standard" marks the one asked for while its exam was on none of the clinic's lists.
create or replace function unpriced_orders(p_encounter uuid default null)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id, 'encounterId', r.encounter_id, 'serviceId', r.service_id, 'test', s.name_en,
      'insurer', py.name,
      'planPct', case when py.id is not null then coalesce(coverage_pct_for(cv.plan_id, s.service_group), 0) end,
      'billOpen', i.status = 'draft',
      'standard', r.unlisted)
    order by r.created_at), '[]'::jsonb)
  from service_request r
  join service s on s.id = r.service_id
  left join invoice i on i.encounter_id = r.encounter_id
  left join payer py on py.id = i.payer_id and py.type is distinct from 'cash'
  left join coverage cv on cv.id = i.coverage_id
  where r.unpriced and r.deleted_at is null and r.status <> 'cancelled'
    and (p_encounter is null or r.encounter_id = p_encounter)
    and not exists (select 1 from invoice_line l
                    where l.source_type = 'service_request' and l.source_id = r.id and l.deleted_at is null)
    and exists (select 1 from profiles p where p.id = auth.uid() and p.deleted_at is null and p.active)
$$;
revoke all on function unpriced_orders(uuid) from public, anon;
grant execute on function unpriced_orders(uuid) to authenticated;
