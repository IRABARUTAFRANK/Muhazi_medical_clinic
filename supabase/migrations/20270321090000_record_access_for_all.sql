-- 0257 · Everyone may ask to see a patient's past records. The owner (2026-12-08), told that
-- only a doctor could ask: "I want that everyone then can be able to ask for a record access
-- request, because there is no problem in that as long as the manager will be the one to approve
-- it or deny, or the person with the permission to accept record access."
--
-- Since 0126 patient records were for doctors only: nobody else could ask (hint not_doctor) and
-- nothing opened them to anybody else. From now on:
--   * WHO ASKS: every member of staff who reads patient files (patient.read), for a patient who
--     has an open visit (the visit one works on, else the patient's open visit). The access is
--     tied to that visit and ends when it closes, as before. A doctor no longer has to be the
--     one treating the patient to ask. No open visit: hint no_open_visit.
--   * WHO ANSWERS: unchanged. The manager if a doctor, and the doctors given records.approve;
--     when none of them is left, every other active doctor; never the asker.
--   * WHAT AN APPROVED REQUEST OPENS to someone who is not a doctor: the patient's PAST visits
--     (closed ones), exactly as to a doctor whose request was approved: the diagnoses and notes,
--     prescriptions, tests and results, the attachments, the visit's path, the safety details.
--     HIV diagnoses and tests still need sensitive.read. The open visit stays as it was: each
--     desk keeps its own part of it. Every opening is written in the access log ("Who looked").
--   * THE EMERGENCY ACCESS (opened by oneself, reviewed afterwards) stays with the doctors
--     treating the patient: nobody approves it first, so it cannot be for everyone.
--   * Not opened by a request: the Patients' documents page, the clinical reports, the record
--     access page and its log, the medical report (signed by a doctor), the past-history panel
--     of the doctor's steps.

-- an approved request of mine on this patient, its visit still open (someone who is not a doctor)
create or replace function access_granted(p_patient_id uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select auth.uid() is not null and not is_doctor()
     and exists (select 1 from access_in_force(p_patient_id) a where a.id is not null and a.kind = 'request')
$$;

revoke all on function access_granted(uuid) from public, anon, authenticated;

-- the visit a request is tied to: the one the person works on, else the patient's open visit
create or replace function asking_visit(p_patient_id uuid)
returns uuid
language sql stable security definer set search_path = public
as $$
  select coalesce(
    treating_visit(p_patient_id),
    (select e.id from encounter e
     where e.patient_id = p_patient_id and e.status = 'open' and e.deleted_at is null
     order by e.arrived_at desc limit 1))
$$;

revoke all on function asking_visit(uuid) from public, anon, authenticated;

-- a request: everyone (the emergency access keeps record_access_check: doctors treating the patient)
create or replace function record_request_check(p_patient_id uuid, p_reason text)
returns uuid
language plpgsql stable security definer set search_path = public
as $$
declare
  v_enc uuid;
begin
  if auth.uid() is null or not has_perm('patient.read')
     or not exists (select 1 from profiles where id = auth.uid() and active and deleted_at is null) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not exists (select 1 from patient where id = p_patient_id and deleted_at is null) then
    raise exception 'patient not found' using errcode = 'P0002';
  end if;
  v_enc := asking_visit(p_patient_id);
  if v_enc is null then
    raise exception 'not allowed: the patient has no open visit, and the past records are asked for during a visit'
      using errcode = '42501', hint = 'no_open_visit';
  end if;
  if history_via(p_patient_id) is not null then
    raise exception 'you already see the past records of this patient'
      using errcode = '22023', hint = 'already_allowed';
  end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'say why you need the past records' using errcode = '22023', hint = 'reason_needed';
  end if;
  return v_enc;
end
$$;

revoke all on function record_request_check(uuid, text) from public, anon, authenticated;

-- history_via: the last definition (20270106090000_doctors_only_records.sql)
create or replace function history_via(p_patient_id uuid)
returns text
language sql stable security definer set search_path = public
as $$
  select case
    when auth.uid() is null then null
    -- 0257: someone who is not a doctor: only a request that was approved
    when not is_doctor() then case when access_granted(p_patient_id) then 'request' end
    when is_manager() then 'manager'
    when auth.uid() = any (heads_in_charge(p_patient_id)) then 'head'
    else (select a.kind from access_in_force(p_patient_id) a where a.id is not null)
  end
$$;

-- visit_view_with: the last definition (20270106090000_doctors_only_records.sql)
create or replace function visit_view_with(p_encounter_id uuid, p_via text, p_via_known boolean)
returns text
language plpgsql stable security definer set search_path = public
as $$
declare
  v_e encounter%rowtype;
begin
  if auth.uid() is null then
    return null;
  end if;
  select * into v_e from encounter where id = p_encounter_id and deleted_at is null;
  if not found then
    return null;
  end if;
  if not is_doctor() then
    -- 0257: an approved request opens the past visits; the open visit stays with its desks
    if v_e.status <> 'closed' then
      return null;
    end if;
    return case when p_via_known then p_via else history_via(v_e.patient_id) end;
  end if;
  if v_e.status = 'open' then
    if visit_working_on(v_e.id) then
      return 'visit';
    end if;
    return case when p_via_known then p_via else history_via(v_e.patient_id) end;
  end if;
  if is_manager() then
    return 'manager';
  end if;
  if treated(v_e.id) then
    return 'own';
  end if;
  return case when p_via_known then p_via else history_via(v_e.patient_id) end;
end
$$;

-- request_record_access: the last definition (20270106090000_doctors_only_records.sql)
create or replace function request_record_access(p_patient_id uuid, p_reason text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_enc uuid := record_request_check(p_patient_id, p_reason);
  v_req record_access_request%rowtype;
  v_name text;
  v_file text;
  v_me text;
  v_to uuid[];
begin
  select * into v_req from record_access_request r
  where r.patient_id = p_patient_id and r.encounter_id = v_enc and r.requested_by = auth.uid()
    and r.kind = 'request' and r.status = 'pending'
  order by r.created_at desc limit 1;
  if found then
    return jsonb_build_object('id', v_req.id, 'status', v_req.status, 'existing', true,
                              'approvers', cardinality(request_approvers(p_patient_id, auth.uid())));
  end if;
  insert into record_access_request (patient_id, encounter_id, requested_by, kind, reason)
  values (p_patient_id, v_enc, auth.uid(), 'request', trim(p_reason))
  returning * into v_req;
  select p.surname || ' ' || p.given_names, p.file_number into v_name, v_file from patient p where p.id = p_patient_id;
  select full_name into v_me from profiles where id = auth.uid();
  v_to := request_approvers(p_patient_id, auth.uid());
  insert into notification (kind, params, title, body, link, urgent, recipient_user, created_by)
  select 'access_request',
         jsonb_build_object('requestId', v_req.id, 'patientId', p_patient_id, 'name', v_name, 'file', v_file,
                            'by', v_me, 'reason', v_req.reason),
         'Access to past records requested',
         v_me || ' asks to see the past records of ' || v_name || ' (' || coalesce(v_file, '') || '): ' || v_req.reason,
         '/app/record-access?request=' || v_req.id, false, x, auth.uid()
  from unnest(v_to) x;
  return jsonb_build_object('id', v_req.id, 'status', v_req.status, 'existing', false,
                            'approvers', cardinality(v_to));
end
$$;

-- patient_access_with: the last definition (20270106090000_doctors_only_records.sql)
create or replace function patient_access_with(p_patient_id uuid, p_via text, p_treating uuid)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_via text := p_via;
  v_treating uuid := p_treating;
  v_reader boolean := clinical_reader() or p_via is not null;
  v_ask uuid;
  v_past integer;
  v_own integer;
  v_hidden integer;
  v_req record_access_request%rowtype;
  v_level text;
begin
  if auth.uid() is null or not has_perm('patient.read') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  v_level := case when v_via is not null then 'full' when v_treating is not null then 'summary' else 'identity' end;
  select count(*),
         count(*) filter (where treated(e.id)),
         count(*) filter (where not v_reader or visit_view_with(e.id, v_via, true) is null)
  into v_past, v_own, v_hidden
  from encounter e
  where e.patient_id = p_patient_id and e.deleted_at is null and e.status = 'closed';
  -- 0257: my latest request on a visit of the patient that is still open (the visit I work on,
  -- or the patient's open visit), and the visit a new request would be tied to
  select r.* into v_req from record_access_request r
  join encounter e on e.id = r.encounter_id and e.status = 'open' and e.deleted_at is null
  where r.patient_id = p_patient_id and r.requested_by = auth.uid()
  order by r.created_at desc limit 1;
  v_ask := asking_visit(p_patient_id);
  return jsonb_build_object(
    'level', v_level,
    -- 0126: patient records are for doctors (a non-doctor is told so, not offered a request)
    'doctor', is_doctor(),
    'via', v_via,
    'treatingEncounterId', v_treating,
    'pastVisits', v_past,
    'ownVisits', v_own,
    'hiddenVisits', v_hidden,
    -- 0257: everyone asks, during a visit of the patient
    'canRequest', v_ask is not null and v_via is null and v_hidden > 0
                  and (v_req.id is null or v_req.status in ('refused', 'cancelled')),
    'requestEncounterId', v_ask,
    'canEmergency', has_perm('clinical.read') and is_doctor() and v_treating is not null and v_via is null and v_hidden > 0,
    -- the manager and the heads in charge (history_via says so)
    'canSeeLog', coalesce(v_via in ('manager', 'head'), false),
    'request', case when v_req.id is not null then jsonb_build_object(
        'id', v_req.id, 'kind', v_req.kind, 'status', v_req.status, 'reason', v_req.reason,
        'at', v_req.created_at, 'answeredAt', v_req.answered_at, 'answerNote', v_req.answer_note,
        'answeredBy', (select full_name from profiles where id = v_req.answered_by)) end
  );
end
$$;

-- patient_file: the last definition (20270212090000_diagnosis_ticks.sql)
create or replace function patient_file(p_patient_id uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_patient jsonb;
  v_visits jsonb;
  v_vitals jsonb;
  v_conditions jsonb;
  v_bills jsonb;
  v_doc jsonb;
  v_reader boolean := clinical_reader();
  v_via text;
  v_treating uuid;
  v_level text;
  v_past_seen boolean;
  v_views jsonb;
  v_extra_filled jsonb;
begin
  if not has_perm('patient.read') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select to_jsonb(p) - 'photo_blob_id' - 'merged_into' - 'guardian_patient_id' into v_patient
  from patient p where p.id = p_patient_id and p.deleted_at is null;
  if v_patient is null then
    raise exception 'patient not found' using errcode = 'P0002';
  end if;
  -- worked out once for the whole file (the visits' loop reuses them)
  v_via := history_via(p_patient_id);
  -- 0257: an approved request reads the past visits whatever the person's rights
  v_reader := v_reader or v_via is not null;
  v_treating := treating_visit(p_patient_id);
  v_level := case when v_via is not null then 'full' when v_treating is not null then 'summary' else 'identity' end;

  -- how each visit may be seen (null: private)
  select coalesce(jsonb_object_agg(e.id::text, s.view) filter (where s.view is not null), '{}'::jsonb),
         coalesce(bool_or(s.view is not null and e.status = 'closed'), false)
  into v_views, v_past_seen
  from encounter e
  cross join lateral (select case when v_reader then visit_view_with(e.id, v_via, true) end as view) s
  where e.patient_id = p_patient_id and e.deleted_at is null;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', e.id, 'reference', e.reference, 'arrivedAt', e.arrived_at, 'status', e.status, 'type', e.type,
      'triage', e.triage_level,
      'triageReason', case when s.view is not null then e.triage_reason end,
      'practitioner', (select names from practitioner where id = e.practitioner_id),
      'stations', (select coalesce(jsonb_agg(distinct q.station::text), '[]'::jsonb) from queue_entry q where q.encounter_id = e.id and q.deleted_at is null),
      'currentStation', (select q.station from queue_entry q where q.encounter_id = e.id and q.finished_at is null and q.deleted_at is null order by q.created_at desc limit 1),
      'diagnosis', case when s.view is not null then
        (select c.text from condition c where c.encounter_id = e.id and c.type = 'primary' and c.deleted_at is null and (coalesce(c.icd10_code, '') !~ '^B2[0-4]' or has_perm('sensitive.read')) order by c.created_at desc limit 1) end,
      -- 0127: the chief complaint (step 1); the diagnosis above is the definitive primary one
      'complaint', case when s.view is not null then visit_complaint(e.id) end,
      -- 0141: the money of a visit for whoever treats it, the cashier, reception, the manager
      'total', case when may_see_bill(e.id) then (select i.total from invoice i where i.encounter_id = e.id) end,
      'balance', case when may_see_bill(e.id) then (select invoice_balance(i.id) from invoice i where i.encounter_id = e.id) end,
      'billStatus', case when may_see_bill(e.id) then (select i.status from invoice i where i.encounter_id = e.id) end,
      'closedAt', e.closed_at,
      'private', s.view is null,
      'view', s.view
    ) order by e.arrived_at desc), '[]'::jsonb) into v_visits
  from encounter e cross join lateral (select v_views ->> e.id::text as view) s
  where e.patient_id = p_patient_id and e.deleted_at is null;

  select coalesce(jsonb_agg(jsonb_build_object(
      'encounterId', o.encounter_id, 'code', o.code, 'label', o.label, 'value', o.value_num, 'text', o.value_text,
      'unit', o.unit, 'at', o.effective_at, 'by', (select full_name from profiles where id = o.performer_id)
    ) order by o.effective_at desc), '[]'::jsonb) into v_vitals
  -- the visits one may see; whoever types the nurse's sheet (vitals.write) also sees what is
  -- recorded on the open visit (0019), never a past one
  from observation o
  where o.deleted_at is null and o.code <> 'note'
    and (v_views ? o.encounter_id::text
         or (has_perm('vitals.write')
             and o.encounter_id in (select e.id from encounter e
                                    where e.patient_id = p_patient_id and e.status = 'open' and e.deleted_at is null)));

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'encounterId', c.encounter_id, 'text', c.text, 'icd10', c.icd10_code, 'type', c.type,
      'provisional', c.provisional, 'stage', c.stage, 'at', c.created_at, 'by', (select full_name from profiles where id = c.created_by),
      -- 0192: the possible diagnosis a definitive one confirms (ticked in step 5); a possible one the
      -- doctor saved unticked ("not confirmed")
      'differentialId', c.differential_id,
      'notConfirmed', c.stage = 'differential' and exists (select 1 from diagnosis_not_confirmed n
                                                         where n.condition_id = c.id and n.deleted_at is null)
    ) order by c.created_at desc), '[]'::jsonb) into v_conditions
  from condition c
  where v_views ? c.encounter_id::text and c.deleted_at is null and (coalesce(c.icd10_code, '') !~ '^B2[0-4]' or has_perm('sensitive.read'));

  select coalesce(jsonb_agg(jsonb_build_object(
      'invoiceId', i.id, 'encounterId', i.encounter_id, 'number', i.number, 'status', i.status,
      'total', i.total, 'patientShare', i.patient_share, 'insurerShare', i.insurer_share,
      'balance', invoice_balance(i.id), 'payer', (select name from payer where id = i.payer_id),
      'at', i.created_at
    ) order by i.created_at desc), '[]'::jsonb) into v_bills
  from invoice i join encounter e on e.id = i.encounter_id
  where e.patient_id = p_patient_id and i.deleted_at is null and may_see_bill(e.id);

  -- the private extra fields that have a value (the keys only; the form locks them)
  select coalesce(jsonb_agg(k order by k), '[]'::jsonb) into v_extra_filled
  from unnest(private_extra_keys()) k
  where nullif(trim(coalesce(v_patient -> 'extra' ->> k, '')), '') is not null;

  v_doc := doc_patient(p_patient_id, null);
  if v_level = 'identity' then
    v_patient := v_patient || jsonb_build_object('allergies', null, 'allergies_none', null,
                                                 'blood_group', null, 'notes', null,
                                                 -- the manager's "medical" extra fields go too
                                                 'extra', coalesce(v_patient -> 'extra', '{}'::jsonb) - private_extra_keys(),
                                                 -- the safety marks go; "VIP" is not one
                                                 'flags', jsonb_strip_nulls(jsonb_build_object('vip', v_patient -> 'flags' -> 'vip')));
    v_doc := v_doc - 'allergies' - 'allergiesNone' - 'bloodGroup' - 'weightKg' - 'weightAt';
  end if;

  if v_past_seen then
    perform log_record_access(p_patient_id, null, coalesce(v_via, 'own'), 'file');
  end if;

  return jsonb_build_object('patient', v_patient, 'visits', v_visits, 'vitals', v_vitals,
                            'conditions', v_conditions, 'bills', v_bills,
                            'document', v_doc,
                            'safetyHidden', v_level = 'identity',
                            'extra_filled', v_extra_filled,
                            'summary', case when v_level <> 'identity' then patient_safety_summary(p_patient_id) end,
                            'access', patient_access_with(p_patient_id, v_via, v_treating));
end
$$;

-- visit_clinical: the last definition (20270212090000_diagnosis_ticks.sql)
create or replace function visit_clinical(p_encounter_id uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_view text;
  v_patient uuid;
  v_closed boolean;
  v_safe boolean;
begin
  select e.patient_id, e.status = 'closed' into v_patient, v_closed
  from encounter e where e.id = p_encounter_id and e.deleted_at is null;
  if v_patient is null then
    return null;
  end if;
  v_view := visit_view(p_encounter_id);
  -- clinicians; the lab and the pharmacy read the record too (their orders and prescriptions);
  -- 0257: and whoever holds an approved request, for a past visit
  if not clinical_reader() and not (v_view is not null and access_granted(v_patient)) then
    return null;
  end if;
  if v_view is null then
    -- 0126: someone who is not a doctor and works on the open visit: the desk's part
    if visit_desk_view(p_encounter_id) is not null then
      return visit_clinical_desk(p_encounter_id);
    end if;
    v_safe := patient_level(v_patient) <> 'identity';
    return jsonb_build_object(
      'diagnoses', '[]'::jsonb, 'notes', '[]'::jsonb, 'prescriptions', '[]'::jsonb, 'orders', '[]'::jsonb,
      'patient', (select jsonb_build_object('id', p.id,
                    'allergies', case when v_safe then p.allergies end,
                    'bloodGroup', case when v_safe then p.blood_group end,
                    'notes', case when v_safe then p.notes end,
                    'flags', case when v_safe then p.flags else '{}'::jsonb end)
                  || case when v_safe then doc_patient(p.id, p_encounter_id)
                          else doc_patient(p.id, p_encounter_id) - 'allergies' - 'allergiesNone' - 'bloodGroup'
                               - 'weightKg' - 'weightAt' end
                  from patient p where p.id = v_patient),
      'visit', doc_visit(p_encounter_id),
      'private', true,
      'view', null,
      'access', patient_access(v_patient),
      -- 0126: the record is for doctors
      'forDoctors', not is_doctor());
  end if;
  if v_closed then
    perform log_record_access(v_patient, p_encounter_id, v_view, 'visit');
  end if;
  return jsonb_build_object(
    -- removed diagnoses stay, marked (removedAt), so the record shows what was written and withdrawn
    'diagnoses', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'text', c.text, 'icd10', c.icd10_code, 'type', c.type, 'provisional', c.provisional, 'stage', c.stage, 'differentialId', c.differential_id, 'at', c.created_at,
        'by', (select full_name from profiles where id = c.created_by), 'byId', c.created_by,
        'editedAt', case when c.deleted_at is null and c.edit_reason is not null then c.updated_at end,
        'editedBy', case when c.deleted_at is null and c.edit_reason is not null then (select full_name from profiles where id = c.updated_by) end,
        'editReason', case when c.deleted_at is null then c.edit_reason end,
        'removedAt', c.deleted_at,
        'removedBy', case when c.deleted_at is not null then (select full_name from profiles where id = c.updated_by) end,
        'removeReason', case when c.deleted_at is not null then c.edit_reason end,
        'history', record_history('condition', c.id),
        -- 0192: a possible diagnosis the doctor saved unticked in step 5 ("not confirmed"): by whom, when
        'notConfirmedAt', n.created_at,
        'notConfirmedBy', (select full_name from profiles where id = n.created_by),
        'notConfirmedById', n.created_by) order by c.created_at)
      from condition c
      left join lateral (select x.created_at, x.created_by from diagnosis_not_confirmed x
                         where x.condition_id = c.id and x.deleted_at is null
                         order by x.created_at desc limit 1) n on c.stage = 'differential'
      where c.encounter_id = p_encounter_id and (coalesce(c.icd10_code, '') !~ '^B2[0-4]' or has_perm('sensitive.read'))), '[]'::jsonb),
    'notes', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'text', o.value_text, 'at', o.effective_at,
        'by', (select full_name from profiles where id = o.performer_id), 'byId', coalesce(o.performer_id, o.created_by),
        'editedAt', case when o.edit_reason is not null then o.updated_at end,
        'editedBy', case when o.edit_reason is not null then (select full_name from profiles where id = o.updated_by) end,
        'editReason', o.edit_reason,
        'history', record_history('observation', o.id)) order by o.effective_at)
      from observation o where o.encounter_id = p_encounter_id and o.code = 'note' and o.deleted_at is null), '[]'::jsonb),
    'prescriptions', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'by', (select full_name from profiles where id = coalesce(m.prescriber_id, m.created_by)), 'item', rx_label(m), 'dose', m.dose, 'route', m.route,
        'frequency', m.frequency, 'days', m.duration_days, 'quantity', m.quantity, 'instructions', m.instructions, 'at', m.created_at,
        'dispensed', m.supply = 'room' or exists (select 1 from medication_dispense d where d.medication_request_id = m.id and d.deleted_at is null),
        'supply', m.supply, 'givenAt', m.given_at, 'givenBy', (select full_name from profiles where id = m.given_by),
        'notGivenAt', m.not_given_at, 'notGivenReason', m.not_given_reason,
        'prescriberId', coalesce(m.prescriber_id, m.created_by), 'pending', rx_pending(m),
        'cancelledAt', m.cancelled_at, 'cancelReason', m.cancel_reason,
        'cancelledBy', (select full_name from profiles where id = m.cancelled_by),
        'itemId', m.item_id, 'referenceCode', m.reference_code, 'quantityGiven', coalesce(m.quantity_given, 0),
        'supplySetAt', m.supply_set_at, 'supplySetBy', (select full_name from profiles where id = m.supply_set_by),
        'supplyReason', m.supply_reason,
        -- 0104: the remainder of a partly given line sent outside points at the original (split_from)
        'splitFrom', m.split_from,
        'prescriber', doc_person(coalesce(m.prescriber_id, m.created_by))) order by m.created_at)
      from medication_request m where m.encounter_id = p_encounter_id and m.deleted_at is null), '[]'::jsonb),
    -- HIV tests (like the diagnoses above) only for the people allowed to see them
    'orders', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'test', s.name_en, 'category', r.category, 'station', coalesce(r.station, case when r.category = 'imaging' then 'ultrasound'::station else 'laboratory'::station end), 'status', r.status, 'reason', r.reason, 'at', r.created_at, 'mine', coalesce(r.requester_id = auth.uid(), false), 'doerId', r.assigned_to, 'doer', (select full_name from profiles where id = r.assigned_to),
        'result', (select jsonb_build_object('findings', d.findings, 'impression', d.impression, 'detail', d.detail, 'verified', d.verified_at is not null,
          'corrected', d.corrected_at is not null, 'correctionReason', d.correction_reason,
          'at', coalesce(d.verified_at, d.updated_at), 'by', (select full_name from profiles where id = coalesce(d.verified_by, d.created_by)),
          'byPerson', doc_person(coalesce(d.verified_by, d.created_by)))
          from diagnostic_report d where d.service_request_id = r.id and d.deleted_at is null)) order by r.created_at)
      from service_request r join service s on s.id = r.service_id
      where r.encounter_id = p_encounter_id and r.deleted_at is null
        and (has_perm('sensitive.read') or not sensitive_service(s.id))), '[]'::jsonb),
    'patient', (select jsonb_build_object('id', p.id, 'allergies', p.allergies, 'bloodGroup', p.blood_group, 'notes', p.notes, 'flags', p.flags)
                       || doc_patient(p.id, e.id)
      from encounter e join patient p on p.id = e.patient_id where e.id = p_encounter_id),
    'visit', doc_visit(p_encounter_id),
    'private', false,
    'view', v_view,
    -- 0104: the lock of a finished visit and the reader's edit window
    'editLock', visit_edit_status(p_encounter_id),
    -- 0127: the doctor's texts (steps 1, 2, 6) and the orders to the nurses
    'sections', visit_sections_json(p_encounter_id, null),
    'nurseOrders', visit_nurse_orders(p_encounter_id, false),
    -- 0141: what the ward added to the bill (acts, medicines), for the doctor
    'extras', visit_extras(p_encounter_id),
    'hasComplaint', visit_complaint(p_encounter_id) is not null
  );
end
$$;

-- patient_results: the last definition (20270106090000_doctors_only_records.sql)
create or replace function patient_results(p_patient_id uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_rows jsonb;
  v_past boolean;
  v_via text;
begin
  if not (has_perm('clinical.read') or has_perm('orders.read') or access_granted(p_patient_id)) then
    return '[]'::jsonb;
  end if;
  v_via := history_via(p_patient_id);
  with seen as (
    select e.id, e.status, visit_view_with(e.id, v_via, true) as view
    from encounter e where e.patient_id = p_patient_id and e.deleted_at is null
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id, 'encounterId', r.encounter_id, 'test', s.name_en, 'category', r.category,
      'status', r.status, 'reason', r.reason, 'orderedAt', r.created_at,
      'orderedBy', (select full_name from profiles where id = r.requester_id),
      'findings', d.findings, 'impression', d.impression,
      'verified', d.verified_at is not null, 'resultAt', coalesce(d.verified_at, d.updated_at),
      'resultBy', (select full_name from profiles where id = coalesce(d.verified_by, d.created_by))
    ) order by r.created_at desc), '[]'::jsonb),
    coalesce(bool_or(v.status = 'closed'), false)
  into v_rows, v_past
  from service_request r
  join seen v on v.id = r.encounter_id and v.view is not null
  join service s on s.id = r.service_id
  left join diagnostic_report d on d.service_request_id = r.id and d.deleted_at is null
  where r.deleted_at is null
    -- 0126: an HIV test only with sensitive.read (the reader is a doctor)
    and (has_perm('sensitive.read') or not sensitive_service(r.service_id));
  if v_past then
    perform log_record_access(p_patient_id, null, coalesce(v_via, 'own'), 'results');
  end if;
  return v_rows;
end
$$;

-- visit_journey: the last definition (20270121090000_doctor_here.sql)
create or replace function visit_journey(p_encounter_id uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_steps jsonb;
  v_vitals jsonb := '[]'::jsonb;
  v_dx jsonb := '[]'::jsonb;
  v_meds jsonb := '[]'::jsonb;
  v_tests jsonb := '[]'::jsonb;
  v_charges jsonb;
  v_payments jsonb;
  v_bill jsonb;
  v_enc encounter%rowtype;
  v_view text;
  v_handovers jsonb;
begin
  if not has_perm('patient.read') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into v_enc from encounter where id = p_encounter_id and deleted_at is null;
  if not found then
    raise exception 'visit not found' using errcode = 'P0002';
  end if;
  v_view := case when clinical_reader() or access_granted(v_enc.patient_id) then visit_view(p_encounter_id) end;

  select coalesce(jsonb_agg(jsonb_build_object(
      'station', q.station, 'queuedAt', q.created_at, 'calledAt', q.called_at, 'startedAt', q.started_at,
      'finishedAt', q.finished_at, 'takenBy', tb.full_name, 'assignedTo', asg.full_name,
      'referredBy', rb.full_name, 'note', case when v_view is not null then q.referral_note end,
      'enteredBy', eb.full_name,
      'service', q.service, 'department', (select d.name from department d where d.id = q.department_id)
    ) order by q.created_at), '[]'::jsonb) into v_steps
  from queue_entry q
  left join profiles tb on tb.id = q.taken_by
  left join profiles asg on asg.id = q.assigned_to
  left join profiles rb on rb.id = q.referred_by
  left join profiles eb on eb.id = q.entered_by
  where q.encounter_id = p_encounter_id and q.deleted_at is null;

  if v_view is not null then
    select coalesce(jsonb_agg(jsonb_build_object(
        'code', o.code, 'label', o.label, 'value', o.value_num, 'unit', o.unit, 'at', o.effective_at,
        'by', (select full_name from profiles where id = o.performer_id)
      ) order by o.effective_at), '[]'::jsonb) into v_vitals
    from observation o where o.encounter_id = p_encounter_id and o.deleted_at is null and o.code <> 'note';

    select coalesce(jsonb_agg(jsonb_build_object(
        'text', c.text, 'icd10', c.icd10_code, 'type', c.type, 'provisional', c.provisional, 'at', c.created_at,
        'by', (select full_name from profiles where id = c.created_by)
      ) order by c.created_at), '[]'::jsonb) into v_dx
    from condition c where c.encounter_id = p_encounter_id and c.deleted_at is null and (coalesce(c.icd10_code, '') !~ '^B2[0-4]' or has_perm('sensitive.read'));

    select coalesce(jsonb_agg(jsonb_build_object(
        'item', rx_label(m), 'quantity', m.quantity, 'dose', m.dose,
        'frequency', m.frequency, 'days', m.duration_days, 'supply', m.supply, 'givenAt', m.given_at,
        'givenBy', (select full_name from profiles where id = m.given_by), 'at', m.created_at,
        'by', (select full_name from profiles where id = m.created_by),
        'dispensed', exists (select 1 from medication_dispense d where d.medication_request_id = m.id and d.deleted_at is null),
        'notGivenAt', m.not_given_at, 'notGivenReason', m.not_given_reason,
        'notGivenBy', (select full_name from profiles where id = m.not_given_by),
        'cancelledAt', m.cancelled_at, 'cancelReason', m.cancel_reason,
        'cancelledBy', (select full_name from profiles where id = m.cancelled_by)
      ) order by m.created_at), '[]'::jsonb) into v_meds
    from medication_request m
    where m.encounter_id = p_encounter_id and m.deleted_at is null;

    select coalesce(jsonb_agg(jsonb_build_object(
        'test', s.name_en, 'status', r.status, 'priority', r.priority, 'at', r.created_at,
        'by', (select full_name from profiles where id = r.created_by),
        'result', (select coalesce(dr.impression, dr.findings) from diagnostic_report dr where dr.service_request_id = r.id and dr.deleted_at is null order by dr.created_at desc limit 1)
      ) order by r.created_at), '[]'::jsonb) into v_tests
    from service_request r left join service s on s.id = r.service_id
    where r.encounter_id = p_encounter_id and r.deleted_at is null
      and (has_perm('sensitive.read') or not sensitive_service(r.service_id));

    if v_enc.status = 'closed' then
      perform log_record_access(v_enc.patient_id, p_encounter_id, v_view, 'journey');
    end if;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
      'description', l.description, 'quantity', l.quantity, 'unitPrice', l.unit_price,
      'total', round(l.quantity * l.unit_price), 'office', l.office, 'at', l.created_at,
      'by', (select full_name from profiles where id = l.entered_by)
    ) order by l.created_at), '[]'::jsonb) into v_charges
  from invoice_line l join invoice i on i.id = l.invoice_id
  where i.encounter_id = p_encounter_id and l.deleted_at is null;

  select coalesce(jsonb_agg(jsonb_build_object(
      'amount', p.amount, 'method', p.method, 'reference', p.reference, 'at', p.paid_at,
      'by', (select full_name from profiles where id = p.cashier_id)
    ) order by p.paid_at), '[]'::jsonb) into v_payments
  from payment p join invoice i on i.id = p.invoice_id
  where i.encounter_id = p_encounter_id and p.deleted_at is null;

  select jsonb_build_object('status', b.status, 'total', b.total, 'balance', b.balance, 'paid', b.paid,
                            'number', b.number, 'settledBy', b.settled_by, 'settledAt', b.settled_at)
  into v_bill from visit_bill b where b.encounter_id = p_encounter_id;

  -- 0141: the money of the visit for whoever treats it, the cashier, reception, the manager
  if not may_see_bill(p_encounter_id) then
    v_charges := '[]'::jsonb;
    v_payments := '[]'::jsonb;
    v_bill := null;
  end if;

  -- who handed the patient over to whom (20261129090000_handover); the note and the reason are
  -- clinical: for the two colleagues and those who may see this visit's record
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', h.id, 'station', h.station, 'at', h.created_at, 'from', f.full_name, 'to', t.full_name,
      'note', case when v_view is not null or auth.uid() in (h.from_user, h.to_user) then h.note end,
      'status', h.status, 'answeredAt', h.answered_at,
      'answeredBy', (select full_name from profiles where id = h.answered_by),
      'reason', case when v_view is not null or auth.uid() in (h.from_user, h.to_user) then h.reason end
    ) order by h.created_at), '[]'::jsonb) into v_handovers
  from patient_handover h
  join profiles f on f.id = h.from_user
  join profiles t on t.id = h.to_user
  where h.encounter_id = p_encounter_id and h.deleted_at is null;

  return jsonb_build_object(
    'encounterId', v_enc.id, 'arrivedAt', v_enc.arrived_at, 'status', v_enc.status, 'closedAt', v_enc.closed_at,
    'triage', v_enc.triage_level,
    'triageReason', case when v_view is not null then v_enc.triage_reason end,
    'closedBy', (select full_name from profiles where id = v_enc.closed_by),
    -- the track: treatment finished, why the patient left, what they came for
    'treatmentDoneAt', v_enc.clinical_done_at, 'leftReason', v_enc.left_reason, 'service', v_enc.service,
    'steps', v_steps, 'vitals', v_vitals, 'diagnoses', v_dx, 'medicines', v_meds, 'tests', v_tests,
    'charges', v_charges, 'payments', v_payments, 'bill', v_bill, 'handovers', v_handovers,
    'private', v_view is null
  );
end
$$;

-- file_view: the last definition (20270106090000_doctors_only_records.sql)
create or replace function file_view(d patient_file_doc)
returns text
language sql stable security definer set search_path = public
as $$
  select coalesce(
    case when clinical_reader() or is_manager() or access_granted(d.patient_id) then visit_view(d.encounter_id) end,
    -- 0126: the files of a test the person's desk runs, on the open visit
    file_desk_view(d),
    case when d.removed_at is null and d.uploaded_by = auth.uid()
              and d.uploaded_at > now() - interval '24 hours' then 'own' end)
$$;

-- files_list: the last definition (20270106090000_doctors_only_records.sql)
create or replace function files_list(p_patient_id uuid, p_encounter_id uuid, p_service_request_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_via text;
  v_reader boolean := clinical_reader();
  v_files jsonb;
  v_hidden integer;
  v_removed integer;
begin
  if auth.uid() is null or not has_perm('patient.read') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  v_via := history_via(p_patient_id);
  v_reader := v_reader or access_granted(p_patient_id);
  with f as (
    select d, coalesce(
             case when v_reader or is_manager() then visit_view_with(d.encounter_id, v_via, true) end,
             -- 0126: the files of a test the person's desk runs, on the open visit
             file_desk_view(d),
             -- one's own upload, for 24 hours (as file_view)
             case when d.removed_at is null and d.uploaded_by = auth.uid()
                       and d.uploaded_at > now() - interval '24 hours' then 'own' end) as view
    from patient_file_doc d
    where d.patient_id = p_patient_id
      and (p_encounter_id is null or d.encounter_id = p_encounter_id)
      and (p_service_request_id is null or d.service_request_id = p_service_request_id)
  )
  select coalesce(jsonb_agg(file_doc_json(f.d, f.view) order by (f.d).uploaded_at desc)
                    filter (where f.view is not null and ((f.d).removed_at is null or is_manager())), '[]'::jsonb),
         count(*) filter (where f.view is null and (f.d).removed_at is null),
         count(*) filter (where f.view is not null and (f.d).removed_at is not null)
  into v_files, v_hidden, v_removed
  from f;
  return jsonb_build_object(
    'files', v_files,
    'hidden', v_hidden,
    'removed', v_removed,
    'maxBytes', file_max_bytes(),
    'types', jsonb_build_array('image/jpeg', 'image/png', 'image/webp', 'application/pdf'));
end
$$;

-- doc_visit: the last definition (20270106090000_doctors_only_records.sql)
create or replace function doc_visit(p_encounter_id uuid)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'id', e.id, 'reference', e.reference, 'at', e.arrived_at, 'status', e.status, 'closedAt', e.closed_at,
    'service', e.service,
    'department', (select d.name from queue_entry q join department d on d.id = q.department_id
                   where q.encounter_id = e.id and q.deleted_at is null order by q.created_at desc limit 1),
    'referredBy', (select pr.full_name from queue_entry q join profiles pr on pr.id = q.referred_by
                   where q.encounter_id = e.id and q.deleted_at is null order by q.created_at desc limit 1),
    'noDiagnosis', case when e.no_diagnosis_kind is not null and (is_doctor() or e.no_diagnosis_by = auth.uid() or (e.status = 'closed' and access_granted(e.patient_id))) then jsonb_build_object(
                     'kind', e.no_diagnosis_kind, 'note', e.no_diagnosis_note, 'at', e.no_diagnosis_at,
                     'by', (select full_name from profiles where id = e.no_diagnosis_by)) end,
    'nextAppointment', (
      select jsonb_build_object('id', a.id, 'at', a.starts_at, 'status', a.status,
                                'with', coalesce(wp.full_name, pr.names), 'title', pr.title,
                                'reason', a.reason, 'fromThisVisit', a.from_encounter = e.id)
      from appointment a
      left join practitioner pr on pr.id = a.practitioner_id
      left join profiles wp on wp.id = pr.user_id
      where a.patient_id = e.patient_id and a.deleted_at is null
        and a.status in ('approved', 'confirmed')
        and a.id is distinct from e.appointment_id
        and (a.from_encounter = e.id or a.starts_at > greatest(e.arrived_at, now()))
      order by (a.from_encounter = e.id) desc nulls last, a.starts_at
      limit 1))
  from encounter e where e.id = p_encounter_id
$$;

comment on table record_access_request is
  'Requests to see a patient''s past records (and emergency accesses). Since 0257 every member of staff may ask; the manager-doctor and the doctors given records.approve answer.';
