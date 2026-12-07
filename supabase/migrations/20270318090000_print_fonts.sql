-- 0253 · The typeface of the printed papers, chosen in Settings. The owner (2026-12-08):
-- "some documents like the receipt have a standard font family they use, so protect this also,
-- and also make sure that the font family used on documents may also be changed in settings".
-- Since 0252 every printed paper wore the typeface of the screens (DM Sans). From now on the
-- clinic keeps two choices in one setting, print.fonts:
--   * documents — reports, prescriptions, results, letters (DM Sans at first);
--   * receipts  — the receipts and the medicine labels (Source Sans 3 at first: the typeface
--                 they always had, with the type sizes they had).
-- The choices: 'dm-sans', 'source-sans', 'arial', 'times'. Saved with save_setting (whoever may
-- change the settings), read by every signed-in person with staff_settings() -> print_fonts
-- (null while nothing was chosen: the web app then uses the two defaults above).

-- save_setting: the last definition (20270107090000_six_steps.sql) + print.fonts
create or replace function save_setting(p_key text, p_value jsonb)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_hours numeric;
begin
  if not has_perm('settings.write') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_key not in ('clinic.profile', 'clinic.hours', 'clinic.features', 'patient.fields', 'security.lock', 'security.otp', 'security.session', 'flow', 'stock.expiry_days', 'insurance.enabled', 'booking.colleague_accept', 'records.history_for_treating_doctor', 'print.fonts') then
    raise exception 'unknown setting %', p_key using errcode = '22023';
  end if;
  if p_key = 'security.session' then
    if not is_manager() then
      raise exception 'not allowed' using errcode = '42501';
    end if;
    if jsonb_typeof(p_value -> 'hours') is distinct from 'number' then
      raise exception 'hours must be a whole number between 1 and 12' using errcode = '22023';
    end if;
    v_hours := (p_value ->> 'hours')::numeric;
    if v_hours <> trunc(v_hours) or v_hours < 1 or v_hours > 12 then
      raise exception 'hours must be a whole number between 1 and 12' using errcode = '22023';
    end if;
  end if;
  if p_key = 'security.lock' then
    if jsonb_typeof(p_value -> 'idle_minutes') <> 'number'
       or (p_value ->> 'idle_minutes')::numeric < 1
       or (p_value ->> 'idle_minutes')::numeric > 480 then
      raise exception 'idle_minutes must be between 1 and 480' using errcode = '22023';
    end if;
  end if;
  if p_key = 'security.otp' then
    if jsonb_typeof(p_value -> 'trust_days') <> 'number'
       or (p_value ->> 'trust_days')::numeric < 0
       or (p_value ->> 'trust_days')::numeric > 90 then
      raise exception 'trust_days must be between 0 and 90' using errcode = '22023';
    end if;
  end if;
  if p_key = 'flow' and jsonb_typeof(p_value -> 'triage_first') <> 'boolean' then
    raise exception 'flow.triage_first must be true or false' using errcode = '22023';
  end if;
  if p_key = 'patient.fields' and jsonb_typeof(p_value) <> 'array' then
    raise exception 'patient.fields must be a list' using errcode = '22023';
  end if;
  if p_key = 'insurance.enabled' and jsonb_typeof(p_value) is distinct from 'boolean' then
    raise exception 'insurance.enabled must be true or false' using errcode = '22023';
  end if;
  if p_key = 'booking.colleague_accept' and jsonb_typeof(p_value) is distinct from 'boolean' then
    raise exception 'booking.colleague_accept must be true or false' using errcode = '22023';
  end if;
  if p_key = 'stock.expiry_days' then
    if jsonb_typeof(p_value) is distinct from 'number' then
      raise exception 'the expiry window is a whole number of days between 1 and 365' using errcode = '22023';
    end if;
    if (p_value #>> '{}')::numeric <> trunc((p_value #>> '{}')::numeric)
       or (p_value #>> '{}')::numeric < 1 or (p_value #>> '{}')::numeric > 365 then
      raise exception 'the expiry window is a whole number of days between 1 and 365' using errcode = '22023';
    end if;
  end if;
  -- 0127: the treating doctor sees the patient's past in step 1 (the manager decides)
  if p_key = 'records.history_for_treating_doctor' then
    if not is_manager() then
      raise exception 'not allowed' using errcode = '42501', hint = 'not_manager';
    end if;
    if jsonb_typeof(p_value) is distinct from 'boolean' then
      raise exception 'records.history_for_treating_doctor must be true or false' using errcode = '22023';
    end if;
  end if;
  -- 0253: the typeface of the documents, and the one of the receipts and medicine labels
  if p_key = 'print.fonts' then
    if jsonb_typeof(p_value) is distinct from 'object'
       or coalesce(p_value ->> 'documents', '') not in ('dm-sans', 'source-sans', 'arial', 'times')
       or coalesce(p_value ->> 'receipts', '') not in ('dm-sans', 'source-sans', 'arial', 'times') then
      raise exception 'choose a typeface from the list for the documents and for the receipts' using errcode = '22023';
    end if;
  end if;
  insert into setting (key, value, changed_by, changed_at)
  values (p_key, p_value, auth.uid(), now())
  on conflict (key) do update set value = excluded.value, changed_by = auth.uid(), changed_at = now();
  insert into audit_event (actor_id, action, entity, entity_id, after)
  values (auth.uid(), 'settings', 'setting', null, jsonb_build_object('key', p_key));
end
$$;

-- staff_settings: the last definition (20270107090000_six_steps.sql) + print_fonts
create or replace function staff_settings()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'idle_minutes', coalesce(((select value from setting where key = 'security.lock') ->> 'idle_minutes')::int, 120),
    'trust_days', trust_days(),
    'triage_first', triage_first(),
    'session_hours', session_hours(),
    'insurance_enabled', insurance_enabled(),
    'colleague_accept', colleague_must_accept(),
    -- 0127: the treating doctor sees the patient's past in step 1
    'history_for_treating_doctor', history_for_treating_doctor(),
    'insurance_active', insurance_enabled()
      and exists (select 1 from payer where active and deleted_at is null and type <> 'cash'),
    -- 0253: the typefaces of the printed papers (null: never chosen)
    'print_fonts', (select value from setting where key = 'print.fonts')
  )
$$;
