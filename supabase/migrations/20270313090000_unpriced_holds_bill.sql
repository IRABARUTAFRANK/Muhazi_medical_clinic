-- 0235 · A bill does not close while a test waits for its price. The owner (2026-12-03): "a bill
-- may be marked as paid or finished when a test with no price is still there … make sure that a
-- message and pop-up first appears before finishing it".
-- A visit's bill used to be posted by itself as soon as nothing was left to do and nothing was
-- due; a posted bill takes no more lines, so a test still without a price was given for nothing.
--   * visit_unpriced(visit): how many tests asked for without a price are still off the bill.
--   * Such a test is "work left" (visit_work_left): the visit is not settled and its bill is not
--     posted (post_invoice_now leaves it open; post_invoice, pressed by a person, says why).
--   * finish_visit: with such a test the visit stays open at the cashier, as when money is due.
--   * price_test_order: once the price is given, the patient is expected at the cashier again
--     when the treatment was already finished.
--   * release_unpriced_order(order, reason): the way out when the test is to be left uncharged
--     (the cashier or the manager, with the reason, written in the audit trail): the test stops
--     holding the bill, and the visit is settled if nothing else is left.
-- The screens ask before finishing a visit, letting the patient go or closing the bill.

create or replace function visit_unpriced(p_encounter_id uuid)
returns integer
language sql stable security definer set search_path = public
as $$
  select count(*)::integer
  from service_request r
  where r.encounter_id = p_encounter_id and r.unpriced and r.deleted_at is null and r.status <> 'cancelled'
    and not exists (select 1 from invoice_line l
                    where l.source_type = 'service_request' and l.source_id = r.id and l.deleted_at is null)
$$;
revoke all on function visit_unpriced(uuid) from public, anon;
grant execute on function visit_unpriced(uuid) to authenticated;

create or replace function visit_work_left(p_encounter_id uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from queue_entry q where q.encounter_id = p_encounter_id and q.finished_at is null
                   and q.deleted_at is null and q.station <> 'cashier')
      or exists (select 1 from medication_request m where m.encounter_id = p_encounter_id and rx_pending(m))
      or exists (select 1 from service_request r where r.encounter_id = p_encounter_id and r.deleted_at is null
                   and r.status in ('ordered', 'collected', 'in_process'))
      or exists (select 1 from bed_stay b where b.encounter_id = p_encounter_id and b.deleted_at is null
                   and b.discharged_at is null)
      -- 0235: a test asked for without a price and still off the bill
      or visit_unpriced(p_encounter_id) > 0
$$;

create or replace function post_invoice_now(p_invoice_id uuid)
returns text
language plpgsql security definer set search_path = public
as $$
declare
  v_inv invoice%rowtype;
  v_year integer := extract(year from now())::integer;
  v_number text;
  v_member text;
begin
  perform recompute_invoice(p_invoice_id);
  select * into v_inv from invoice where id = p_invoice_id for update;
  if not found then
    raise exception 'invoice not found' using errcode = 'P0002';
  end if;
  if v_inv.status <> 'draft' then
    return v_inv.number;
  end if;
  -- 0235: a test of the visit waits for its price: the bill stays open (a posted bill takes no
  -- more lines, and the test would be given for nothing)
  if visit_unpriced(v_inv.encounter_id) > 0 then
    return null;
  end if;
  if not exists (select 1 from invoice_line where invoice_id = p_invoice_id and deleted_at is null) then
    raise exception 'cannot post an empty invoice' using errcode = '23514';
  end if;
  v_number := 'INV-' || v_year || '-' || lpad(next_number('invoice', v_year)::text, 6, '0');
  update invoice set status = 'posted', number = v_number, posted_at = now(), posted_by = auth.uid()
  where id = p_invoice_id;
  if v_inv.insurer_share > 0 and v_inv.payer_id is not null then
    select member_number into v_member from coverage where id = v_inv.coverage_id;
    insert into claim (invoice_id, payer_id, member_number, amount)
    values (p_invoice_id, v_inv.payer_id, v_member, v_inv.insurer_share)
    on conflict (invoice_id) do nothing;
  end if;
  return v_number;
end
$$;

create or replace function finish_visit(p_encounter_id uuid, p_no_diagnosis text default null,
                                        p_no_diagnosis_note text default null)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_rx boolean;
  v_due boolean;
  v_ticket text;
  v_next station;
  v_keep queue_entry%rowtype;
begin
  perform assert_may_work_on(p_encounter_id);
  -- 0197: a patient in a bed: the stay is ended first (the bed is freed, the days stop)
  if visit_in_bed(p_encounter_id) then
    raise exception 'this patient is still in a bed: end the stay first (the bed is freed and no more days are added)'
      using errcode = '23514', hint = 'in_bed';
  end if;
  if p_no_diagnosis is not null then
    perform set_no_diagnosis(p_encounter_id, p_no_diagnosis, p_no_diagnosis_note);
  end if;
  v_rx := exists (select 1 from medication_request m where m.encounter_id = p_encounter_id and rx_pending(m));
  v_next := case when v_rx then 'pharmacy' else 'cashier' end;
  -- the patient already waits there (the doctor sent them on before finishing): keep that place
  select * into v_keep from queue_entry
  where encounter_id = p_encounter_id and station = v_next and finished_at is null and deleted_at is null
  order by created_at desc limit 1;
  perform close_encounter(p_encounter_id);
  -- 0127: step 1 — the chief complaint is written before the visit is finished
  if exists (select 1 from encounter e where e.id = p_encounter_id
             and e.type in ('opd', 'dental', 'procedure', 'observation'))
     and visit_complaint(p_encounter_id) is null then
    raise exception 'write the chief complaint (step 1) before finishing the visit'
      using errcode = '23514', hint = 'complaint_needed';
  end if;
  v_due := exists (select 1 from invoice i where i.encounter_id = p_encounter_id and invoice_balance(i.id) > 0)
           -- 0235: a test waits for its price: money will be due
           or visit_unpriced(p_encounter_id) > 0;
  if v_rx or v_due then
    -- Treatment is over; the visit stays open until the medicines are handed over and the bill is paid.
    update encounter set status = 'open', closed_at = null, closed_by = null, clinical_done_at = now()
    where id = p_encounter_id;
    if v_keep.id is not null then
      update queue_entry set finished_at = null,
             referral_note = coalesce(referral_note, case when v_rx then 'Medicines to hand over' end)
      where id = v_keep.id
      returning * into v_keep;
      perform notify_queue_entry_row(v_keep);
      return;
    end if;
    select ticket_no into v_ticket from queue_entry where encounter_id = p_encounter_id order by created_at limit 1;
    -- medicines first (their price joins the bill), then the cashier
    if v_rx then
      insert into queue_entry (encounter_id, station, ticket_no, referred_by, referral_note)
      values (p_encounter_id, 'pharmacy', coalesce(v_ticket, 'A-000'), auth.uid(), 'Medicines to hand over');
    else
      insert into queue_entry (encounter_id, station, ticket_no)
      values (p_encounter_id, 'cashier', coalesce(v_ticket, 'A-000'));
    end if;
  else
    -- nothing left to hand over or to pay: the visit is closed, its bill posted (insurer's claim)
    perform post_drafts_of_visit(p_encounter_id);
  end if;
end
$$;

create or replace function price_test_order(
  p_request uuid,
  p_price numeric,
  p_covered boolean default true,
  p_keep boolean default false
)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_req service_request%rowtype;
  v_svc service%rowtype;
  v_inv invoice%rowtype;
  v_price numeric := round(p_price);
  v_list uuid;
  v_line uuid;
  v_plan uuid;
  v_pct numeric;
  v_total numeric;
  v_insured boolean;
begin
  select * into v_req from service_request where id = p_request and deleted_at is null for update;
  if not found then
    raise exception 'test order not found' using errcode = 'P0002';
  end if;
  if not (is_manager()
          or (may_use_desk(request_desk(v_req.station, v_req.category)) and has_perm('orders.write'))) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if v_req.status = 'cancelled' then
    raise exception 'this test was marked "not done": order it again if it is done after all' using errcode = '22023';
  end if;
  if exists (select 1 from invoice_line l
             where l.source_type = 'service_request' and l.source_id = v_req.id and l.deleted_at is null) then
    raise exception 'this test is already on the bill' using errcode = '22023', hint = 'already_billed';
  end if;
  if p_price is null or v_price <= 0 or v_price > 99999999 then
    raise exception 'give the price of the test' using errcode = '22023', hint = 'price_needed';
  end if;
  select * into v_svc from service where id = v_req.service_id and deleted_at is null;
  if not found then
    raise exception 'unknown service' using errcode = '22023';
  end if;
  select * into v_inv from invoice where encounter_id = v_req.encounter_id;

  if coalesce(p_keep, false) then
    -- the clinic's own price from now on (as the price form writes it), the test offered like
    -- any other
    select id into v_list from price_list
    where payer_id is null and deleted_at is null and effective_from <= current_date
      and (effective_to is null or effective_to >= current_date)
    order by effective_from desc limit 1;
    if v_list is null then
      insert into price_list (payer_id, name, effective_from) values (null, 'Cash prices', current_date)
      returning id into v_list;
    end if;
    insert into price_list_item (price_list_id, service_id, price) values (v_list, v_svc.id, v_price)
    on conflict (price_list_id, service_id) where service_id is not null
    do update set price = excluded.price, deleted_at = null;
    update service set active = true, updated_at = now() where id = v_svc.id and not active;
    v_line := add_charge_internal(v_req.encounter_id, v_req.station, v_svc.id, null, 1, null, null, null, null,
                                  'service_request', v_req.id);
  else
    -- for this bill only: a typed price with its reason. The test is opened for the time of
    -- the charge (nobody else sees it: one transaction) and left as it was.
    update service set active = true, allow_manual_price = true where id = v_svc.id;
    v_line := add_charge_internal(v_req.encounter_id, v_req.station, v_svc.id, null, 1, v_price,
                                  'no price on any list: given by the desk for this bill', null, null,
                                  'service_request', v_req.id);
    update service set active = v_svc.active, allow_manual_price = v_svc.allow_manual_price where id = v_svc.id;
  end if;

  -- an insurer on the visit: its plan's share, or nothing when it does not cover the test
  v_insured := v_inv.payer_id is not null
               and exists (select 1 from payer py where py.id = v_inv.payer_id and py.type is distinct from 'cash');
  if v_insured then
    select plan_id into v_plan from coverage where id = v_inv.coverage_id;
    v_pct := case when coalesce(p_covered, true) then coalesce(coverage_pct_for(v_plan, v_svc.service_group), 0) else 0 end;
    select round(l.unit_price * l.quantity) into v_total from invoice_line l where l.id = v_line;
    update invoice_line
    set coverage_pct = v_pct,
        insurer_share = round(v_total * v_pct / 100),
        patient_share = v_total - round(v_total * v_pct / 100),
        cover_mode = case when coalesce(p_covered, true) then 'coverage' else 'not_covered' end,
        cover_reason = 'said with the price, by the desk that does the test',
        cover_by = auth.uid(),
        cover_at = now()
    where id = v_line and coverage_pct is distinct from v_pct;
    perform recompute_invoice(v_inv.id);
  end if;
  update service_request set unpriced = false where id = v_req.id;
  -- 0235: the treatment is over and nobody expects the patient any more: back at the cashier,
  -- who now has this line to collect
  if exists (select 1 from encounter e
             where e.id = v_req.encounter_id and e.status = 'open' and e.clinical_done_at is not null)
     and not exists (select 1 from queue_entry q
                     where q.encounter_id = v_req.encounter_id and q.finished_at is null and q.deleted_at is null) then
    insert into queue_entry (encounter_id, station, ticket_no)
    values (v_req.encounter_id, 'cashier',
            coalesce((select q.ticket_no from queue_entry q where q.encounter_id = v_req.encounter_id
                      order by q.created_at limit 1), 'A-000'));
  end if;
  insert into audit_event (actor_id, action, entity, entity_id, before, after)
  values (auth.uid(), 'create', 'invoice_line', v_line, null,
          jsonb_build_object('request', v_req.id, 'service', v_svc.id, 'price', v_price,
                             'kept', coalesce(p_keep, false),
                             'covered', case when v_insured then coalesce(p_covered, true) end));
  return jsonb_build_object('line', v_line, 'price', v_price, 'kept', coalesce(p_keep, false),
                            'insured', v_insured, 'coverage', case when v_insured then v_pct end);
end
$$;

-- post_invoice (from 20261128090000_switches_enforced): pressed by a person, it says why the
-- bill stays open.
create or replace function post_invoice(p_invoice_id uuid)
returns text
language plpgsql security definer set search_path = public
as $$
begin
  if not (is_manager() or has_perm('payment.take')) then
    raise exception 'you may not take payments (the manager has not allowed it)' using errcode = '42501', hint = 'not_permitted';
  end if;
  if exists (select 1 from invoice i where i.id = p_invoice_id and i.status = 'draft'
             and visit_unpriced(i.encounter_id) > 0) then
    raise exception 'a test of this visit has no price yet: the laboratory sets it, or the bill is closed without that test'
      using errcode = '23514', hint = 'unpriced_tests';
  end if;
  return post_invoice_now(p_invoice_id);
end
$$;

-- The test is left uncharged: it stops holding the bill.
create or replace function release_unpriced_order(p_request uuid, p_reason text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_req service_request%rowtype;
  v_reason text := left(nullif(regexp_replace(trim(coalesce(p_reason, '')), '\s+', ' ', 'g'), ''), 300);
  v_closed boolean;
begin
  select * into v_req from service_request where id = p_request and deleted_at is null for update;
  if not found then
    raise exception 'test order not found' using errcode = 'P0002';
  end if;
  if not (is_manager() or has_perm('payment.take')) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not v_req.unpriced
     or exists (select 1 from invoice_line l
                where l.source_type = 'service_request' and l.source_id = v_req.id and l.deleted_at is null) then
    raise exception 'this test is already on the bill' using errcode = '22023', hint = 'already_billed';
  end if;
  if v_reason is null or length(v_reason) < 3 then
    raise exception 'give the reason' using errcode = '22023';
  end if;
  update service_request set unpriced = false where id = v_req.id;
  insert into audit_event (actor_id, action, entity, entity_id, before, after, reason)
  values (auth.uid(), 'update', 'service_request', v_req.id, jsonb_build_object('unpriced', true),
          jsonb_build_object('unpriced', false, 'charged', false, 'service', v_req.service_id), v_reason);
  v_closed := settle_visit(v_req.encounter_id);
  return jsonb_build_object('left', visit_unpriced(v_req.encounter_id), 'closed', v_closed);
end
$$;
revoke all on function release_unpriced_order(uuid, text) from public, anon;
grant execute on function release_unpriced_order(uuid, text) to authenticated;
