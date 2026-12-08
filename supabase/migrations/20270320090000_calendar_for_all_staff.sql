-- 0256 · A working calendar for every member of staff. The owner (2026-12-08), about the head of
-- the laboratory who found nowhere to set his calendar: "I want that he may set his calendar,
-- because it's not for the patient booking only. It's also used by the staff and the leaders
-- above to control the work of staff member."
--
-- Until now a calendar was kept only by the people patients are booked with (doctor,
-- sonographer, nurse, midwife, manager): calendar_role_ok() answered both "may keep a calendar"
-- and "can be booked". From now on:
--   * every active member of staff keeps a working calendar (hours of each weekday, breaks,
--     days off, a note, a title), seen by "only me" or by "the staff";
--   * calendar_role_ok() keeps its one meaning, "patients can be booked with this person":
--     free_slots, book_follow_up, change_booking, bookable_doctors stay as they were;
--   * someone patients are not booked with never shows a calendar to the public, has no length
--     of a booking, no services and no languages (saved as 30 minutes, none, none), is not on
--     the website (public_practitioners), cannot be given a booking (practitioner_row) and is
--     not in the "booked with" filter of the bookings report (report_clinical_options).
-- The manager reads and sets every calendar (calendar_people, my_calendar, save_calendar), also
-- one its owner keeps for themself.

-- every active member of staff
create or replace function calendar_keeper_ok(p_user uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from profiles where id = p_user and active and deleted_at is null)
$$;

revoke all on function calendar_keeper_ok(uuid) from public, anon, authenticated;

-- calendar_json: the last definition (20261024090000_calendars_departments.sql) + role, bookable
create or replace function calendar_json(pr practitioner)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'id', pr.id, 'userId', pr.user_id, 'code', pr.code, 'name', pr.names, 'title', pr.title,
    'specialty', pr.specialty, 'categories', to_jsonb(pr.categories), 'languages', pr.languages,
    'hours', pr.working_hours, 'slotMinutes', pr.slot_minutes, 'daysOff', to_jsonb(pr.days_off),
    'note', pr.calendar_note, 'visibility', pr.calendar_visibility,
    'department', (select d.name from department d
                   where d.deleted_at is null
                     and d.id = coalesce(pr.department_id, (select p.department_id from profiles p where p.id = pr.user_id))),
    'mine', pr.user_id = auth.uid(),
    'workingNow', practitioner_is_working(pr.id, now()),
    'role', (select p.role::text from profiles p where p.id = pr.user_id),
    'bookable', calendar_role_ok(pr.user_id)
  )
$$;

-- my_calendar: the last definition (20261024090000_calendars_departments.sql); everyone keeps one
create or replace function my_calendar(p_user uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_user uuid := coalesce(p_user, auth.uid());
  v_pr practitioner%rowtype;
  v_name text;
  v_role text;
begin
  if auth.uid() is null or (v_user <> auth.uid() and not is_manager()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into v_pr from practitioner where user_id = v_user and deleted_at is null limit 1;
  if found then
    return calendar_json(v_pr) || jsonb_build_object('saved', true, 'canKeep', calendar_keeper_ok(v_user));
  end if;
  select full_name, role::text into v_name, v_role from profiles where id = v_user;
  return jsonb_build_object(
    'id', null, 'userId', v_user, 'name', v_name, 'title', null, 'categories', '[]'::jsonb,
    'languages', null, 'hours', '{}'::jsonb, 'slotMinutes', 30, 'daysOff', '[]'::jsonb,
    'note', null, 'visibility', 'staff', 'mine', v_user = auth.uid(), 'saved', false,
    'canKeep', calendar_keeper_ok(v_user), 'role', v_role, 'bookable', calendar_role_ok(v_user)
  );
end
$$;

-- calendar_people: the last definition (20270108090000_profession_manager.sql); the whole staff
create or replace function calendar_people()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'userId', p.id, 'name', p.full_name, 'role', p.role, 'isManager', p.is_manager, 'staffId', p.staff_id,
    'visibility', pr.calendar_visibility, 'saved', pr.id is not null,
    'bookable', (p.role in ('doctor', 'sonographer', 'nurse', 'midwife') or p.is_manager)
  ) order by (p.id = auth.uid()) desc, p.full_name), '[]'::jsonb)
  from profiles p
  left join practitioner pr on pr.user_id = p.id and pr.deleted_at is null
  where is_manager() and p.active and p.deleted_at is null
$$;

-- save_calendar: the last definition (20261204090000_calendars_for_nurses_and_managers.sql);
-- everyone saves one, the parts about bookings only for someone patients are booked with
create or replace function save_calendar(
  p_user uuid,
  p_hours jsonb,
  p_slot_minutes integer,
  p_visibility text,
  p_days_off date[] default '{}',
  p_note text default null,
  p_title text default null,
  p_categories text[] default '{}',
  p_languages text default null
)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_user uuid := coalesce(p_user, auth.uid());
  v_id uuid;
  v_name text;
  v_staff text;
  v_key text;
  v_span jsonb;
  v_hours jsonb := coalesce(p_hours, '{}'::jsonb);
  v_bookable boolean;
  v_slot integer := p_slot_minutes;
  v_cats text[] := coalesce(p_categories, '{}');
  v_langs text := nullif(trim(coalesce(p_languages, '')), '');
begin
  if auth.uid() is null or (v_user <> auth.uid() and not is_manager()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not calendar_keeper_ok(v_user) then
    raise exception 'only an active member of staff keeps a calendar' using errcode = '22023';
  end if;
  if coalesce(p_visibility, '') not in ('private', 'staff', 'public') then
    raise exception 'choose who may see the calendar' using errcode = '22023';
  end if;
  v_bookable := calendar_role_ok(v_user);
  if not v_bookable then
    if p_visibility = 'public' then
      raise exception 'only someone patients can book shows a calendar on the website' using errcode = '22023';
    end if;
    v_slot := 30;
    v_cats := '{}';
    v_langs := null;
  end if;
  if v_slot is null or v_slot not between 5 and 240 then
    raise exception 'the booking slot must be between 5 and 240 minutes' using errcode = '22023';
  end if;
  if jsonb_typeof(v_hours) <> 'object' then
    raise exception 'working hours are not valid' using errcode = '22023';
  end if;
  for v_key in select jsonb_object_keys(v_hours) loop
    if v_key not in ('0', '1', '2', '3', '4', '5', '6') or jsonb_typeof(v_hours -> v_key) <> 'array' then
      raise exception 'working hours are not valid' using errcode = '22023';
    end if;
    for v_span in select * from jsonb_array_elements(v_hours -> v_key) loop
      if (v_span ->> 0) !~ '^[0-2][0-9]:[0-5][0-9]$' or (v_span ->> 1) !~ '^[0-2][0-9]:[0-5][0-9]$'
         or (v_span ->> 0)::time >= (v_span ->> 1)::time then
        raise exception 'each working period must start before it ends' using errcode = '22023';
      end if;
    end loop;
  end loop;

  select full_name, staff_id into v_name, v_staff from profiles where id = v_user;
  select id into v_id from practitioner where user_id = v_user and deleted_at is null limit 1;
  if v_id is null then
    insert into practitioner (code, user_id, names, title, slot_minutes, working_hours, categories,
                              languages, calendar_visibility, days_off, calendar_note, active)
    values (lower(coalesce(v_staff, 'dr-' || left(v_user::text, 8))), v_user, v_name,
            nullif(trim(coalesce(p_title, '')), ''), v_slot, v_hours, v_cats,
            v_langs, p_visibility, coalesce(p_days_off, '{}'),
            nullif(trim(coalesce(p_note, '')), ''), true)
    returning id into v_id;
  else
    update practitioner
    set names = coalesce(v_name, names), title = nullif(trim(coalesce(p_title, '')), ''),
        slot_minutes = v_slot, working_hours = v_hours, categories = v_cats,
        languages = v_langs, calendar_visibility = p_visibility,
        days_off = coalesce(p_days_off, '{}'), calendar_note = nullif(trim(coalesce(p_note, '')), ''),
        active = true
    where id = v_id;
  end if;
  return v_id;
end
$$;

-- practitioner_row: the last definition (20270215090000_register_and_send_rights.sql). The
-- profession is asked first: a working calendar of someone patients are not booked with must
-- never be given a booking or a visit.
create or replace function practitioner_row(p_user uuid)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_id uuid;
  v_name text;
  v_staff text;
begin
  select full_name, staff_id into v_name, v_staff from profiles
  where id = p_user and active and (role in ('doctor', 'sonographer', 'nurse', 'midwife') or is_manager);
  if v_name is null then
    raise exception 'only doctors, sonographers, nurses and managers can be booked' using errcode = '22023';
  end if;
  select id into v_id from practitioner where user_id = p_user and deleted_at is null limit 1;
  if v_id is not null then
    update practitioner set active = true where id = v_id;
    return v_id;
  end if;
  insert into practitioner (code, user_id, names, slot_minutes, working_hours, calendar_visibility, active)
  values (lower(coalesce(v_staff, 'dr-' || left(p_user::text, 8))), p_user, v_name, 30, '{}'::jsonb, 'private', true)
  returning id into v_id;
  return v_id;
end
$$;

-- public_practitioners: the last definition (20261204090000_calendars_for_nurses_and_managers.sql)
-- + only the people patients are booked with (the same columns)
create or replace view public_practitioners as
  select pr.id, pr.code, pr.names, pr.title, pr.specialty, pr.categories, pr.languages,
         pr.working_hours, pr.slot_minutes, pr.days_off, pr.calendar_note,
         (select p.role::text from profiles p where p.id = pr.user_id) as role
  from practitioner pr
  where pr.active and pr.deleted_at is null and pr.calendar_visibility = 'public'
    and pr.user_id is not null
    and exists (select 1 from profiles p where p.id = pr.user_id and p.active
                  and (p.role in ('doctor', 'sonographer', 'nurse', 'midwife') or p.is_manager));

-- a calendar shown to the public by someone who is no longer booked (a changed profession)
-- goes back to the staff
update practitioner pr
set calendar_visibility = 'staff'
where pr.calendar_visibility = 'public' and pr.user_id is not null
  and not exists (select 1 from profiles p where p.id = pr.user_id
                    and (p.role in ('doctor', 'sonographer', 'nurse', 'midwife') or p.is_manager));

-- report_clinical_options: the last definition (20261222090000_reports_stock_clinical.sql);
-- "booked with" lists only the people patients are booked with
create or replace function report_clinical_options()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_mgr boolean := is_manager();
  v_heads uuid[] := report_head_departments();
  v_rec boolean := may_use_desk('reception');
begin
  if v_me is null then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'scope', case when v_mgr then 'all' when cardinality(v_heads) > 0 then 'departments' else 'own' end,
    'me', v_me,
    'clinicians', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'role', p.role) order by p.full_name)
      from profiles p
      where p.active and p.deleted_at is null and p.role::text <> 'cashier'
    ), '[]'::jsonb),
    'departments', coalesce((
      select jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name) order by d.name)
      from department d
      where d.deleted_at is null and d.active and (v_mgr or d.id = any (v_heads))
    ), '[]'::jsonb),
    'practitioners', coalesce((
      select jsonb_agg(jsonb_build_object('id', pr.id, 'name', coalesce(pr.title || ' ', '') || pr.names,
                                          'userId', pr.user_id) order by pr.names)
      from practitioner pr
      where pr.deleted_at is null and pr.active and (v_mgr or v_rec or pr.user_id = v_me)
        and (pr.user_id is null or calendar_role_ok(pr.user_id)
             or exists (select 1 from appointment a where a.practitioner_id = pr.id and a.deleted_at is null))
    ), '[]'::jsonb));
end
$$;
