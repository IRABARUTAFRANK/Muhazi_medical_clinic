-- 0283 · "Hand over to a colleague" is retired.
-- The owner (2026-12-12): "we have many ways through which different staff may work together on
-- the patient: asking the colleague for a help, handover to a colleague. I want that we remove
-- the handover to a colleague, because we have many other ways that we are doing it."
--
-- What stays for working together on a patient: sending the patient on to a desk, a department or
-- a colleague by name ("Next step for this patient", with the internal transfer form when it is
-- asked), asking a colleague for help on the visit, the orders to the nurses and to the
-- laboratory, the request to read the past records.
--
--   * A  the handovers still waiting end now ('lapsed'): the patient stays with who has them, and
--        the "hands over to you" notices go;
--   * B  handover_colleagues, handover_patient, take_handover, decline_handover and
--        cancel_handover refuse (hint handover_retired), as start_cover does since 0088;
--   * C  everything written before is kept and still read: patient_handover (who, when, the note,
--        the answer), the visit's track (visit_journey.handovers), the history. No waiting
--        handover can exist any more, so visit_access().handover and queue_board.handover_* only
--        ever show one that was taken, on the visits of then.

-- ---------------------------------------------------------------- A what was waiting ends
do $$
declare
  r record;
begin
  for r in
    update patient_handover h
    set status = 'lapsed', answered_at = now()
    where h.status = 'pending' and h.deleted_at is null
    returning h.id
  loop
    delete from notification where kind = 'handover' and params ->> 'handover' = r.id::text;
  end loop;
end
$$;

-- ---------------------------------------------------------------- B nothing new
create or replace function handover_colleagues(p_encounter_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  raise exception 'handing a patient over to a colleague is no longer used: send the patient on, or ask a colleague for help'
    using errcode = '42501', hint = 'handover_retired';
end
$$;

create or replace function handover_patient(p_encounter_id uuid, p_to uuid, p_note text)
returns uuid
language plpgsql security definer set search_path = public
as $$
begin
  raise exception 'handing a patient over to a colleague is no longer used: send the patient on, or ask a colleague for help'
    using errcode = '42501', hint = 'handover_retired';
end
$$;

create or replace function take_handover(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
begin
  raise exception 'handing a patient over to a colleague is no longer used: every handover has ended'
    using errcode = '42501', hint = 'handover_retired';
end
$$;

create or replace function decline_handover(p_id uuid, p_reason text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  raise exception 'handing a patient over to a colleague is no longer used: every handover has ended'
    using errcode = '42501', hint = 'handover_retired';
end
$$;

create or replace function cancel_handover(p_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  raise exception 'handing a patient over to a colleague is no longer used: every handover has ended'
    using errcode = '42501', hint = 'handover_retired';
end
$$;

revoke all on function handover_colleagues(uuid), handover_patient(uuid, uuid, text), take_handover(uuid),
  decline_handover(uuid, text), cancel_handover(uuid)
  from public, anon;
grant execute on function handover_colleagues(uuid), handover_patient(uuid, uuid, text), take_handover(uuid),
  decline_handover(uuid, text), cancel_handover(uuid)
  to authenticated;
