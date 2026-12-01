-- 0216 · The patient's background, under the complaint and the history. The owner (2026-12-01):
-- "in the part of complaint and history we add another part down them of background so that the
-- patient may tell us more about his background and other past and old sickness".
--   * visit_section takes a fifth text, 'background': past and long-standing illnesses,
--     operations and stays in hospital, medicines taken every day, allergies, the family's
--     illnesses, habits. Written, changed and kept with its versions like the other texts
--     (save_visit_section, from 20270107090000_six_steps.sql); read with them (visit_sections_json).
--   * visit_past_history (from 20270213090000_orders_once_take_home.sql) gives each earlier visit's background, so the
--     doctor reads it with the past visits and may start this visit's background from the last one.

alter table visit_section drop constraint if exists visit_section_section_check;
alter table visit_section add constraint visit_section_section_check
  check (section in ('complaint', 'hpi', 'background', 'exam', 'plan'));

create or replace function save_visit_section(p_encounter_id uuid, p_section text, p_text text, p_reason text default null)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_s visit_section%rowtype;
  v_text text := nullif(trim(coalesce(p_text, '')), '');
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_closed boolean;
begin
  if not has_perm('clinical.write') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  perform assert_desk(treating_desks(), 'treatment');
  perform assert_may_work_on(p_encounter_id);
  if coalesce(p_section, '') not in ('complaint', 'hpi', 'background', 'exam', 'plan') then
    raise exception 'unknown part of the visit record' using errcode = '22023';
  end if;
  if not visit_open_or_editing(p_encounter_id) then
    raise exception 'visit not found or already closed' using errcode = 'P0002';
  end if;
  if length(coalesce(v_text, '')) > 8000 then
    raise exception 'the text is too long' using errcode = '22023';
  end if;
  select e.status = 'closed' into v_closed from encounter e where e.id = p_encounter_id;
  select * into v_s from visit_section
  where encounter_id = p_encounter_id and section = p_section and deleted_at is null
  for update;
  if found and v_s.text is not distinct from v_text then
    return jsonb_build_object('section', p_section, 'text', v_text, 'changed', false);
  end if;
  if v_closed and (found or v_text is null) and length(coalesce(v_reason, '')) < 3 then
    raise exception 'say why the finished visit is changed' using errcode = '22023', hint = 'reason_needed';
  end if;
  if v_s.id is null then
    if v_text is null then
      return jsonb_build_object('section', p_section, 'text', null, 'changed', false);
    end if;
    insert into visit_section (encounter_id, section, text, edit_reason)
    values (p_encounter_id, p_section, v_text, case when v_closed then v_reason end)
    returning * into v_s;
    perform note_visit_edit(p_encounter_id, 'create', 'visit_section', v_s.id,
                            jsonb_build_object('section', p_section, 'text', v_text));
  elsif v_text is null then
    if v_closed and p_section = 'complaint' then
      raise exception 'a finished visit keeps its chief complaint: write the new one instead'
        using errcode = '23514', hint = 'complaint_needed';
    end if;
    update visit_section set deleted_at = now(), edit_reason = v_reason where id = v_s.id;
    perform note_visit_edit(p_encounter_id, 'delete', 'visit_section', v_s.id,
                            jsonb_build_object('section', p_section, 'reason', v_reason));
  else
    update visit_section set text = v_text, edit_reason = v_reason where id = v_s.id;
    perform note_visit_edit(p_encounter_id, 'update', 'visit_section', v_s.id,
                            jsonb_build_object('section', p_section, 'text', v_text, 'reason', v_reason));
  end if;
  return jsonb_build_object('section', p_section, 'text', v_text, 'changed', true);
end
$$;

create or replace function visit_past_history(p_encounter_id uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_e encounter%rowtype;
  v_via text;
  v_count integer;
  v_on boolean := history_for_treating_doctor();
  v_sens boolean := has_perm('sensitive.read');
begin
  if auth.uid() is null then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into v_e from encounter where id = p_encounter_id and deleted_at is null;
  if not found then
    raise exception 'visit not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  -- how many earlier visits: the list of visits is not a record (0126)
  select count(*) into v_count from encounter e
  where e.patient_id = v_e.patient_id and e.id <> v_e.id and e.deleted_at is null and e.arrived_at < v_e.arrived_at;
  if not is_doctor() or not clinical_reader() then
    return jsonb_build_object('allowed', false, 'reason', 'not_doctor', 'count', v_count, 'setting', v_on);
  end if;
  v_via := history_via(v_e.patient_id);
  if v_via is null then
    if v_on and v_e.status = 'open' and visit_working_on(v_e.id) then
      v_via := 'treating';
    else
      return jsonb_build_object('allowed', false, 'count', v_count, 'setting', v_on,
                                'reason', case when not v_on then 'setting_off' else 'not_treating' end,
                                'access', patient_access(v_e.patient_id));
    end if;
  end if;
  if v_count > 0 then
    perform log_record_access(v_e.patient_id, null, v_via, 'history');
  end if;
  return jsonb_build_object(
    'allowed', true, 'via', v_via, 'count', v_count, 'setting', v_on,
    'safety', (select jsonb_build_object('allergies', s -> 'allergies', 'allergiesNone', s -> 'allergiesNone',
                                         'alerts', s -> 'alerts', 'chronic', s -> 'chronic')
               from patient_safety_summary(v_e.patient_id) s),
    'visits', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', e.id, 'reference', e.reference, 'at', e.arrived_at, 'status', e.status, 'service', e.service,
          'department', (select d.name from queue_entry q join department d on d.id = q.department_id
                         where q.encounter_id = e.id and q.deleted_at is null order by q.created_at desc limit 1),
          'desks', (select coalesce(jsonb_agg(distinct q.station::text), '[]'::jsonb) from queue_entry q
                    where q.encounter_id = e.id and q.deleted_at is null
                      and q.station not in ('reception', 'cashier', 'pharmacy')),
          'doctor', (select pr.full_name from profiles pr where pr.id = coalesce(
                       (select c.created_by from condition c where c.encounter_id = e.id and c.deleted_at is null
                        order by (c.stage = 'definitive') desc, c.created_at limit 1),
                       (select q.taken_by from queue_entry q where q.encounter_id = e.id and q.deleted_at is null
                          and q.taken_by is not null and station_desks(q.station) && treating_desks()
                        order by q.created_at limit 1))),
          'complaint', visit_complaint(e.id),
          'plan', (select s.text from visit_section s where s.encounter_id = e.id and s.section = 'plan' and s.deleted_at is null),
          -- 0216: the patient's background as written at that visit
          'background', (select s.text from visit_section s where s.encounter_id = e.id and s.section = 'background' and s.deleted_at is null),
          'diagnoses', coalesce((select jsonb_agg(jsonb_build_object('text', c.text, 'icd10', c.icd10_code, 'type', c.type)
                                                  order by (c.type = 'primary') desc, c.created_at)
                                 from condition c where c.encounter_id = e.id and c.deleted_at is null
                                   and c.stage = 'definitive'
                                   and (v_sens or coalesce(c.icd10_code, '') !~ '^B2[0-4]')), '[]'::jsonb),
          'noDiagnosis', case when e.no_diagnosis_kind is not null
                              then jsonb_build_object('kind', e.no_diagnosis_kind, 'note', e.no_diagnosis_note) end,
          'medicines', coalesce((select jsonb_agg(jsonb_build_object('item', rx_label(m), 'dose', m.dose,
                                   'frequency', m.frequency, 'days', m.duration_days, 'quantity', m.quantity,
                                   'supply', m.supply) order by m.created_at)
                                 from medication_request m where m.encounter_id = e.id and m.deleted_at is null
                                   and m.cancelled_at is null), '[]'::jsonb),
          'nurseOrders', coalesce((select jsonb_agg(jsonb_build_object('kind', o.kind, 'text', o.text, 'status', o.status,
                                     'dose', o.dose, 'frequency', o.frequency, 'planned', o.doses_planned,
                                     'given', (select count(*) from nurse_order_dose d where d.order_id = o.id
                                               and d.deleted_at is null and d.given),
                                     -- 0193: given here and to take home
                                     'quantity', o.quantity, 'homeQuantity', o.home_quantity,
                                     'homeDose', o.home_dose, 'homeFrequency', o.home_frequency,
                                     'homeDays', o.home_days) order by o.created_at)
                                   from nurse_order o where o.encounter_id = e.id and o.deleted_at is null), '[]'::jsonb),
          'tests', coalesce((select jsonb_agg(jsonb_build_object('test', s.name_en, 'status', r.status,
                               'findings', d.findings, 'impression', d.impression,
                               'verified', d.verified_at is not null) order by r.created_at)
                             from service_request r join service s on s.id = r.service_id
                             left join diagnostic_report d on d.service_request_id = r.id and d.deleted_at is null
                             where r.encounter_id = e.id and r.deleted_at is null
                               and (v_sens or not sensitive_service(s.id))), '[]'::jsonb)
        ) order by e.arrived_at desc)
      from (select * from encounter e0
            where e0.patient_id = v_e.patient_id and e0.id <> v_e.id and e0.deleted_at is null
              and e0.arrived_at < v_e.arrived_at
            order by e0.arrived_at desc limit 30) e), '[]'::jsonb));
end
$$;
