-- 0226 · What is inside a list of diagnosis codes. The owner (2026-12-02): "I want not just to
-- see the list I am using but to view what is inside it, so that at an audit they can verify
-- that the items in it are the ones that must be there".
--   * dx_code_list_content(id): the headings and codes of an uploaded list, the one in use or an
--     earlier one, for the page that shows a list line by line. The list that came with the app
--     is in the app itself; the official medicine list in use is read from medicine_reference.

create or replace function dx_code_list_content(p_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  if not (is_manager() or has_perm('catalogue.read')) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object('id', l.id, 'name', l.name, 'rows', l.rows, 'status', l.status,
                              'uploadedAt', l.uploaded_at, 'chapters', l.chapters, 'codes', l.codes)
    from dx_code_list l where l.id = p_id);
end
$$;
revoke all on function dx_code_list_content(uuid) from public, anon;
grant execute on function dx_code_list_content(uuid) to authenticated;
