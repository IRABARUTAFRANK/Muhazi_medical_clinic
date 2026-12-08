-- 0258 + 0259 · Transfers as the Ministry of Health's forms ask (Facility transfer forms, 2020).
-- The owner (2026-12-08) sent the Ministry's six transfer forms: "go in deep about this … so that
-- we make a legal system having this"; and of the internal form: "you may establish it so that in
-- our system we may have something like this working really well".
--
-- 0258 · the transfer note to another facility carries what the EXTERNAL TRANSFER FORM asks:
--   * the kind of transfer the form knows: emergency, not an emergency, follow-up (the older
--     "urgent" notes keep their word);
--   * the unit that refers, the caregiver and their telephone, the staff contacted and their
--     telephone, the time of the call, the time the ambulance was called, the time of departure,
--     a disability when the patient has one;
--   * the patient's district, sector, cell and village and the time of arrival, read from the file
--     and the visit when the note is read (not typed again);
--   * the receiving facility's answer, typed in when the paper comes back (the form's "Referral
--     feedback" and "Counter-referral"): seen on, discharged on, final diagnosis, treatment there,
--     outcome, recommendations, refer back to, who signed. record_transfer_feedback(id, answer).
--
-- 0259 · the INTERNAL TRANSFER FORM: a patient passed from one service of the clinic to another
--   with a written note (ITF-YYYY-NNNNNN): the service that refers and the one that receives, the
--   staff contacted, why, the condition before the transfer, a disability, the diagnosis, the
--   treatments going on; who refers and when; who receives and when.
--   * transfer_inside(visit, from, to, details, person, come back, service): sends the patient on
--     as "Where next" does (refer_patient) and keeps the form;
--   * received: written by itself when a colleague takes the patient at that desk, or with
--     receive_internal_transfer(id) by who works there;
--   * update_internal_transfer(id, details): a mistake corrected by who wrote it or the manager;
--   * visit_internal_transfers(visit) for the visit's screens and the printed form,
--     internal_transfers_list(from, to) for the register.
--
-- my_permissions() ends with the mark '@transfer.forms' (the screens offer the new parts only on a
-- database that knows them).

-- ---------------------------------------------------------------- 0258 · the note's new parts
alter table patient_transfer
  add column if not exists from_unit text,
  add column if not exists contact_phone text,
  add column if not exists called_time text,
  add column if not exists ambulance_time text,
  add column if not exists departed_time text,
  add column if not exists caregiver text,
  add column if not exists caregiver_phone text,
  add column if not exists disability text,
  add column if not exists fb_seen_on date,
  add column if not exists fb_discharged_on date,
  add column if not exists fb_diagnosis text,
  add column if not exists fb_treatment text,
  add column if not exists fb_outcome text,
  add column if not exists fb_recommendations text,
  add column if not exists fb_refer_back_to text,
  add column if not exists fb_contact text,
  add column if not exists fb_provider text,
  add column if not exists fb_qualification text,
  add column if not exists fb_recorded_by uuid references profiles (id),
  add column if not exists fb_recorded_at timestamptz;

alter table patient_transfer drop constraint if exists patient_transfer_urgency_check;
alter table patient_transfer add constraint patient_transfer_urgency_check
  check (urgency in ('emergency', 'urgent', 'routine', 'follow_up'));
alter table patient_transfer drop constraint if exists patient_transfer_fb_outcome_check;
alter table patient_transfer add constraint patient_transfer_fb_outcome_check
  check (fb_outcome is null or fb_outcome in ('cured', 'died', 'escaped', 'follow_up', 'referred_higher'));

-- The unit a member of staff works in, by its name (the form's "Referring unit").
create or replace function staff_unit(p_profile_id uuid)
returns text
language sql stable security definer set search_path = public
as $$
  select coalesce(
    (select d.name from profiles p
     join department d on d.id = p.department_id and d.deleted_at is null
     where p.id = p_profile_id),
    (select d.name from staff_department sd
     join department d on d.id = sd.department_id and d.deleted_at is null and d.active
     where sd.profile_id = p_profile_id
     order by d.sort_order, d.name
     limit 1))
$$;
revoke all on function staff_unit(uuid) from public, anon, authenticated;

-- The details of a transfer as typed, checked and trimmed (the same for a new note and a correction).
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
                           'caregiverPhone', 'disability']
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
     or coalesce(v ->> 'transport', 'own') not in ('ambulance', 'own', 'other') then
    raise exception 'the transfer note holds a choice that is not on its list' using errcode = '22023';
  end if;
  foreach k in array array['calledAt', 'ambulanceAt', 'departedAt']
  loop
    if v ->> k is not null and (v ->> k) !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
      raise exception 'a time on the transfer note is not written as hours and minutes'
        using errcode = '22023', hint = 'transfer_time';
    end if;
  end loop;
  return v || jsonb_build_object('urgency', coalesce(v ->> 'urgency', 'routine'));
end
$$;
revoke all on function transfer_details(jsonb) from public, anon;

-- The receiving facility's answer as typed, checked and trimmed.
create or replace function transfer_feedback_details(p jsonb)
returns jsonb
language plpgsql immutable
as $$
declare
  v jsonb := '{}'::jsonb;
  k text;
  t text;
begin
  if jsonb_typeof(p) is distinct from 'object' then
    raise exception 'the answer of the receiving facility is incomplete' using errcode = '22023';
  end if;
  foreach k in array array['seenOn', 'dischargedOn', 'diagnosis', 'treatment', 'outcome', 'recommendations',
                           'referBackTo', 'contact', 'provider', 'qualification']
  loop
    t := nullif(trim(coalesce(p ->> k, '')), '');
    if length(coalesce(t, '')) > 2000 then
      raise exception 'a part of the answer is too long (2000 characters at most)' using errcode = '22023';
    end if;
    v := v || jsonb_build_object(k, t);
  end loop;
  if coalesce(v ->> 'outcome', 'cured') not in ('cured', 'died', 'escaped', 'follow_up', 'referred_higher') then
    raise exception 'the answer holds a choice that is not on its list' using errcode = '22023';
  end if;
  foreach k in array array['seenOn', 'dischargedOn']
  loop
    if v ->> k is not null and (v ->> k) !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
      raise exception 'a date of the answer is not a date' using errcode = '22023';
    end if;
  end loop;
  if coalesce(v ->> 'diagnosis', v ->> 'treatment', v ->> 'outcome', v ->> 'recommendations') is null then
    raise exception 'write what the receiving facility answered: the final diagnosis, the treatment, the outcome or what it recommends'
      using errcode = '22023', hint = 'feedback_empty';
  end if;
  return v;
end
$$;
revoke all on function transfer_feedback_details(jsonb) from public, anon;

-- A transfer as the screens and the printed note read it. p_full = false: no clinical words
-- (for someone who may know the patient was transferred, not what was found).
create or replace function transfer_json(p_id uuid, p_full boolean)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'id', t.id, 'number', t.number, 'encounterId', t.encounter_id, 'patientId', t.patient_id,
    'patient', p.surname || ' ' || p.given_names, 'fileNumber', p.file_number,
    'visitReference', e.reference, 'at', t.created_at, 'arrivedAt', e.arrived_at,
    'facility', t.facility, 'department', t.department, 'urgency', t.urgency,
    'transport', t.transport, 'escort', t.escort, 'contact', t.contact,
    'contactPhone', t.contact_phone, 'calledAt', t.called_time, 'ambulanceAt', t.ambulance_time,
    'departedAt', t.departed_time, 'fromUnit', t.from_unit,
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
         'disability', t.disability,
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

-- ---------------------------------------------------------------- transfer_patient (with the new parts)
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
                                diagnosis, findings, vitals, tests, treatment, condition, transport,
                                escort, contact, contact_phone, called_time, ambulance_time, departed_time,
                                caregiver, caregiver_phone, disability, from_unit,
                                bill, due_at_transfer, decided_by)
  values ('TRF-' || v_year || '-' || lpad(next_number('transfer', v_year)::text, 6, '0'),
          p_encounter_id, v_e.patient_id, v_d ->> 'facility', v_d ->> 'department', v_d ->> 'urgency',
          v_d ->> 'reason', v_d ->> 'diagnosis', v_d ->> 'findings', v_d ->> 'vitals', v_d ->> 'tests',
          v_d ->> 'treatment', v_d ->> 'condition', v_d ->> 'transport', v_d ->> 'escort', v_d ->> 'contact',
          v_d ->> 'contactPhone', v_d ->> 'calledAt', v_d ->> 'ambulanceAt', v_d ->> 'departedAt',
          v_d ->> 'caregiver', v_d ->> 'caregiverPhone', v_d ->> 'disability', staff_unit(auth.uid()),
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
                             'bill', p_bill, 'due', round(v_due)));
  return transfer_json(v_t.id, true);
end
$$;
revoke all on function transfer_patient(uuid, jsonb, text) from public, anon;
grant execute on function transfer_patient(uuid, jsonb, text) to authenticated;

-- A mistake on the note (a name, a word): corrected by who wrote it, or by the manager. How the
-- bill went is not changed here.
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
  v_d := transfer_details(p_details);
  update patient_transfer
  set facility = v_d ->> 'facility', department = v_d ->> 'department', urgency = v_d ->> 'urgency',
      reason = v_d ->> 'reason', diagnosis = v_d ->> 'diagnosis', findings = v_d ->> 'findings',
      vitals = v_d ->> 'vitals', tests = v_d ->> 'tests', treatment = v_d ->> 'treatment',
      condition = v_d ->> 'condition', transport = v_d ->> 'transport', escort = v_d ->> 'escort',
      contact = v_d ->> 'contact', contact_phone = v_d ->> 'contactPhone',
      called_time = v_d ->> 'calledAt', ambulance_time = v_d ->> 'ambulanceAt',
      departed_time = v_d ->> 'departedAt', caregiver = v_d ->> 'caregiver',
      caregiver_phone = v_d ->> 'caregiverPhone', disability = v_d ->> 'disability',
      updated_by = auth.uid(), updated_at = now()
  where id = p_id;
  insert into audit_event (actor_id, action, entity, entity_id, before, after)
  values (auth.uid(), 'update', 'patient_transfer', p_id,
          jsonb_build_object('facility', v_t.facility, 'reason', v_t.reason),
          jsonb_build_object('facility', v_d ->> 'facility', 'reason', v_d ->> 'reason'));
  return transfer_json(p_id, true);
end
$$;
revoke all on function update_transfer(uuid, jsonb) from public, anon;
grant execute on function update_transfer(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------- the receiving facility's answer
-- Typed in when the paper comes back with the patient or by post: by who wrote the note, who may
-- transfer, or the manager. Written again, it replaces the answer (the trail keeps the old one).
create or replace function record_transfer_feedback(p_id uuid, p_feedback jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_t patient_transfer%rowtype;
  v_f jsonb;
  v_role text;
begin
  select * into v_t from patient_transfer where id = p_id and deleted_at is null for update;
  if v_t.id is null then
    raise exception 'transfer note not found' using errcode = 'P0002';
  end if;
  select role::text into v_role from profiles where id = auth.uid();
  if not (is_manager() or v_t.decided_by = auth.uid()
          or (has_perm('visit.transfer')
              and coalesce(v_role, '') not in ('receptionist', 'cashier', 'administrator'))) then
    raise exception 'not allowed: transferring a patient to another facility is not switched on for you'
      using errcode = '42501', hint = 'no_transfer';
  end if;
  v_f := transfer_feedback_details(p_feedback);
  update patient_transfer
  set fb_seen_on = (v_f ->> 'seenOn')::date, fb_discharged_on = (v_f ->> 'dischargedOn')::date,
      fb_diagnosis = v_f ->> 'diagnosis', fb_treatment = v_f ->> 'treatment', fb_outcome = v_f ->> 'outcome',
      fb_recommendations = v_f ->> 'recommendations', fb_refer_back_to = v_f ->> 'referBackTo',
      fb_contact = v_f ->> 'contact', fb_provider = v_f ->> 'provider',
      fb_qualification = v_f ->> 'qualification',
      fb_recorded_by = auth.uid(), fb_recorded_at = now()
  where id = p_id;
  insert into audit_event (actor_id, action, entity, entity_id, before, after)
  values (auth.uid(), 'update', 'patient_transfer', p_id,
          jsonb_build_object('key', 'feedback', 'outcome', v_t.fb_outcome, 'diagnosis', v_t.fb_diagnosis,
                             'recorded_at', v_t.fb_recorded_at),
          jsonb_build_object('key', 'feedback', 'outcome', v_f ->> 'outcome', 'diagnosis', v_f ->> 'diagnosis'));
  return transfer_json(p_id, true);
end
$$;
revoke all on function record_transfer_feedback(uuid, jsonb) from public, anon;
grant execute on function record_transfer_feedback(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------- 0259 · the internal transfer
create table if not exists internal_transfer (
  id uuid primary key default gen_random_uuid(),
  number text not null unique,
  encounter_id uuid not null references encounter (id),
  patient_id uuid not null references patient (id),
  queue_id uuid references queue_entry (id),
  from_station station not null,
  from_unit text,
  to_station station not null,
  to_service text,
  to_user uuid references profiles (id),
  reason text not null,
  condition text,
  disability text,
  diagnosis text,
  treatments text,
  decided_by uuid not null default auth.uid() references profiles (id),
  created_at timestamptz not null default now(),
  received_by uuid references profiles (id),
  received_at timestamptz,
  updated_by uuid references profiles (id),
  updated_at timestamptz,
  deleted_at timestamptz
);
create index if not exists internal_transfer_visit_idx on internal_transfer (encounter_id, created_at);
create index if not exists internal_transfer_at_idx on internal_transfer (created_at desc);
create index if not exists internal_transfer_queue_idx on internal_transfer (queue_id) where received_at is null;
comment on table internal_transfer is
  'Transfers between services of the clinic: ITF-YYYY-NNNNNN (transfer_inside). Read and written through functions only.';
alter table internal_transfer enable row level security;
revoke all on internal_transfer from authenticated, anon;

-- The details of an internal transfer as typed, checked and trimmed.
create or replace function inside_transfer_details(p jsonb)
returns jsonb
language plpgsql immutable
as $$
declare
  v jsonb := '{}'::jsonb;
  k text;
  t text;
begin
  if jsonb_typeof(p) is distinct from 'object' then
    raise exception 'the internal transfer form is incomplete' using errcode = '22023';
  end if;
  foreach k in array array['reason', 'condition', 'disability', 'diagnosis', 'treatments']
  loop
    t := nullif(trim(coalesce(p ->> k, '')), '');
    if length(coalesce(t, '')) > 2000 then
      raise exception 'a part of the internal transfer form is too long (2000 characters at most)' using errcode = '22023';
    end if;
    v := v || jsonb_build_object(k, t);
  end loop;
  if length(coalesce(v ->> 'reason', '')) < 3 then
    raise exception 'say why the patient is transferred to the other service'
      using errcode = '22023', hint = 'inside_reason';
  end if;
  return v;
end
$$;
revoke all on function inside_transfer_details(jsonb) from public, anon;

-- May the caller read the clinical words of this internal transfer?
create or replace function inside_transfer_reader(p_id uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from internal_transfer t
    where t.id = p_id and t.deleted_at is null
      and (is_manager() or auth.uid() in (t.decided_by, t.to_user, t.received_by)
           or (clinical_reader() and visit_view(t.encounter_id) is not null))
  )
$$;
revoke all on function inside_transfer_reader(uuid) from public, anon, authenticated;

-- An internal transfer as the screens and the printed form read it. Why the patient is sent is
-- said to everyone who works with the visit (as the reason of "Where next" always was); the
-- condition, the diagnosis and the treatments only with p_full.
create or replace function inside_transfer_json(p_id uuid, p_full boolean)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'id', t.id, 'number', t.number, 'encounterId', t.encounter_id, 'patientId', t.patient_id,
    'patient', p.surname || ' ' || p.given_names, 'fileNumber', p.file_number,
    'visitReference', e.reference, 'at', t.created_at,
    'fromStation', t.from_station, 'fromUnit', t.from_unit,
    'toStation', t.to_station, 'toService', t.to_service,
    'toUser', (select full_name from profiles where id = t.to_user),
    'toUserPhone', (select phone from profiles where id = t.to_user),
    'reason', t.reason,
    'by', doc_person(t.decided_by),
    'byPhone', (select phone from profiles where id = t.decided_by),
    'receivedBy', case when t.received_by is null then null else doc_person(t.received_by) end,
    'receivedByPhone', (select phone from profiles where id = t.received_by),
    'receivedAt', t.received_at,
    'correctedAt', t.updated_at,
    'correctedBy', (select full_name from profiles where id = t.updated_by),
    'mayReceive', t.received_at is null and t.decided_by <> auth.uid() and e.status = 'open'
                  and has_perm('clinical.write')
                  and (t.to_user = auth.uid() or (t.queue_id is not null and queue_entry_for_me(t.queue_id))),
    'mayCorrect', is_manager() or t.decided_by = auth.uid(),
    'full', p_full)
    || case when p_full then jsonb_build_object(
         'condition', t.condition, 'disability', t.disability, 'diagnosis', t.diagnosis,
         'treatments', t.treatments,
         'kin', p.emergency_name, 'kinPhone', p.emergency_phone,
         'address', jsonb_build_object('district', p.district, 'sector', p.sector, 'cell', p.cell, 'village', p.village),
         'patientDoc', doc_patient(p.id, e.id))
       else '{}'::jsonb end
  from internal_transfer t
  join encounter e on e.id = t.encounter_id
  join patient p on p.id = t.patient_id
  where t.id = p_id and t.deleted_at is null
$$;
revoke all on function inside_transfer_json(uuid, boolean) from public, anon, authenticated;

-- ---------------------------------------------------------------- transfer_inside
-- A clinician passes the patient to another treating service with the form. The patient is sent on
-- exactly as "Where next" sends (refer_patient: the desk, the person, "send back to me").
create or replace function transfer_inside(
  p_encounter_id uuid,
  p_from station,
  p_to station,
  p_details jsonb,
  p_to_user uuid default null,
  p_return boolean default false,
  p_service text default null
)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_d jsonb;
  v_e encounter%rowtype;
  v_r jsonb;
  v_id uuid;
  v_year integer := extract(year from (now() at time zone 'Africa/Kigali'))::integer;
  v_service text := coalesce(p_service, (station_desks(p_to))[1]);
begin
  if not has_perm('clinical.write') then
    raise exception 'not allowed: an internal transfer form is written by who treats the patient'
      using errcode = '42501', hint = 'no_inside_transfer';
  end if;
  v_d := inside_transfer_details(p_details);
  if p_from is null or p_to is null or p_from = p_to and p_to_user is null then
    raise exception 'choose the service the patient is transferred to' using errcode = '22023', hint = 'inside_where';
  end if;
  if not (coalesce(v_service, '') = any (treating_desks())) then
    raise exception 'an internal transfer form goes with a patient sent to a service that treats'
      using errcode = '22023', hint = 'inside_where';
  end if;
  select * into v_e from encounter where id = p_encounter_id and deleted_at is null;
  if v_e.id is null or v_e.status <> 'open' then
    raise exception 'visit not found or already closed' using errcode = 'P0002';
  end if;
  v_r := refer_patient(p_encounter_id, p_from, p_to, p_to_user, left(v_d ->> 'reason', 1000), p_return, null, p_service);
  insert into internal_transfer (number, encounter_id, patient_id, queue_id, from_station, from_unit, to_station,
                                 to_service, to_user, reason, condition, disability, diagnosis, treatments, decided_by)
  values ('ITF-' || v_year || '-' || lpad(next_number('internal_transfer', v_year)::text, 6, '0'),
          p_encounter_id, v_e.patient_id, (v_r ->> 'queueId')::uuid, p_from, staff_unit(auth.uid()), p_to,
          v_service, p_to_user, v_d ->> 'reason', v_d ->> 'condition', v_d ->> 'disability',
          v_d ->> 'diagnosis', v_d ->> 'treatments', auth.uid())
  returning id into v_id;
  insert into audit_event (actor_id, action, entity, entity_id, after)
  values (auth.uid(), 'create', 'internal_transfer', v_id,
          jsonb_build_object('patient_id', v_e.patient_id, 'from', p_from, 'to', p_to, 'service', v_service));
  return inside_transfer_json(v_id, true);
end
$$;
revoke all on function transfer_inside(uuid, station, station, jsonb, uuid, boolean, text) from public, anon;
grant execute on function transfer_inside(uuid, station, station, jsonb, uuid, boolean, text) to authenticated;

-- Received: written by itself when a colleague takes the patient at the desk the form went to.
create or replace function inside_transfer_taken()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.taken_by is not null and new.taken_by is distinct from old.taken_by then
    update internal_transfer
    set received_by = new.taken_by, received_at = now()
    where queue_id = new.id and received_at is null and deleted_at is null and decided_by <> new.taken_by;
  end if;
  return new;
end
$$;
drop trigger if exists trg_inside_transfer_taken on queue_entry;
create trigger trg_inside_transfer_taken after update of taken_by on queue_entry
  for each row execute function inside_transfer_taken();

-- Received, said by the person: who the form was sent to, or who works at that desk (when the
-- patient was already with them, nobody "takes" again).
create or replace function receive_internal_transfer(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_t internal_transfer%rowtype;
begin
  select * into v_t from internal_transfer where id = p_id and deleted_at is null for update;
  if v_t.id is null then
    raise exception 'internal transfer form not found' using errcode = 'P0002';
  end if;
  if v_t.received_at is not null then
    raise exception 'this internal transfer was already received' using errcode = '23505', hint = 'inside_received';
  end if;
  if v_t.decided_by = auth.uid() or not has_perm('clinical.write')
     or not (v_t.to_user = auth.uid() or (v_t.queue_id is not null and queue_entry_for_me(v_t.queue_id))) then
    raise exception 'not allowed: the patient is received by who works in the service they were transferred to'
      using errcode = '42501', hint = 'inside_not_receiver';
  end if;
  update internal_transfer set received_by = auth.uid(), received_at = now() where id = p_id;
  return inside_transfer_json(p_id, inside_transfer_reader(p_id));
end
$$;
revoke all on function receive_internal_transfer(uuid) from public, anon;
grant execute on function receive_internal_transfer(uuid) to authenticated;

-- A mistake on the form corrected by who wrote it, or by the manager. Where the patient went is
-- not changed here.
create or replace function update_internal_transfer(p_id uuid, p_details jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_t internal_transfer%rowtype;
  v_d jsonb;
begin
  select * into v_t from internal_transfer where id = p_id and deleted_at is null for update;
  if v_t.id is null then
    raise exception 'internal transfer form not found' using errcode = 'P0002';
  end if;
  if not (is_manager() or v_t.decided_by = auth.uid()) then
    raise exception 'not allowed: an internal transfer form is corrected by who wrote it or by the manager'
      using errcode = '42501', hint = 'not_author';
  end if;
  v_d := inside_transfer_details(p_details);
  update internal_transfer
  set reason = v_d ->> 'reason', condition = v_d ->> 'condition', disability = v_d ->> 'disability',
      diagnosis = v_d ->> 'diagnosis', treatments = v_d ->> 'treatments',
      updated_by = auth.uid(), updated_at = now()
  where id = p_id;
  insert into audit_event (actor_id, action, entity, entity_id, before, after)
  values (auth.uid(), 'update', 'internal_transfer', p_id,
          jsonb_build_object('reason', v_t.reason), jsonb_build_object('reason', v_d ->> 'reason'));
  return inside_transfer_json(p_id, true);
end
$$;
revoke all on function update_internal_transfer(uuid, jsonb) from public, anon;
grant execute on function update_internal_transfer(uuid, jsonb) to authenticated;

-- The internal transfers of a visit, oldest first. The clinical words only for who reads the
-- record (or wrote, was named, or received); the others who work with visits see who sent the
-- patient where, and why.
create or replace function visit_internal_transfers(p_encounter_id uuid)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(inside_transfer_json(t.id, inside_transfer_reader(t.id)) order by t.created_at), '[]'::jsonb)
  from internal_transfer t
  where t.encounter_id = p_encounter_id and t.deleted_at is null
    and (inside_transfer_reader(t.id) or has_perm('queue.read'))
$$;
revoke all on function visit_internal_transfers(uuid) from public, anon;
grant execute on function visit_internal_transfers(uuid) to authenticated;

-- The register of internal transfers of a period (Kigali days), newest first: for the manager and
-- who treats. Each row says whether the caller may read (and print) its form.
create or replace function internal_transfers_list(p_from date, p_to date)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(x.j order by x.at desc), '[]'::jsonb)
  from (
    select t.created_at as at,
           inside_transfer_json(t.id, false) || jsonb_build_object('canRead', inside_transfer_reader(t.id)) as j
    from internal_transfer t
    where t.deleted_at is null
      and (is_manager() or has_perm('clinical.write'))
      and (t.created_at at time zone 'Africa/Kigali')::date between p_from and p_to
    order by t.created_at desc
    limit 2000
  ) x
$$;
revoke all on function internal_transfers_list(date, date) from public, anon;
grant execute on function internal_transfers_list(date, date) to authenticated;

-- ---------------------------------------------------------------- the register of transfers out
-- (with whether the receiving facility has answered)
create or replace function transfers_list(p_from date, p_to date)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(x.j order by x.at desc), '[]'::jsonb)
  from (
    select t.created_at as at,
           transfer_json(t.id, false)
             || jsonb_build_object('reason', t.reason, 'canRead', transfer_reader(t.encounter_id, t.decided_by),
                                   'outcome', case when transfer_reader(t.encounter_id, t.decided_by) then t.fb_outcome end) as j
    from patient_transfer t
    where t.deleted_at is null
      and (is_manager() or has_perm('visit.transfer'))
      and (t.created_at at time zone 'Africa/Kigali')::date between p_from and p_to
    order by t.created_at desc
    limit 2000
  ) x
$$;
revoke all on function transfers_list(date, date) from public, anon;
grant execute on function transfers_list(date, date) to authenticated;

-- ---------------------------------------------------------------- the mark for the screens
create or replace function my_permissions()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(p), '[]'::jsonb)
         || '["@reports.finance", "@orders.unlisted", "@lab.print_result", "@visit.transfer", "@transfer.forms"]'::jsonb
  from unnest(managed_permissions()) as p
  where has_perm(p)
$$;
revoke all on function my_permissions() from public, anon;
grant execute on function my_permissions() to authenticated;
