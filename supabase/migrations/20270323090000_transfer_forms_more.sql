-- 0260 + 0261 + 0262 · The rest of the Ministry of Health's transfer forms the clinic uses.
-- The owner (2026-12-08), asked which of the remaining forms concern the clinic: it delivers
-- babies and keeps newborns (yes), follows pregnancies (yes), does not ride in the ambulance (no),
-- does not work with community health workers (no); patients sent TO the clinic are recorded and
-- the feedback is printed for the sender (yes); the receiving facility is picked from a list "with
-- an option to write when there is none in the list"; and what the clinic already knows of the
-- visit is filled in on the form, the doctor changing it there.
--
-- 0260 · health_facility: the Ministry's 57 public hospitals (its page "Public Hospitals in
--   Rwanda", read on 2026-12-08: name, type, province, district; the page gives no code and no
--   telephone). health_facilities() lists them with every facility already written on a
--   transfer or a referral, the ones used most first. A name that is not on the list is simply
--   written: it is on the list from then on.
-- 0261 · a transfer note is one of three forms: 'general' (External Transfer Form), 'neonatal'
--   (Neonatal Transfer Form) or 'maternity' (ANC, Delivery and PNC External Transfer Form). The
--   parts that only the two special forms have are kept as they were typed in `extra` (a flat
--   list of short answers: words, numbers, yes/no, ticks).
-- 0262 · incoming_referral: a patient who arrives with another facility's transfer form
--   (REF-YYYY-NNNNNN, one per visit): who sent, why, what they found; then the clinic's own
--   "Referral feedback" and "Counter-referral", printed to send back.
--
-- my_permissions() ends with the mark '@transfer.more'.

-- ---------------------------------------------------------------- 0260 · the list of facilities
create table if not exists health_facility (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind text,
  province text,
  district text,
  source text not null default 'moh' check (source in ('moh', 'clinic')),
  created_at timestamptz not null default now()
);
create unique index if not exists health_facility_name_key on health_facility (lower(name));
alter table health_facility enable row level security;
revoke all on health_facility from authenticated, anon;

insert into health_facility (name, kind, province, district) values
  ('Kacyiru District Hospital', 'District Hospital', 'Kigali City', 'Gasabo'),
  ('Kibagabaga Level Two Teaching Hospital', 'Level Two Teaching Hospital', 'Kigali City', 'Gasabo'),
  ('Kigali Mental Health Referral Center', 'Specialized Hospital', 'Kigali City', 'Gasabo'),
  ('King Faisal Hospital', 'Teaching Hospital', 'Kigali City', 'Gasabo'),
  ('Ndera Neuropsychiatric Hospital', 'Teaching Hospital', 'Kigali City', 'Gasabo'),
  ('Inkurunziza Orthopedic Specialized Hospital', 'Specialized Hospital', 'Kigali City', 'Kicukiro'),
  ('Masaka District Hospital', 'District Hospital', 'Kigali City', 'Kicukiro'),
  ('Rwanda Military Referral and Teaching Hospital', 'Teaching Hospital', 'Kigali City', 'Kicukiro'),
  ('Kigali University Teaching Hospital (CHUK)', 'University Teaching Hospital', 'Kigali City', 'Nyarugenge'),
  ('Muhima District Hospital', 'District Hospital', 'Kigali City', 'Nyarugenge'),
  ('Nyarugenge District Hospital', 'District Hospital', 'Kigali City', 'Nyarugenge'),
  ('Nyamata Level Two Teaching Hospital', 'Level Two Teaching Hospital', 'Eastern Province', 'Bugesera'),
  ('Rilima Orthopedic Specialized Hospital', 'Specialized Hospital', 'Eastern Province', 'Bugesera'),
  ('Kiziguro District Hospital', 'District Hospital', 'Eastern Province', 'Gatsibo'),
  ('Ngarama District Hospital', 'District Hospital', 'Eastern Province', 'Gatsibo'),
  ('Gahini District Hospital', 'District Hospital', 'Eastern Province', 'Kayonza'),
  ('Rwinkwavu District Hospital', 'District Hospital', 'Eastern Province', 'Kayonza'),
  ('Kirehe District Hospital', 'District Hospital', 'Eastern Province', 'Kirehe'),
  ('Kibungo Level Two Teaching Hospital', 'Level Two Teaching Hospital', 'Eastern Province', 'Ngoma'),
  ('Gatunda District Hospital', 'District Hospital', 'Eastern Province', 'Nyagatare'),
  ('Nyagatare District Hospital', 'District Hospital', 'Eastern Province', 'Nyagatare'),
  ('Rwamagana Level Two Teaching Hospital', 'Level Two Teaching Hospital', 'Eastern Province', 'Rwamagana'),
  ('Butaro Level Two Teaching Hospital', 'Level Two Teaching Hospital', 'Northern Province', 'Burera'),
  ('Gatonde District Hospital', 'District Hospital', 'Northern Province', 'Gakenke'),
  ('Nemba District Hospital', 'District Hospital', 'Northern Province', 'Gakenke'),
  ('Ruli District Hospital', 'District Hospital', 'Northern Province', 'Gakenke'),
  ('Byumba Level Two Teaching Hospital', 'Level Two Teaching Hospital', 'Northern Province', 'Gicumbi'),
  ('Ruhengeri Level Two Teaching Hospital', 'Level Two Teaching Hospital', 'Northern Province', 'Musanze'),
  ('Kinihira Provincial Hospital', 'Provincial Hospital', 'Northern Province', 'Rulindo'),
  ('Rutongo District Hospital', 'District Hospital', 'Northern Province', 'Rulindo'),
  ('Gakoma District Hospital', 'District Hospital', 'Southern Province', 'Gisagara'),
  ('Kibilizi District Hospital', 'District Hospital', 'Southern Province', 'Gisagara'),
  ('Butare University Teaching Hospital (CHUB)', 'University Teaching Hospital', 'Southern Province', 'Huye'),
  ('Huye Isange Rehabilitation Center', 'Specialized Hospital', 'Southern Province', 'Huye'),
  ('Kabutare District Hospital', 'District Hospital', 'Southern Province', 'Huye'),
  ('Remera-Rukoma District Hospital', 'District Hospital', 'Southern Province', 'Kamonyi'),
  ('Kabgayi Level Two Teaching Hospital', 'Level Two Teaching Hospital', 'Southern Province', 'Muhanga'),
  ('Nyabikenke District Hospital', 'District Hospital', 'Southern Province', 'Muhanga'),
  ('Kaduha District Hospital', 'District Hospital', 'Southern Province', 'Nyamagabe'),
  ('Kigeme District Hospital', 'District Hospital', 'Southern Province', 'Nyamagabe'),
  ('HVP Gatagara Specialized Orthopedic & Rehabilitation Hospital', 'Specialized Hospital', 'Southern Province', 'Nyanza'),
  ('Nyanza District Hospital', 'District Hospital', 'Southern Province', 'Nyanza'),
  ('Munini District Hospital', 'District Hospital', 'Southern Province', 'Nyaruguru'),
  ('Gitwe District Hospital', 'District Hospital', 'Southern Province', 'Ruhango'),
  ('Ruhango Provincial Hospital', 'Provincial Hospital', 'Southern Province', 'Ruhango'),
  ('Kibuye Referral Hospital', 'Referral Hospital', 'Western Province', 'Karongi'),
  ('Kirinda District Hospital', 'District Hospital', 'Western Province', 'Karongi'),
  ('Mugonero District Hospital', 'District Hospital', 'Western Province', 'Karongi'),
  ('Kabaya District Hospital', 'District Hospital', 'Western Province', 'Ngororero'),
  ('Muhororo District Hospital', 'District Hospital', 'Western Province', 'Ngororero'),
  ('Shyira District Hospital', 'District Hospital', 'Western Province', 'Nyabihu'),
  ('Bushenge Provincial Hospital', 'Provincial Hospital', 'Western Province', 'Nyamasheke'),
  ('Kibogora Level Two Teaching Hospital', 'Level Two Teaching Hospital', 'Western Province', 'Nyamasheke'),
  ('Gisenyi District Hospital', 'District Hospital', 'Western Province', 'Rubavu'),
  ('Gihundwe District Hospital', 'District Hospital', 'Western Province', 'Rusizi'),
  ('Mibilizi District Hospital', 'District Hospital', 'Western Province', 'Rusizi'),
  ('Murunda District Hospital', 'District Hospital', 'Western Province', 'Rutsiro')
on conflict do nothing;

-- ---------------------------------------------------------------- 0261 · the three forms
alter table patient_transfer
  add column if not exists form text not null default 'general',
  add column if not exists extra jsonb not null default '{}'::jsonb;
alter table patient_transfer drop constraint if exists patient_transfer_form_check;
alter table patient_transfer add constraint patient_transfer_form_check
  check (form in ('general', 'neonatal', 'maternity'));

-- The parts of a special form as typed: a flat list of short answers, cleaned (empty ones left
-- out). Words (1000 characters at most), numbers, yes/no, and lists of ticks.
create or replace function transfer_extra(p jsonb)
returns jsonb
language plpgsql immutable
as $$
declare
  v jsonb := '{}'::jsonb;
  r record;
  t text;
  n integer := 0;
begin
  if p is null or jsonb_typeof(p) = 'null' then
    return v;
  end if;
  if jsonb_typeof(p) <> 'object' then
    raise exception 'the transfer note holds a choice that is not on its list' using errcode = '22023';
  end if;
  for r in select key, value from jsonb_each(p)
  loop
    n := n + 1;
    if n > 200 or r.key !~ '^[a-z][A-Za-z0-9]{0,39}$' then
      raise exception 'the transfer note holds a choice that is not on its list' using errcode = '22023';
    end if;
    case jsonb_typeof(r.value)
      when 'string' then
        t := nullif(trim(r.value #>> '{}'), '');
        if length(coalesce(t, '')) > 1000 then
          raise exception 'a part of the transfer note is too long (2000 characters at most)' using errcode = '22023';
        end if;
        if t is not null then
          v := v || jsonb_build_object(r.key, t);
        end if;
      when 'number' then
        v := v || jsonb_build_object(r.key, r.value);
      when 'boolean' then
        v := v || jsonb_build_object(r.key, r.value);
      when 'array' then
        if jsonb_array_length(r.value) > 30
           or exists (select 1 from jsonb_array_elements(r.value) e
                      where jsonb_typeof(e) <> 'string' or length(e #>> '{}') > 60) then
          raise exception 'the transfer note holds a choice that is not on its list' using errcode = '22023';
        end if;
        if jsonb_array_length(r.value) > 0 then
          v := v || jsonb_build_object(r.key, r.value);
        end if;
      when 'null' then
        null;
      else
        raise exception 'the transfer note holds a choice that is not on its list' using errcode = '22023';
    end case;
  end loop;
  return v;
end
$$;
revoke all on function transfer_extra(jsonb) from public, anon;

-- The details of a transfer as typed, checked and trimmed: now with the form it is written on
-- and that form's own parts.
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
                           'caregiverPhone', 'disability', 'form']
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
    'transport', t.transport, 'escort', t.escort, 'contact', t.contact,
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

-- transfer_patient: as 0258, the note keeping its form and that form's parts.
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
                                caregiver, caregiver_phone, disability, from_unit, form, extra,
                                bill, due_at_transfer, decided_by)
  values ('TRF-' || v_year || '-' || lpad(next_number('transfer', v_year)::text, 6, '0'),
          p_encounter_id, v_e.patient_id, v_d ->> 'facility', v_d ->> 'department', v_d ->> 'urgency',
          v_d ->> 'reason', v_d ->> 'diagnosis', v_d ->> 'findings', v_d ->> 'vitals', v_d ->> 'tests',
          v_d ->> 'treatment', v_d ->> 'condition', v_d ->> 'transport', v_d ->> 'escort', v_d ->> 'contact',
          v_d ->> 'contactPhone', v_d ->> 'calledAt', v_d ->> 'ambulanceAt', v_d ->> 'departedAt',
          v_d ->> 'caregiver', v_d ->> 'caregiverPhone', v_d ->> 'disability', staff_unit(auth.uid()),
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

-- A correction keeps the form the note was written on; its special parts are corrected too.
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
      condition = v_d ->> 'condition', transport = v_d ->> 'transport', escort = v_d ->> 'escort',
      contact = v_d ->> 'contact', contact_phone = v_d ->> 'contactPhone',
      called_time = v_d ->> 'calledAt', ambulance_time = v_d ->> 'ambulanceAt',
      departed_time = v_d ->> 'departedAt', caregiver = v_d ->> 'caregiver',
      caregiver_phone = v_d ->> 'caregiverPhone', disability = v_d ->> 'disability',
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

-- ---------------------------------------------------------------- 0262 · patients referred to the clinic
create table if not exists incoming_referral (
  id uuid primary key default gen_random_uuid(),
  number text not null unique,
  encounter_id uuid not null references encounter (id),
  patient_id uuid not null references patient (id),
  from_facility text not null,
  from_unit text,
  their_number text,
  decided_on date,
  kind text not null default 'routine' check (kind in ('emergency', 'routine', 'follow_up')),
  reason text,
  findings text,
  diagnosis text,
  treatment text,
  provider text,
  provider_qualification text,
  provider_phone text,
  recorded_by uuid references profiles (id),
  recorded_at timestamptz not null default now(),
  updated_by uuid references profiles (id),
  updated_at timestamptz,
  fb_seen_on date,
  fb_discharged_on date,
  fb_diagnosis text,
  fb_treatment text,
  fb_outcome text check (fb_outcome in ('cured', 'died', 'escaped', 'follow_up', 'referred_higher')),
  fb_recommendations text,
  fb_refer_back_to text,
  fb_contact text,
  fb_by uuid references profiles (id),
  fb_at timestamptz,
  deleted_at timestamptz
);
create unique index if not exists incoming_referral_visit_key on incoming_referral (encounter_id)
  where deleted_at is null;
create index if not exists incoming_referral_patient_idx on incoming_referral (patient_id);
alter table incoming_referral enable row level security;
revoke all on incoming_referral from authenticated, anon;

-- What the other facility's form says, as typed, checked and trimmed.
create or replace function incoming_referral_details(p jsonb)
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
  foreach k in array array['facility', 'unit', 'theirNumber', 'decidedOn', 'kind', 'reason', 'findings',
                           'diagnosis', 'treatment', 'provider', 'qualification', 'phone']
  loop
    t := nullif(trim(coalesce(p ->> k, '')), '');
    if length(coalesce(t, '')) > 2000 then
      raise exception 'a part of the transfer note is too long (2000 characters at most)' using errcode = '22023';
    end if;
    v := v || jsonb_build_object(k, t);
  end loop;
  if length(coalesce(v ->> 'facility', '')) < 2 then
    raise exception 'say which facility sent the patient' using errcode = '22023', hint = 'referral_facility';
  end if;
  if coalesce(v ->> 'kind', 'routine') not in ('emergency', 'routine', 'follow_up') then
    raise exception 'the transfer note holds a choice that is not on its list' using errcode = '22023';
  end if;
  if v ->> 'decidedOn' is not null and (v ->> 'decidedOn') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    raise exception 'a date of the answer is not a date' using errcode = '22023';
  end if;
  return v || jsonb_build_object('kind', coalesce(v ->> 'kind', 'routine'));
end
$$;
revoke all on function incoming_referral_details(jsonb) from public, anon;

-- May the caller read what the other facility found, and the clinic's feedback?
create or replace function incoming_referral_reader(p_id uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from incoming_referral r
    where r.id = p_id and r.deleted_at is null
      and (is_manager() or auth.uid() in (r.recorded_by, r.fb_by)
           or (clinical_reader() and visit_view(r.encounter_id) is not null))
  )
$$;
revoke all on function incoming_referral_reader(uuid) from public, anon, authenticated;

-- A referral received as the screens and the printed feedback read it. p_full = false: who sent
-- the patient and how urgent, without the clinical words.
create or replace function incoming_referral_json(p_id uuid, p_full boolean)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'id', r.id, 'number', r.number, 'encounterId', r.encounter_id, 'patientId', r.patient_id,
    'patient', p.surname || ' ' || p.given_names, 'fileNumber', p.file_number,
    'visitReference', e.reference, 'at', r.recorded_at, 'arrivedAt', e.arrived_at,
    'closedAt', e.closed_at,
    'facility', r.from_facility, 'unit', r.from_unit, 'theirNumber', r.their_number,
    'decidedOn', r.decided_on, 'kind', r.kind,
    'recordedBy', (select full_name from profiles where id = r.recorded_by),
    'correctedAt', r.updated_at,
    'correctedBy', (select full_name from profiles where id = r.updated_by),
    'answered', r.fb_at is not null,
    'mayCorrect', is_manager() or r.recorded_by = auth.uid() or has_perm('clinical.write'),
    'mayAnswer', is_manager() or has_perm('clinical.write'),
    'full', p_full)
    || case when p_full then jsonb_build_object(
         'reason', r.reason, 'findings', r.findings, 'diagnosis', r.diagnosis, 'treatment', r.treatment,
         'provider', r.provider, 'qualification', r.provider_qualification, 'phone', r.provider_phone,
         'feedback', case when r.fb_at is null then null else jsonb_build_object(
           'seenOn', r.fb_seen_on, 'dischargedOn', r.fb_discharged_on, 'diagnosis', r.fb_diagnosis,
           'treatment', r.fb_treatment, 'outcome', r.fb_outcome, 'recommendations', r.fb_recommendations,
           'referBackTo', r.fb_refer_back_to, 'contact', r.fb_contact,
           'by', doc_person(r.fb_by),
           'byPhone', (select phone from profiles where id = r.fb_by),
           'at', r.fb_at) end,
         'patientDoc', doc_patient(p.id, e.id))
       else '{}'::jsonb end
  from incoming_referral r
  join encounter e on e.id = r.encounter_id
  join patient p on p.id = r.patient_id
  where r.id = p_id and r.deleted_at is null
$$;
revoke all on function incoming_referral_json(uuid, boolean) from public, anon, authenticated;

-- The paper the patient came with is typed in: by reception (who holds it), by who treats, or by
-- the manager. One per visit, while the visit is open.
create or replace function record_incoming_referral(p_encounter_id uuid, p_details jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_e encounter%rowtype;
  v_d jsonb;
  v_id uuid;
  v_year integer := extract(year from (now() at time zone 'Africa/Kigali'))::integer;
begin
  if not (is_manager() or has_perm('visit.start') or has_perm('clinical.write')) then
    raise exception 'not allowed: a referral received is recorded by reception or by who treats the patient'
      using errcode = '42501', hint = 'no_referral';
  end if;
  v_d := incoming_referral_details(p_details);
  select * into v_e from encounter where id = p_encounter_id and deleted_at is null for update;
  if v_e.id is null or v_e.status <> 'open' then
    raise exception 'visit not found or already closed' using errcode = 'P0002';
  end if;
  if exists (select 1 from incoming_referral where encounter_id = p_encounter_id and deleted_at is null) then
    raise exception 'this visit already has a referral recorded' using errcode = '23505', hint = 'already_referred';
  end if;
  insert into incoming_referral (number, encounter_id, patient_id, from_facility, from_unit, their_number,
                                 decided_on, kind, reason, findings, diagnosis, treatment, provider,
                                 provider_qualification, provider_phone, recorded_by)
  values ('REF-' || v_year || '-' || lpad(next_number('incoming_referral', v_year)::text, 6, '0'),
          p_encounter_id, v_e.patient_id, v_d ->> 'facility', v_d ->> 'unit', v_d ->> 'theirNumber',
          (v_d ->> 'decidedOn')::date, v_d ->> 'kind', v_d ->> 'reason', v_d ->> 'findings',
          v_d ->> 'diagnosis', v_d ->> 'treatment', v_d ->> 'provider', v_d ->> 'qualification',
          v_d ->> 'phone', auth.uid())
  returning id into v_id;
  insert into audit_event (actor_id, action, entity, entity_id, after)
  values (auth.uid(), 'create', 'incoming_referral', v_id,
          jsonb_build_object('patient_id', v_e.patient_id, 'facility', v_d ->> 'facility'));
  return incoming_referral_json(v_id, true);
end
$$;
revoke all on function record_incoming_referral(uuid, jsonb) from public, anon;
grant execute on function record_incoming_referral(uuid, jsonb) to authenticated;

-- A mistake in what was typed from the paper: corrected by who typed it, who treats, or the manager.
create or replace function update_incoming_referral(p_id uuid, p_details jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_r incoming_referral%rowtype;
  v_d jsonb;
begin
  select * into v_r from incoming_referral where id = p_id and deleted_at is null for update;
  if v_r.id is null then
    raise exception 'referral not found' using errcode = 'P0002';
  end if;
  if not (is_manager() or v_r.recorded_by = auth.uid() or has_perm('clinical.write')) then
    raise exception 'not allowed: a referral received is recorded by reception or by who treats the patient'
      using errcode = '42501', hint = 'no_referral';
  end if;
  v_d := incoming_referral_details(p_details);
  update incoming_referral
  set from_facility = v_d ->> 'facility', from_unit = v_d ->> 'unit', their_number = v_d ->> 'theirNumber',
      decided_on = (v_d ->> 'decidedOn')::date, kind = v_d ->> 'kind', reason = v_d ->> 'reason',
      findings = v_d ->> 'findings', diagnosis = v_d ->> 'diagnosis', treatment = v_d ->> 'treatment',
      provider = v_d ->> 'provider', provider_qualification = v_d ->> 'qualification',
      provider_phone = v_d ->> 'phone', updated_by = auth.uid(), updated_at = now()
  where id = p_id;
  insert into audit_event (actor_id, action, entity, entity_id, before, after)
  values (auth.uid(), 'update', 'incoming_referral', p_id,
          jsonb_build_object('facility', v_r.from_facility, 'reason', v_r.reason),
          jsonb_build_object('facility', v_d ->> 'facility', 'reason', v_d ->> 'reason'));
  return incoming_referral_json(p_id, true);
end
$$;
revoke all on function update_incoming_referral(uuid, jsonb) from public, anon;
grant execute on function update_incoming_referral(uuid, jsonb) to authenticated;

-- The clinic's answer to the facility that sent the patient (the form's "Referral feedback" and
-- "Counter-referral"): written by who treats or the manager, during the visit or after it.
-- Written again, it replaces the answer; its signer is who wrote it last.
create or replace function write_referral_feedback(p_id uuid, p_feedback jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_r incoming_referral%rowtype;
  v_f jsonb;
begin
  select * into v_r from incoming_referral where id = p_id and deleted_at is null for update;
  if v_r.id is null then
    raise exception 'referral not found' using errcode = 'P0002';
  end if;
  if not (is_manager() or has_perm('clinical.write')) then
    raise exception 'not allowed: the feedback to the facility that sent the patient is written by who treats the patient'
      using errcode = '42501', hint = 'no_feedback';
  end if;
  v_f := transfer_feedback_details(p_feedback);
  update incoming_referral
  set fb_seen_on = (v_f ->> 'seenOn')::date, fb_discharged_on = (v_f ->> 'dischargedOn')::date,
      fb_diagnosis = v_f ->> 'diagnosis', fb_treatment = v_f ->> 'treatment', fb_outcome = v_f ->> 'outcome',
      fb_recommendations = v_f ->> 'recommendations', fb_refer_back_to = v_f ->> 'referBackTo',
      fb_contact = v_f ->> 'contact', fb_by = auth.uid(), fb_at = now()
  where id = p_id;
  insert into audit_event (actor_id, action, entity, entity_id, before, after)
  values (auth.uid(), 'update', 'incoming_referral', p_id,
          jsonb_build_object('key', 'feedback', 'outcome', v_r.fb_outcome, 'diagnosis', v_r.fb_diagnosis,
                             'at', v_r.fb_at),
          jsonb_build_object('key', 'feedback', 'outcome', v_f ->> 'outcome', 'diagnosis', v_f ->> 'diagnosis'));
  return incoming_referral_json(p_id, true);
end
$$;
revoke all on function write_referral_feedback(uuid, jsonb) from public, anon;
grant execute on function write_referral_feedback(uuid, jsonb) to authenticated;

-- The referral a visit came with (none: null). The clinical words for who reads the record; the
-- others who work with visits learn who sent the patient.
create or replace function visit_incoming_referral(p_encounter_id uuid)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select incoming_referral_json(r.id, incoming_referral_reader(r.id))
  from incoming_referral r
  where r.encounter_id = p_encounter_id and r.deleted_at is null
    and (incoming_referral_reader(r.id) or has_perm('queue.read') or has_perm('visit.start'))
$$;
revoke all on function visit_incoming_referral(uuid) from public, anon;
grant execute on function visit_incoming_referral(uuid) to authenticated;

-- The register of patients referred to the clinic in a period (Kigali days), newest first: for
-- the manager, who treats and reception.
create or replace function incoming_referrals_list(p_from date, p_to date)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(x.j order by x.at desc), '[]'::jsonb)
  from (
    select r.recorded_at as at,
           incoming_referral_json(r.id, false)
             || jsonb_build_object('canRead', incoming_referral_reader(r.id),
                                   'reason', case when incoming_referral_reader(r.id) then r.reason end,
                                   'outcome', case when incoming_referral_reader(r.id) then r.fb_outcome end) as j
    from incoming_referral r
    where r.deleted_at is null
      and (is_manager() or has_perm('clinical.write') or has_perm('visit.start'))
      and (r.recorded_at at time zone 'Africa/Kigali')::date between p_from and p_to
    order by r.recorded_at desc
    limit 2000
  ) x
$$;
revoke all on function incoming_referrals_list(date, date) from public, anon;
grant execute on function incoming_referrals_list(date, date) to authenticated;

-- ---------------------------------------------------------------- the list to pick a facility from
-- The Ministry's hospitals and every name already written on a transfer or a referral; the ones
-- the clinic used come first. For every member of staff (names of facilities are no secret).
create or replace function health_facilities()
returns jsonb
language sql stable security definer set search_path = public
as $$
  with used as (
    select lower(u.name) as k, min(u.name) as name, count(*)::integer as n
    from (
      select trim(facility) as name from patient_transfer where deleted_at is null
      union all
      select trim(from_facility) from incoming_referral where deleted_at is null
    ) u
    where u.name <> ''
    group by lower(u.name)
  )
  select coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'kind', x.kind, 'province', x.province,
                                               'district', x.district, 'used', x.used)
                            order by x.used desc, x.name), '[]'::jsonb)
  from (
    select f.name, f.kind, f.province, f.district, coalesce(u.n, 0) as used
    from health_facility f
    left join used u on u.k = lower(f.name)
    union all
    select u.name, null, null, null, u.n
    from used u
    where not exists (select 1 from health_facility f where lower(f.name) = u.k)
  ) x
  where auth.uid() is not null
$$;
revoke all on function health_facilities() from public, anon;
grant execute on function health_facilities() to authenticated;

-- ---------------------------------------------------------------- the mark for the screens
create or replace function my_permissions()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(p), '[]'::jsonb)
         || '["@reports.finance", "@orders.unlisted", "@lab.print_result", "@visit.transfer", "@transfer.forms", "@transfer.more"]'::jsonb
  from unnest(managed_permissions()) as p
  where has_perm(p)
$$;
revoke all on function my_permissions() from public, anon;
grant execute on function my_permissions() to authenticated;
