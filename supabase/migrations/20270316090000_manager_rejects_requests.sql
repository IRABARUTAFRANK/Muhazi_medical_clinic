-- 0241 · The manager rejects a booking request (Frank, 2026-12-05, on Bookings › Requests past
-- their time: "why are there no options to change, delete or remove those bookings from the list").
--
-- A request made from the website is answered by reception ("Answer booking requests",
-- appointment.approve): booked at a time, or rejected with the reason. The manager saw the
-- requests but had no button, and the database refused him ("not allowed"). Since 0208 the manager
-- already closes a late booking; now he also rejects a request, with the reason, as reception does.
-- Booking a request at a time stays with whoever holds "Answer booking requests" (the manager can
-- switch it on for himself in Who may do what). A rejected request is kept (status rejected, the
-- reason), never erased.

create or replace function reject_inquiry(p_appointment_id uuid, p_reason text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not (has_perm('appointment.approve') or is_manager()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update appointment set status = 'rejected', cancel_reason = p_reason, hold_until = null
  where id = p_appointment_id and status = 'inquiry';
  if not found then
    raise exception 'inquiry not found or already handled' using errcode = 'P0002';
  end if;
end
$$;
