-- 0220 · The ICD-10 list uploaded like the medicine lists, and diagnosis codes as favourites.
-- The owner (2026-12-01): "let me hope that ICD-10 and ICD-11, when they have a list, I am able to
-- upload it like I do for the current lists for medicines; and I want to know if for them also
-- add to favourites works".
--   * dx_code_list: one version per upload of the list of diagnosis codes the doctors choose from
--     (ICD-10 today). The list in use is the one marked 'current'; with none, the app uses the
--     list that came with it (the Rwanda ICD-10 subset, 6,518 codes). Earlier lists are kept.
--     The codes are one document: [[code, words, chapter index or null], ...] with the chapter
--     headings beside it, as the app reads the whole list at once to search it.
--   * dx_code_list_current(system): the list in use, for whoever is signed in (null: none).
--   * dx_code_lists(): the lists without their codes, for the page that uploads them.
--   * use_dx_code_list(system, name, chapters, codes): the upload (the manager, or whoever keeps
--     the catalogue). Every code is checked again here; one wrong row refuses the list.
--   * restore_dx_code_list(system): back to the list that came with the app.
--   * ICD-11 has no list to upload: it is searched at WHO, always in its latest release.
--   * Favourites (0217) get two more lists: 'icd10' (the code) and 'icd11' (the code, a space
--     and its title, as WHO's list is not kept here).
-- A code already saved on a diagnosis never changes with a new list: it is kept as written.

create table if not exists dx_code_list (
  id uuid primary key default gen_random_uuid(),
  system text not null check (system in ('icd10')),
  name text not null check (length(name) between 1 and 120),
  chapters jsonb not null default '[]'::jsonb,
  codes jsonb not null,
  rows integer not null check (rows > 0),
  status text not null default 'current' check (status in ('current', 'past')),
  uploaded_by uuid references profiles (id),
  uploaded_at timestamptz not null default now(),
  replaced_at timestamptz
);
comment on table dx_code_list is 'The uploaded lists of diagnosis codes (ICD-10), one version per upload; none current = the list that came with the app (0220).';
create unique index if not exists dx_code_list_one_current on dx_code_list (system) where status = 'current';
alter table dx_code_list enable row level security;
revoke all on dx_code_list from anon, authenticated;

create or replace function dx_code_list_current(p_system text)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'id', l.id, 'name', l.name, 'rows', l.rows, 'uploadedAt', l.uploaded_at,
    'chapters', l.chapters, 'codes', l.codes)
  from dx_code_list l
  where l.system = p_system and l.status = 'current'
    and exists (select 1 from profiles p where p.id = auth.uid() and p.deleted_at is null and p.active)
$$;
revoke all on function dx_code_list_current(text) from public, anon;
grant execute on function dx_code_list_current(text) to authenticated;

create or replace function dx_code_lists()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', l.id, 'system', l.system, 'name', l.name, 'rows', l.rows,
    'uploadedAt', l.uploaded_at, 'uploadedBy', p.full_name, 'status', l.status,
    'replacedAt', l.replaced_at)
    order by (l.status = 'current') desc, l.uploaded_at desc), '[]'::jsonb)
  from dx_code_list l
  left join profiles p on p.id = l.uploaded_by
  where is_manager() or has_perm('catalogue.read')
$$;
revoke all on function dx_code_lists() from public, anon;
grant execute on function dx_code_lists() to authenticated;

create or replace function use_dx_code_list(p_system text, p_name text, p_chapters jsonb, p_codes jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_name text := nullif(regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g'), '');
  v_chapters jsonb := coalesce(p_chapters, '[]'::jsonb);
  v_n integer;
  v_bad integer;
  v_dup text;
begin
  if not (is_manager() or has_perm('catalogue.write')) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if coalesce(p_system, '') <> 'icd10' then
    raise exception 'this kind of list is not one that is uploaded' using errcode = '22023';
  end if;
  if v_name is null or length(v_name) > 120 then
    raise exception 'give the list a name' using errcode = '22023';
  end if;
  if p_codes is null or jsonb_typeof(p_codes) <> 'array' or jsonb_array_length(p_codes) = 0 then
    raise exception 'the list has no rows' using errcode = '22023';
  end if;
  v_n := jsonb_array_length(p_codes);
  if v_n > 30000 then
    raise exception 'the list has too many rows' using errcode = '22023';
  end if;
  if jsonb_typeof(v_chapters) <> 'array' or jsonb_array_length(v_chapters) > 400
     or exists (select 1 from jsonb_array_elements(v_chapters) c
                where jsonb_typeof(c) <> 'string' or length(c #>> '{}') not between 1 and 200) then
    raise exception 'the headings of the list are not as expected' using errcode = '22023';
  end if;
  -- every row again: a code of ICD-10 (a letter, two digits, then up to four after a point),
  -- its words, and the heading it sits under (or none)
  select min(x.n) into v_bad
  from jsonb_array_elements(p_codes) with ordinality as x(r, n)
  where jsonb_typeof(x.r) <> 'array'
     or coalesce(x.r ->> 0, '') !~ '^[A-Z][0-9][0-9](\.[0-9A-Z]{1,4})?$'
     or length(trim(coalesce(x.r ->> 1, ''))) not between 1 and 300
     or (jsonb_typeof(x.r -> 2) is not null and jsonb_typeof(x.r -> 2) not in ('null', 'number'))
     or (jsonb_typeof(x.r -> 2) = 'number'
         and ((x.r ->> 2)::numeric < 0 or (x.r ->> 2)::numeric >= jsonb_array_length(v_chapters)));
  if v_bad is not null then
    raise exception 'row % of the list is not a diagnosis code with its words', v_bad using errcode = '22023';
  end if;
  select x.r ->> 0 into v_dup
  from jsonb_array_elements(p_codes) as x(r)
  group by x.r ->> 0 having count(*) > 1
  limit 1;
  if v_dup is not null then
    raise exception 'the code % is in the list twice', v_dup using errcode = '22023';
  end if;

  update dx_code_list set status = 'past', replaced_at = now()
  where system = p_system and status = 'current';
  insert into dx_code_list (system, name, chapters, codes, rows, uploaded_by)
  values (p_system, v_name, v_chapters, p_codes, v_n, auth.uid());
  return dx_code_lists();
end
$$;
revoke all on function use_dx_code_list(text, text, jsonb, jsonb) from public, anon;
grant execute on function use_dx_code_list(text, text, jsonb, jsonb) to authenticated;

create or replace function restore_dx_code_list(p_system text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
begin
  if not (is_manager() or has_perm('catalogue.write')) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update dx_code_list set status = 'past', replaced_at = now()
  where system = p_system and status = 'current';
  return dx_code_lists();
end
$$;
revoke all on function restore_dx_code_list(text) from public, anon;
grant execute on function restore_dx_code_list(text) to authenticated;

-- ---------------------------------------------------------------- favourites: diagnosis codes
alter table staff_favorite drop constraint if exists staff_favorite_list_check;
alter table staff_favorite add constraint staff_favorite_list_check
  check (list in ('medicine', 'test', 'treatment', 'icd10', 'icd11'));
comment on table staff_favorite is 'The lines a person marked as favourites in a picker (medicines, tests, treatments, diagnosis codes): theirs alone (0217, 0220).';

create or replace function set_favorite(p_list text, p_value text, p_on boolean)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_value text := trim(coalesce(p_value, ''));
begin
  if v_me is null or not exists (select 1 from profiles where id = v_me and deleted_at is null and active) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if coalesce(p_list, '') not in ('medicine', 'test', 'treatment', 'icd10', 'icd11') then
    raise exception 'unknown list of favourites' using errcode = '22023';
  end if;
  if v_value = '' or length(v_value) > 200 then
    raise exception 'choose the line to keep as a favourite' using errcode = '22023';
  end if;
  if coalesce(p_on, true) then
    if not exists (select 1 from staff_favorite where profile_id = v_me and list = p_list and value = v_value)
       and (select count(*) from staff_favorite where profile_id = v_me and list = p_list) >= 40 then
      raise exception 'you already have 40 favourites in this list: remove one first'
        using errcode = '22023', hint = 'favourites_full';
    end if;
    insert into staff_favorite (profile_id, list, value) values (v_me, p_list, v_value)
    on conflict do nothing;
  else
    delete from staff_favorite where profile_id = v_me and list = p_list and value = v_value;
  end if;
  return my_favorites();
end
$$;
revoke all on function set_favorite(text, text, boolean) from public, anon;
grant execute on function set_favorite(text, text, boolean) to authenticated;
