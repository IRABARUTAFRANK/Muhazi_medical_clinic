-- 0231 · The ICD-11 codes kept at the clinic, to read line by line. The owner (2026-12-02), once
-- the whole WHO list was fetched (35,690 codes): "I want also in the system to be able to view
-- the list of those ICD-11 items".
--   * icd11_list(words, chapter, language, from, how many): a part of the list in the order of
--     the codes, narrowed by words (code, titles, index terms: every word must be found) and to
--     one chapter; with how many codes are kept, how many match, and (from the first line) the
--     chapters with their counts. The list is too long to send whole: the page asks for the
--     next part as it is scrolled.
-- Read by whoever reads the price lists (manager, catalogue.read), like the other lists.

create or replace function icd11_list(
  p_q text default '',
  p_chapter text default null,
  p_lang text default 'en',
  p_offset integer default 0,
  p_limit integer default 50
)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_q text := left(icd11_fold(coalesce(p_q, '')), 120);
  v_words text[];
  v_lang text := case when p_lang = 'fr' then 'fr' else 'en' end;
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_state icd11_state%rowtype;
  v_found integer;
  v_rows jsonb;
begin
  if not (is_manager() or has_perm('catalogue.read')) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  v_words := case when v_q = '' then '{}'::text[] else string_to_array(v_q, ' ') end;
  select * into v_state from icd11_state;
  select count(*) into v_found
  from icd11_code c
  where (p_chapter is null or coalesce(c.chapter, '') = p_chapter)
    and (cardinality(v_words) = 0 or (select bool_and(c.hay like '%' || w || '%') from unnest(v_words) w));
  select coalesce(jsonb_agg(jsonb_build_object('code', y.code, 'title', y.title, 'chapter', y.chapter, 'whole', y.whole)
           order by y.code), '[]'::jsonb)
    into v_rows
  from (
    select c.code, coalesce(c.chapter, '') as chapter, c.whole,
      case when v_lang = 'fr' then coalesce(c.title_fr, c.title_en) else coalesce(c.title_en, c.title_fr) end as title
    from icd11_code c
    where (p_chapter is null or coalesce(c.chapter, '') = p_chapter)
      and (cardinality(v_words) = 0 or (select bool_and(c.hay like '%' || w || '%') from unnest(v_words) w))
    order by c.code
    offset v_offset limit v_limit
  ) y;
  return jsonb_build_object(
    'total', (select count(*) from icd11_code),
    'found', v_found,
    'rows', v_rows,
    'release', v_state.release,
    'chapters', case when v_offset = 0 then (
      select coalesce(jsonb_agg(jsonb_build_object('name', x.chapter, 'n', x.n) order by x.first), '[]'::jsonb)
      from (select coalesce(chapter, '') as chapter, count(*) as n, min(code) as first
            from icd11_code group by 1) x) end);
end
$$;
revoke all on function icd11_list(text, text, text, integer, integer) from public, anon;
grant execute on function icd11_list(text, text, text, integer, integer) to authenticated;
