-- 0224 · The usual colours of the findings read by colour: the pads of the urine strip (glucose,
-- protein, leukocytes, nitrite, ketones, urobilinogen, bilirubin, blood; pH and specific gravity
-- by value), and the named colours of urine, stool, semen and puncture fluids.
-- These are the colours of a typical ten-pad strip chart, set by eye: strips differ from maker to
-- maker, so the laboratory sets each one to the chart on its own bottle (Lab catalogue → the
-- exam → the finding's colours). A finding whose colours were already set is left as it is.
create or replace function lab_seed_colors(p_exam text, p_finding text, p_colors jsonb)
returns void
language sql
as $$
  update lab_finding f set colors = p_colors
  from lab_exam e
  where e.id = f.exam_id and e.code = p_exam and f.code = p_finding and f.colors is null
$$;
select lab_seed_colors('URINALYSIS', 'GLU', '{"Negative":"#86cfd6","Trace":"#8ed3a8","1+":"#a3c66a","2+":"#a9a04c","3+":"#a2783d","4+":"#7c4a2b"}'::jsonb);
select lab_seed_colors('U_GLUCOSE_STRIP', 'GLU', '{"Negative":"#86cfd6","Trace":"#8ed3a8","1+":"#a3c66a","2+":"#a9a04c","3+":"#a2783d","4+":"#7c4a2b"}'::jsonb);
select lab_seed_colors('URINALYSIS', 'PRO', '{"Negative":"#dcdf52","Trace":"#c5d95a","1+":"#a8cf6a","2+":"#8bc281","3+":"#6eb293","4+":"#4d9c98"}'::jsonb);
select lab_seed_colors('U_PROTEIN_STRIP', 'PRO', '{"Negative":"#dcdf52","Trace":"#c5d95a","1+":"#a8cf6a","2+":"#8bc281","3+":"#6eb293","4+":"#4d9c98"}'::jsonb);
select lab_seed_colors('URINALYSIS', 'LEU', '{"Negative":"#f2ebd3","Trace":"#e4d9cb","1+":"#cdb7c6","2+":"#a987ae","3+":"#7a5a95"}'::jsonb);
select lab_seed_colors('URINALYSIS', 'NIT', '{"Negative":"#fbf5ea","Positive":"#f3b3c6"}'::jsonb);
select lab_seed_colors('URINALYSIS', 'KET', '{"Negative":"#e8c8a8","Trace":"#e2a9a2","1+":"#d58ba2","2+":"#b7608f","3+":"#8e4079","4+":"#6a2b5d"}'::jsonb);
select lab_seed_colors('URINALYSIS', 'URO', '{"Normal":"#f6d5a9","1+":"#f3b990","2+":"#ee9f88","3+":"#e78586","4+":"#dc6b7c"}'::jsonb);
select lab_seed_colors('URINALYSIS', 'BIL', '{"Negative":"#f3e2b6","1+":"#e2c8a1","2+":"#c8a88f","3+":"#af8a81"}'::jsonb);
select lab_seed_colors('URINALYSIS', 'BLD', '{"Negative":"#f1c84d","Trace":"#c8c150","1+":"#9cb75c","2+":"#5d9d64","3+":"#2f6e50"}'::jsonb);
select lab_seed_colors('URINALYSIS', 'PH', '{"bands":[{"upTo":5.25,"color":"#f08b3d"},{"upTo":5.75,"color":"#f0a53c"},{"upTo":6.25,"color":"#f0c43d"},{"upTo":6.75,"color":"#c8ce46"},{"upTo":7.25,"color":"#8ec05b"},{"upTo":7.75,"color":"#5eae7b"},{"upTo":8.25,"color":"#3f9995"},{"upTo":null,"color":"#2f7ea1"}]}'::jsonb);
select lab_seed_colors('URINALYSIS', 'SG', '{"bands":[{"upTo":1.0025,"color":"#1f5e6c"},{"upTo":1.0075,"color":"#2f7e70"},{"upTo":1.0125,"color":"#5f995b"},{"upTo":1.0175,"color":"#8fad4b"},{"upTo":1.0225,"color":"#b7b740"},{"upTo":1.0275,"color":"#d3b33b"},{"upTo":null,"color":"#dfa53b"}]}'::jsonb);
select lab_seed_colors('URINALYSIS', 'COLOUR', '{"Colourless":"#f4f7f9","Pale yellow":"#fbf2b3","Yellow":"#f6df4c","Dark yellow":"#e7b824","Amber":"#d88d06","Orange":"#ef7e20","Pink":"#f5b5c6","Red":"#c5292a","Brown":"#6e4d30","Green":"#5b995b","Milky white":"#f2eee5"}'::jsonb);
select lab_seed_colors('URINALYSIS', 'APPEARANCE', '{"Clear":"#e8f3f7","Slightly cloudy":"#d5dde0","Cloudy":"#b8c0c3","Turbid":"#8f989c"}'::jsonb);
select lab_seed_colors('STOOL_WET_SMEAR', 'COLOUR', '{"Brown":"#7a5230","Yellow":"#d9b23c","Green":"#5f8f4a","Black (tarry)":"#1f1b1a","Red (bloody)":"#b3262a","Pale (clay-coloured)":"#cfc3ae","Rice-water":"#e9ece4"}'::jsonb);
select lab_seed_colors('STOOL_DIRECT', 'COLOUR', '{"Brown":"#7a5230","Yellow":"#d9b23c","Green":"#5f8f4a","Black (tarry)":"#1f1b1a","Red (bloody)":"#b3262a","Pale (clay)":"#cfc3ae","Rice-water":"#e9ece4"}'::jsonb);
select lab_seed_colors('SEMEN_ANALYSIS', 'APPEARANCE', '{"Grey-opalescent":"#d9dbd6","Whitish":"#f1efe9","Translucent (watery)":"#e6eef2","Yellow":"#ead27a","Red-brown (blood)":"#8e3b2e"}'::jsonb);
select lab_seed_colors('FLUID_MICROSCOPY', 'APPEARANCE', '{"Clear":"#e8f3f7","Slightly turbid":"#d5dde0","Turbid":"#a9b2b6","Purulent":"#cfc78a","Blood-stained":"#b8463f","Xanthochromic (yellow)":"#e3c75a","Milky (chylous)":"#f1ede2"}'::jsonb);
select lab_seed_colors('FLUID_MICROSCOPY_STAIN', 'APPEARANCE', '{"Clear":"#e8f3f7","Slightly turbid":"#d5dde0","Turbid":"#a9b2b6","Purulent":"#cfc78a","Blood-stained":"#b8463f","Xanthochromic (yellow)":"#e3c75a","Milky (chylous)":"#f1ede2"}'::jsonb);
drop function lab_seed_colors(text, text, jsonb);
