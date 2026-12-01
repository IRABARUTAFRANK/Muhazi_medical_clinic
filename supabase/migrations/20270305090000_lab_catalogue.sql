-- 0223 · The laboratory catalogue: for every laboratory exam, what the laboratory measures and
-- how each finding is written down. The owner (2026-12-01): "every lab exam must know its
-- findings, units and normal values by sex and age; research all the possible lab tests and how
-- they are measured and their findings represented; for the units, make it possible to select
-- what the laboratory prefers; we follow the global ranges". This is the first of three parts:
-- the catalogue itself (this file, filled by the next one from supabase/lab-catalogue), then the
-- result form with its flags, then the linking of uploaded tariff lines.
--   * lab_exam: an exam as the laboratory does it (what is ordered and reported together): its
--     sample, its method, how its result looks as a whole, whether a clinic laboratory can do it
--     or it is sent out, its other names (English and French) used to find it by name.
--   * lab_exam_tariff: the lines of the Ministry's tariff (codes RLTC-…) an exam answers, with
--     the general-clinic price printed there. A Ministry code belongs to one exam.
--   * lab_finding: one thing the laboratory writes for an exam: a number with its unit (and
--     the other unit it may be reported in, with the factor between the two), a grade, a choice
--     or free text. `report_alt` is the laboratory's choice of unit: false = `unit`, true =
--     `alt_unit`. Ranges are always kept in `unit`; the screens convert.
--   * lab_range: the normal values of a number for a sex and an age span (in days, both ends
--     included; no upper end = for life), with the critical limits (the doctor is told at once)
--     and the impossible limits (a typing mistake: refused). Two ranges of the same sex and age
--     are told apart by their note (fasting / random, a trimester of pregnancy, morning / evening).
--   * lab_profile: tests ordered as one (liver, kidney, lipids…): a list of exams.
--   * lab_catalogue_change: who changed what in the catalogue, with the values before and after.
-- Reading: everyone signed in. Changing (ranges, units, where an exam is done): the manager,
-- whoever keeps the catalogue, and whoever works at the laboratory desk.

create table if not exists lab_exam (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9][A-Z0-9_]{0,39}$'),
  name text not null,
  name_fr text,
  discipline text not null,
  specimen text,
  method text,
  format text not null check (format in ('numeric-panel', 'single-number', 'qualitative', 'semi-quantitative', 'titre', 'microscopy', 'culture', 'blood-group', 'narrative')),
  place text not null default 'referral' check (place in ('clinic', 'referral')),
  loinc text,
  conclusion text,
  notes text,
  form_of text,
  aliases text[] not null default '{}',
  hay text not null default '',
  active boolean not null default true,
  service_id uuid references service (id),
  position integer not null default 0,
  updated_at timestamptz not null default now(),
  updated_by uuid references profiles (id)
);
comment on table lab_exam is 'The laboratory catalogue: an exam as the laboratory does it, with its sample, method and other names (0223).';
create table if not exists lab_exam_tariff (
  code text primary key,
  exam_id uuid not null references lab_exam (id) on delete cascade,
  name text not null,
  clinic_price integer
);
create index if not exists lab_exam_tariff_exam on lab_exam_tariff (exam_id);
create table if not exists lab_finding (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references lab_exam (id) on delete cascade,
  code text not null check (code ~ '^[A-Z0-9][A-Z0-9_]{0,39}$'),
  position integer not null default 0,
  name text not null,
  name_fr text,
  loinc text,
  scale text not null check (scale in ('QN', 'ORD', 'NOM', 'NAR')),
  unit text,
  alt_unit text,
  alt_factor numeric check (alt_factor is null or alt_factor > 0),
  report_alt boolean not null default false,
  decimals integer check (decimals is null or decimals between 0 and 4),
  options jsonb,
  normal_options jsonb,
  informational boolean not null default false,
  hint text,
  range_note text,
  source text,
  confidence text check (confidence is null or confidence in ('high', 'medium', 'low')),
  unique (exam_id, code),
  check (not report_alt or alt_unit is not null)
);
create table if not exists lab_range (
  id uuid primary key default gen_random_uuid(),
  finding_id uuid not null references lab_finding (id) on delete cascade,
  position integer not null default 0,
  sex text not null check (sex in ('M', 'F', 'ALL')),
  age_min_days integer not null default 0 check (age_min_days >= 0),
  age_max_days integer check (age_max_days is null or age_max_days >= age_min_days),
  low numeric,
  high numeric,
  crit_low numeric,
  crit_high numeric,
  abs_low numeric,
  abs_high numeric,
  note text,
  check (low is not null or high is not null)
);
create index if not exists lab_range_finding on lab_range (finding_id, position);
create table if not exists lab_profile (
  code text primary key,
  name text not null,
  name_fr text,
  aliases text[] not null default '{}',
  note text,
  exams text[] not null default '{}',
  position integer not null default 0
);
create table if not exists lab_catalogue_change (
  id uuid primary key default gen_random_uuid(),
  at timestamptz not null default now(),
  by uuid references profiles (id),
  exam_code text not null,
  finding_code text,
  what text not null,
  before jsonb,
  after jsonb
);
create index if not exists lab_catalogue_change_exam on lab_catalogue_change (exam_code, at desc);
alter table lab_exam enable row level security;
alter table lab_exam_tariff enable row level security;
alter table lab_finding enable row level security;
alter table lab_range enable row level security;
alter table lab_profile enable row level security;
alter table lab_catalogue_change enable row level security;
revoke all on lab_exam, lab_exam_tariff, lab_finding, lab_range, lab_profile, lab_catalogue_change from anon, authenticated;

-- Words as searched: small letters, no accents, one space.
create or replace function lab_fold(p text)
returns text
language sql immutable
as $$
  select trim(regexp_replace(
    translate(lower(coalesce(p, '')),
      'àâäáãåçéèêëíìîïñóòôöõúùûüýÿœæ’',
      'aaaaaaceeeeiiiinooooouuuuyyoa'''),
    '\s+', ' ', 'g'))
$$;

-- ---------------------------------------------------------------- filling the catalogue
-- The research (supabase/lab-catalogue/catalogue.json) put in the tables. An exam already here
-- (by its code) is left as it is: what the laboratory corrected is never overwritten.
create or replace function lab_catalogue_load(p jsonb)
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  v_e jsonb;
  v_p jsonb;
  v_r jsonb;
  v_exam uuid;
  v_finding uuid;
  v_n integer := 0;
  v_i integer := 0;
  v_j integer;
  v_k integer;
begin
  for v_e in select * from jsonb_array_elements(coalesce(p -> 'exams', '[]'::jsonb)) loop
    v_i := v_i + 1;
    if exists (select 1 from lab_exam where code = v_e ->> 'panelCode') then continue; end if;
    insert into lab_exam (code, name, name_fr, discipline, specimen, method, format, place, loinc, conclusion, notes, form_of, aliases, hay, position)
    values (
      v_e ->> 'panelCode', v_e ->> 'name', v_e ->> 'nameFr', v_e ->> 'discipline', v_e ->> 'specimen', v_e ->> 'method',
      v_e ->> 'format', v_e ->> 'where', v_e ->> 'loinc', v_e ->> 'conclusion', nullif(v_e ->> 'notes', ''), v_e ->> 'form',
      coalesce(array(select jsonb_array_elements_text(v_e -> 'aliases')), '{}'),
      lab_fold(concat_ws(' ', v_e ->> 'panelCode', v_e ->> 'name', v_e ->> 'nameFr',
        (select string_agg(a, ' ') from jsonb_array_elements_text(v_e -> 'aliases') a),
        (select string_agg(concat_ws(' ', m ->> 'code', m ->> 'name'), ' ') from jsonb_array_elements(v_e -> 'ministry') m),
        (select string_agg(concat_ws(' ', f ->> 'name', f ->> 'nameFr'), ' ') from jsonb_array_elements(v_e -> 'parameters') f))),
      v_i)
    returning id into v_exam;
    insert into lab_exam_tariff (code, exam_id, name, clinic_price)
    select m ->> 'code', v_exam, m ->> 'name', nullif(m ->> 'clinicPrice', '')::integer
    from jsonb_array_elements(coalesce(v_e -> 'ministry', '[]'::jsonb)) m
    on conflict (code) do nothing;
    v_j := 0;
    for v_p in select * from jsonb_array_elements(coalesce(v_e -> 'parameters', '[]'::jsonb)) loop
      v_j := v_j + 1;
      insert into lab_finding (exam_id, code, position, name, name_fr, loinc, scale, unit, alt_unit, alt_factor, decimals,
        options, normal_options, informational, hint, range_note, source, confidence)
      values (
        v_exam, v_p ->> 'code', v_j, v_p ->> 'name', v_p ->> 'nameFr', v_p ->> 'loinc', v_p ->> 'scale',
        case when v_p ->> 'scale' = 'QN' then coalesce(v_p ->> 'unit', '') end,
        nullif(v_p ->> 'altUnit', ''), nullif(v_p ->> 'altFactor', '')::numeric,
        case when v_p ->> 'scale' = 'QN' then coalesce((v_p ->> 'decimals')::integer, 2) end,
        case when v_p ->> 'scale' in ('ORD', 'NOM') then v_p -> 'options' end,
        case when v_p ->> 'scale' in ('ORD', 'NOM') then coalesce(v_p -> 'normalOptions', '[]'::jsonb) end,
        coalesce((v_p ->> 'informational')::boolean, false),
        nullif(v_p ->> 'hint', ''), nullif(v_p ->> 'rangeNote', ''), nullif(v_p ->> 'source', ''), v_p ->> 'confidence')
      returning id into v_finding;
      -- a second unit without its factor cannot be offered
      update lab_finding set alt_unit = null where id = v_finding and alt_factor is null;
      v_k := 0;
      for v_r in select * from jsonb_array_elements(coalesce(v_p -> 'ranges', '[]'::jsonb)) loop
        v_k := v_k + 1;
        insert into lab_range (finding_id, position, sex, age_min_days, age_max_days, low, high, crit_low, crit_high, abs_low, abs_high, note)
        values (v_finding, v_k, v_r ->> 'sex', (v_r ->> 'ageMinDays')::integer, nullif(v_r ->> 'ageMaxDays', '')::integer,
          nullif(v_r ->> 'low', '')::numeric, nullif(v_r ->> 'high', '')::numeric,
          nullif(v_r ->> 'critLow', '')::numeric, nullif(v_r ->> 'critHigh', '')::numeric,
          nullif(v_r ->> 'absLow', '')::numeric, nullif(v_r ->> 'absHigh', '')::numeric, nullif(v_r ->> 'note', ''));
      end loop;
    end loop;
    v_n := v_n + 1;
  end loop;
  v_i := 0;
  for v_e in select * from jsonb_array_elements(coalesce(p -> 'profiles', '[]'::jsonb)) loop
    v_i := v_i + 1;
    insert into lab_profile (code, name, name_fr, aliases, note, exams, position)
    values (v_e ->> 'code', v_e ->> 'name', v_e ->> 'nameFr',
      coalesce(array(select jsonb_array_elements_text(v_e -> 'aliases')), '{}'), nullif(v_e ->> 'note', ''),
      coalesce(array(select jsonb_array_elements_text(v_e -> 'exams')), '{}'), v_i)
    on conflict (code) do nothing;
  end loop;
  return v_n;
end
$$;
revoke all on function lab_catalogue_load(jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------- reading
create or replace function lab_signed_in()
returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from profiles where id = auth.uid() and deleted_at is null and active) $$;

create or replace function lab_may_edit()
returns boolean
language sql stable security definer set search_path = public
as $$ select lab_signed_in() and (is_manager() or has_perm('catalogue.write') or may_use_desk('laboratory')) $$;
revoke all on function lab_may_edit() from public, anon;
grant execute on function lab_may_edit() to authenticated;

-- The whole list, light: one line per exam (its findings are read when it is opened).
create or replace function lab_catalogue()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  if not lab_signed_in() then raise exception 'not allowed' using errcode = '42501'; end if;
  return jsonb_build_object(
    'mayEdit', lab_may_edit(),
    'exams', (
      select coalesce(jsonb_agg(jsonb_build_object(
          'code', e.code, 'name', e.name, 'nameFr', e.name_fr, 'discipline', e.discipline, 'format', e.format,
          'place', e.place, 'active', e.active, 'hay', e.hay,
          'findings', (select count(*) from lab_finding f where f.exam_id = e.id),
          'toCheck', exists (select 1 from lab_finding f where f.exam_id = e.id and f.scale = 'QN' and f.confidence is distinct from 'high'),
          'price', (select min(t.clinic_price) from lab_exam_tariff t where t.exam_id = e.id and t.clinic_price > 0))
          order by e.position), '[]'::jsonb)
      from lab_exam e),
    'profiles', (
      select coalesce(jsonb_agg(jsonb_build_object('code', p.code, 'name', p.name, 'nameFr', p.name_fr, 'aliases', p.aliases,
          'note', p.note, 'exams', p.exams) order by p.position), '[]'::jsonb)
      from lab_profile p),
    'units', jsonb_build_object(
      'choice', (select count(*) from lab_finding where alt_unit is not null),
      'alt', (select count(*) from lab_finding where alt_unit is not null and report_alt)));
end
$$;
revoke all on function lab_catalogue() from public, anon;
grant execute on function lab_catalogue() to authenticated;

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
    'tariff', (select coalesce(jsonb_agg(jsonb_build_object('code', t.code, 'name', t.name, 'price', t.clinic_price) order by t.code), '[]'::jsonb)
               from lab_exam_tariff t where t.exam_id = v_e.id),
    'findings', (
      select coalesce(jsonb_agg(jsonb_build_object(
          'id', f.id, 'code', f.code, 'name', f.name, 'nameFr', f.name_fr, 'loinc', f.loinc, 'scale', f.scale,
          'unit', f.unit, 'altUnit', f.alt_unit, 'altFactor', f.alt_factor, 'reportAlt', f.report_alt, 'decimals', f.decimals,
          'options', f.options, 'normalOptions', f.normal_options, 'informational', f.informational, 'hint', f.hint,
          'rangeNote', f.range_note, 'source', f.source, 'confidence', f.confidence,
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
revoke all on function lab_exam_detail(text) from public, anon;
grant execute on function lab_exam_detail(text) to authenticated;

-- ---------------------------------------------------------------- changing
create or replace function lab_range_json(r lab_range)
returns jsonb
language sql immutable
as $$
  select jsonb_build_object('sex', r.sex, 'ageMinDays', r.age_min_days, 'ageMaxDays', r.age_max_days, 'low', r.low, 'high', r.high,
    'critLow', r.crit_low, 'critHigh', r.crit_high, 'absLow', r.abs_low, 'absHigh', r.abs_high, 'note', r.note)
$$;

-- A range added (p_range null) or changed. The values are in the finding's main unit.
create or replace function save_lab_range(p_finding uuid, p_range uuid, p jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_f lab_finding%rowtype;
  v_code text;
  v_old lab_range%rowtype;
  v_new lab_range%rowtype;
  v_sex text := coalesce(p ->> 'sex', 'ALL');
  v_min integer := coalesce(nullif(p ->> 'ageMinDays', '')::integer, 0);
  v_max integer := nullif(p ->> 'ageMaxDays', '')::integer;
  v_note text := nullif(trim(coalesce(p ->> 'note', '')), '');
  v_low numeric := nullif(p ->> 'low', '')::numeric;
  v_high numeric := nullif(p ->> 'high', '')::numeric;
  v_cl numeric := nullif(p ->> 'critLow', '')::numeric;
  v_ch numeric := nullif(p ->> 'critHigh', '')::numeric;
  v_al numeric := nullif(p ->> 'absLow', '')::numeric;
  v_ah numeric := nullif(p ->> 'absHigh', '')::numeric;
  v_prev numeric;
  v_x numeric;
begin
  if not lab_may_edit() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into v_f from lab_finding where id = p_finding;
  if not found or v_f.scale <> 'QN' then
    raise exception 'only a finding that is a number has normal values' using errcode = '22023';
  end if;
  if v_sex not in ('M', 'F', 'ALL') then raise exception 'choose men, women or all' using errcode = '22023'; end if;
  if v_min < 0 or (v_max is not null and v_max < v_min) then
    raise exception 'the age span is not in order' using errcode = '22023';
  end if;
  if v_low is null and v_high is null then
    raise exception 'give the lowest or the highest normal value' using errcode = '22023';
  end if;
  -- impossible low ≤ critical low ≤ normal low ≤ normal high ≤ critical high ≤ impossible high
  foreach v_x in array array[v_al, v_cl, v_low, v_high, v_ch, v_ah] loop
    if v_x is null then continue; end if;
    if v_prev is not null and v_x < v_prev then
      raise exception 'the limits are not in order: impossible, critical, normal low, normal high, critical, impossible'
        using errcode = '22023', hint = 'lab_range_order';
    end if;
    v_prev := v_x;
  end loop;
  -- no other range of this finding for the same people (sex, ages, note)
  if exists (
    select 1 from lab_range r
    where r.finding_id = p_finding and r.id is distinct from p_range
      and coalesce(r.note, '') = coalesce(v_note, '')
      and (r.sex = v_sex or r.sex = 'ALL' or v_sex = 'ALL')
      and r.age_min_days <= coalesce(v_max, 2147483647) and v_min <= coalesce(r.age_max_days, 2147483647)
  ) then
    raise exception 'another range of this finding already covers these ages for the same sex: change it, or tell them apart with a note'
      using errcode = '22023', hint = 'lab_range_overlap';
  end if;
  select code into v_code from lab_exam where id = v_f.exam_id;
  if p_range is null then
    insert into lab_range (finding_id, position, sex, age_min_days, age_max_days, low, high, crit_low, crit_high, abs_low, abs_high, note)
    values (p_finding, coalesce((select max(position) from lab_range where finding_id = p_finding), 0) + 1,
      v_sex, v_min, v_max, v_low, v_high, v_cl, v_ch, v_al, v_ah, v_note)
    returning * into v_new;
    insert into lab_catalogue_change (by, exam_code, finding_code, what, after)
    values (auth.uid(), v_code, v_f.code, 'range_added', lab_range_json(v_new));
  else
    select * into v_old from lab_range where id = p_range and finding_id = p_finding;
    if not found then raise exception 'this range is no longer there' using errcode = 'P0002'; end if;
    update lab_range set sex = v_sex, age_min_days = v_min, age_max_days = v_max, low = v_low, high = v_high,
      crit_low = v_cl, crit_high = v_ch, abs_low = v_al, abs_high = v_ah, note = v_note
    where id = p_range returning * into v_new;
    if lab_range_json(v_old) is distinct from lab_range_json(v_new) then
      insert into lab_catalogue_change (by, exam_code, finding_code, what, before, after)
      values (auth.uid(), v_code, v_f.code, 'range_changed', lab_range_json(v_old), lab_range_json(v_new));
    end if;
  end if;
  update lab_exam set updated_at = now(), updated_by = auth.uid() where id = v_f.exam_id;
  return lab_exam_detail(v_code);
end
$$;
revoke all on function save_lab_range(uuid, uuid, jsonb) from public, anon;
grant execute on function save_lab_range(uuid, uuid, jsonb) to authenticated;

create or replace function remove_lab_range(p_range uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_old lab_range%rowtype;
  v_f lab_finding%rowtype;
  v_code text;
begin
  if not lab_may_edit() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into v_old from lab_range where id = p_range;
  if not found then raise exception 'this range is no longer there' using errcode = 'P0002'; end if;
  select * into v_f from lab_finding where id = v_old.finding_id;
  select code into v_code from lab_exam where id = v_f.exam_id;
  delete from lab_range where id = p_range;
  insert into lab_catalogue_change (by, exam_code, finding_code, what, before)
  values (auth.uid(), v_code, v_f.code, 'range_removed', lab_range_json(v_old));
  update lab_exam set updated_at = now(), updated_by = auth.uid() where id = v_f.exam_id;
  return lab_exam_detail(v_code);
end
$$;
revoke all on function remove_lab_range(uuid) from public, anon;
grant execute on function remove_lab_range(uuid) to authenticated;

-- The unit a finding is reported in (false: its main unit; true: its other unit), and its decimals.
create or replace function set_lab_finding(p_finding uuid, p_report_alt boolean default null, p_decimals integer default null)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_f lab_finding%rowtype;
  v_code text;
begin
  if not lab_may_edit() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into v_f from lab_finding where id = p_finding;
  if not found or v_f.scale <> 'QN' then
    raise exception 'only a finding that is a number has a unit' using errcode = '22023';
  end if;
  if p_report_alt and v_f.alt_unit is null then
    raise exception 'this finding has only one unit' using errcode = '22023';
  end if;
  if p_decimals is not null and p_decimals not between 0 and 4 then
    raise exception 'decimals: 0 to 4' using errcode = '22023';
  end if;
  select code into v_code from lab_exam where id = v_f.exam_id;
  if (p_report_alt is not null and p_report_alt <> v_f.report_alt) or (p_decimals is not null and p_decimals is distinct from v_f.decimals) then
    update lab_finding set report_alt = coalesce(p_report_alt, report_alt), decimals = coalesce(p_decimals, decimals) where id = p_finding;
    insert into lab_catalogue_change (by, exam_code, finding_code, what, before, after)
    values (auth.uid(), v_code, v_f.code, 'unit_changed',
      jsonb_build_object('unit', case when v_f.report_alt then v_f.alt_unit else v_f.unit end, 'decimals', v_f.decimals),
      jsonb_build_object('unit', case when coalesce(p_report_alt, v_f.report_alt) then v_f.alt_unit else v_f.unit end,
                         'decimals', coalesce(p_decimals, v_f.decimals)));
    update lab_exam set updated_at = now(), updated_by = auth.uid() where id = v_f.exam_id;
  end if;
  return lab_exam_detail(v_code);
end
$$;
revoke all on function set_lab_finding(uuid, boolean, integer) from public, anon;
grant execute on function set_lab_finding(uuid, boolean, integer) to authenticated;

-- Every finding that has two units, at once: the usual units (false) or the other ones (true).
create or replace function set_lab_units(p_alt boolean)
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  v_n integer;
begin
  if not lab_may_edit() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_alt is null then raise exception 'choose the units' using errcode = '22023'; end if;
  update lab_finding set report_alt = p_alt where alt_unit is not null and report_alt <> p_alt;
  get diagnostics v_n = row_count;
  if v_n > 0 then
    insert into lab_catalogue_change (by, exam_code, what, after)
    values (auth.uid(), '*', 'units_all', jsonb_build_object('alt', p_alt, 'findings', v_n));
  end if;
  return v_n;
end
$$;
revoke all on function set_lab_units(boolean) from public, anon;
grant execute on function set_lab_units(boolean) to authenticated;

-- Where an exam is done (at the clinic or sent out) and whether the clinic offers it.
create or replace function set_lab_exam(p_code text, p_place text default null, p_active boolean default null)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_e lab_exam%rowtype;
begin
  if not lab_may_edit() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into v_e from lab_exam where code = p_code;
  if not found then raise exception 'this exam is not in the catalogue' using errcode = 'P0002'; end if;
  if p_place is not null and p_place not in ('clinic', 'referral') then
    raise exception 'choose at the clinic or sent out' using errcode = '22023';
  end if;
  if (p_place is not null and p_place <> v_e.place) or (p_active is not null and p_active <> v_e.active) then
    update lab_exam set place = coalesce(p_place, place), active = coalesce(p_active, active),
      updated_at = now(), updated_by = auth.uid() where id = v_e.id;
    insert into lab_catalogue_change (by, exam_code, what, before, after)
    values (auth.uid(), v_e.code, 'exam_changed',
      jsonb_build_object('place', v_e.place, 'active', v_e.active),
      jsonb_build_object('place', coalesce(p_place, v_e.place), 'active', coalesce(p_active, v_e.active)));
  end if;
  return lab_exam_detail(p_code);
end
$$;
revoke all on function set_lab_exam(text, text, boolean) from public, anon;
grant execute on function set_lab_exam(text, text, boolean) to authenticated;
