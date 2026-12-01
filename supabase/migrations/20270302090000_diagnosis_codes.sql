-- 0218 · The code of a diagnosis: ICD-10 or ICD-11, if the doctor wants one. The owner
-- (2026-12-01): "when we are choosing the diagnosis we see the options for choosing the ICD-10 or
-- ICD-11 … and there must also still be a free typing space for the doctor … all those must be
-- present in the options to choose, saved for better record keeping".
--   * A diagnosis keeps its words (always) and one code (optional) in condition.icd10_code, as
--     since the first day. The code is now either an ICD-10 code (a letter and two digits: A01.0)
--     or an ICD-11 code (a letter in second place: 1F40, CA40.0): its shape says which. The ICD-10
--     list (the Rwanda ICD-10 Diagnostic Code Subset) is kept with the web app; ICD-11 is searched
--     at WHO through the Edge Function icd11.
--   * condition_code_rules (trigger): the code is stored in capitals without spaces; a text that
--     is not a code is refused; an ICD-11 HIV code (1C60 to 1C62) is refused — HIV is coded with
--     ICD-10 B20 to B24, the codes every rule that hides an HIV diagnosis reads.
--   * save_definitive_diagnoses (from 20270212090000_diagnosis_ticks.sql): a fifth value, the codes of the diagnoses
--     typed in step 5, by their words; everything else as it was. The four-value form is dropped
--     (the screens of before send four values to the new one: the codes are then empty).

create or replace function condition_code_rules()
returns trigger
language plpgsql
as $$
begin
  if new.icd10_code is not null then
    new.icd10_code := nullif(upper(regexp_replace(new.icd10_code, '\s+', '', 'g')), '');
  end if;
  if new.icd10_code is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.icd10_code is not distinct from old.icd10_code then
    return new;
  end if;
  if length(new.icd10_code) > 40 or new.icd10_code !~ '^[0-9A-Z][0-9A-Z.&/]*$' then
    raise exception 'this is not an ICD-10 or ICD-11 code' using errcode = '22023', hint = 'bad_code';
  end if;
  if new.icd10_code ~ '^1C6[0-2]' then
    raise exception 'for HIV, choose the ICD-10 code (B20 to B24): it keeps the diagnosis hidden from people who may not see HIV results'
      using errcode = '22023', hint = 'hiv_icd10';
  end if;
  return new;
end
$$;
revoke all on function condition_code_rules() from public, anon, authenticated;
drop trigger if exists condition_code_rules on condition;
create trigger condition_code_rules
  before insert or update of icd10_code on condition
  for each row execute function condition_code_rules();
comment on column condition.icd10_code is
  'The code of the diagnosis, optional: ICD-10 (A01.0) or ICD-11 (1F40); its shape says which (0218).';

drop function if exists save_definitive_diagnoses(uuid, uuid[], uuid[], text[]);
create or replace function save_definitive_diagnoses(
  p_encounter_id uuid, p_confirm uuid[] default '{}', p_not_confirmed uuid[] default '{}',
  p_other text[] default '{}',
  -- 0218: the ICD-10 or ICD-11 code of a typed diagnosis, by its words in small letters
  p_other_codes jsonb default '{}'
)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_confirm uuid[];
  v_not uuid[];
  v_other text[];
  v_found integer := 0;
  v_ids uuid[] := '{}';
  v_marked uuid[] := '{}';
  v_id uuid;
  v_mark uuid;
  v_text text;
begin
  if not has_perm('clinical.write') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  -- 0126: the record is the doctor's
  if not is_doctor() then
    raise exception 'not allowed: patient records are for doctors' using errcode = '42501', hint = 'not_doctor';
  end if;
  perform assert_desk(treating_desks(), 'treatment');
  perform assert_may_work_on(p_encounter_id);
  perform 1 from encounter where id = p_encounter_id and deleted_at is null for update;
  if not found or not visit_open_or_editing(p_encounter_id) then
    raise exception 'visit not found or already closed' using errcode = 'P0002';
  end if;

  -- each list once, in the order sent; the typed words trimmed, single-spaced, once per spelling
  select coalesce(array_agg(x.id order by x.n), '{}') into v_confirm
  from (select u.id, min(u.n) as n from unnest(coalesce(p_confirm, '{}'::uuid[])) with ordinality u(id, n)
        where u.id is not null group by u.id) x;
  select coalesce(array_agg(x.id order by x.n), '{}') into v_not
  from (select u.id, min(u.n) as n from unnest(coalesce(p_not_confirmed, '{}'::uuid[])) with ordinality u(id, n)
        where u.id is not null group by u.id) x;
  select coalesce(array_agg(x.t order by x.n), '{}') into v_other
  from (select distinct on (lower(s.t)) s.t, s.n
        from (select trim(regexp_replace(u.t, '\s+', ' ', 'g')) as t, u.n
              from unnest(coalesce(p_other, '{}'::text[])) with ordinality u(t, n)) s
        where coalesce(s.t, '') <> ''
        order by lower(s.t), s.n) x;

  if v_confirm && v_not then
    raise exception 'a possible diagnosis is confirmed or not confirmed, not both' using errcode = '22023';
  end if;
  -- the possible diagnoses sent: standing, of this visit (locked while they are decided)
  for v_id in select c.id from condition c
              where c.id = any (v_confirm || v_not) and c.deleted_at is null
                and c.stage = 'differential' and c.encounter_id = p_encounter_id
              order by c.created_at, c.id
              for update
  loop
    v_found := v_found + 1;
  end loop;
  if v_found <> cardinality(v_confirm || v_not) then
    raise exception 'diagnosis not found' using errcode = 'P0002';
  end if;
  -- an HIV diagnosis (ICD-10 B20–B24) is decided by the people allowed to see HIV results
  if not has_perm('sensitive.read')
     and exists (select 1 from condition c where c.id = any (v_confirm || v_not)
                   and coalesce(c.icd10_code, '') ~ '^B2[0-4]') then
    raise exception 'an HIV diagnosis is recorded by the people allowed to see HIV results'
      using errcode = '42501', hint = 'not_permitted';
  end if;
  -- a confirmed one stays confirmed (it is taken back by removing its definitive diagnosis)
  if exists (select 1 from condition x where x.differential_id = any (v_confirm || v_not) and x.deleted_at is null) then
    raise exception 'this diagnosis is already confirmed' using errcode = '22023', hint = 'already_confirmed';
  end if;
  -- the words of a possible diagnosis of the visit are ticked, not typed again. Only the lines the
  -- doctor sees count: an HIV one (B20–B24) is hidden from someone without the right, so it is
  -- neither named to him nor in his way. A line not decided or not confirmed: tick it instead;
  -- a line already confirmed: it is confirmed already (nothing to tick).
  if exists (select 1 from condition c cross join unnest(v_other) o(t)
             where c.encounter_id = p_encounter_id and c.deleted_at is null and c.stage = 'differential'
               and (coalesce(c.icd10_code, '') !~ '^B2[0-4]' or has_perm('sensitive.read'))
               and lower(trim(regexp_replace(c.text, '\s+', ' ', 'g'))) = lower(o.t)
               and not exists (select 1 from condition x where x.differential_id = c.id and x.deleted_at is null)) then
    raise exception 'this diagnosis is in the list of possible diagnoses: tick it instead' using errcode = '22023';
  end if;
  if exists (select 1 from condition c cross join unnest(v_other) o(t)
             where c.encounter_id = p_encounter_id and c.deleted_at is null and c.stage = 'differential'
               and (coalesce(c.icd10_code, '') !~ '^B2[0-4]' or has_perm('sensitive.read'))
               and lower(trim(regexp_replace(c.text, '\s+', ' ', 'g'))) = lower(o.t)) then
    raise exception 'this diagnosis is already confirmed' using errcode = '22023', hint = 'already_confirmed';
  end if;

  -- the unticked ones: "not confirmed", by this doctor, now (one already marked stays as it is)
  foreach v_id in array v_not loop
    if not exists (select 1 from diagnosis_not_confirmed n where n.condition_id = v_id and n.deleted_at is null) then
      insert into diagnosis_not_confirmed (condition_id, encounter_id) values (v_id, p_encounter_id)
      returning id into v_mark;
      perform note_visit_edit(p_encounter_id, 'create', 'diagnosis_not_confirmed', v_mark,
                              jsonb_build_object('differential', v_id));
      v_marked := v_marked || v_id;
    end if;
  end loop;
  -- the ticked ones, in the order sent: each its definitive diagnosis, linked (0127, 0130)
  foreach v_id in array v_confirm loop
    v_ids := v_ids || confirm_differential(v_id, null::condition_type);
  end loop;
  -- the typed ones: new definitive diagnoses
  foreach v_text in array v_other loop
    v_ids := v_ids || add_visit_diagnosis(p_encounter_id, v_text, coalesce(p_other_codes, '{}'::jsonb) ->> lower(v_text),
                                          null::condition_type, 'definitive', false);
  end loop;
  return jsonb_build_object('definitive', to_jsonb(v_ids), 'notConfirmed', to_jsonb(v_marked));
end
$$;
revoke all on function save_definitive_diagnoses(uuid, uuid[], uuid[], text[], jsonb) from public, anon;
grant execute on function save_definitive_diagnoses(uuid, uuid[], uuid[], text[], jsonb) to authenticated;
