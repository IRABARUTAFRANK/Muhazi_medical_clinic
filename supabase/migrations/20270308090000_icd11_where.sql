-- 0226 · The fetch of the whole ICD-11 list stopped at once on the clinic's database with
-- "DELETE requires a WHERE clause". The hosted database refuses any UPDATE or DELETE that names
-- no row when it is asked through its API (a guard against wiping a table by mistake); the
-- functions of 0222 emptied the list of entries still to read with a bare DELETE and wrote the
-- one row of icd11_state with a bare UPDATE. The test database has no such guard, so the checks
-- passed. The same guard had already refused, without a word, the note "WHO was asked on …":
-- that is why the page said "Not asked yet".
-- Every such statement now names its rows. Nothing else changes in what the functions do,
-- except this, asked by the owner the same day ("nothing must stay in the database for no
-- reason"): when the whole list of a new WHO version is kept, every code of an earlier version
-- goes — those of the old whole list AND those kept only from a search — with the answers kept
-- from that version. A code already written on a patient's diagnosis is never touched.

create or replace function icd11_note_check(p_latest text, p_url text default null, p_error text default null)
returns void
language sql security definer set search_path = public
as $$
  update icd11_state set
    latest_release = coalesce(nullif(trim(p_latest), ''), latest_release),
    checked_at = case when nullif(trim(p_latest), '') is not null then now() else checked_at end,
    function_url = coalesce(nullif(trim(p_url), ''), function_url),
    sync_error = nullif(left(trim(coalesce(p_error, '')), 300), '')
  where id
$$;

create or replace function icd11_sync_begin(p_release text)
returns text
language plpgsql security definer set search_path = public
as $$
declare
  v_state icd11_state%rowtype;
begin
  if coalesce(p_release, '') !~ '^[0-9]{4}-[0-9]{2}$' then
    raise exception 'not a version of the list' using errcode = '22023';
  end if;
  select * into v_state from icd11_state where id for update;
  if v_state.release = p_release and v_state.sync_release is null then return 'upToDate'; end if;
  if v_state.sync_release is distinct from p_release then
    delete from icd11_frontier where true;
    update icd11_state set sync_release = p_release, sync_started_at = now(), sync_at = now(), sync_error = null
    where id;
    return 'roots';
  end if;
  if not exists (select 1 from icd11_frontier) then return 'roots'; end if;
  return 'go';
end
$$;

create or replace function icd11_sync_save(p_release text, p_done jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_pending integer;
  v_complete boolean := false;
begin
  if not exists (select 1 from icd11_state where sync_release = p_release) then
    return jsonb_build_object('pending', 0, 'complete', false, 'stale', true);
  end if;
  if p_done is not null and jsonb_typeof(p_done) = 'array' then
    insert into icd11_code (code, title_en, title_fr, terms, chapter, release, whole, hay)
    select distinct on (code) code, title_en, title_fr, terms, chapter, p_release, true,
           icd11_hay(code, title_en, title_fr, terms)
    from (
      select upper(trim(r ->> 'code')) as code,
             left(nullif(trim(r ->> 'titleEn'), ''), 400) as title_en,
             left(nullif(trim(r ->> 'titleFr'), ''), 400) as title_fr,
             left(nullif(trim(r ->> 'terms'), ''), 4000) as terms,
             left(nullif(trim(r ->> 'chapter'), ''), 200) as chapter
      from jsonb_array_elements(p_done) r
    ) x
    where code ~ '^[0-9A-Z][0-9A-Z.&/]{1,39}$' and coalesce(title_en, title_fr) is not null
    order by code
    on conflict (code) do update set
      title_en = coalesce(excluded.title_en, icd11_code.title_en),
      title_fr = coalesce(excluded.title_fr, icd11_code.title_fr),
      terms = coalesce(excluded.terms, icd11_code.terms),
      chapter = coalesce(excluded.chapter, icd11_code.chapter),
      release = excluded.release, whole = true,
      hay = icd11_hay(icd11_code.code, coalesce(excluded.title_en, icd11_code.title_en),
        coalesce(excluded.title_fr, icd11_code.title_fr), coalesce(excluded.terms, icd11_code.terms)),
      updated_at = now();
    insert into icd11_frontier (uri, chapter)
    select distinct on (u) u, left(nullif(trim(r ->> 'chapter'), ''), 200)
    from jsonb_array_elements(p_done) r, jsonb_array_elements_text(coalesce(r -> 'children', '[]'::jsonb)) u
    where u ~ '^https?://id\.who\.int/icd/release/11/' and length(u) < 300
    order by u
    on conflict do nothing;
    update icd11_frontier set done = true
    where uri in (select r ->> 'uri' from jsonb_array_elements(p_done) r);
  end if;
  select count(*) into v_pending from icd11_frontier where not done;
  if v_pending = 0 and exists (select 1 from icd11_frontier) then
    v_complete := true;
    -- the list of this version is whole: nothing of an earlier version stays
    delete from icd11_code where release is distinct from p_release;
    delete from icd11_query where release is distinct from p_release;
    update icd11_state set release = p_release, complete_at = now(), sync_release = null, sync_at = now()
    where id;
    delete from icd11_frontier where true;
  else
    update icd11_state set sync_at = now() where id;
  end if;
  return jsonb_build_object('pending', v_pending, 'complete', v_complete,
    'kept', (select count(*) from icd11_code where whole and release = p_release));
end
$$;

create or replace function icd11_cron()
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_state icd11_state%rowtype;
begin
  select * into v_state from icd11_state where id;
  if v_state.function_url is null then return; end if;
  if v_state.sync_release is null and v_state.checked_at is not null
     and v_state.checked_at > now() - interval '7 days' then
    return;
  end if;
  perform net.http_post(
    url := v_state.function_url,
    body := jsonb_build_object('action', 'sync'),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-icd11-key', v_state.sync_key::text),
    timeout_milliseconds := 5000);
exception when others then
  update icd11_state set sync_error = left('schedule: ' || sqlerrm, 300) where id;
end
$$;
revoke all on function icd11_note_check(text, text, text) from public, anon, authenticated;
revoke all on function icd11_sync_begin(text) from public, anon, authenticated;
revoke all on function icd11_sync_save(text, jsonb) from public, anon, authenticated;
revoke all on function icd11_cron() from public, anon, authenticated;
grant execute on function icd11_note_check(text, text, text) to service_role;
grant execute on function icd11_sync_begin(text) to service_role;
grant execute on function icd11_sync_save(text, jsonb) to service_role;
