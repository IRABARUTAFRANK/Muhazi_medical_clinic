-- 0228 · The "Instructions" column of the official medicine list, read as the list's own legend
-- writes it. The owner (2026-12-02) asked what this column does in the system: his reading was
-- that it gives the level of the facility allowed to prescribe. The list (RHIA, June 2026) has a
-- sheet "LEGEND TO INSTRUCTIONS" that says otherwise, and more than the system read:
--   * a code names WHO may prescribe (IM, PED, D, GYN, SPEC…), several joined by "or";
--   * "HU": a medicine for hospital use (the part about the facility);
--   * "M", or "& M" after other codes: the insurer's medical adviser wants a written reason;
--   * "AC": a cancer medicine, approved by the insurer's medical adviser before it is given.
-- Until now only "X or Y", a lone "HU" and a lone "M" were understood:
--   * "AC" was read as "an oncologist only" (22 medicines): it restricts nobody, it asks for an
--     approval;
--   * "PED & M", "HU & M", "SPEC & M", "IM or ENT & M"… (31 medicines) gave no warning at all;
--   * "HU & SPEC", "GYN & HU" did not say hospital use;
--   * the codes OCO (ophthalmic clinical officer), ALLERGOL, DENTAL SURGEON, CARDIO were unknown.
-- Still warnings only, never a refusal: the doctor prescribes, the insurer decides.

-- An instruction in its parts: who (codes of the legend, aliases folded), hospital use, a
-- written reason, an approval before.
create or replace function rx_rule_read(p_rule text)
returns jsonb
language sql immutable
as $$
  with norm as (
    select regexp_replace(upper(trim(coalesce(p_rule, ''))), '\s+', ' ', 'g') as r
  ), codes as (
    select distinct case trim(c)
        when 'DENTAL SURGEON' then 'DT'
        when 'GYNEC' then 'GYN'
        when 'SURGEON' then 'SURG'
        when 'ORTHO' then 'ORTH'
        when 'CARDIO' then 'CARDIOL'
        when 'MOTIVATION' then 'M'
        else trim(c)
      end as code
    from norm, regexp_split_to_table(norm.r, '\s+OR\s+|\s+AND\s+|\s*&\s*|\s*/\s*|\s*,\s*') as c
    where trim(c) <> ''
  )
  select jsonb_build_object(
    'who', coalesce((select jsonb_agg(code order by code) from codes where code not in ('HU', 'M', 'AC')), '[]'::jsonb),
    'hospital', exists (select 1 from codes where code = 'HU'),
    'note', exists (select 1 from codes where code = 'M'),
    'approval', exists (select 1 from codes where code = 'AC'))
$$;

-- Does the prescriber's specialty fit the instruction? null: it names no specialist the legend
-- explains (or there is no instruction); true / false otherwise.
create or replace function rx_rule_ok(p_rule text, p_specialty text)
returns boolean
language sql immutable
as $$
  with known as (
    select c.code, case c.code
      when 'DT' then '(dent|stomato|orthodon|amenyo)'
      when 'PED' then '(paediat|pediat|pédiat|child|enfant)'
      when 'IM' then '(internal|interne|internist)'
      when 'D' then 'derma'
      when 'GYN' then '(gyn|obst)'
      when 'UROL' then 'urolog'
      when 'OPHT' then '(ophtal|ophthal|eye|ocul)'
      when 'OCO' then '(ophtal|ophthal|eye|ocul)'
      when 'PSYCH' then '(psychiat|psycholog)'
      when 'NEUROL' then 'neuro'
      when 'ONCO' then '(onco|cancer)'
      when 'ENT' then '(\ment\M|\morl\M|otorhin|oto-rhino)'
      when 'SURG' then '(surg|chirurg)'
      when 'CARDIOL' then 'cardio'
      when 'NEPHRO' then 'nephro'
      when 'ORTH' then 'orthop'
      when 'ALLERGOL' then 'allerg'
      when 'SPEC' then '.'
    end as pattern
    from jsonb_array_elements_text(rx_rule_read(p_rule) -> 'who') as c(code)
  )
  select case
    when not exists (select 1 from known where pattern is not null) then null
    else exists (
      select 1 from known k
      where k.pattern is not null
        and lower(coalesce(p_specialty, '')) ~ k.pattern
        -- a "specialist" is anyone whose specialty is not general practice
        and (k.code <> 'SPEC' or lower(coalesce(p_specialty, '')) !~ '(general|g[ée]n[ée]ral|\mgp\M|family|famille)')
        -- an eye doctor is not an eye clinical officer (the list names the officer apart: OCO)
        and (k.code <> 'OPHT' or lower(coalesce(p_specialty, '')) !~ 'officer')
    )
  end
$$;

-- The warning shown when prescribing: one per medicine, its kind the first that applies (the
-- app writes the whole instruction in words beside it).
create or replace function rx_rule_warnings(p_rule text, p_staff uuid)
returns jsonb
language sql stable security definer set search_path = public
as $$
  with r as (
    select rx_rule_read(p_rule) as j, (select specialty from profiles where id = p_staff) as specialty
  )
  select case
    when p_rule is null or trim(p_rule) = '' then '[]'::jsonb
    when rx_rule_ok(p_rule, r.specialty) is false then
      jsonb_build_array(jsonb_build_object('kind', 'prescribingRule', 'rule', p_rule, 'specialty', r.specialty))
    when (r.j ->> 'hospital')::boolean then
      jsonb_build_array(jsonb_build_object('kind', 'hospitalOnly', 'rule', p_rule))
    when (r.j ->> 'approval')::boolean then
      jsonb_build_array(jsonb_build_object('kind', 'needsApproval', 'rule', p_rule))
    when (r.j ->> 'note')::boolean then
      jsonb_build_array(jsonb_build_object('kind', 'needsNote', 'rule', p_rule))
    else '[]'::jsonb
  end
  from r
$$;

-- The same for a medicine of the clinic (it carries the instruction of the list it came from).
create or replace function rx_warnings(p_item_id uuid, p_staff uuid)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select rx_rule_warnings(i.prescribing_rule, p_staff) from item i where i.id = p_item_id
$$;

revoke all on function rx_rule_read(text) from public, anon;
grant execute on function rx_rule_read(text) to authenticated, service_role;
