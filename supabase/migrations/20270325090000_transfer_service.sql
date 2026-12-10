-- 0271 · The transfer note says which SERVICE of the clinic refers, as its writer chooses it.
-- The owner (2026-12-11), of a note he wrote as the manager: "where it says referring unit, make
-- it the desk one with a name similar to those services we offer, because LEADERSHIP does not have
-- any meaning there". Until now the note kept the DEPARTMENT of who wrote it (staff_unit), which
-- for the manager is the management.
--
--   * the details of a note take 'fromUnit': the service that refers, as the form's list gives it
--     (a service's key: consultation, dental, physio…) or as written. A note sent without it keeps
--     the writer's department, as before; a correction without it keeps what the note holds;
--   * 'transportNote': which transport, when the patient goes by "Other" (the Ministry's form:
--     "Type of transportation: Ambulance · Other (specify)"). Kept only with that choice;
--   * my_permissions() ends with the mark '@transfer.service' (the screens offer the two parts only
--     on a database that keeps them).

alter table patient_transfer
  add column if not exists transport_note text;

-- The details of a transfer as typed, checked and trimmed: now with the service that refers and
-- the transport written for "Other".
create or replace function transfer_details(p jsonb)
returns jsonb
language plpgsql immutable
as $$
declare
  v jsonb := '{}'::jsonb;
  k text;
  t text;
begin
  if jsonb_typeof(p) is distinct from 'object' then
    raise exception 'the transfer note is incomplete' using errcode = '22023';
  end if;
  foreach k in array array['facility', 'department', 'urgency', 'reason', 'diagnosis', 'findings', 'vitals',
                           'tests', 'treatment', 'condition', 'transport', 'escort', 'contact',
                           'contactPhone', 'calledAt', 'ambulanceAt', 'departedAt', 'caregiver',
                           'caregiverPhone', 'disability', 'form', 'fromUnit', 'transportNote']
  loop
    t := nullif(trim(coalesce(p ->> k, '')), '');
    if length(coalesce(t, '')) > 2000 then
      raise exception 'a part of the transfer note is too long (2000 characters at most)' using errcode = '22023';
    end if;
    v := v || jsonb_build_object(k, t);
  end loop;
  if length(coalesce(v ->> 'facility', '')) < 2 then
    raise exception 'say which facility the patient is transferred to' using errcode = '22023', hint = 'transfer_facility';
  end if;
  if length(coalesce(v ->> 'reason', '')) < 3 then
    raise exception 'say why the patient is transferred' using errcode = '22023', hint = 'transfer_reason';
  end if;
  if coalesce(v ->> 'urgency', 'routine') not in ('emergency', 'urgent', 'routine', 'follow_up')
     or coalesce(v ->> 'condition', 'stable') not in ('stable', 'watch', 'critical')
     or coalesce(v ->> 'transport', 'own') not in ('ambulance', 'own', 'other')
     or coalesce(v ->> 'form', 'general') not in ('general', 'neonatal', 'maternity') then
    raise exception 'the transfer note holds a choice that is not on its list' using errcode = '22023';
  end if;
  foreach k in array array['calledAt', 'ambulanceAt', 'departedAt']
  loop
    if v ->> k is not null and (v ->> k) !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
      raise exception 'a time on the transfer note is not written as hours and minutes'
        using errcode = '22023', hint = 'transfer_time';
    end if;
  end loop;
  return v || jsonb_build_object(
    'urgency', coalesce(v ->> 'urgency', 'routine'),
    'form', coalesce(v ->> 'form', 'general'),
    'fromUnit', left(v ->> 'fromUnit', 200),
    -- which transport: said only for "Other"
    'transportNote', case when v ->> 'transport' = 'other' then left(v ->> 'transportNote', 200) end,
    -- a general note has no special parts
    'extra', case when coalesce(v ->> 'form', 'general') = 'general' then '{}'::jsonb
                  else transfer_extra(p -> 'extra') end);
end
$$;
revoke all on function transfer_details(jsonb) from public, anon;

create or replace function transfer_json(p_id uuid, p_full boolean)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'id', t.id, 'number', t.number, 'encounterId', t.encounter_id, 'patientId', t.patient_id,
    'patient', p.surname || ' ' || p.given_names, 'fileNumber', p.file_number,
    'visitReference', e.reference, 'at', t.created_at, 'arrivedAt', e.arrived_at,
    'facility', t.facility, 'department', t.department, 'urgency', t.urgency,
    'transport', t.transport, 'transportNote', t.transport_note, 'escort', t.escort, 'contact', t.contact,
    'contactPhone', t.contact_phone, 'calledAt', t.called_time, 'ambulanceAt', t.ambulance_time,
    'departedAt', t.departed_time, 'fromUnit', t.from_unit, 'form', t.form,
    'bill', t.bill, 'due', t.due_at_transfer,
    'by', doc_person(t.decided_by),
    'byPhone', (select phone from profiles where id = t.decided_by),
    'correctedAt', t.updated_at,
    'correctedBy', (select full_name from profiles where id = t.updated_by),
    'answered', t.fb_recorded_at is not null,
    'full', p_full)
    || case when p_full then jsonb_build_object(
         'reason', t.reason, 'diagnosis', t.diagnosis, 'findings', t.findings, 'vitals', t.vitals,
         'tests', t.tests, 'treatment', t.treatment, 'condition', t.condition,
         'disability', t.disability, 'extra', t.extra,
         'caregiver', coalesce(t.caregiver, p.emergency_name),
         'caregiverPhone', coalesce(t.caregiver_phone, case when t.caregiver is null then p.emergency_phone end),
         'address', jsonb_build_object('district', p.district, 'sector', p.sector, 'cell', p.cell, 'village', p.village),
         'feedback', case when t.fb_recorded_at is null then null else jsonb_build_object(
           'seenOn', t.fb_seen_on, 'dischargedOn', t.fb_discharged_on, 'diagnosis', t.fb_diagnosis,
           'treatment', t.fb_treatment, 'outcome', t.fb_outcome, 'recommendations', t.fb_recommendations,
           'referBackTo', t.fb_refer_back_to, 'contact', t.fb_contact, 'provider', t.fb_provider,
           'qualification', t.fb_qualification, 'recordedAt', t.fb_recorded_at,
           'recordedBy', (select full_name from profiles where id = t.fb_recorded_by)) end,
         'patientDoc', doc_patient(p.id, e.id))
       else '{}'::jsonb end
  from patient_transfer t
  join encounter e on e.id = t.encounter_id
  join patient p on p.id = t.patient_id
  where t.id = p_id and t.deleted_at is null
$$;
revoke all on function transfer_json(uuid, boolean) from public, anon, authenticated;

-- transfer_patient: as 0261, the note keeping the service that refers as its writer chose it.
create or replace function transfer_patient(p_encounter_id uuid, p_details jsonb, p_bill text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_e encounter%rowtype;
  v_d jsonb;
  v_t patient_transfer%rowtype;
  v_role text;
  v_year integer := extract(year from (now() at time zone 'Africa/Kigali'))::integer;
  v_due numeric;
  v_stay bed_stay%rowtype;
begin
  select role::text into v_role from profiles where id = auth.uid();
  if not (is_manager() or (has_perm('visit.transfer')
                           and coalesce(v_role, '') not in ('receptionist', 'cashier', 'administrator'))) then
    raise exception 'not allowed: transferring a patient to another facility is not switched on for you'
      using errcode = '42501', hint = 'no_transfer';
  end if;
  if p_bill is null or p_bill not in ('pay', 'owe') then
    raise exception 'say how the bill goes: paid before leaving, or followed up' using errcode = '22023';
  end if;
  v_d := transfer_details(p_details);
  select * into v_e from encounter where id = p_encounter_id and deleted_at is null for update;
  if v_e.id is null or v_e.status <> 'open' then
    raise exception 'visit not found or already closed' using errcode = 'P0002';
  end if;
  perform assert_may_work_on(p_encounter_id);
  if exists (select 1 from patient_transfer where encounter_id = p_encounter_id and deleted_at is null) then
    raise exception 'this visit already has a transfer note' using errcode = '23505', hint = 'already_transferred';
  end if;
  -- the visit says why it ends without a diagnosis of the clinic's own
  if v_e.type in ('opd', 'dental', 'procedure', 'observation') and v_e.no_diagnosis_kind is null
     and not exists (select 1 from condition where encounter_id = p_encounter_id and type = 'primary' and deleted_at is null) then
    update encounter
    set no_diagnosis_kind = 'referred', no_diagnosis_note = left(v_d ->> 'facility', 500),
        no_diagnosis_by = auth.uid(), no_diagnosis_at = now()
    where id = p_encounter_id;
  end if;
  -- the bed days up to today are on the bill before what is due is counted
  perform bill_bed_days_of(p_encounter_id);
  select coalesce(sum(invoice_balance(i.id)), 0) into v_due from invoice i
  where i.encounter_id = p_encounter_id and i.status <> 'credited';
  insert into patient_transfer (number, encounter_id, patient_id, facility, department, urgency, reason,
                                diagnosis, findings, vitals, tests, treatment, condition, transport, transport_note,
                                escort, contact, contact_phone, called_time, ambulance_time, departed_time,
                                caregiver, caregiver_phone, disability, from_unit, form, extra,
                                bill, due_at_transfer, decided_by)
  values ('TRF-' || v_year || '-' || lpad(next_number('transfer', v_year)::text, 6, '0'),
          p_encounter_id, v_e.patient_id, v_d ->> 'facility', v_d ->> 'department', v_d ->> 'urgency',
          v_d ->> 'reason', v_d ->> 'diagnosis', v_d ->> 'findings', v_d ->> 'vitals', v_d ->> 'tests',
          v_d ->> 'treatment', v_d ->> 'condition', v_d ->> 'transport', v_d ->> 'transportNote',
          v_d ->> 'escort', v_d ->> 'contact',
          v_d ->> 'contactPhone', v_d ->> 'calledAt', v_d ->> 'ambulanceAt', v_d ->> 'departedAt',
          v_d ->> 'caregiver', v_d ->> 'caregiverPhone', v_d ->> 'disability',
          -- the service chosen on the form; a note sent without it: the writer's department
          coalesce(v_d ->> 'fromUnit', staff_unit(auth.uid())),
          v_d ->> 'form', v_d -> 'extra',
          p_bill, v_due, auth.uid())
  returning * into v_t;
  if p_bill = 'pay' then
    -- the patient passes by the pharmacy and the cashier before leaving: the usual finish. A bed
    -- is freed first (finish_visit refuses a patient still in one).
    select * into v_stay from bed_stay
    where encounter_id = p_encounter_id and discharged_at is null and deleted_at is null
    for update;
    if v_stay.id is not null then
      update bed_stay
      set discharged_at = now(), ended_by = auth.uid(), end_reason = left(v_t.number || ' · ' || v_t.facility, 200)
      where id = v_stay.id;
      update bed set status = 'cleaning' where id = v_stay.bed_id;
      perform bed_notice(v_stay.id, 'ended');
    end if;
    if v_e.clinical_done_at is null then
      perform finish_visit(p_encounter_id);
    end if;
  else
    -- the patient leaves now: off every queue, the visit closed, what is owed kept as a debt
    update queue_entry set finished_at = now()
    where encounter_id = p_encounter_id and finished_at is null;
    update encounter
    set status = 'closed', closed_at = now(), closed_by = auth.uid(),
        clinical_done_at = coalesce(clinical_done_at, now()),
        left_reason = left(v_t.number || ' · ' || v_t.facility, 300)
    where id = p_encounter_id;
    perform post_drafts_of_visit(p_encounter_id);
    if v_due > 0 then
      insert into audit_event (actor_id, action, entity, entity_id, after)
      values (auth.uid(), 'update', 'encounter', p_encounter_id,
              jsonb_build_object('key', 'left_owing', 'patient_id', v_e.patient_id, 'due', round(v_due),
                                 'reason', v_t.number || ' · ' || v_t.facility));
    end if;
  end if;
  insert into audit_event (actor_id, action, entity, entity_id, after)
  values (auth.uid(), 'create', 'patient_transfer', v_t.id,
          jsonb_build_object('number', v_t.number, 'patient_id', v_e.patient_id, 'facility', v_t.facility,
                             'form', v_t.form, 'bill', p_bill, 'due', round(v_due)));
  return transfer_json(v_t.id, true);
end
$$;
revoke all on function transfer_patient(uuid, jsonb, text) from public, anon;
grant execute on function transfer_patient(uuid, jsonb, text) to authenticated;

-- A correction changes the service that refers when it names one, and keeps it otherwise.
create or replace function update_transfer(p_id uuid, p_details jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_t patient_transfer%rowtype;
  v_d jsonb;
begin
  select * into v_t from patient_transfer where id = p_id and deleted_at is null for update;
  if v_t.id is null then
    raise exception 'transfer note not found' using errcode = 'P0002';
  end if;
  if not (is_manager() or v_t.decided_by = auth.uid()) then
    raise exception 'not allowed: a transfer note is corrected by who wrote it or by the manager'
      using errcode = '42501', hint = 'not_author';
  end if;
  v_d := transfer_details(coalesce(p_details, '{}'::jsonb) || jsonb_build_object('form', v_t.form));
  update patient_transfer
  set facility = v_d ->> 'facility', department = v_d ->> 'department', urgency = v_d ->> 'urgency',
      reason = v_d ->> 'reason', diagnosis = v_d ->> 'diagnosis', findings = v_d ->> 'findings',
      vitals = v_d ->> 'vitals', tests = v_d ->> 'tests', treatment = v_d ->> 'treatment',
      condition = v_d ->> 'condition', transport = v_d ->> 'transport',
      transport_note = v_d ->> 'transportNote', escort = v_d ->> 'escort',
      contact = v_d ->> 'contact', contact_phone = v_d ->> 'contactPhone',
      called_time = v_d ->> 'calledAt', ambulance_time = v_d ->> 'ambulanceAt',
      departed_time = v_d ->> 'departedAt', caregiver = v_d ->> 'caregiver',
      caregiver_phone = v_d ->> 'caregiverPhone', disability = v_d ->> 'disability',
      from_unit = coalesce(v_d ->> 'fromUnit', from_unit),
      extra = v_d -> 'extra',
      updated_by = auth.uid(), updated_at = now()
  where id = p_id;
  insert into audit_event (actor_id, action, entity, entity_id, before, after)
  values (auth.uid(), 'update', 'patient_transfer', p_id,
          jsonb_build_object('facility', v_t.facility, 'reason', v_t.reason, 'extra', v_t.extra),
          jsonb_build_object('facility', v_d ->> 'facility', 'reason', v_d ->> 'reason'));
  return transfer_json(p_id, true);
end
$$;
revoke all on function update_transfer(uuid, jsonb) from public, anon;
grant execute on function update_transfer(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------- the mark for the screens
create or replace function my_permissions()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(p), '[]'::jsonb)
         || '["@reports.finance", "@orders.unlisted", "@lab.print_result", "@visit.transfer", "@transfer.forms", "@transfer.more", "@maternity", "@transfer.service"]'::jsonb
  from unnest(managed_permissions()) as p
  where has_perm(p)
$$;
revoke all on function my_permissions() from public, anon;
grant execute on function my_permissions() to authenticated;
