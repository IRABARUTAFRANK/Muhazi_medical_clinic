-- 0238 · Every exam of the laboratory catalogue can be asked for. The owner (2026-12-03): "I want
-- that all those kinds of tests are shown on the part where I choose the tests and exams to
-- order, so that I may order them even if they have some things not filled in — they may be
-- filled by the staff in charge … make sure they do not conflict with the clinic's tests: no
-- duplicates or misrepresentation".
-- Since 0233 a test of an uploaded list without a price may be asked for. What was missing:
--   * the same exam was offered several times (two lines of a list for one exam, or a line
--     without a price beside the test the clinic already sells for that exam);
--   * an exam of the catalogue that no test of the clinic leads to could not be asked for.
-- Now unpriced_tests() gives, for whoever asks for tests, ONE line per exam that the clinic
-- does not sell yet:
--   * an exam a sold test already opens is left out (the sold test is the one to choose);
--   * of several tests without a price that open the same exam, one is kept;
--   * an exam no test leads to is given as itself (no test yet).
-- exam_test(exam) gives the test to ask for such an exam: the one that already opens it, else a
-- new test named as the catalogue names it, without a price, kept out of the price lists until
-- the laboratory prices it (price_test_order, 0233). service.catalogue_exam marks such a test.

alter table service add column if not exists catalogue_exam text;
comment on column service.catalogue_exam is 'The exam of the laboratory catalogue this test was made for when it was first asked for (0238).';

-- A test that may be asked for although it is not "active": made from an uploaded list whose
-- line has no price, or made for an exam of the catalogue; and it has no price today.
create or replace function test_to_price(p_service uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1
    from service s
    left join tariff_book b on b.id = s.list_book_id and b.deleted_at is null
    left join service_category c on c.id = s.category_id
    where s.id = p_service and s.deleted_at is null and not s.active
      and (b.id is not null or s.catalogue_exam is not null)
      and coalesce(c.order_station::text, case when s.service_group in ('lab', 'imaging') then 'desk' end) is not null
      and not exists (select 1 from price_source_for(s.id, null, null) pf where pf.price is not null))
$$;

-- What may be asked for beyond the tests the clinic sells: one line per exam.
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
    -- one test per exam (the oldest), and never one whose exam is already sold
    select distinct on (coalesce(x.exam_id::text, x.id::text)) x.*
    from cand x
    where x.exam_id is null or x.exam_id not in (select exam_id from sold)
    order by coalesce(x.exam_id::text, x.id::text), x.created_at, x.name_en
  ), rows as (
    select jsonb_build_object(
             'id', k.id, 'code', k.code, 'nameEn', k.name_en, 'nameFr', k.name_fr, 'nameKin', k.name_kin,
             'tariffCode', k.tariff_code, 'list', k.list, 'station', k.station,
             'exam', e.code, 'examName', e.name, 'examNameFr', e.name_fr) as j,
           k.name_en as sort
    from kept k
    left join lab_exam e on e.id = k.exam_id
    union all
    -- an exam no test leads to: asked for as itself
    select jsonb_build_object(
             'id', null, 'code', e.code, 'nameEn', e.name, 'nameFr', e.name_fr, 'nameKin', null,
             'tariffCode', null, 'list', null, 'station', 'laboratory',
             'exam', e.code, 'examName', e.name, 'examNameFr', e.name_fr),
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
-- first), else a new test made for it.
create or replace function exam_test(p_exam text)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_e lab_exam%rowtype;
  v_id uuid;
  v_code text;
begin
  if not has_perm('orders.write') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into v_e from lab_exam where code = upper(trim(coalesce(p_exam, ''))) and active;
  if not found then
    raise exception 'this exam is not in the catalogue' using errcode = 'P0002';
  end if;
  select s.id into v_id
  from service s
  where s.deleted_at is null and s.service_group = 'lab'
    and (s.active or test_to_price(s.id))
    and (lab_exam_link(s.id)).exam_id = v_e.id
  order by s.active desc, s.created_at
  limit 1;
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
