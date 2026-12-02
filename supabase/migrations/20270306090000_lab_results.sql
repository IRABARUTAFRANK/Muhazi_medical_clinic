-- 0224 · Laboratory results from the catalogue (the second of three parts). The owner
-- (2026-12-02): "design how the results are shown to the person who ordered the test; the
-- colour presentation must be established in the system; and where the colour changes with the
-- value entered, that must work too".
--   * A clinic service (what is ordered and billed) is tied to an exam of the catalogue
--     (lab_service_exam): by the laboratory, or by itself when the service carries a Ministry
--     code of the exam or bears its name.
--   * lab_finding.colors: the colours of a finding read by colour. For a grade or a choice:
--     { "Negative": "#rrggbb", "1+": … }. For a number: { "bands": [{ "upTo": 5.5, "color": … },
--     …, { "upTo": null, "color": … }] } (the colour of the first band the value does not pass).
--     The usual strip colours are put in by the next file; the laboratory sets them to the chart
--     of the strips it uses.
--   * lab_result_form(request): what the laboratory fills for an ordered test: the exam's
--     findings with the ranges, the patient's sex and age on the day of the order, what was
--     saved before.
--   * record_lab_result(request, values, comment, verify, reason): each value is judged here
--     (the browser only previews): the range of the patient's sex and age is found, a value
--     beyond the impossible limits is refused, the flag is set (N normal, L low, H high,
--     LL / HH critical, A abnormal answer, INFO nothing to judge, UNRANGED no range for this
--     patient). The result is kept with the range and colours used that day, so a later change
--     of the catalogue never rewrites an old result. It is saved through record_result (or
--     correct_result once verified, with the reason and what was there before): every rule of
--     those two still holds. A critical value makes the notice to the doctor urgent.
--   * lab_result_detail(request): the saved result for the screens and the print.

alter table lab_finding add column if not exists colors jsonb;

create table if not exists lab_service_exam (
  service_id uuid primary key references service (id) on delete cascade,
  exam_id uuid not null references lab_exam (id) on delete cascade,
  set_by uuid references profiles (id),
  set_at timestamptz not null default now()
);
alter table lab_service_exam enable row level security;
revoke all on lab_service_exam from anon, authenticated;

-- ---------------------------------------------------------------- colours
create or replace function set_lab_finding_colors(p_finding uuid, p_colors jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_f lab_finding%rowtype;
  v_code text;
  v_new jsonb;
begin
  if not lab_may_edit() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into v_f from lab_finding where id = p_finding;
  if not found or v_f.scale = 'NAR' then
    raise exception 'only a number, a grade or a choice has colours' using errcode = '22023';
  end if;
  if p_colors is null or p_colors = '{}'::jsonb or jsonb_typeof(p_colors) <> 'object' then
    v_new := null;
  elsif v_f.scale = 'QN' then
    if jsonb_typeof(p_colors -> 'bands') <> 'array' or jsonb_array_length(p_colors -> 'bands') = 0
       or exists (select 1 from jsonb_array_elements(p_colors -> 'bands') b
                  where coalesce(b ->> 'color', '') !~ '^#[0-9a-fA-F]{6}$'
                     or (jsonb_typeof(b -> 'upTo') is not null and jsonb_typeof(b -> 'upTo') not in ('number', 'null'))) then
      raise exception 'the colours are not as expected' using errcode = '22023';
    end if;
    v_new := jsonb_build_object('bands', p_colors -> 'bands');
  else
    if exists (select 1 from jsonb_each_text(p_colors) c
               where c.value !~ '^#[0-9a-fA-F]{6}$' or not (v_f.options ? c.key)) then
      raise exception 'the colours are not as expected' using errcode = '22023';
    end if;
    v_new := p_colors;
  end if;
  select code into v_code from lab_exam where id = v_f.exam_id;
  if v_new is distinct from v_f.colors then
    update lab_finding set colors = v_new where id = p_finding;
    insert into lab_catalogue_change (by, exam_code, finding_code, what, before, after)
    values (auth.uid(), v_code, v_f.code, 'colours_changed', v_f.colors, v_new);
    update lab_exam set updated_at = now(), updated_by = auth.uid() where id = v_f.exam_id;
  end if;
  return lab_exam_detail(v_code);
end
$$;
revoke all on function set_lab_finding_colors(uuid, jsonb) from public, anon;
grant execute on function set_lab_finding_colors(uuid, jsonb) to authenticated;

-- The exam's detail now carries the colours of each finding.
create or replace function lab_exam_detail(p_code text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_e lab_exam%rowtype;
begin
  if not lab_signed_in() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into v_e from lab_exam where code = p_code;
  if not found then return null; end if;
  return jsonb_build_object(
    'code', v_e.code, 'name', v_e.name, 'nameFr', v_e.name_fr, 'discipline', v_e.discipline, 'specimen', v_e.specimen,
    'method', v_e.method, 'format', v_e.format, 'place', v_e.place, 'loinc', v_e.loinc, 'conclusion', v_e.conclusion,
    'notes', v_e.notes, 'formOf', v_e.form_of, 'aliases', v_e.aliases, 'active', v_e.active,
    'services', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'code', s.code, 'name', s.name_en) order by s.name_en), '[]'::jsonb)
                 from lab_service_exam x join service s on s.id = x.service_id where x.exam_id = v_e.id),
    'tariff', (select coalesce(jsonb_agg(jsonb_build_object('code', t.code, 'name', t.name, 'price', t.clinic_price) order by t.code), '[]'::jsonb)
               from lab_exam_tariff t where t.exam_id = v_e.id),
    'findings', (
      select coalesce(jsonb_agg(jsonb_build_object(
          'id', f.id, 'code', f.code, 'name', f.name, 'nameFr', f.name_fr, 'loinc', f.loinc, 'scale', f.scale,
          'unit', f.unit, 'altUnit', f.alt_unit, 'altFactor', f.alt_factor, 'reportAlt', f.report_alt, 'decimals', f.decimals,
          'options', f.options, 'normalOptions', f.normal_options, 'informational', f.informational, 'hint', f.hint,
          'rangeNote', f.range_note, 'source', f.source, 'confidence', f.confidence, 'colors', f.colors,
          'ranges', (select coalesce(jsonb_agg(jsonb_build_object(
              'id', r.id, 'sex', r.sex, 'ageMinDays', r.age_min_days, 'ageMaxDays', r.age_max_days, 'low', r.low, 'high', r.high,
              'critLow', r.crit_low, 'critHigh', r.crit_high, 'absLow', r.abs_low, 'absHigh', r.abs_high, 'note', r.note)
              order by r.position, r.age_min_days, r.sex), '[]'::jsonb)
            from lab_range r where r.finding_id = f.id))
          order by f.position), '[]'::jsonb)
      from lab_finding f where f.exam_id = v_e.id),
    'changes', (
      select coalesce(jsonb_agg(x order by x ->> 'at' desc), '[]'::jsonb) from (
        select jsonb_build_object('at', c.at, 'by', p.full_name, 'finding', c.finding_code, 'what', c.what,
                                  'before', c.before, 'after', c.after) as x
        from lab_catalogue_change c left join profiles p on p.id = c.by
        where c.exam_code = v_e.code
        order by c.at desc limit 30) y));
end
$$;

-- ---------------------------------------------------------------- a service and its exam
create or replace function lab_exam_of_service(p_service uuid)
returns uuid
language sql stable security definer set search_path = public
as $$
  select coalesce(
    (select x.exam_id from lab_service_exam x where x.service_id = p_service),
    -- the service carries a Ministry code of the exam
    (select t.exam_id from tariff_link l join lab_exam_tariff t on t.code = l.code
     where l.service_id = p_service order by t.code limit 1),
    -- or bears its name (English, French, or one of its other names)
    (select e.id from service s, lab_exam e
     where s.id = p_service and e.active
       and (lab_fold(s.name_en) = lab_fold(e.name)
            or (coalesce(s.name_fr, '') <> '' and lab_fold(s.name_fr) = lab_fold(e.name_fr))
            or lab_fold(s.name_en) in (select lab_fold(a) from unnest(e.aliases) a))
     order by e.position limit 1))
$$;

create or replace function set_lab_service_exam(p_service uuid, p_exam text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_exam uuid;
begin
  if not (lab_may_edit() or has_perm('orders.write')) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not exists (select 1 from service where id = p_service) then
    raise exception 'this test is not in the clinic''s list' using errcode = 'P0002';
  end if;
  if nullif(trim(coalesce(p_exam, '')), '') is null then
    delete from lab_service_exam where service_id = p_service;
    return;
  end if;
  select id into v_exam from lab_exam where code = p_exam;
  if v_exam is null then raise exception 'this exam is not in the catalogue' using errcode = 'P0002'; end if;
  insert into lab_service_exam (service_id, exam_id, set_by) values (p_service, v_exam, auth.uid())
  on conflict (service_id) do update set exam_id = excluded.exam_id, set_by = excluded.set_by, set_at = now();
end
$$;
revoke all on function set_lab_service_exam(uuid, text) from public, anon;
grant execute on function set_lab_service_exam(uuid, text) to authenticated;

-- ---------------------------------------------------------------- judging a value
-- Decimals of the unit reported (those of the main unit, moved by the size of the factor).
create or replace function lab_shown_decimals(p_decimals integer, p_factor numeric)
returns integer
language sql immutable
as $$
  select greatest(0, least(4, coalesce(p_decimals, 2)
    - case when p_factor is null or p_factor = 1 then 0 else floor(log(p_factor) + 0.000000001)::integer end))
$$;

create or replace function lab_num(p numeric, p_decimals integer)
returns text
language sql immutable
as $$
  select case when p is null then null
              when coalesce(p_decimals, 0) <= 0 then round(p)::text
              else to_char(round(p, p_decimals), 'FM999999999990.' || repeat('0', p_decimals)) end
$$;

-- The range of a finding for a patient: the sex's own before everyone's; the one named by the
-- note when the laboratory chose one, else the one without a note.
create or replace function lab_pick_range(p_finding uuid, p_sex text, p_age_days integer, p_note text)
returns lab_range
language sql stable security definer set search_path = public
as $$
  select r.* from lab_range r
  where r.finding_id = p_finding
    and (r.sex = 'ALL' or r.sex = p_sex)
    and ((p_age_days is null and r.age_min_days = 0 and r.age_max_days is null)
         or (p_age_days is not null and r.age_min_days <= p_age_days and (r.age_max_days is null or p_age_days <= r.age_max_days)))
    and (nullif(trim(coalesce(p_note, '')), '') is null or coalesce(r.note, '') = trim(p_note))
  order by (r.note is null) desc, (r.sex = p_sex) desc, r.position
  limit 1
$$;

create or replace function lab_color_of(p_colors jsonb, p_scale text, p_num numeric, p_text text)
returns text
language sql immutable
as $$
  select case
    when p_colors is null then null
    when p_scale = 'QN' then (
      select b ->> 'color' from jsonb_array_elements(p_colors -> 'bands') with ordinality as x(b, n)
      where p_num is not null and (jsonb_typeof(b -> 'upTo') is distinct from 'number' or p_num <= (b ->> 'upTo')::numeric)
      order by n limit 1)
    else p_colors ->> p_text end
$$;

-- ---------------------------------------------------------------- what the laboratory fills
create or replace function lab_may_read_request(p_request uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select lab_signed_in()
    and (is_manager() or has_perm('orders.read') or has_perm('clinical.read') or may_use_desk('laboratory'))
    and exists (select 1 from service_request q
                where q.id = p_request and q.deleted_at is null
                  and (has_perm('sensitive.read') or not sensitive_service(q.service_id)))
$$;

create or replace function lab_result_form(p_request uuid)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_req service_request%rowtype;
  v_exam lab_exam%rowtype;
  v_exam_id uuid;
  v_sex text;
  v_birth date;
  v_age integer;
  v_name text;
  v_words text[];
begin
  if not lab_may_read_request(p_request) then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into v_req from service_request where id = p_request;
  select case p.sex when 'male' then 'M' when 'female' then 'F' end, p.birth_date
    into v_sex, v_birth
  from encounter e join patient p on p.id = e.patient_id where e.id = v_req.encounter_id;
  v_age := case when v_birth is not null then greatest(0, (v_req.created_at::date - v_birth)) end;
  select s.name_en into v_name from service s where s.id = v_req.service_id;
  v_exam_id := lab_exam_of_service(v_req.service_id);
  if v_exam_id is null then
    -- the laboratory says which exam this test is: those sharing most of its words first
    v_words := array(select w from unnest(string_to_array(lab_fold(v_name), ' ')) w where length(w) >= 3);
    return jsonb_build_object(
      'exam', null, 'serviceId', v_req.service_id, 'test', v_name, 'sex', v_sex, 'ageDays', v_age,
      'suggestions', (
        select coalesce(jsonb_agg(jsonb_build_object('code', y.code, 'name', y.name, 'nameFr', y.name_fr) order by y.n desc, y.position), '[]'::jsonb)
        from (select e.code, e.name, e.name_fr, e.position,
                     (select count(*) from unnest(v_words) w where e.hay like '%' || w || '%') as n
              from lab_exam e where e.active
              order by 5 desc, e.position limit 8) y
        where y.n > 0));
  end if;
  select * into v_exam from lab_exam where id = v_exam_id;
  return jsonb_build_object(
    'serviceId', v_req.service_id, 'test', v_name, 'sex', v_sex, 'ageDays', v_age,
    'exam', jsonb_build_object('code', v_exam.code, 'name', v_exam.name, 'nameFr', v_exam.name_fr,
                               'specimen', v_exam.specimen, 'format', v_exam.format),
    'findings', (
      select coalesce(jsonb_agg(jsonb_build_object(
          'id', f.id, 'code', f.code, 'name', f.name, 'nameFr', f.name_fr, 'scale', f.scale,
          'unit', f.unit, 'altUnit', f.alt_unit, 'altFactor', f.alt_factor, 'reportAlt', f.report_alt, 'decimals', f.decimals,
          'options', f.options, 'normalOptions', f.normal_options, 'informational', f.informational, 'hint', f.hint,
          'rangeNote', f.range_note, 'colors', f.colors,
          'ranges', (select coalesce(jsonb_agg(jsonb_build_object(
              'id', r.id, 'sex', r.sex, 'ageMinDays', r.age_min_days, 'ageMaxDays', r.age_max_days, 'low', r.low, 'high', r.high,
              'critLow', r.crit_low, 'critHigh', r.crit_high, 'absLow', r.abs_low, 'absHigh', r.abs_high, 'note', r.note)
              order by r.position, r.age_min_days, r.sex), '[]'::jsonb)
            from lab_range r where r.finding_id = f.id))
          order by f.position), '[]'::jsonb)
      from lab_finding f where f.exam_id = v_exam.id),
    'saved', (select d.detail -> 'lab' from diagnostic_report d
              where d.service_request_id = p_request and d.deleted_at is null),
    'verified', exists (select 1 from diagnostic_report d
                        where d.service_request_id = p_request and d.deleted_at is null and d.verified_at is not null));
end
$$;
revoke all on function lab_result_form(uuid) from public, anon;
grant execute on function lab_result_form(uuid) to authenticated;

-- ---------------------------------------------------------------- saving the result
create or replace function record_lab_result(
  p_request uuid,
  p_values jsonb,
  p_comment text default null,
  p_verify boolean default true,
  p_reason text default null
)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_req service_request%rowtype;
  v_rep diagnostic_report%rowtype;
  v_exam lab_exam%rowtype;
  v_f lab_finding%rowtype;
  v_r lab_range%rowtype;
  v_in jsonb;
  v_sex text;
  v_birth date;
  v_age integer;
  v_raw text;
  v_cmp text;
  v_shown numeric;
  v_main numeric;
  v_k numeric;
  v_d integer;
  v_flag text;
  v_unit text;
  v_opt text;
  v_m text[];
  v_items jsonb := '[]'::jsonb;
  v_lines text := '';
  v_crit text := '';
  v_out text := '';
  v_abn integer := 0;
  v_critical integer := 0;
  v_comment text := nullif(trim(coalesce(p_comment, '')), '');
  v_word text;
  v_detail jsonb;
  v_text text;
  v_impression text;
  v_amended jsonb := '[]'::jsonb;
begin
  select * into v_req from service_request where id = p_request and deleted_at is null;
  if not found then raise exception 'test order not found' using errcode = 'P0002'; end if;
  if p_values is null or jsonb_typeof(p_values) <> 'array' then
    raise exception 'give the values of the result' using errcode = '22023';
  end if;
  select * into v_exam from lab_exam where id = lab_exam_of_service(v_req.service_id);
  if not found then
    raise exception 'say first which exam of the catalogue this test is' using errcode = '22023', hint = 'lab_no_exam';
  end if;
  select case p.sex when 'male' then 'M' when 'female' then 'F' end, p.birth_date
    into v_sex, v_birth
  from encounter e join patient p on p.id = e.patient_id where e.id = v_req.encounter_id;
  v_age := case when v_birth is not null then greatest(0, (v_req.created_at::date - v_birth)) end;

  for v_f in select * from lab_finding where exam_id = v_exam.id order by position loop
    select x into v_in from jsonb_array_elements(p_values) x where x ->> 'code' = v_f.code limit 1;
    v_raw := nullif(trim(coalesce(v_in ->> 'value', '')), '');
    if v_in is null or v_raw is null then continue; end if;
    v_cmp := null; v_shown := null; v_main := null; v_flag := 'INFO'; v_r := null; v_opt := null;
    v_k := case when v_f.report_alt and v_f.alt_unit is not null and v_f.alt_factor is not null then v_f.alt_factor else 1 end;
    v_d := lab_shown_decimals(v_f.decimals, v_k);
    v_unit := case when v_k <> 1 then v_f.alt_unit else v_f.unit end;
    if v_f.scale = 'QN' then
      v_m := regexp_match(v_raw, '^(<=|>=|<|>)?\s*(-?[0-9]+(?:[.,][0-9]+)?)$');
      if v_m is null then
        raise exception 'the value of % must be a number', v_f.name using errcode = '22023', hint = 'lab_not_number';
      end if;
      v_cmp := v_m[1];
      v_shown := replace(v_m[2], ',', '.')::numeric;
      v_main := v_shown / v_k;
      v_r := lab_pick_range(v_f.id, v_sex, v_age, v_in ->> 'note');
      if v_r.id is null then
        v_flag := 'UNRANGED';
      else
        if (v_r.abs_low is not null and v_main < v_r.abs_low) or (v_r.abs_high is not null and v_main > v_r.abs_high) then
          raise exception 'the value of % is outside what is possible: check the unit and the decimal point', v_f.name
            using errcode = '22023', hint = 'lab_impossible';
        end if;
        v_flag := case
          when v_r.crit_low is not null and v_main <= v_r.crit_low then 'LL'
          when v_r.crit_high is not null and v_main >= v_r.crit_high then 'HH'
          when v_r.low is not null and v_main < v_r.low then 'L'
          when v_r.high is not null and v_main > v_r.high then 'H'
          else 'N' end;
      end if;
      v_raw := coalesce(v_cmp, '') || lab_num(v_shown, greatest(v_d, scale(v_shown)));
    elsif v_f.scale in ('ORD', 'NOM') then
      -- the answer as the catalogue writes it
      select o into v_opt from jsonb_array_elements_text(coalesce(v_f.options, '[]'::jsonb)) o
      where lower(o) = lower(v_raw) limit 1;
      if v_opt is null then
        raise exception 'the answer of % is not one of its choices', v_f.name using errcode = '22023', hint = 'lab_not_option';
      end if;
      v_raw := v_opt;
      v_flag := case when v_f.informational then 'INFO'
                     when coalesce(v_f.normal_options, '[]'::jsonb) ? v_opt then 'N' else 'A' end;
    else
      v_raw := left(v_raw, 4000);
      v_flag := 'INFO';
    end if;
    if v_flag in ('L', 'H', 'A') then v_abn := v_abn + 1; end if;
    if v_flag in ('LL', 'HH') then v_abn := v_abn + 1; v_critical := v_critical + 1; end if;
    v_word := case v_flag when 'L' then 'low' when 'H' then 'high' when 'LL' then 'CRITICAL LOW'
                          when 'HH' then 'CRITICAL HIGH' when 'A' then 'abnormal' end;
    v_items := v_items || jsonb_build_object(
      'code', v_f.code, 'name', v_f.name, 'nameFr', v_f.name_fr, 'scale', v_f.scale,
      'raw', v_raw, 'cmp', v_cmp, 'value', v_shown, 'main', v_main,
      'unit', case when v_f.scale = 'QN' then coalesce(v_unit, '') end,
      'decimals', case when v_f.scale = 'QN' then v_d end,
      'flag', v_flag,
      'range', case when v_r.id is not null then jsonb_build_object(
          'low', round(v_r.low * v_k, v_d), 'high', round(v_r.high * v_k, v_d),
          'critLow', round(v_r.crit_low * v_k, v_d), 'critHigh', round(v_r.crit_high * v_k, v_d),
          'sex', v_r.sex, 'ageMinDays', v_r.age_min_days, 'ageMaxDays', v_r.age_max_days, 'note', v_r.note) end,
      'options', case when v_f.scale in ('ORD', 'NOM') then v_f.options end,
      'normalOptions', case when v_f.scale in ('ORD', 'NOM') then v_f.normal_options end,
      'colors', v_f.colors,
      'color', lab_color_of(v_f.colors, v_f.scale, v_shown, v_raw));
    -- the same result in words, for every screen and print that shows the text
    v_lines := v_lines || v_f.name || ': ' || v_raw
      || case when v_f.scale = 'QN' and coalesce(v_unit, '') <> '' then ' ' || v_unit else '' end
      || case when v_word is not null then '  [' || v_word || ']' else '' end
      || case when v_r.id is not null and (v_r.low is not null or v_r.high is not null) then
           '  (normal ' || case when v_r.low is not null and v_r.high is not null then lab_num(v_r.low * v_k, v_d) || ' – ' || lab_num(v_r.high * v_k, v_d)
                                when v_r.low is not null then '≥ ' || lab_num(v_r.low * v_k, v_d)
                                else '≤ ' || lab_num(v_r.high * v_k, v_d) end || ')'
         else '' end
      || E'\n';
    if v_flag in ('LL', 'HH') then
      v_crit := v_crit || case when v_crit = '' then '' else '; ' end || v_f.name || ' ' || v_raw
        || case when coalesce(v_unit, '') <> '' and v_f.scale = 'QN' then ' ' || v_unit else '' end;
    elsif v_flag in ('L', 'H', 'A') then
      v_out := v_out || case when v_out = '' then '' else ', ' end || v_f.name || ' (' || v_word || ')';
    end if;
  end loop;
  if jsonb_array_length(v_items) = 0 then
    raise exception 'give at least one value of the result' using errcode = '22023';
  end if;

  v_text := rtrim(v_lines, E'\n');
  v_impression := concat_ws(' ',
    case when v_crit <> '' then 'CRITICAL: ' || v_crit || '.' end,
    case when v_out <> '' then 'Outside normal: ' || v_out || '.' end,
    case when v_crit = '' and v_out = '' and v_comment is null then 'All values within normal limits.' end,
    v_comment);

  select * into v_rep from diagnostic_report where service_request_id = p_request and deleted_at is null;
  if found and v_rep.detail ? 'lab' then
    v_amended := coalesce(v_rep.detail -> 'lab' -> 'amended', '[]'::jsonb);
  end if;
  if found and v_rep.verified_at is not null then
    -- a verified result is corrected, with the reason; what was there is kept with it
    v_amended := v_amended || jsonb_build_object(
      'at', now(), 'by', (select full_name from profiles where id = auth.uid()),
      'reason', trim(coalesce(p_reason, '')),
      'before', (select coalesce(jsonb_agg(jsonb_build_object('code', b ->> 'code', 'name', b ->> 'name', 'raw', b ->> 'raw',
                                                               'unit', b ->> 'unit', 'flag', b ->> 'flag')), '[]'::jsonb)
                 from jsonb_array_elements(coalesce(v_rep.detail -> 'lab' -> 'findings', '[]'::jsonb)) b));
  end if;
  v_detail := jsonb_build_object('lab', jsonb_build_object(
    'exam', v_exam.code, 'examName', v_exam.name, 'examNameFr', v_exam.name_fr, 'specimen', v_exam.specimen,
    'sex', v_sex, 'ageDays', v_age, 'comment', v_comment,
    'summary', jsonb_build_object('total', jsonb_array_length(v_items), 'abnormal', v_abn, 'critical', v_critical),
    'findings', v_items, 'amended', v_amended));

  if v_rep.id is not null and v_rep.verified_at is not null then
    perform correct_result(p_request, v_text, v_impression, p_reason);
    update diagnostic_report set detail = coalesce(detail, '{}'::jsonb) || v_detail where id = v_rep.id;
  else
    perform record_result(p_request, v_text, v_impression, coalesce(p_verify, true),
                          coalesce(v_rep.detail, '{}'::jsonb) || v_detail);
  end if;
  -- a critical value: the notice the doctor just got is urgent, and says so
  if v_critical > 0 then
    update notification set urgent = true, params = params || jsonb_build_object('critical', v_critical)
    where kind = 'result' and created_by = auth.uid() and created_at = now()
      and link = '/app/visit?encounter=' || v_req.encounter_id;
  end if;
  return v_detail -> 'lab';
end
$$;
revoke all on function record_lab_result(uuid, jsonb, text, boolean, text) from public, anon;
grant execute on function record_lab_result(uuid, jsonb, text, boolean, text) to authenticated;

create or replace function lab_result_detail(p_request uuid)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  if not lab_may_read_request(p_request) then return null; end if;
  return (select d.detail -> 'lab' from diagnostic_report d
          where d.service_request_id = p_request and d.deleted_at is null);
end
$$;
revoke all on function lab_result_detail(uuid) from public, anon;
grant execute on function lab_result_detail(uuid) to authenticated;
