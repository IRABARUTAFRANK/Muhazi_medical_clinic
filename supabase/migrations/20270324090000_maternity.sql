-- 0265 + 0266 + 0267 · Maternity: pregnancies followed, births, babies born at the clinic. The
-- owner (2026-12-09): "when we are going to treat a mother who is going to give birth, how will we
-- be able to treat the mother … and also take care of the baby and record the baby who was born in
-- the clinic so that we may track even those newborns and may print their list and reports"; then,
-- after the research: every way of birth, the births recorded so that a paper is printed for the
-- newborn, the newborn's care on the mother's bill, vaccines at birth optional, midwives, doctors
-- and nurses record (the manager may lock it in "Who may do what"), all three parts, built in
-- advance of the service.
--
--   * a new switch of "Who may do what": maternity.write — "Record a pregnancy, a birth and a
--     newborn" — the midwives, the nurses, the doctors and the manager at first; never
--     reception's, the cashier's or the administrator's;
--   * pregnancy (PRG-YYYY-NNNNNN): one open pregnancy per woman, with the date of the last period,
--     the expected date and her history; anc_contact: each antenatal contact, on a visit;
--   * birth (DLV-YYYY-NNNNNN): one per visit: the admission for birth, then the birth itself;
--     labour_exam: each examination during labour, line by line;
--   * newborn (BIR-YYYY-NNNNNN): one per baby (twins: two). A baby born alive gets its own patient
--     file at once: "Baby of <mother>" until a name is given, born that day, tied to the mother
--     (patient.guardian_patient_id) and carrying her address and phone;
--   * postnatal_check: the rounds after the birth, the leaving check, and the visits after birth
--     (day 3, day 7 to 14, 6 weeks), for the mother (newborn_id null) or for one baby;
--   * the newborn's care goes on the mother's bill: a line of her bill may be marked as being
--     for one of her babies (invoice_line.for_patient_id, set_newborn_bill_lines);
--   * visit_maternity(visit) for the visit's screens, maternity_board() for the Maternity page,
--     maternity_register(from, to) and anc_register(from, to) for the registers and the figures,
--     patient_family(patient) for the file: a baby's mother, a mother's children born here;
--   * my_permissions() ends with the mark '@maternity' (the screens offer it only on a database
--     that knows it).
--
-- The Law 71/2024 governing persons and family (art. 89) registers a child at the health facility
-- where it was born "upon presentation of a medical birth certificate issued by a medical
-- professional" of that facility: the paper printed from a newborn's record. The civil registry's
-- number, once given, is kept on the record (set_newborn_registration).

-- ---------------------------------------------------------------- the switch
create or replace function managed_permissions()
returns text[]
language sql immutable
as $$
  select array['payment.take', 'visit.start', 'vitals.write', 'charge.write', 'clinical.write',
               'orders.write', 'appointment.approve', 'stock.write', 'records.approve', 'stock.sell_walkin',
               'charge.override', 'visit.leave_owing', 'display.setup', 'reports.finance', 'orders.unlisted',
               'lab.print_result', 'visit.transfer', 'maternity.write']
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

-- a birth is recorded by those who treat: never reception's, the cashier's or the administrator's
create or replace function clinical_only_permission(p_permission text)
returns boolean
language sql immutable
as $$
  select p_permission in ('clinical.write', 'charge.write', 'orders.write', 'charge.manual', 'orders.unlisted',
                          'lab.print_result', 'visit.transfer', 'maternity.write')
$$;

insert into role_permissions (role, permission)
values ('manager', 'maternity.write'), ('doctor', 'maternity.write'), ('nurse', 'maternity.write'),
       ('midwife', 'maternity.write')
on conflict do nothing;

create or replace function maternity_writer()
returns boolean
language sql stable security definer set search_path = public
as $$
  select is_manager() or has_perm('maternity.write')
$$;
revoke all on function maternity_writer() from public, anon, authenticated;

-- ---------------------------------------------------------------- the records
create table if not exists pregnancy (
  id uuid primary key default gen_random_uuid(),
  number text not null unique,
  patient_id uuid not null references patient (id),
  lmp date,
  edd date,
  details jsonb not null default '{}'::jsonb,
  status text not null default 'open' check (status in ('open', 'ended')),
  ended_on date,
  end_reason text check (end_reason in ('born_here', 'born_elsewhere', 'miscarriage', 'transferred', 'lost', 'other')),
  created_by uuid references profiles (id),
  created_at timestamptz not null default now(),
  updated_by uuid references profiles (id),
  updated_at timestamptz,
  deleted_at timestamptz
);
create unique index if not exists pregnancy_open_key on pregnancy (patient_id)
  where status = 'open' and deleted_at is null;
create index if not exists pregnancy_patient_idx on pregnancy (patient_id);

create table if not exists anc_contact (
  id uuid primary key default gen_random_uuid(),
  pregnancy_id uuid not null references pregnancy (id),
  encounter_id uuid references encounter (id),
  contact_no smallint not null,
  at timestamptz not null default now(),
  weeks numeric(4, 1),
  next_on date,
  details jsonb not null default '{}'::jsonb,
  created_by uuid references profiles (id),
  updated_by uuid references profiles (id),
  updated_at timestamptz,
  deleted_at timestamptz
);
create index if not exists anc_contact_pregnancy_idx on anc_contact (pregnancy_id, at);

create table if not exists birth (
  id uuid primary key default gen_random_uuid(),
  number text not null unique,
  encounter_id uuid not null references encounter (id),
  mother_id uuid not null references patient (id),
  pregnancy_id uuid references pregnancy (id),
  admitted_at timestamptz not null default now(),
  admission jsonb not null default '{}'::jsonb,
  status text not null default 'labour' check (status in ('labour', 'delivered', 'closed')),
  delivered_at timestamptz,
  mode text check (mode in ('svd', 'vacuum', 'forceps', 'breech', 'cs_planned', 'cs_emergency')),
  gest_weeks numeric(4, 1),
  attendant_id uuid references profiles (id),
  delivery jsonb not null default '{}'::jsonb,
  mother_left text check (mother_left in ('home', 'transferred', 'died')),
  mother_left_at timestamptz,
  created_by uuid references profiles (id),
  created_at timestamptz not null default now(),
  updated_by uuid references profiles (id),
  updated_at timestamptz,
  deleted_at timestamptz
);
create unique index if not exists birth_visit_key on birth (encounter_id) where deleted_at is null;
create index if not exists birth_mother_idx on birth (mother_id);
create index if not exists birth_delivered_idx on birth (delivered_at);

create table if not exists newborn (
  id uuid primary key default gen_random_uuid(),
  number text not null unique,
  birth_id uuid not null references birth (id),
  seq smallint not null default 1,
  patient_id uuid references patient (id),
  outcome text not null default 'alive' check (outcome in ('alive', 'stillborn_fresh', 'stillborn_macerated')),
  sex text not null default 'unknown' check (sex in ('female', 'male', 'unknown')),
  born_at timestamptz not null,
  weight_g integer check (weight_g between 200 and 7000),
  length_cm numeric(4, 1) check (length_cm between 20 and 70),
  head_cm numeric(4, 1) check (head_cm between 15 and 50),
  apgar1 smallint check (apgar1 between 0 and 10),
  apgar5 smallint check (apgar5 between 0 and 10),
  apgar10 smallint check (apgar10 between 0 and 10),
  details jsonb not null default '{}'::jsonb,
  left_as text check (left_as in ('home', 'transferred', 'died')),
  left_at timestamptz,
  reg_no text,
  reg_on date,
  created_by uuid references profiles (id),
  created_at timestamptz not null default now(),
  updated_by uuid references profiles (id),
  updated_at timestamptz,
  deleted_at timestamptz
);
create index if not exists newborn_birth_idx on newborn (birth_id);
create unique index if not exists newborn_patient_key on newborn (patient_id)
  where patient_id is not null and deleted_at is null;
create index if not exists newborn_born_idx on newborn (born_at);

create table if not exists labour_exam (
  id uuid primary key default gen_random_uuid(),
  birth_id uuid not null references birth (id),
  at timestamptz not null default now(),
  details jsonb not null default '{}'::jsonb,
  created_by uuid references profiles (id),
  updated_by uuid references profiles (id),
  updated_at timestamptz,
  deleted_at timestamptz
);
create index if not exists labour_exam_birth_idx on labour_exam (birth_id, at);

create table if not exists postnatal_check (
  id uuid primary key default gen_random_uuid(),
  birth_id uuid not null references birth (id),
  newborn_id uuid references newborn (id),
  kind text not null default 'round' check (kind in ('round', 'leaving', 'visit')),
  visit_no smallint check (visit_no between 1 and 3),
  encounter_id uuid references encounter (id),
  at timestamptz not null default now(),
  details jsonb not null default '{}'::jsonb,
  created_by uuid references profiles (id),
  updated_by uuid references profiles (id),
  updated_at timestamptz,
  deleted_at timestamptz
);
create index if not exists postnatal_check_birth_idx on postnatal_check (birth_id, at);

-- The newborn's care goes on the mother's bill (the owner: "a price is charged the mother but it
-- is for this newborn we registered"): a line of her bill may say which baby it is for.
alter table invoice_line add column if not exists for_patient_id uuid references patient (id);

alter table pregnancy enable row level security;
alter table anc_contact enable row level security;
alter table birth enable row level security;
alter table newborn enable row level security;
alter table labour_exam enable row level security;
alter table postnatal_check enable row level security;
revoke all on pregnancy, anc_contact, birth, newborn, labour_exam, postnatal_check from authenticated, anon;

-- ---------------------------------------------------------------- what is typed, checked
-- The answers of a maternity form as typed: flat, words trimmed, empty ones left out.
create or replace function maternity_details(p jsonb)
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
    raise exception 'the maternity record holds a part that cannot be kept' using errcode = '22023', hint = 'mat_part';
  end if;
  for r in select key, value from jsonb_each(p)
  loop
    n := n + 1;
    if n > 200 or r.key !~ '^[a-z][A-Za-z0-9]{0,39}$' then
      raise exception 'the maternity record holds a part that cannot be kept' using errcode = '22023', hint = 'mat_part';
    end if;
    case jsonb_typeof(r.value)
      when 'string' then
        t := nullif(trim(r.value #>> '{}'), '');
        if length(coalesce(t, '')) > 2000 then
          raise exception 'the maternity record holds a part that cannot be kept' using errcode = '22023', hint = 'mat_part';
        end if;
        if t is not null then
          v := v || jsonb_build_object(r.key, t);
        end if;
      when 'number' then
        v := v || jsonb_build_object(r.key, r.value);
      when 'boolean' then
        v := v || jsonb_build_object(r.key, r.value);
      when 'array' then
        if jsonb_array_length(r.value) > 40
           or exists (select 1 from jsonb_array_elements(r.value) e
                      where jsonb_typeof(e) <> 'string' or length(e #>> '{}') > 60) then
          raise exception 'the maternity record holds a part that cannot be kept' using errcode = '22023', hint = 'mat_part';
        end if;
        if jsonb_array_length(r.value) > 0 then
          v := v || jsonb_build_object(r.key, r.value);
        end if;
      when 'null' then
        null;
      else
        raise exception 'the maternity record holds a part that cannot be kept' using errcode = '22023', hint = 'mat_part';
    end case;
  end loop;
  return v;
end
$$;
revoke all on function maternity_details(jsonb) from public, anon;

-- A figure of a form (typed as a number or as words), inside its range; null when not typed.
create or replace function mat_num(p jsonb, p_key text, p_lo numeric, p_hi numeric)
returns numeric
language plpgsql immutable
as $$
declare
  t text := nullif(trim(replace(coalesce(p ->> p_key, ''), ',', '.')), '');
  n numeric;
begin
  if t is null then
    return null;
  end if;
  if t !~ '^[0-9]{1,6}(\.[0-9]{1,2})?$' then
    raise exception 'a figure of the maternity record is not a number: %', p_key using errcode = '22023', hint = 'mat_number';
  end if;
  n := t::numeric;
  if n < p_lo or n > p_hi then
    raise exception 'a figure of the maternity record is outside what is possible: %', p_key
      using errcode = '22023', hint = 'mat_range';
  end if;
  return n;
end
$$;
revoke all on function mat_num(jsonb, text, numeric, numeric) from public, anon;

-- A date and time typed on a form ("2027-01-03T14:05", Kigali time); null when not typed.
create or replace function mat_at(p jsonb, p_key text)
returns timestamptz
language plpgsql immutable
as $$
declare
  t text := nullif(trim(coalesce(p ->> p_key, '')), '');
begin
  if t is null then
    return null;
  end if;
  if t !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}' then
    raise exception 'a date of the maternity record is not a date' using errcode = '22023', hint = 'mat_date';
  end if;
  return (substr(t, 1, 16) || ':00')::timestamp at time zone 'Africa/Kigali';
end
$$;
revoke all on function mat_at(jsonb, text) from public, anon;

create or replace function mat_day(p jsonb, p_key text)
returns date
language plpgsql immutable
as $$
declare
  t text := nullif(trim(coalesce(p ->> p_key, '')), '');
begin
  if t is null then
    return null;
  end if;
  if t !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    raise exception 'a date of the maternity record is not a date' using errcode = '22023', hint = 'mat_date';
  end if;
  return t::date;
end
$$;
revoke all on function mat_day(jsonb, text) from public, anon;

-- A date and time as the forms take it back (Kigali time, "2027-01-03T14:05").
create or replace function mat_local(p timestamptz)
returns text
language sql immutable
as $$
  select to_char(p at time zone 'Africa/Kigali', 'YYYY-MM-DD"T"HH24:MI')
$$;

-- ---------------------------------------------------------------- pregnancies followed
create or replace function pregnancy_json(p_id uuid)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'id', g.id, 'number', g.number, 'patientId', g.patient_id,
    'patient', p.surname || ' ' || p.given_names, 'fileNumber', p.file_number,
    'phone', coalesce(p.phone_1, p.phone_2), 'birthDate', p.birth_date,
    'lmp', g.lmp, 'edd', g.edd, 'details', g.details, 'status', g.status,
    'endedOn', g.ended_on, 'endReason', g.end_reason,
    'openedAt', g.created_at, 'openedBy', (select full_name from profiles where id = g.created_by),
    'contacts', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', c.id, 'no', c.contact_no, 'at', c.at, 'atLocal', mat_local(c.at), 'weeks', c.weeks,
               'nextOn', c.next_on, 'details', c.details, 'encounterId', c.encounter_id,
               'by', (select full_name from profiles where id = c.created_by)) order by c.at)
      from anc_contact c where c.pregnancy_id = g.id and c.deleted_at is null), '[]'::jsonb))
  from pregnancy g join patient p on p.id = g.patient_id
  where g.id = p_id and g.deleted_at is null
$$;
revoke all on function pregnancy_json(uuid) from public, anon, authenticated;

-- A pregnancy opened (p_id null) or corrected. One open pregnancy per woman.
create or replace function save_pregnancy(p_patient_id uuid, p_id uuid, p_details jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_d jsonb;
  v_lmp date;
  v_edd date;
  v_id uuid := p_id;
  v_year integer := extract(year from (now() at time zone 'Africa/Kigali'))::integer;
begin
  if not maternity_writer() then
    raise exception 'not allowed: pregnancies and births are recorded by those the manager allowed'
      using errcode = '42501', hint = 'no_maternity';
  end if;
  v_d := maternity_details(p_details);
  v_lmp := mat_day(v_d, 'lmp');
  v_edd := coalesce(mat_day(v_d, 'edd'), v_lmp + 280);
  if v_lmp is not null and (v_lmp > current_date or v_lmp < current_date - 330) then
    raise exception 'the date of the last period is not possible for a pregnancy followed now'
      using errcode = '22023', hint = 'mat_lmp';
  end if;
  perform mat_num(v_d, 'gravida', 1, 25), mat_num(v_d, 'parity', 0, 25), mat_num(v_d, 'living', 0, 25),
          mat_num(v_d, 'abortions', 0, 25), mat_num(v_d, 'stillbirths', 0, 25), mat_num(v_d, 'caesareans', 0, 10);
  v_d := v_d - 'lmp' - 'edd';
  if v_id is null then
    if not exists (select 1 from patient where id = p_patient_id and deleted_at is null) then
      raise exception 'patient not found' using errcode = 'P0002';
    end if;
    if exists (select 1 from pregnancy where patient_id = p_patient_id and status = 'open' and deleted_at is null) then
      raise exception 'this woman already has a pregnancy being followed' using errcode = '23505', hint = 'mat_open';
    end if;
    insert into pregnancy (number, patient_id, lmp, edd, details, created_by)
    values ('PRG-' || v_year || '-' || lpad(next_number('pregnancy', v_year)::text, 6, '0'),
            p_patient_id, v_lmp, v_edd, v_d, auth.uid())
    returning id into v_id;
    insert into audit_event (actor_id, action, entity, entity_id, after)
    values (auth.uid(), 'create', 'pregnancy', v_id, jsonb_build_object('patient_id', p_patient_id, 'lmp', v_lmp));
  else
    update pregnancy set lmp = v_lmp, edd = v_edd, details = v_d, updated_by = auth.uid(), updated_at = now()
    where id = v_id and deleted_at is null;
    if not found then
      raise exception 'maternity record not found' using errcode = 'P0002';
    end if;
  end if;
  return pregnancy_json(v_id);
end
$$;
revoke all on function save_pregnancy(uuid, uuid, jsonb) from public, anon;
grant execute on function save_pregnancy(uuid, uuid, jsonb) to authenticated;

-- A pregnancy that is over (a birth elsewhere, a miscarriage, a woman who moved…). A birth
-- recorded at the clinic ends it by itself.
create or replace function end_pregnancy(p_id uuid, p_reason text, p_on date)
returns jsonb
language plpgsql security definer set search_path = public
as $$
begin
  if not maternity_writer() then
    raise exception 'not allowed: pregnancies and births are recorded by those the manager allowed'
      using errcode = '42501', hint = 'no_maternity';
  end if;
  if p_reason is null or p_reason not in ('born_here', 'born_elsewhere', 'miscarriage', 'transferred', 'lost', 'other') then
    raise exception 'the maternity record holds a part that cannot be kept' using errcode = '22023', hint = 'mat_part';
  end if;
  update pregnancy
  set status = 'ended', end_reason = p_reason, ended_on = coalesce(p_on, (now() at time zone 'Africa/Kigali')::date),
      updated_by = auth.uid(), updated_at = now()
  where id = p_id and deleted_at is null and status = 'open';
  if not found then
    raise exception 'maternity record not found' using errcode = 'P0002';
  end if;
  insert into audit_event (actor_id, action, entity, entity_id, after)
  values (auth.uid(), 'update', 'pregnancy', p_id, jsonb_build_object('ended', p_reason));
  return pregnancy_json(p_id);
end
$$;
revoke all on function end_pregnancy(uuid, text, date) from public, anon;
grant execute on function end_pregnancy(uuid, text, date) to authenticated;

-- An antenatal contact written on a visit of the woman (p_id null: a new one, numbered by itself).
create or replace function save_anc_contact(p_pregnancy_id uuid, p_encounter_id uuid, p_id uuid, p_details jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_g pregnancy%rowtype;
  v_d jsonb;
  v_at timestamptz;
  v_weeks numeric;
  v_next date;
begin
  if not maternity_writer() then
    raise exception 'not allowed: pregnancies and births are recorded by those the manager allowed'
      using errcode = '42501', hint = 'no_maternity';
  end if;
  select * into v_g from pregnancy where id = p_pregnancy_id and deleted_at is null for update;
  if v_g.id is null then
    raise exception 'maternity record not found' using errcode = 'P0002';
  end if;
  v_d := maternity_details(p_details);
  v_at := coalesce(mat_at(v_d, 'at'), now());
  v_next := mat_day(v_d, 'nextOn');
  v_weeks := coalesce(mat_num(v_d, 'weeks', 1, 45),
                      case when v_g.lmp is not null
                           then round((((v_at at time zone 'Africa/Kigali')::date - v_g.lmp) / 7.0)::numeric, 1) end);
  perform mat_num(v_d, 'weight', 25, 250), mat_num(v_d, 'bpSys', 40, 300), mat_num(v_d, 'bpDia', 20, 200),
          mat_num(v_d, 'fundalHeight', 5, 60), mat_num(v_d, 'fhr', 40, 260), mat_num(v_d, 'hb', 2, 25);
  v_d := v_d - 'at' - 'nextOn' - 'weeks';
  if p_id is null then
    if p_encounter_id is null
       or not exists (select 1 from encounter e where e.id = p_encounter_id and e.deleted_at is null
                        and e.status = 'open' and e.patient_id = v_g.patient_id) then
      raise exception 'visit not found or already closed' using errcode = 'P0002';
    end if;
    insert into anc_contact (pregnancy_id, encounter_id, contact_no, at, weeks, next_on, details, created_by)
    values (p_pregnancy_id, p_encounter_id,
            (select count(*) + 1 from anc_contact where pregnancy_id = p_pregnancy_id and deleted_at is null),
            v_at, v_weeks, v_next, v_d, auth.uid());
  else
    update anc_contact
    set at = v_at, weeks = v_weeks, next_on = v_next, details = v_d, updated_by = auth.uid(), updated_at = now()
    where id = p_id and pregnancy_id = p_pregnancy_id and deleted_at is null;
    if not found then
      raise exception 'maternity record not found' using errcode = 'P0002';
    end if;
  end if;
  return pregnancy_json(p_pregnancy_id);
end
$$;
revoke all on function save_anc_contact(uuid, uuid, uuid, jsonb) from public, anon;
grant execute on function save_anc_contact(uuid, uuid, uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------- the birth
-- A birth as the screens, the registers and the papers read it: the mother, the admission, the
-- birth, each baby, the labour's examinations and the checks after birth.
create or replace function birth_json(p_id uuid)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'id', b.id, 'number', b.number, 'encounterId', b.encounter_id, 'visitReference', e.reference,
    'visitOpen', e.status = 'open',
    'motherId', b.mother_id, 'mother', p.surname || ' ' || p.given_names, 'fileNumber', p.file_number,
    'motherBirthDate', p.birth_date, 'motherPhone', coalesce(p.phone_1, p.phone_2),
    'motherDoc', doc_patient(p.id, e.id)
      || jsonb_build_object('nationalId', p.national_id, 'idNumber', p.id_number, 'maritalStatus', p.marital_status,
                            'occupation', p.occupation, 'province', p.province, 'district', p.district,
                            'sector', p.sector, 'cell', p.cell, 'village', p.village),
    'pregnancyId', b.pregnancy_id,
    'pregnancy', (select jsonb_build_object('number', g.number, 'lmp', g.lmp, 'edd', g.edd, 'details', g.details,
                                            'contacts', (select count(*) from anc_contact c
                                                         where c.pregnancy_id = g.id and c.deleted_at is null))
                  from pregnancy g where g.id = b.pregnancy_id),
    'admittedAt', b.admitted_at, 'admittedLocal', mat_local(b.admitted_at), 'admission', b.admission,
    'status', b.status, 'deliveredAt', b.delivered_at, 'deliveredLocal', mat_local(b.delivered_at),
    'mode', b.mode, 'weeks', b.gest_weeks,
    'attendantId', b.attendant_id, 'attendant', doc_person(b.attendant_id),
    'delivery', b.delivery, 'motherLeft', b.mother_left, 'motherLeftAt', b.mother_left_at,
    'recordedBy', (select full_name from profiles where id = b.created_by),
    'babies', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', n.id, 'number', n.number, 'seq', n.seq, 'patientId', n.patient_id,
               'name', (select bp.surname || ' ' || bp.given_names from patient bp where bp.id = n.patient_id),
               'fileNumber', (select bp.file_number from patient bp where bp.id = n.patient_id),
               'outcome', n.outcome, 'sex', n.sex, 'bornAt', n.born_at, 'bornLocal', mat_local(n.born_at),
               'weightG', n.weight_g, 'lengthCm', n.length_cm, 'headCm', n.head_cm,
               'apgar1', n.apgar1, 'apgar5', n.apgar5, 'apgar10', n.apgar10,
               'details', n.details, 'leftAs', n.left_as, 'leftAt', n.left_at,
               'regNo', n.reg_no, 'regOn', n.reg_on,
               'visits', coalesce((select jsonb_agg(distinct k.visit_no) from postnatal_check k
                                   where k.newborn_id = n.id and k.kind = 'visit' and k.deleted_at is null), '[]'::jsonb)
             ) order by n.seq)
      from newborn n where n.birth_id = b.id and n.deleted_at is null), '[]'::jsonb),
    'exams', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', x.id, 'at', x.at, 'atLocal', mat_local(x.at), 'details', x.details,
               'by', (select full_name from profiles where id = x.created_by)) order by x.at)
      from labour_exam x where x.birth_id = b.id and x.deleted_at is null), '[]'::jsonb),
    'checks', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', k.id, 'newbornId', k.newborn_id, 'kind', k.kind, 'visitNo', k.visit_no,
               'at', k.at, 'atLocal', mat_local(k.at), 'details', k.details, 'encounterId', k.encounter_id,
               'by', (select full_name from profiles where id = k.created_by)) order by k.at)
      from postnatal_check k where k.birth_id = b.id and k.deleted_at is null), '[]'::jsonb),
    'billLines', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', l.id, 'description', l.description, 'quantity', l.quantity,
               'forNewbornId', (select n.id from newborn n
                                where n.patient_id = l.for_patient_id and n.birth_id = b.id and n.deleted_at is null)
             ) order by l.created_at, l.id)
      from invoice_line l where l.invoice_id = i.id and l.deleted_at is null), '[]'::jsonb),
    'billNumber', i.number,
    'billTotal', case when is_manager() or has_perm('reports.finance') then i.total end,
    'insurer', (select py.name from payer py where py.id = i.payer_id and py.type <> 'cash'))
  from birth b
  join encounter e on e.id = b.encounter_id
  join patient p on p.id = b.mother_id
  left join invoice i on i.encounter_id = e.id and i.deleted_at is null
  where b.id = p_id and b.deleted_at is null
$$;
revoke all on function birth_json(uuid) from public, anon, authenticated;

-- May the caller change this birth now? While the visit is open, whoever records births; once it
-- is closed, the manager alone (a mistake found later).
create or replace function birth_open_for(p_birth_id uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from birth b join encounter e on e.id = b.encounter_id
    where b.id = p_birth_id and b.deleted_at is null
      and (is_manager() or (has_perm('maternity.write') and e.status = 'open')))
$$;
revoke all on function birth_open_for(uuid) from public, anon, authenticated;

-- The woman is admitted for the birth, on her open visit: what is known on arrival. The
-- pregnancy followed at the clinic, when there is one, is tied to it.
create or replace function open_birth(p_encounter_id uuid, p_details jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_e encounter%rowtype;
  v_d jsonb;
  v_id uuid;
  v_year integer := extract(year from (now() at time zone 'Africa/Kigali'))::integer;
begin
  if not maternity_writer() then
    raise exception 'not allowed: pregnancies and births are recorded by those the manager allowed'
      using errcode = '42501', hint = 'no_maternity';
  end if;
  v_d := maternity_details(p_details);
  perform mat_num(v_d, 'gravida', 1, 25), mat_num(v_d, 'parity', 0, 25), mat_num(v_d, 'weeks', 16, 45),
          mat_num(v_d, 'ancCount', 0, 30);
  select * into v_e from encounter where id = p_encounter_id and deleted_at is null for update;
  if v_e.id is null or v_e.status <> 'open' then
    raise exception 'visit not found or already closed' using errcode = 'P0002';
  end if;
  if exists (select 1 from birth where encounter_id = p_encounter_id and deleted_at is null) then
    raise exception 'this visit already has a birth record' using errcode = '23505', hint = 'mat_twice';
  end if;
  insert into birth (number, encounter_id, mother_id, pregnancy_id, admitted_at, admission, gest_weeks, created_by)
  values ('DLV-' || v_year || '-' || lpad(next_number('birth', v_year)::text, 6, '0'),
          p_encounter_id, v_e.patient_id,
          (select g.id from pregnancy g where g.patient_id = v_e.patient_id and g.status = 'open' and g.deleted_at is null),
          coalesce(mat_at(v_d, 'admittedAt'), now()), v_d - 'admittedAt', mat_num(v_d, 'weeks', 16, 45), auth.uid())
  returning id into v_id;
  insert into audit_event (actor_id, action, entity, entity_id, after)
  values (auth.uid(), 'create', 'birth', v_id, jsonb_build_object('patient_id', v_e.patient_id));
  return birth_json(v_id);
end
$$;
revoke all on function open_birth(uuid, jsonb) from public, anon;
grant execute on function open_birth(uuid, jsonb) to authenticated;

-- The admission corrected (p_admission) and the birth itself written or corrected (p_delivery:
-- its time, the way of birth, who assisted, and the rest as typed). Either may be null: unchanged.
create or replace function save_birth(p_id uuid, p_admission jsonb, p_delivery jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_b birth%rowtype;
  v_a jsonb;
  v_d jsonb;
  v_at timestamptz;
  v_mode text;
  v_who uuid;
begin
  select * into v_b from birth where id = p_id and deleted_at is null for update;
  if v_b.id is null then
    raise exception 'maternity record not found' using errcode = 'P0002';
  end if;
  if not birth_open_for(p_id) then
    raise exception 'not allowed: pregnancies and births are recorded by those the manager allowed'
      using errcode = '42501', hint = 'no_maternity';
  end if;
  if p_admission is not null and jsonb_typeof(p_admission) <> 'null' then
    v_a := maternity_details(p_admission);
    perform mat_num(v_a, 'gravida', 1, 25), mat_num(v_a, 'parity', 0, 25), mat_num(v_a, 'ancCount', 0, 30);
    update birth
    set admission = v_a - 'admittedAt', admitted_at = coalesce(mat_at(v_a, 'admittedAt'), admitted_at),
        gest_weeks = coalesce(mat_num(v_a, 'weeks', 16, 45), gest_weeks),
        updated_by = auth.uid(), updated_at = now()
    where id = p_id;
  end if;
  if p_delivery is not null and jsonb_typeof(p_delivery) <> 'null' then
    v_d := maternity_details(p_delivery);
    v_at := mat_at(v_d, 'deliveredAt');
    v_mode := v_d ->> 'mode';
    if v_at is null or v_mode is null then
      raise exception 'say when and how the baby was born' using errcode = '22023', hint = 'mat_when_how';
    end if;
    if v_mode not in ('svd', 'vacuum', 'forceps', 'breech', 'cs_planned', 'cs_emergency') then
      raise exception 'the maternity record holds a part that cannot be kept' using errcode = '22023', hint = 'mat_part';
    end if;
    if v_at > now() + interval '10 minutes' then
      raise exception 'the time of birth is in the future' using errcode = '22023', hint = 'mat_future';
    end if;
    perform mat_num(v_d, 'bloodLossMl', 0, 9000);
    v_who := coalesce(nullif(v_d ->> 'attendantId', '')::uuid, v_b.attendant_id, auth.uid());
    if not exists (select 1 from profiles where id = v_who) then
      v_who := auth.uid();
    end if;
    update birth
    set delivery = v_d - 'deliveredAt' - 'mode' - 'attendantId', delivered_at = v_at, mode = v_mode,
        attendant_id = v_who, status = case when status = 'labour' then 'delivered' else status end,
        updated_by = auth.uid(), updated_at = now()
    where id = p_id;
    -- the pregnancy followed at the clinic ends with this birth
    update pregnancy
    set status = 'ended', end_reason = 'born_here', ended_on = (v_at at time zone 'Africa/Kigali')::date,
        updated_by = auth.uid(), updated_at = now()
    where id = v_b.pregnancy_id and status = 'open';
    insert into audit_event (actor_id, action, entity, entity_id, after)
    values (auth.uid(), 'update', 'birth', p_id, jsonb_build_object('delivered_at', v_at, 'mode', v_mode));
  end if;
  return birth_json(p_id);
end
$$;
revoke all on function save_birth(uuid, jsonb, jsonb) from public, anon;
grant execute on function save_birth(uuid, jsonb, jsonb) to authenticated;

-- A baby of this birth written (p_id null: a new one) or corrected. A baby born alive gets its
-- own patient file at once, tied to the mother; a baby born dead gets none.
create or replace function save_newborn(p_birth_id uuid, p_id uuid, p_details jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_b birth%rowtype;
  v_m patient%rowtype;
  v_n newborn%rowtype;
  v_d jsonb;
  v_at timestamptz;
  v_outcome text;
  v_sex text;
  v_seq integer;
  v_patient uuid;
  v_id uuid := p_id;
  v_year integer := extract(year from (now() at time zone 'Africa/Kigali'))::integer;
  v_keys text[] := array['bornAt', 'outcome', 'sex', 'weightG', 'lengthCm', 'headCm', 'apgar1', 'apgar5', 'apgar10'];
begin
  select * into v_b from birth where id = p_birth_id and deleted_at is null for update;
  if v_b.id is null then
    raise exception 'maternity record not found' using errcode = 'P0002';
  end if;
  if not birth_open_for(p_birth_id) then
    raise exception 'not allowed: pregnancies and births are recorded by those the manager allowed'
      using errcode = '42501', hint = 'no_maternity';
  end if;
  if v_b.delivered_at is null then
    raise exception 'say when and how the baby was born' using errcode = '22023', hint = 'mat_when_how';
  end if;
  v_d := maternity_details(p_details);
  v_at := coalesce(mat_at(v_d, 'bornAt'), v_b.delivered_at);
  v_outcome := coalesce(v_d ->> 'outcome', 'alive');
  v_sex := coalesce(v_d ->> 'sex', 'unknown');
  if v_outcome not in ('alive', 'stillborn_fresh', 'stillborn_macerated') or v_sex not in ('female', 'male', 'unknown') then
    raise exception 'the maternity record holds a part that cannot be kept' using errcode = '22023', hint = 'mat_part';
  end if;
  if v_at > now() + interval '10 minutes' then
    raise exception 'the time of birth is in the future' using errcode = '22023', hint = 'mat_future';
  end if;
  if v_id is null then
    select coalesce(max(seq), 0) + 1 into v_seq from newborn where birth_id = p_birth_id and deleted_at is null;
    if v_seq > 6 then
      raise exception 'the maternity record holds a part that cannot be kept' using errcode = '22023', hint = 'mat_part';
    end if;
    insert into newborn (number, birth_id, seq, outcome, sex, born_at, weight_g, length_cm, head_cm,
                         apgar1, apgar5, apgar10, details, created_by)
    values ('BIR-' || v_year || '-' || lpad(next_number('newborn', v_year)::text, 6, '0'),
            p_birth_id, v_seq, v_outcome, v_sex, v_at,
            mat_num(v_d, 'weightG', 200, 7000)::integer, mat_num(v_d, 'lengthCm', 20, 70), mat_num(v_d, 'headCm', 15, 50),
            mat_num(v_d, 'apgar1', 0, 10)::smallint, mat_num(v_d, 'apgar5', 0, 10)::smallint,
            mat_num(v_d, 'apgar10', 0, 10)::smallint, v_d - v_keys, auth.uid())
    returning id into v_id;
  else
    update newborn
    set outcome = v_outcome, sex = v_sex, born_at = v_at,
        weight_g = mat_num(v_d, 'weightG', 200, 7000)::integer, length_cm = mat_num(v_d, 'lengthCm', 20, 70),
        head_cm = mat_num(v_d, 'headCm', 15, 50), apgar1 = mat_num(v_d, 'apgar1', 0, 10)::smallint,
        apgar5 = mat_num(v_d, 'apgar5', 0, 10)::smallint, apgar10 = mat_num(v_d, 'apgar10', 0, 10)::smallint,
        details = v_d - v_keys, updated_by = auth.uid(), updated_at = now()
    where id = v_id and birth_id = p_birth_id and deleted_at is null;
    if not found then
      raise exception 'maternity record not found' using errcode = 'P0002';
    end if;
  end if;
  select * into v_n from newborn where id = v_id;
  if v_n.outcome = 'alive' and v_n.patient_id is null then
    select * into v_m from patient where id = v_b.mother_id;
    insert into patient (surname, given_names, sex, birth_date, age_estimated, no_national_id,
                         phone_1, province, district, sector, cell, village,
                         emergency_name, emergency_phone, guardian_patient_id, notes)
    values ('Baby of', trim(v_m.surname || ' ' || v_m.given_names) || case when v_n.seq > 1 then ' (' || v_n.seq || ')' else '' end,
            v_n.sex::sex, (v_n.born_at at time zone 'Africa/Kigali')::date, false, 'child',
            v_m.phone_1, v_m.province, v_m.district, v_m.sector, v_m.cell, v_m.village,
            trim(v_m.surname || ' ' || v_m.given_names), coalesce(v_m.phone_1, v_m.phone_2), v_m.id,
            'Born at the clinic · ' || v_n.number)
    returning id into v_patient;
    update newborn set patient_id = v_patient where id = v_id;
    insert into audit_event (actor_id, action, entity, entity_id, after)
    values (auth.uid(), 'create', 'patient', v_patient,
            jsonb_build_object('born_here', v_n.number, 'mother_id', v_m.id));
  elsif v_n.patient_id is not null then
    -- the file follows a correction of the sex or of the day of birth
    update patient set sex = v_n.sex::sex, birth_date = (v_n.born_at at time zone 'Africa/Kigali')::date
    where id = v_n.patient_id and deleted_at is null;
  end if;
  insert into audit_event (actor_id, action, entity, entity_id, after)
  values (auth.uid(), case when p_id is null then 'create' else 'update' end::audit_action, 'newborn', v_id,
          jsonb_build_object('birth_id', p_birth_id, 'outcome', v_outcome, 'weight_g', v_n.weight_g));
  return birth_json(p_birth_id);
end
$$;
revoke all on function save_newborn(uuid, uuid, jsonb) from public, anon;
grant execute on function save_newborn(uuid, uuid, jsonb) to authenticated;

-- An examination during labour, written (p_id null) or corrected.
create or replace function save_labour_exam(p_birth_id uuid, p_id uuid, p_details jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_d jsonb;
  v_at timestamptz;
begin
  if not exists (select 1 from birth where id = p_birth_id and deleted_at is null) then
    raise exception 'maternity record not found' using errcode = 'P0002';
  end if;
  if not birth_open_for(p_birth_id) then
    raise exception 'not allowed: pregnancies and births are recorded by those the manager allowed'
      using errcode = '42501', hint = 'no_maternity';
  end if;
  v_d := maternity_details(p_details);
  v_at := coalesce(mat_at(v_d, 'at'), now());
  perform mat_num(v_d, 'dilation', 0, 10), mat_num(v_d, 'contractions', 0, 10), mat_num(v_d, 'fhr', 40, 260),
          mat_num(v_d, 'pulse', 20, 250), mat_num(v_d, 'bpSys', 40, 300), mat_num(v_d, 'bpDia', 20, 200),
          mat_num(v_d, 'temp', 30, 45);
  if v_d - 'at' = '{}'::jsonb then
    raise exception 'nothing is written on this line' using errcode = '22023', hint = 'mat_empty';
  end if;
  if p_id is null then
    insert into labour_exam (birth_id, at, details, created_by) values (p_birth_id, v_at, v_d - 'at', auth.uid());
  else
    update labour_exam set at = v_at, details = v_d - 'at', updated_by = auth.uid(), updated_at = now()
    where id = p_id and birth_id = p_birth_id and deleted_at is null;
    if not found then
      raise exception 'maternity record not found' using errcode = 'P0002';
    end if;
  end if;
  return birth_json(p_birth_id);
end
$$;
revoke all on function save_labour_exam(uuid, uuid, jsonb) from public, anon;
grant execute on function save_labour_exam(uuid, uuid, jsonb) to authenticated;

-- A check after the birth, for the mother (p_newborn_id null) or for one baby:
--   'round'    a round of the first hours (during the birth's visit);
--   'leaving'  the check before leaving, with how they leave: home, transferred or died;
--   'visit'    a visit after birth (1: day 3 · 2: day 7 to 14 · 3: 6 weeks), on a later visit of
--              the mother or of the baby (p_encounter_id).
create or replace function save_postnatal_check(p_birth_id uuid, p_newborn_id uuid, p_id uuid, p_kind text,
                                                p_encounter_id uuid, p_details jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_b birth%rowtype;
  v_d jsonb;
  v_at timestamptz;
  v_no smallint;
  v_left text;
begin
  select * into v_b from birth where id = p_birth_id and deleted_at is null for update;
  if v_b.id is null
     or (p_newborn_id is not null
         and not exists (select 1 from newborn where id = p_newborn_id and birth_id = p_birth_id and deleted_at is null)) then
    raise exception 'maternity record not found' using errcode = 'P0002';
  end if;
  if p_kind is null or p_kind not in ('round', 'leaving', 'visit') then
    raise exception 'the maternity record holds a part that cannot be kept' using errcode = '22023', hint = 'mat_part';
  end if;
  if p_kind = 'visit' then
    -- a visit after birth is written on the open visit of the mother or of the baby
    if not maternity_writer() then
      raise exception 'not allowed: pregnancies and births are recorded by those the manager allowed'
        using errcode = '42501', hint = 'no_maternity';
    end if;
    if p_id is null and not exists (
         select 1 from encounter e
         where e.id = p_encounter_id and e.deleted_at is null and e.status = 'open'
           and e.patient_id in (v_b.mother_id, (select patient_id from newborn where id = p_newborn_id))) then
      raise exception 'visit not found or already closed' using errcode = 'P0002';
    end if;
  elsif not birth_open_for(p_birth_id) then
    raise exception 'not allowed: pregnancies and births are recorded by those the manager allowed'
      using errcode = '42501', hint = 'no_maternity';
  end if;
  v_d := maternity_details(p_details);
  v_at := coalesce(mat_at(v_d, 'at'), now());
  v_no := mat_num(v_d, 'visitNo', 1, 3)::smallint;
  v_left := v_d ->> 'leftAs';
  perform mat_num(v_d, 'temp', 30, 45), mat_num(v_d, 'pulse', 20, 250), mat_num(v_d, 'bpSys', 40, 300),
          mat_num(v_d, 'bpDia', 20, 200), mat_num(v_d, 'breathing', 5, 150), mat_num(v_d, 'weightG', 200, 9000);
  if p_kind = 'visit' and v_no is null then
    raise exception 'the maternity record holds a part that cannot be kept' using errcode = '22023', hint = 'mat_part';
  end if;
  if p_kind = 'leaving' and (v_left is null or v_left not in ('home', 'transferred', 'died')) then
    raise exception 'say how the mother or the baby leaves' using errcode = '22023', hint = 'mat_left';
  end if;
  if v_d - 'at' - 'visitNo' = '{}'::jsonb then
    raise exception 'nothing is written on this line' using errcode = '22023', hint = 'mat_empty';
  end if;
  if p_id is null then
    insert into postnatal_check (birth_id, newborn_id, kind, visit_no, encounter_id, at, details, created_by)
    values (p_birth_id, p_newborn_id, p_kind, case when p_kind = 'visit' then v_no end,
            case when p_kind = 'visit' then p_encounter_id else v_b.encounter_id end,
            v_at, v_d - 'at' - 'visitNo', auth.uid());
  else
    update postnatal_check
    set at = v_at, details = v_d - 'at' - 'visitNo', visit_no = case when kind = 'visit' then v_no end,
        updated_by = auth.uid(), updated_at = now()
    where id = p_id and birth_id = p_birth_id and kind = p_kind and deleted_at is null
      and newborn_id is not distinct from p_newborn_id;
    if not found then
      raise exception 'maternity record not found' using errcode = 'P0002';
    end if;
  end if;
  if p_kind = 'leaving' then
    if p_newborn_id is null then
      update birth set mother_left = v_left, mother_left_at = v_at, updated_by = auth.uid(), updated_at = now()
      where id = p_birth_id;
      if v_left = 'died' then
        update patient set flags = flags || '{"deceased": true}'::jsonb
        where id = v_b.mother_id and deleted_at is null;
      end if;
    else
      update newborn set left_as = v_left, left_at = v_at, updated_by = auth.uid(), updated_at = now()
      where id = p_newborn_id;
      if v_left = 'died' then
        update patient set flags = flags || '{"deceased": true}'::jsonb
        where id = (select patient_id from newborn where id = p_newborn_id) and deleted_at is null;
      end if;
    end if;
    -- everyone of this birth has left: the birth is closed
    update birth b set status = 'closed'
    where b.id = p_birth_id and b.status = 'delivered' and b.mother_left is not null
      and not exists (select 1 from newborn n where n.birth_id = b.id and n.deleted_at is null
                        and n.outcome = 'alive' and n.left_as is null);
    insert into audit_event (actor_id, action, entity, entity_id, after)
    values (auth.uid(), 'update', 'birth', p_birth_id,
            jsonb_build_object('left', v_left, 'newborn_id', p_newborn_id));
  end if;
  return birth_json(p_birth_id);
end
$$;
revoke all on function save_postnatal_check(uuid, uuid, uuid, text, uuid, jsonb) from public, anon;
grant execute on function save_postnatal_check(uuid, uuid, uuid, text, uuid, jsonb) to authenticated;

-- The number the civil registry gave the child, kept on the record (empty: taken off).
create or replace function set_newborn_registration(p_newborn_id uuid, p_number text, p_on date)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_birth uuid;
begin
  if not maternity_writer() then
    raise exception 'not allowed: pregnancies and births are recorded by those the manager allowed'
      using errcode = '42501', hint = 'no_maternity';
  end if;
  if length(coalesce(p_number, '')) > 40 then
    raise exception 'the maternity record holds a part that cannot be kept' using errcode = '22023', hint = 'mat_part';
  end if;
  update newborn
  set reg_no = nullif(trim(coalesce(p_number, '')), ''),
      reg_on = case when nullif(trim(coalesce(p_number, '')), '') is null then null
                    else coalesce(p_on, (now() at time zone 'Africa/Kigali')::date) end,
      updated_by = auth.uid(), updated_at = now()
  where id = p_newborn_id and deleted_at is null
  returning birth_id into v_birth;
  if v_birth is null then
    raise exception 'maternity record not found' using errcode = 'P0002';
  end if;
  return birth_json(v_birth);
end
$$;
revoke all on function set_newborn_registration(uuid, text, date) from public, anon;
grant execute on function set_newborn_registration(uuid, text, date) to authenticated;

-- Which lines of the mother's bill are for this baby (the others it was marked on are freed).
create or replace function set_newborn_bill_lines(p_newborn_id uuid, p_line_ids uuid[])
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_n newborn%rowtype;
  v_invoice uuid;
  v_ids uuid[] := coalesce(p_line_ids, '{}'::uuid[]);
begin
  select * into v_n from newborn where id = p_newborn_id and deleted_at is null;
  if v_n.id is null or v_n.patient_id is null then
    raise exception 'maternity record not found' using errcode = 'P0002';
  end if;
  if not birth_open_for(v_n.birth_id) then
    raise exception 'not allowed: pregnancies and births are recorded by those the manager allowed'
      using errcode = '42501', hint = 'no_maternity';
  end if;
  select i.id into v_invoice
  from birth b join invoice i on i.encounter_id = b.encounter_id and i.deleted_at is null
  where b.id = v_n.birth_id;
  update invoice_line set for_patient_id = null
  where invoice_id = v_invoice and for_patient_id = v_n.patient_id and not (id = any (v_ids));
  update invoice_line set for_patient_id = v_n.patient_id
  where invoice_id = v_invoice and deleted_at is null and id = any (v_ids);
  return birth_json(v_n.birth_id);
end
$$;
revoke all on function set_newborn_bill_lines(uuid, uuid[]) from public, anon;
grant execute on function set_newborn_bill_lines(uuid, uuid[]) to authenticated;

-- ---------------------------------------------------------------- for the screens
-- What a visit shows of maternity: the woman's pregnancy being followed, the birth of this visit,
-- a birth of the last ten weeks (the visits after birth), and for a baby born here its birth.
-- null for someone who does not record births.
create or replace function visit_maternity(p_encounter_id uuid)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'patientId', e.patient_id, 'sex', p.sex, 'birthDate', p.birth_date,
    'visitOpen', e.status = 'open',
    'pregnancy', (select pregnancy_json(g.id) from pregnancy g
                  where g.patient_id = e.patient_id and g.status = 'open' and g.deleted_at is null),
    'birth', (select birth_json(b.id) from birth b where b.encounter_id = e.id and b.deleted_at is null),
    'recent', (select birth_json(b.id) from birth b
               where b.mother_id = e.patient_id and b.deleted_at is null and b.encounter_id <> e.id
                 and b.delivered_at > now() - interval '70 days'
               order by b.delivered_at desc limit 1),
    'bornHere', (select jsonb_build_object('newbornId', n.id, 'birth', birth_json(n.birth_id))
                 from newborn n where n.patient_id = e.patient_id and n.deleted_at is null))
  from encounter e join patient p on p.id = e.patient_id
  where e.id = p_encounter_id and e.deleted_at is null and maternity_writer()
$$;
revoke all on function visit_maternity(uuid) from public, anon;
grant execute on function visit_maternity(uuid) to authenticated;

-- The Maternity page: the women in labour, the mothers and babies after birth still at the
-- clinic, the pregnancies followed, and the babies born in the last ten weeks (their visits
-- after birth, done or due).
create or replace function maternity_board()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select case when not maternity_writer() then null else jsonb_build_object(
    'births', coalesce((
      select jsonb_agg(birth_json(b.id) order by b.admitted_at)
      from birth b join encounter e on e.id = b.encounter_id
      where b.deleted_at is null and b.status <> 'closed' and e.status = 'open'), '[]'::jsonb),
    'pregnancies', coalesce((
      select jsonb_agg(pregnancy_json(g.id) order by g.edd nulls last)
      from (select id, edd from pregnancy where status = 'open' and deleted_at is null
            order by edd nulls last limit 500) g), '[]'::jsonb),
    'babies', coalesce((
      select jsonb_agg(jsonb_build_object(
               'newbornId', n.id, 'number', n.number, 'patientId', n.patient_id,
               'name', bp.surname || ' ' || bp.given_names, 'fileNumber', bp.file_number,
               'bornAt', n.born_at, 'sex', n.sex, 'weightG', n.weight_g, 'leftAs', n.left_as,
               'mother', mp.surname || ' ' || mp.given_names, 'motherId', b.mother_id,
               'phone', coalesce(mp.phone_1, mp.phone_2),
               'visits', coalesce((select jsonb_agg(distinct k.visit_no) from postnatal_check k
                                   where k.newborn_id = n.id and k.kind = 'visit' and k.deleted_at is null), '[]'::jsonb)
             ) order by n.born_at desc)
      from newborn n
      join birth b on b.id = n.birth_id and b.deleted_at is null
      join patient bp on bp.id = n.patient_id
      join patient mp on mp.id = b.mother_id
      where n.deleted_at is null and n.outcome = 'alive' and coalesce(n.left_as, 'home') = 'home'
        and n.born_at > now() - interval '70 days'), '[]'::jsonb)) end
$$;
revoke all on function maternity_board() from public, anon;
grant execute on function maternity_board() to authenticated;

-- The births of a period (Kigali days of the birth), newest first, each with its babies: the two
-- registers and every figure are read from it. For the manager and those who record births.
create or replace function maternity_register(p_from date, p_to date)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(birth_json(x.id) order by x.delivered_at desc), '[]'::jsonb)
  from (
    select b.id, b.delivered_at
    from birth b
    where b.deleted_at is null and b.delivered_at is not null and maternity_writer()
      and (b.delivered_at at time zone 'Africa/Kigali')::date between p_from and p_to
    order by b.delivered_at desc
    limit 3000
  ) x
$$;
revoke all on function maternity_register(date, date) from public, anon;
grant execute on function maternity_register(date, date) to authenticated;

-- The antenatal contacts of a period, newest first: one line per contact with its pregnancy.
create or replace function anc_register(p_from date, p_to date)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(x.j order by x.at desc), '[]'::jsonb)
  from (
    select c.at,
           jsonb_build_object(
             'id', c.id, 'no', c.contact_no, 'at', c.at, 'weeks', c.weeks, 'nextOn', c.next_on,
             'details', c.details, 'by', (select full_name from profiles where id = c.created_by),
             'pregnancy', g.number, 'lmp', g.lmp, 'edd', g.edd, 'pregnancyDetails', g.details,
             'patientId', g.patient_id, 'patient', p.surname || ' ' || p.given_names,
             'fileNumber', p.file_number, 'birthDate', p.birth_date,
             'phone', coalesce(p.phone_1, p.phone_2)) as j
    from anc_contact c
    join pregnancy g on g.id = c.pregnancy_id and g.deleted_at is null
    join patient p on p.id = g.patient_id
    where c.deleted_at is null and maternity_writer()
      and (c.at at time zone 'Africa/Kigali')::date between p_from and p_to
    order by c.at desc
    limit 5000
  ) x
$$;
revoke all on function anc_register(date, date) from public, anon;
grant execute on function anc_register(date, date) to authenticated;

-- On a patient's file: for a baby born at the clinic, its birth and its mother; for a mother, her
-- children born at the clinic. For whoever may read patient files (names and dates, no clinical words).
create or replace function patient_family(p_patient_id uuid)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select case when not has_perm('patient.read') then null else jsonb_build_object(
    'born', (select jsonb_build_object(
                      'newbornId', n.id, 'number', n.number, 'birthId', n.birth_id, 'bornAt', n.born_at,
                      'weightG', n.weight_g, 'regNo', n.reg_no,
                      'motherId', b.mother_id, 'mother', mp.surname || ' ' || mp.given_names,
                      'motherFileNumber', mp.file_number)
             from newborn n join birth b on b.id = n.birth_id join patient mp on mp.id = b.mother_id
             where n.patient_id = p_patient_id and n.deleted_at is null and b.deleted_at is null),
    'children', coalesce((
      select jsonb_agg(jsonb_build_object(
               'newbornId', n.id, 'number', n.number, 'birthId', n.birth_id, 'bornAt', n.born_at,
               'outcome', n.outcome, 'sex', n.sex, 'weightG', n.weight_g,
               'patientId', n.patient_id,
               'name', (select bp.surname || ' ' || bp.given_names from patient bp where bp.id = n.patient_id),
               'fileNumber', (select bp.file_number from patient bp where bp.id = n.patient_id)) order by n.born_at desc)
      from newborn n join birth b on b.id = n.birth_id
      where b.mother_id = p_patient_id and n.deleted_at is null and b.deleted_at is null), '[]'::jsonb),
    'mayOpen', maternity_writer()) end
$$;
revoke all on function patient_family(uuid) from public, anon;
grant execute on function patient_family(uuid) to authenticated;

-- One birth, for the papers printed again from a file or a register.
create or replace function birth_record(p_birth_id uuid)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select birth_json(b.id) from birth b where b.id = p_birth_id and b.deleted_at is null and maternity_writer()
$$;
revoke all on function birth_record(uuid) from public, anon;
grant execute on function birth_record(uuid) to authenticated;

-- ---------------------------------------------------------------- the mark for the screens
create or replace function my_permissions()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(p), '[]'::jsonb)
         || '["@reports.finance", "@orders.unlisted", "@lab.print_result", "@visit.transfer", "@transfer.forms", "@transfer.more", "@maternity"]'::jsonb
  from unnest(managed_permissions()) as p
  where has_perm(p)
$$;
revoke all on function my_permissions() from public, anon;
grant execute on function my_permissions() to authenticated;
