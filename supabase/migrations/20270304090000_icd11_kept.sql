-- 0222 · ICD-11 kept at the clinic. The owner (2026-12-01): "as we search ICD-11 items we must
-- keep them so that we do not always need to fetch online: those we use are kept in the database
-- so that next time we do not fetch them from the internet; and if possible a regular fetch to
-- store in our database, checking also that what we have is the updated version".
--   * icd11_code: every ICD-11 code the clinic has met (its title in English and in French, the
--     index terms WHO lists for it, its chapter). A code comes from a search answered by WHO
--     (whole = false) or from the whole list fetched from WHO (whole = true).
--   * icd11_query: the answer WHO gave to the words typed, so the same words are answered here.
--   * icd11_state: which WHO version the whole list is of, when WHO was last asked for its
--     latest version, and the fetch of the whole list under way.
--   * icd11_frontier: the entries of WHO's list still to read while the whole list is fetched
--     (WHO gives the list as a tree, one entry at a time; the fetch is done in short steps that
--     can stop and go on).
--   * icd11_search(words, language): what the app asks first. It answers from what is kept, and
--     says whether WHO still has to be asked (`ask`): never once the whole list is kept and
--     something matches.
--   * The functions icd11_keep_search / icd11_sync_* / icd11_note_check are the Edge Function's
--     (service role only): it talks to WHO, they store.
--   * icd11_cron(): where the database can schedule (pg_cron + pg_net), the Edge Function is
--     called by itself: once a week to ask WHO for its latest version, and every five minutes
--     while a fetch of the whole list is under way. Elsewhere the manager does it from the page.
-- Nothing about a patient is in these tables: only WHO's classification.

create table if not exists icd11_code (
  code text primary key check (length(code) between 2 and 40),
  title_en text,
  title_fr text,
  terms text,
  chapter text,
  release text,
  whole boolean not null default false,
  hay text not null default '',
  updated_at timestamptz not null default now(),
  check (coalesce(title_en, title_fr) is not null)
);
comment on table icd11_code is 'ICD-11 codes kept at the clinic: met in a search answered by WHO, or of the whole list fetched from WHO (0222).';
create table if not exists icd11_query (
  q text not null,
  lang text not null check (lang in ('en', 'fr')),
  release text,
  codes text[] not null,
  fetched_at timestamptz not null default now(),
  primary key (q, lang)
);
comment on table icd11_query is 'What WHO answered to the words typed in the ICD-11 search, so the same words are answered at the clinic (0222).';
create table if not exists icd11_state (
  id boolean primary key default true check (id),
  release text,
  complete_at timestamptz,
  latest_release text,
  checked_at timestamptz,
  sync_release text,
  sync_started_at timestamptz,
  sync_at timestamptz,
  sync_error text,
  function_url text,
  sync_key uuid not null default gen_random_uuid(),
  scheduled boolean not null default false
);
insert into icd11_state default values on conflict do nothing;
create table if not exists icd11_frontier (
  uri text primary key,
  chapter text,
  tries smallint not null default 0,
  taken_at timestamptz,
  done boolean not null default false
);
create index if not exists icd11_frontier_pending on icd11_frontier (taken_at) where not done;
alter table icd11_code enable row level security;
alter table icd11_query enable row level security;
alter table icd11_state enable row level security;
alter table icd11_frontier enable row level security;
revoke all on icd11_code, icd11_query, icd11_state, icd11_frontier from anon, authenticated;

-- Words as compared: small letters, no accents, one space between words.
create or replace function icd11_fold(p text)
returns text
language sql immutable
as $$
  select trim(regexp_replace(
    translate(lower(coalesce(p, '')),
      'àâäáãåçéèêëíìîïñóòôöõúùûüýÿœæ’',
      'aaaaaaceeeeiiiinooooouuuuyyoa'''),
    '\s+', ' ', 'g'))
$$;

create or replace function icd11_hay(p_code text, p_en text, p_fr text, p_terms text)
returns text
language sql immutable
as $$
  select icd11_fold(concat_ws(' ', p_code, p_en, p_fr, left(p_terms, 4000)))
$$;

-- ---------------------------------------------------------------- the search of the app
create or replace function icd11_search(p_q text, p_lang text default 'en')
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_q text := left(icd11_fold(p_q), 120);
  v_lang text := case when p_lang = 'fr' then 'fr' else 'en' end;
  v_state icd11_state%rowtype;
  v_codes text[];
  v_items jsonb;
  v_words text[];
begin
  if not exists (select 1 from profiles where id = auth.uid() and deleted_at is null and active) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into v_state from icd11_state;
  if length(v_q) < 2 then
    return jsonb_build_object('items', '[]'::jsonb, 'ask', false, 'from', 'none',
      'complete', v_state.release is not null, 'release', v_state.release);
  end if;
  -- the same words asked before: what WHO answered then
  select q.codes into v_codes from icd11_query q where q.q = v_q and q.lang = v_lang;
  if v_codes is not null and cardinality(v_codes) > 0 then
    select coalesce(jsonb_agg(jsonb_build_object(
        'code', c.code,
        'title', case when v_lang = 'fr' then coalesce(c.title_fr, c.title_en) else coalesce(c.title_en, c.title_fr) end,
        'chapter', c.chapter) order by x.n), '[]'::jsonb)
      into v_items
    from unnest(v_codes) with ordinality as x(code, n)
    join icd11_code c on c.code = x.code;
    if jsonb_array_length(v_items) > 0 then
      return jsonb_build_object('items', v_items, 'ask', false, 'from', 'kept',
        'complete', v_state.release is not null, 'release', v_state.release);
    end if;
  end if;
  -- else the codes kept in which every word typed is found (code, titles, index terms)
  v_words := string_to_array(v_q, ' ');
  select coalesce(jsonb_agg(jsonb_build_object('code', y.code, 'title', y.title, 'chapter', y.chapter)
           order by y.rank, length(y.title), y.code), '[]'::jsonb)
    into v_items
  from (
    select c.code, c.chapter,
      case when v_lang = 'fr' then coalesce(c.title_fr, c.title_en) else coalesce(c.title_en, c.title_fr) end as title,
      case
        when icd11_fold(c.code) = v_q then 0
        when icd11_fold(c.code) like v_q || '%' then 1
        when (select bool_and(icd11_fold(concat_ws(' ', c.title_en, c.title_fr)) like '%' || w || '%') from unnest(v_words) w) then 2
        else 3
      end as rank
    from icd11_code c
    where (select bool_and(c.hay like '%' || w || '%') from unnest(v_words) w)
    order by 4, length(coalesce(c.title_en, c.title_fr)), c.code
    limit 40
  ) y;
  return jsonb_build_object(
    'items', v_items,
    -- WHO is asked while the whole list is not kept, or when nothing here matches the words
    -- (WHO's own search also knows synonyms and spelling mistakes)
    'ask', v_state.release is null or jsonb_array_length(v_items) = 0,
    'from', case when jsonb_array_length(v_items) > 0 then 'list' else 'none' end,
    'complete', v_state.release is not null, 'release', v_state.release);
end
$$;
revoke all on function icd11_search(text, text) from public, anon;
grant execute on function icd11_search(text, text) to authenticated;

-- ---------------------------------------------------------------- the page of the manager
create or replace function icd11_may_update()
returns boolean
language sql stable security definer set search_path = public
as $$ select is_manager() or has_perm('catalogue.write') $$;
revoke all on function icd11_may_update() from public, anon;
grant execute on function icd11_may_update() to authenticated;

create or replace function icd11_status()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_state icd11_state%rowtype;
begin
  if not (is_manager() or has_perm('catalogue.read')) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into v_state from icd11_state;
  return jsonb_build_object(
    'kept', (select count(*) from icd11_code),
    'whole', (select count(*) from icd11_code where whole),
    'searches', (select count(*) from icd11_query),
    'release', v_state.release, 'completeAt', v_state.complete_at,
    'latest', v_state.latest_release, 'checkedAt', v_state.checked_at,
    'syncRelease', v_state.sync_release, 'syncStartedAt', v_state.sync_started_at,
    'syncAt', v_state.sync_at,
    'pending', (select count(*) from icd11_frontier where not done),
    'read', (select count(*) from icd11_frontier where done),
    'error', v_state.sync_error, 'scheduled', v_state.scheduled);
end
$$;
revoke all on function icd11_status() from public, anon;
grant execute on function icd11_status() to authenticated;

-- ---------------------------------------------------------------- the Edge Function stores
-- What WHO answered to the words typed: the codes are kept, and the answer with them.
create or replace function icd11_keep_search(p_q text, p_lang text, p_release text, p_items jsonb)
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  v_q text := left(icd11_fold(p_q), 120);
  v_lang text := case when p_lang = 'fr' then 'fr' else 'en' end;
  v_codes text[];
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or length(v_q) < 2 then return 0; end if;
  with rows as (
    select upper(trim(x.r ->> 'code')) as code, nullif(trim(x.r ->> 'title'), '') as title,
           nullif(trim(x.r ->> 'chapter'), '') as chapter, x.n
    from jsonb_array_elements(p_items) with ordinality as x(r, n)
  ), good as (
    select distinct on (code) * from rows
    where code ~ '^[0-9A-Z][0-9A-Z.&/]{1,39}$' and title is not null
    order by code, n
  ), put as (
    insert into icd11_code (code, title_en, title_fr, chapter, release, hay)
    select g.code,
           case when v_lang = 'en' then left(g.title, 400) end,
           case when v_lang = 'fr' then left(g.title, 400) end,
           g.chapter, p_release,
           icd11_hay(g.code, case when v_lang = 'en' then g.title end, case when v_lang = 'fr' then g.title end, null)
    from good g
    on conflict (code) do update set
      title_en = coalesce(case when v_lang = 'en' then excluded.title_en end, icd11_code.title_en),
      title_fr = coalesce(case when v_lang = 'fr' then excluded.title_fr end, icd11_code.title_fr),
      chapter = coalesce(icd11_code.chapter, excluded.chapter),
      hay = icd11_hay(icd11_code.code,
        coalesce(case when v_lang = 'en' then excluded.title_en end, icd11_code.title_en),
        coalesce(case when v_lang = 'fr' then excluded.title_fr end, icd11_code.title_fr),
        icd11_code.terms),
      updated_at = now()
    returning code
  )
  select array_agg(g.code order by g.n) into v_codes from good g where g.code in (select code from put);
  if v_codes is null then return 0; end if;
  insert into icd11_query (q, lang, release, codes) values (v_q, v_lang, p_release, v_codes)
  on conflict (q, lang) do update set release = excluded.release, codes = excluded.codes, fetched_at = now();
  return cardinality(v_codes);
end
$$;

-- WHO was asked for its latest version (and the function says where it lives, for the schedule).
create or replace function icd11_note_check(p_latest text, p_url text default null, p_error text default null)
returns void
language sql security definer set search_path = public
as $$
  update icd11_state set
    latest_release = coalesce(nullif(trim(p_latest), ''), latest_release),
    checked_at = case when nullif(trim(p_latest), '') is not null then now() else checked_at end,
    function_url = coalesce(nullif(trim(p_url), ''), function_url),
    sync_error = nullif(left(trim(coalesce(p_error, '')), 300), '')
$$;

-- The fetch of the whole list of a version: begun (or gone on with). Answers what is to do:
-- 'upToDate' (that version is kept whole), 'roots' (give the top entries first), 'go'.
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
  select * into v_state from icd11_state for update;
  if v_state.release = p_release and v_state.sync_release is null then return 'upToDate'; end if;
  if v_state.sync_release is distinct from p_release then
    delete from icd11_frontier;
    update icd11_state set sync_release = p_release, sync_started_at = now(), sync_at = now(), sync_error = null;
    return 'roots';
  end if;
  if not exists (select 1 from icd11_frontier) then return 'roots'; end if;
  return 'go';
end
$$;

create or replace function icd11_sync_roots(p_release text, p_uris jsonb)
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  v_n integer;
begin
  if not exists (select 1 from icd11_state where sync_release = p_release) then return 0; end if;
  insert into icd11_frontier (uri)
  select distinct u from jsonb_array_elements_text(coalesce(p_uris, '[]'::jsonb)) u
  where u ~ '^https?://id\.who\.int/icd/release/11/' and length(u) < 300
  on conflict do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end
$$;

-- The next entries to read (those taken more than two minutes ago and not saved are given again;
-- an entry that failed six times is left).
create or replace function icd11_sync_take(p_n integer default 24)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_out jsonb;
begin
  update icd11_frontier set done = true where not done and tries >= 6;
  with pick as (
    select uri from icd11_frontier
    where not done and (taken_at is null or taken_at < now() - interval '2 minutes')
    order by taken_at nulls first, uri
    limit greatest(1, least(coalesce(p_n, 24), 200))
    for update skip locked
  ), upd as (
    update icd11_frontier f set taken_at = now(), tries = f.tries + 1
    from pick where f.uri = pick.uri
    returning f.uri, f.chapter
  )
  select coalesce(jsonb_agg(jsonb_build_object('uri', uri, 'chapter', chapter)), '[]'::jsonb) into v_out from upd;
  return v_out;
end
$$;

-- The entries read: [{ uri, code, titleEn, titleFr, terms, chapter, children: [uri] }]. Those with
-- a code are kept; their children are to read next. When nothing is left to read, the version is
-- kept whole: the codes of the list of before that are no longer in it go, and so do the answers
-- kept from before.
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
    delete from icd11_code where whole and release is distinct from p_release;
    delete from icd11_query where release is distinct from p_release;
    update icd11_state set release = p_release, complete_at = now(), sync_release = null, sync_at = now();
    delete from icd11_frontier;
  else
    update icd11_state set sync_at = now();
  end if;
  return jsonb_build_object('pending', v_pending, 'complete', v_complete,
    'kept', (select count(*) from icd11_code where whole and release = p_release));
end
$$;

create or replace function icd11_key_ok(p_key text)
returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from icd11_state where sync_key::text = p_key) $$;

revoke all on function icd11_keep_search(text, text, text, jsonb) from public, anon, authenticated;
revoke all on function icd11_note_check(text, text, text) from public, anon, authenticated;
revoke all on function icd11_sync_begin(text) from public, anon, authenticated;
revoke all on function icd11_sync_roots(text, jsonb) from public, anon, authenticated;
revoke all on function icd11_sync_take(integer) from public, anon, authenticated;
revoke all on function icd11_sync_save(text, jsonb) from public, anon, authenticated;
revoke all on function icd11_key_ok(text) from public, anon, authenticated;
grant execute on function icd11_keep_search(text, text, text, jsonb) to service_role;
grant execute on function icd11_note_check(text, text, text) to service_role;
grant execute on function icd11_sync_begin(text) to service_role;
grant execute on function icd11_sync_roots(text, jsonb) to service_role;
grant execute on function icd11_sync_take(integer) to service_role;
grant execute on function icd11_sync_save(text, jsonb) to service_role;
grant execute on function icd11_key_ok(text) to service_role;

-- ---------------------------------------------------------------- by itself, where possible
-- Called every five minutes by the schedule: it calls the Edge Function only when there is
-- something to do (a fetch under way, or WHO not asked for its latest version for a week).
create or replace function icd11_cron()
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_state icd11_state%rowtype;
begin
  select * into v_state from icd11_state;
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
  update icd11_state set sync_error = left('schedule: ' || sqlerrm, 300);
end
$$;
revoke all on function icd11_cron() from public, anon, authenticated;

do $$
begin
  create extension if not exists pg_net with schema extensions;
  create extension if not exists pg_cron with schema pg_catalog;
  perform cron.schedule('icd11-sync', '*/5 * * * *', 'select public.icd11_cron()');
  update icd11_state set scheduled = true;
exception when others then
  raise notice 'icd11: nothing is scheduled on this database (%): the manager updates the list from the page', sqlerrm;
end
$$;
