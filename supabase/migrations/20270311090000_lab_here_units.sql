-- 0232 · The laboratory as the clinic works. The owner (2026-12-02): "all lab tests and exams
-- are done at the clinic's laboratory. Nothing is ordered outside … correct this"; "use the
-- units which are mostly used in Rwanda clinics and hospitals"; "for selecting a different unit
-- when writing the exam findings make sure it is a drop-down he chooses from".
--   * Every exam is done at the clinic: the mark "sent out" of the catalogue (my assumption of
--     what a general clinic performs) is taken off every exam, and "at the clinic" becomes the
--     value of a new exam. The app no longer shows or asks where an exam is done.
--   * Units. The one Rwandan source found for the units a hospital laboratory reports in is the
--     reference-value study of the University Teaching Hospital of Kigali (CHUK; East African
--     Medical Journal): glucose in mmol/L, creatinine in µmol/L. A study of the Butare
--     university hospital gives proteins in g/dL. So the findings written in mg/dL whose other
--     unit is mmol/L or µmol/L (glucose, urea, creatinine, bilirubin, uric acid, cholesterol,
--     calcium…) are now reported in that unit; haemoglobin and proteins stay in g/dL; every
--     other finding keeps its unit. Only where the laboratory has never chosen a unit itself:
--     a unit it set is left alone. It can change any of them back in the catalogue.
--   * The unit of ONE value can be chosen when the result is typed: each value may say 'main'
--     or 'alt', the result is kept and shown in that unit with its normal values in the same
--     unit. Without a choice, the unit of the catalogue.

update lab_exam set place = 'clinic' where place <> 'clinic';
alter table lab_exam alter column place set default 'clinic';

update lab_finding f
set report_alt = true
where f.unit = 'mg/dL'
  and f.alt_unit in ('mmol/L', 'µmol/L')
  and f.alt_factor is not null
  and f.report_alt = false
  and not exists (
    select 1 from lab_catalogue_change c where c.what in ('unit_changed', 'units_all'));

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
    -- 0232: the unit chosen for this value when it was typed ('main' or 'alt'); without a
    -- choice, the unit the laboratory reports this finding in
    v_k := case
      when v_f.alt_unit is null or v_f.alt_factor is null then 1
      when v_in ->> 'unit' = 'alt' then v_f.alt_factor
      when v_in ->> 'unit' = 'main' then 1
      when v_f.report_alt then v_f.alt_factor
      else 1 end;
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
