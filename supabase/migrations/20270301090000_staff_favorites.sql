-- 0217 · Favourites in the lists a clinician chooses from. The owner (2026-12-01): "when he drops
-- down the list and he finds a medicine, treatment, test or medical act he may right click on it
-- and add it to the favourites, and also remove it; those he adds are listed below the drop-down,
-- so that he just clicks one and it is added".
--   * staff_favorite: one row per person, list and line. The lists: 'medicine' (the medicine
--     pickers), 'test' (tests and exams), 'treatment' (treatments and medical acts). The value is
--     the picker's own value of the line (an item or service id, or the code of a line of an
--     official list), so a line that leaves the list simply stops showing.
--   * my_favorites(): the person's own, { medicine: [...], test: [...], treatment: [...] }, in
--     the order they were added.
--   * set_favorite(list, value, on): adds or removes one; at most 40 per list.
-- Each person sees and changes only their own; nothing here touches a patient or a price.

create table if not exists staff_favorite (
  profile_id uuid not null references profiles (id) on delete cascade,
  list text not null check (list in ('medicine', 'test', 'treatment')),
  value text not null check (length(value) between 1 and 200),
  created_at timestamptz not null default now(),
  primary key (profile_id, list, value)
);
comment on table staff_favorite is 'The lines a person marked as favourites in a picker (medicines, tests, treatments): theirs alone (0217).';
alter table staff_favorite enable row level security;
revoke all on staff_favorite from anon, authenticated;

create or replace function my_favorites()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_object_agg(x.list, x.vals), '{}'::jsonb)
  from (
    select f.list, jsonb_agg(f.value order by f.created_at, f.value) as vals
    from staff_favorite f
    where f.profile_id = auth.uid()
    group by f.list
  ) x
$$;
revoke all on function my_favorites() from public, anon;
grant execute on function my_favorites() to authenticated;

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
  if coalesce(p_list, '') not in ('medicine', 'test', 'treatment') then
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
