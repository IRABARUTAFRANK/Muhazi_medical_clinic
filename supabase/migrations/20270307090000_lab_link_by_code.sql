-- 0225 · A clinic test finds the form of its exam by its Ministry code first. The owner
-- (2026-12-02) ordered "BLOOD CULTURE", a test that came from the uploaded Ministry tariff, and
-- asked how the tariffs and tests of the laboratory are linked to the exams, their findings and
-- their presentation "so that they are linked to the correct order".
--   * A test made from a line of the Ministry's tariff keeps that line's code (service.tariff_code,
--     for example RLTC-BACT-003). The catalogue knows which exam answers each of the 630 codes
--     (lab_exam_tariff). 0224 looked at the code only through the insurers' own lists
--     (tariff_link) and then at the name: the test's own code was not read. It is now the first
--     thing read, after the laboratory's own choice.
--   * The order: 1. the exam the laboratory chose for this test (lab_service_exam);
--     2. the test's Ministry code; 3. a Ministry code an insurer's list gives the test;
--     4. the test's name, when it is exactly the exam's name or one of its other names.
--   * lab_links(): every laboratory test of the clinic with the exam whose form it opens and how
--     that was found, for the page where the laboratory checks and corrects the links.

create or replace function lab_exam_link(p_service uuid, out exam_id uuid, out how text)
language plpgsql stable security definer set search_path = public
as $$
begin
  select x.exam_id, 'chosen' into exam_id, how from lab_service_exam x where x.service_id = p_service;
  if exam_id is not null then return; end if;
  select t.exam_id, 'code' into exam_id, how
  from service s join lab_exam_tariff t on t.code = upper(trim(s.tariff_code))
  where s.id = p_service;
  if exam_id is not null then return; end if;
  select t.exam_id, 'list' into exam_id, how
  from tariff_link l join lab_exam_tariff t on t.code = l.code
  where l.service_id = p_service order by t.code limit 1;
  if exam_id is not null then return; end if;
  select e.id, 'name' into exam_id, how
  from service s, lab_exam e
  where s.id = p_service and e.active
    and (lab_fold(s.name_en) = lab_fold(e.name)
         or (coalesce(s.name_fr, '') <> '' and lab_fold(s.name_fr) = lab_fold(e.name_fr))
         or lab_fold(s.name_en) in (select lab_fold(a) from unnest(e.aliases) a)
         or lab_fold(s.name_en) in (select lab_fold(t.name) from lab_exam_tariff t where t.exam_id = e.id))
  order by e.position limit 1;
  if exam_id is null then how := null; end if;
end
$$;
revoke all on function lab_exam_link(uuid) from public, anon, authenticated;

create or replace function lab_exam_of_service(p_service uuid)
returns uuid
language sql stable security definer set search_path = public
as $$ select (lab_exam_link(p_service)).exam_id $$;

create or replace function lab_links()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  if not lab_signed_in() then raise exception 'not allowed' using errcode = '42501'; end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
        'id', s.id, 'code', s.code, 'name', s.name_en, 'tariffCode', s.tariff_code,
        'how', k.how, 'exam', e.code, 'examName', e.name, 'findings', (select count(*) from lab_finding f where f.exam_id = e.id))
        order by (k.exam_id is null) desc, s.name_en), '[]'::jsonb)
    from service s
    cross join lateral lab_exam_link(s.id) k
    left join lab_exam e on e.id = k.exam_id
    where s.service_group = 'lab' and s.active and s.deleted_at is null);
end
$$;
revoke all on function lab_links() from public, anon;
grant execute on function lab_links() to authenticated;
