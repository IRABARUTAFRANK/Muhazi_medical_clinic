-- 0255 · Transfer of a patient to another facility. The owner (2026-12-08): "sometimes a patient
-- may require a transfer to be sent to another superior facility, like to the hospital … because
-- the clinic did not have all the materials or the capacity to give him what he needed … I want
-- that we will be able to work on this also and be able to print a document to give, sign and
-- write the transfer, so that it is an official operation and we record it in our system and mark
-- the patient as left and his bill followed up or finished".
--
--   * a new switch of "Who may do what": visit.transfer — "Transfer a patient to another
--     facility" — the doctors and the manager at first; never reception's, the cashier's or the
--     administrator's (a transfer is a clinical decision);
--   * patient_transfer: one transfer per visit, numbered TRF-YYYY-NNNNNN, with where the patient
--     goes, why, what was found and done, how they travel, and how the bill goes;
--   * transfer_patient(visit, details, bill): records it and closes the clinical part —
--       bill 'pay': the visit is finished as usual (finish_visit): the patient passes by the
--                   pharmacy and the cashier before leaving; a bed is freed first;
--       bill 'owe': the patient leaves now (an ambulance does not wait): the visit is closed,
--                   what is owed stays on the patient's file as a debt (as "Patient has left");
--     a visit with no diagnosis gets the reason "Referred elsewhere" with the facility's name;
--   * update_transfer: a mistake on the note corrected by who wrote it or by the manager;
--   * visit_transfer(visit) for the visit's screens and the printed note, transfers_list(from, to)
--     for the register of transfers;
--   * my_permissions() ends with the mark '@visit.transfer' (the screens offer the button only on
--     a database that knows it).

-- ---------------------------------------------------------------- the switch
create or replace function managed_permissions()
returns text[]
language sql immutable
as $$
  select array['payment.take', 'visit.start', 'vitals.write', 'charge.write', 'clinical.write',
               'orders.write', 'appointment.approve', 'stock.write', 'records.approve', 'stock.sell_walkin',
               'charge.override', 'visit.leave_owing', 'display.setup', 'reports.finance', 'orders.unlisted',
               'lab.print_result', 'visit.transfer']
$$;
revoke all on function managed_permissions() from public, anon;
grant execute on function managed_permissions() to authenticated;

-- (made again with the list: a session that already used it must read the new list)
create or replace function managed_permission(p text)
returns boolean
language sql immutable
as $$
  select p = any (managed_permissions())
$$;

-- a transfer is decided by those who treat: never reception's, the cashier's or the administrator's
create or replace function clinical_only_permission(p_permission text)
returns boolean
language sql immutable
as $$
  select p_permission in ('clinical.write', 'charge.write', 'orders.write', 'charge.manual', 'orders.unlisted',
                          'lab.print_result', 'visit.transfer')
$$;

insert into role_permissions (role, permission)
values ('manager', 'visit.transfer'), ('doctor', 'visit.transfer')
on conflict do nothing;

create or replace function my_permissions()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(p), '[]'::jsonb)
         || '["@reports.finance", "@orders.unlisted", "@lab.print_result", "@visit.transfer"]'::jsonb
  from unnest(managed_permissions()) as p
  where has_perm(p)
$$;
revoke all on function my_permissions() from public, anon;
grant execute on function my_permissions() to authenticated;

-- ---------------------------------------------------------------- the record
create table if not exists patient_transfer (
  id uuid primary key default gen_random_uuid(),
  number text not null unique,
  encounter_id uuid not null references encounter (id),
  patient_id uuid not null references patient (id),
  facility text not null,
  department text,
  urgency text not null default 'routine' check (urgency in ('emergency', 'urgent', 'routine')),
  reason text not null,
  diagnosis text,
  findings text,
  vitals text,
  tests text,
  treatment text,
  condition text check (condition is null or condition in ('stable', 'watch', 'critical')),
  transport text check (transport is null or transport in ('ambulance', 'own', 'other')),
  escort text,
  contact text,
  bill text not null check (bill in ('pay', 'owe')),
  due_at_transfer numeric not null default 0,
  decided_by uuid not null default auth.uid() references profiles (id),
  created_at timestamptz not null default now(),
  updated_by uuid references profiles (id),
  updated_at timestamptz,
  deleted_at timestamptz
);
create unique index if not exists patient_transfer_visit_key on patient_transfer (encounter_id)
  where deleted_at is null;
create index if not exists patient_transfer_at_idx on patient_transfer (created_at desc);
create index if not exists patient_transfer_patient_idx on patient_transfer (patient_id, created_at desc);
comment on table patient_transfer is
  'Transfers to another facility: TRF-YYYY-NNNNNN, one per visit (transfer_patient). Read and written through functions only.';
alter table patient_transfer enable row level security;
revoke all on patient_transfer from authenticated, anon;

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
                           'tests', 'treatment', 'condition', 'transport', 'escort', 'contact']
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
  if coalesce(v ->> 'urgency', 'routine') not in ('emergency', 'urgent', 'routine')
     or coalesce(v ->> 'condition', 'stable') not in ('stable', 'watch', 'critical')
     or coalesce(v ->> 'transport', 'own') not in ('ambulance', 'own', 'other') then
    raise exception 'the transfer note holds a choice that is not on its list' using errcode = '22023';
  end if;
  return v || jsonb_build_object('urgency', coalesce(v ->> 'urgency', 'routine'));
end
$$;
revoke all on function transfer_details(jsonb) from public, anon;

-- A transfer as the screens and the printed note read it. p_full = false: no clinical words
-- (for someone who may know the patient was transferred, not what was found).
create or replace function transfer_json(p_id uuid, p_full boolean)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'id', t.id, 'number', t.number, 'encounterId', t.encounter_id, 'patientId', t.patient_id,
    'patient', p.surname || ' ' || p.given_names, 'fileNumber', p.file_number,
    'visitReference', e.reference, 'at', t.created_at,
    'facility', t.facility, 'department', t.department, 'urgency', t.urgency,
    'transport', t.transport, 'escort', t.escort, 'contact', t.contact,
    'bill', t.bill, 'due', t.due_at_transfer,
    'by', doc_person(t.decided_by),
    'correctedAt', t.updated_at,
    'correctedBy', (select full_name from profiles where id = t.updated_by),
    'full', p_full)
    || case when p_full then jsonb_build_object(
         'reason', t.reason, 'diagnosis', t.diagnosis, 'findings', t.findings, 'vitals', t.vitals,
         'tests', t.tests, 'treatment', t.treatment, 'condition', t.condition,
         'patientDoc', doc_patient(p.id, e.id))
       else '{}'::jsonb end
  from patient_transfer t
  join encounter e on e.id = t.encounter_id
  join patient p on p.id = t.patient_id
  where t.id = p_id and t.deleted_at is null
$$;
revoke all on function transfer_json(uuid, boolean) from public, anon, authenticated;

-- May the caller read the clinical words of this visit's transfer?
create or replace function transfer_reader(p_encounter_id uuid, p_decided_by uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select is_manager() or p_decided_by = auth.uid()
         or (clinical_reader() and visit_view(p_encounter_id) is not null)
$$;
revoke all on function transfer_reader(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- transfer_patient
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
                                escort, contact, bill, due_at_transfer, decided_by)
  values ('TRF-' || v_year || '-' || lpad(next_number('transfer', v_year)::text, 6, '0'),
          p_encounter_id, v_e.patient_id, v_d ->> 'facility', v_d ->> 'department', v_d ->> 'urgency',
          v_d ->> 'reason', v_d ->> 'diagnosis', v_d ->> 'findings', v_d ->> 'vitals', v_d ->> 'tests',
          v_d ->> 'treatment', v_d ->> 'condition', v_d ->> 'transport', v_d ->> 'escort', v_d ->> 'contact',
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

-- ---------------------------------------------------------------- update_transfer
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
      contact = v_d ->> 'contact', updated_by = auth.uid(), updated_at = now()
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

-- ---------------------------------------------------------------- reading
-- The transfer of a visit (null: none). The clinical words only for the manager, who wrote it, and
-- a clinical reader who may see the visit; the others who work with visits learn where the
-- patient went, not what was found.
create or replace function visit_transfer(p_encounter_id uuid)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select transfer_json(t.id, transfer_reader(t.encounter_id, t.decided_by))
  from patient_transfer t
  where t.encounter_id = p_encounter_id and t.deleted_at is null
    and (transfer_reader(t.encounter_id, t.decided_by) or has_perm('queue.read') or has_perm('visit.transfer'))
$$;
revoke all on function visit_transfer(uuid) from public, anon;
grant execute on function visit_transfer(uuid) to authenticated;

-- The register of transfers of a period (Kigali days), newest first: for the manager and whoever
-- may transfer. Each row says whether the caller may read (and print) its note.
create or replace function transfers_list(p_from date, p_to date)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(x.j order by x.at desc), '[]'::jsonb)
  from (
    select t.created_at as at,
           transfer_json(t.id, false)
             || jsonb_build_object('reason', t.reason, 'canRead', transfer_reader(t.encounter_id, t.decided_by)) as j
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
