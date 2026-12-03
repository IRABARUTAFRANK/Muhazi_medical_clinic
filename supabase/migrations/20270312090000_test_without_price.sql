-- 0233 · A test that has no price. The owner (2026-12-03): "when the doctor orders that kind of
-- exam and it has no price … I want that when it has no price on any list or the usual cash
-- price the lab technician may have an option to add it on the bill and enters the price, and
-- if an insurance may cover that test or if it is exceptional; and when he adds a price like
-- that it must be saved in the database when he confirms that it is the official price they
-- use, and then we use it the next time".
-- Until now such a test could not be asked for at all: a test made from a list without a price
-- was hidden from the doctor, and one that was offered was refused with "no price found".
--   * The doctor may ask for a test without a price: one of the clinic's own, or one made from
--     an uploaded list whose line has no price (unpriced_tests lists those for the picker). The
--     order goes to the desk as any other; nothing is put on the bill, and the order is marked
--     (service_request.unpriced).
--   * The desk that does the test (or the manager) gives the price: price_test_order(order,
--     price, covered, keep). The line goes on the visit's bill.
--       - keep = true ("this is the clinic's price from now on"): the price becomes the
--         clinic's own cash price and the test is offered like any other; next time it is
--         charged by itself. The line is charged as any priced test (an insurer's "not on its
--         list" rule applies).
--       - keep = false: a price for this bill only (a typed price, with its reason); the test
--         stays without a price.
--       - on a visit with an insurer, covered = true charges the insurer its plan's share for
--         laboratory work; false leaves the whole line to the patient (the insurer does not
--         cover it). Said on the line, with who said it.
--   * unpriced_orders: the orders still off the bill, for the worklist and the cashier.

alter table service_request add column if not exists unpriced boolean not null default false;
comment on column service_request.unpriced is 'Asked for while the test had no price: not on the bill until price_test_order (0233).';

-- A test made from an uploaded list whose line has no price: hidden from the price lists'
-- "active" tests, yet it may be asked for.
create or replace function test_to_price(p_service uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1
    from service s
    join tariff_book b on b.id = s.list_book_id and b.deleted_at is null
    left join service_category c on c.id = s.category_id
    where s.id = p_service and s.deleted_at is null and not s.active
      and coalesce(c.order_station::text, case when s.service_group in ('lab', 'imaging') then 'desk' end) is not null
      and not exists (select 1 from price_source_for(s.id, null, null) pf where pf.price is not null))
$$;
revoke all on function test_to_price(uuid) from public, anon;
grant execute on function test_to_price(uuid) to authenticated;

-- The tests of the lists that have no price, for whoever asks for tests.
create or replace function unpriced_tests()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', s.id, 'code', s.code, 'nameEn', s.name_en, 'nameFr', s.name_fr, 'nameKin', s.name_kin,
      'tariffCode', s.tariff_code, 'list', b.name,
      'station', coalesce(c.order_station::text,
                          case s.service_group when 'lab' then 'laboratory' when 'imaging' then 'ultrasound' end))
    order by s.name_en), '[]'::jsonb)
  from service s
  join tariff_book b on b.id = s.list_book_id and b.deleted_at is null
  left join service_category c on c.id = s.category_id
  left join own_cash_prices(current_date) own on own.service_id = s.id
  left join clinic_list_prices(current_date) lp on lp.service_id = s.id
  where s.deleted_at is null and not s.active
    and coalesce(c.order_station::text, case when s.service_group in ('lab', 'imaging') then 'desk' end) is not null
    and own.price is null and lp.price is null
    and exists (select 1 from profiles p where p.id = auth.uid() and p.deleted_at is null and p.active)
$$;
revoke all on function unpriced_tests() from public, anon;
grant execute on function unpriced_tests() to authenticated;

create or replace function order_test(p_encounter_id uuid, p_service_id uuid, p_reason text, p_priority integer, p_doer uuid)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_id uuid;
  v_group service_group;
  v_cat request_category;
  v_station station;
  v_unpriced boolean := false;
begin
  if not has_perm('orders.write') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  perform assert_desk(treating_desks() || array['laboratory', 'ultrasound'], 'ordering tests');
  perform assert_may_work_on(p_encounter_id);
  select s.service_group,
         coalesce(c.order_station, case when s.service_group = 'imaging' then 'ultrasound'::station else 'laboratory'::station end)
  into v_group, v_station
  from service s left join service_category c on c.id = s.category_id
  -- 0233: a test of a list that has no price yet may be asked for too
  where s.id = p_service_id and (s.active or test_to_price(s.id)) and s.deleted_at is null;
  if v_group is null then
    raise exception 'unknown service' using errcode = '22023';
  end if;
  v_cat := case when v_station = 'ultrasound' then 'imaging'::request_category else 'lab'::request_category end;
  -- 0141: an ultrasound done by a doctor (themselves or a colleague): no queue at the desk
  if p_doer is not null then
    if v_cat <> 'imaging' then
      raise exception 'only an ultrasound is done by the doctor' using errcode = '22023', hint = 'not_imaging';
    end if;
    if not is_doctor(p_doer) then
      raise exception 'choose a doctor to do the ultrasound' using errcode = '22023', hint = 'not_doctor';
    end if;
  end if;
  if not visit_open_or_editing(p_encounter_id) then
    raise exception 'visit not found or already closed' using errcode = 'P0002';
  end if;
  insert into service_request (encounter_id, category, service_id, reason, priority, station, assigned_to, status)
  values (p_encounter_id, v_cat, p_service_id, nullif(trim(coalesce(p_reason, '')), ''), least(5, greatest(1, p_priority)), v_station,
          p_doer, case when p_doer is null then 'ordered'::request_status else 'in_process'::request_status end)
  returning id into v_id;
  -- 0233: a test without a price on any list is asked for all the same; it is not on the bill
  -- until the desk that does it gives its price (price_test_order)
  begin
    perform add_charge_internal(p_encounter_id, v_station, p_service_id, null, 1, null, null, null, null, 'service_request', v_id);
  exception
    when sqlstate 'P0002' then
      if sqlerrm not like 'no price found%' then raise; end if;
      v_unpriced := true;
    when sqlstate '22023' then
      if sqlerrm not like 'unknown or inactive%' or not test_to_price(p_service_id) then raise; end if;
      v_unpriced := true;
  end;
  if v_unpriced then
    update service_request set unpriced = true where id = v_id;
  end if;
  if p_doer is not null and p_doer <> auth.uid() then
    insert into notification (kind, params, link, recipient_user, urgent, created_by)
    values ('scan_request',
            jsonb_build_object('test', (select s.name_en from service s where s.id = p_service_id),
                               'name', (select p.surname || ' ' || p.given_names from patient p join encounter e on e.patient_id = p.id where e.id = p_encounter_id),
                               'by', (select full_name from profiles where id = auth.uid()),
                               'reason', nullif(trim(coalesce(p_reason, '')), '')),
            '/app/visit?encounter=' || p_encounter_id, p_doer, p_priority <= 2, auth.uid());
  end if;
  if p_doer is null and not exists (select 1 from queue_entry where encounter_id = p_encounter_id and station = v_station and finished_at is null) then
    insert into queue_entry (encounter_id, station, ticket_no, priority)
    values (p_encounter_id, v_station, (select ticket_no from queue_entry where encounter_id = p_encounter_id order by created_at limit 1), least(5, greatest(1, p_priority)));
  end if;
  perform note_visit_edit(p_encounter_id, 'create', 'service_request', v_id,
                          jsonb_build_object('serviceId', p_service_id, 'station', v_station));
  return v_id;
end
$$;
revoke all on function order_test(uuid, uuid, text, integer, uuid) from public, anon;
grant execute on function order_test(uuid, uuid, text, integer, uuid) to authenticated;

-- The orders asked for without a price and still off the bill (of one visit, or all the open ones).
create or replace function unpriced_orders(p_encounter uuid default null)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id, 'encounterId', r.encounter_id, 'serviceId', r.service_id, 'test', s.name_en,
      'insurer', py.name,
      'planPct', case when py.id is not null then coalesce(coverage_pct_for(cv.plan_id, s.service_group), 0) end,
      'billOpen', i.status = 'draft')
    order by r.created_at), '[]'::jsonb)
  from service_request r
  join service s on s.id = r.service_id
  left join invoice i on i.encounter_id = r.encounter_id
  left join payer py on py.id = i.payer_id and py.type is distinct from 'cash'
  left join coverage cv on cv.id = i.coverage_id
  where r.unpriced and r.deleted_at is null and r.status <> 'cancelled'
    and (p_encounter is null or r.encounter_id = p_encounter)
    and not exists (select 1 from invoice_line l
                    where l.source_type = 'service_request' and l.source_id = r.id and l.deleted_at is null)
    and exists (select 1 from profiles p where p.id = auth.uid() and p.deleted_at is null and p.active)
$$;
revoke all on function unpriced_orders(uuid) from public, anon;
grant execute on function unpriced_orders(uuid) to authenticated;

-- The desk that does the test gives its price: the line goes on the bill.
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
  insert into audit_event (actor_id, action, entity, entity_id, before, after)
  values (auth.uid(), 'create', 'invoice_line', v_line, null,
          jsonb_build_object('request', v_req.id, 'service', v_svc.id, 'price', v_price,
                             'kept', coalesce(p_keep, false),
                             'covered', case when v_insured then coalesce(p_covered, true) end));
  return jsonb_build_object('line', v_line, 'price', v_price, 'kept', coalesce(p_keep, false),
                            'insured', v_insured, 'coverage', case when v_insured then v_pct end);
end
$$;
revoke all on function price_test_order(uuid, numeric, boolean, boolean) from public, anon;
grant execute on function price_test_order(uuid, numeric, boolean, boolean) to authenticated;
