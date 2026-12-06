-- 0244 · A test's result printed alone, by those the manager allows. The owner (2026-12-06):
-- "sometimes an exam or test laboratory results and whole test details may be required and need
-- to be printed alone, like what was found from the test of malaria … and here the one in charge
-- and with access is in charge to print a form for laboratory test and results".
-- Until now the result report was printed from the laboratory's worklist only, by whoever sees
-- the worklist. From now on:
--   * a new switch of "Who may do what": lab.print_result — "Print a test result" — the
--     laboratory, ultrasound, the doctors and the manager at first; never reception's, the
--     cashier's or the administrator's (they read no result);
--   * lab_report_orders(requests) gives what the report prints (the patient, who asked and why,
--     the result, who signed it) for the results the person may already read: the record of the
--     visit, or the desk that does the test. The switch opens no result to anyone new;
--   * my_permissions() ends with the mark '@lab.print_result', by which the screens know this
--     database has the switch (a database without it keeps the worklist's button as it was).

create or replace function managed_permissions()
returns text[]
language sql immutable
as $$
  select array['payment.take', 'visit.start', 'vitals.write', 'charge.write', 'clinical.write',
               'orders.write', 'appointment.approve', 'stock.write', 'records.approve', 'stock.sell_walkin',
               'charge.override', 'visit.leave_owing', 'display.setup', 'reports.finance', 'orders.unlisted',
               'lab.print_result']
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

-- a result is read by those who treat or test: never reception's, the cashier's or the administrator's
create or replace function clinical_only_permission(p_permission text)
returns boolean
language sql immutable
as $$
  select p_permission in ('clinical.write', 'charge.write', 'orders.write', 'charge.manual', 'orders.unlisted',
                          'lab.print_result')
$$;

insert into role_permissions (role, permission)
values ('manager', 'lab.print_result'), ('lab_tech', 'lab.print_result'),
       ('sonographer', 'lab.print_result'), ('doctor', 'lab.print_result')
on conflict do nothing;

create or replace function my_permissions()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(p), '[]'::jsonb)
         || '["@reports.finance", "@orders.unlisted", "@lab.print_result"]'::jsonb
  from unnest(managed_permissions()) as p
  where has_perm(p)
$$;
revoke all on function my_permissions() from public, anon;
grant execute on function my_permissions() to authenticated;

-- What the result report prints, for the tests asked for by id: the rows of the worklist
-- (lab_worklist), for someone who holds the switch and may read the result already —
--   * the record of the visit (visit_clinical: a clinical reader with a view on the visit; an
--     HIV test only with sensitive.read), or
--   * the desk that does the test (visit_clinical_desk: the laboratory, ultrasound, the desk of
--     the order, or the person the test was given to).
-- Only tests that have a result. `station` is given for an order done at another desk than the
-- laboratory or ultrasound (the report is then that desk's).
create or replace function lab_report_orders(p_requests uuid[])
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(x.j order by x.at), '[]'::jsonb)
  from (
    select r.created_at as at, doc_patient(p.id, e.id) || jsonb_build_object(
      'id', r.id, 'encounterId', r.encounter_id, 'patientId', p.id,
      'patient', p.surname || ' ' || p.given_names, 'fileNumber', p.file_number,
      'sex', p.sex, 'birthDate', p.birth_date,
      'ticket', null, 'triage', e.triage_level,
      'test', s.name_en, 'category', r.category, 'status', r.status, 'priority', r.priority,
      'reason', r.reason, 'orderedAt', r.created_at,
      'orderedBy', (select full_name from profiles where id = r.requester_id),
      'findings', d.findings, 'impression', d.impression, 'verified', d.verified_at is not null,
      'corrected', d.corrected_at is not null,
      'resultAt', coalesce(d.verified_at, d.updated_at),
      'resultBy', (select full_name from profiles where id = coalesce(d.verified_by, d.created_by)),
      'resultByPerson', doc_person(coalesce(d.verified_by, d.created_by)),
      'visitReference', e.reference, 'visitAt', e.arrived_at,
      'station', case when r.station::text not in ('laboratory', 'ultrasound') then r.station end
    ) as j
    from service_request r
    join encounter e on e.id = r.encounter_id and e.deleted_at is null
    join patient p on p.id = e.patient_id
    join service s on s.id = r.service_id
    join diagnostic_report d on d.service_request_id = r.id and d.deleted_at is null
    cross join lateral (
      select coalesce(r.assigned_to = auth.uid(), false) or works_at_desk(request_desk(r.station, r.category))
             or (coalesce(r.station::text, 'laboratory') not in ('laboratory', 'ultrasound')
                 and has_perm('clinical.write')
                 and exists (select 1 from unnest(station_desks(r.station)) sd(desk) where works_at_desk(sd.desk))) as runs
    ) k
    where r.id = any (p_requests) and r.deleted_at is null
      and has_perm('lab.print_result')
      and (k.runs
           or (clinical_reader() and visit_view(r.encounter_id) is not null
               and (has_perm('sensitive.read') or not sensitive_service(s.id))))
  ) x
$$;
revoke all on function lab_report_orders(uuid[]) from public, anon;
grant execute on function lab_report_orders(uuid[]) to authenticated;
