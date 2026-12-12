-- ============================================================================
-- ERGOSCOPE migration 002 — verified company seed, plus work authorisation
--
-- Depends on 001. Apply after it.
--
-- Every ats_slug below was confirmed to return a real job list on 2026-08-04.
-- Nothing unverified is seeded: a slug that silently returns zero would trip
-- the source-at-zero gate and read as a finding about a company rather than a
-- typo in this file.
-- ============================================================================


-- ---------------------------------------------------------------------------
-- 1. WORK AUTHORISATION — the gate that outranks the degree
--
-- Added late and deliberately. For a non-citizen the binding constraint is
-- usually not "does this role want a masters", it is "will this employer
-- sponsor, and does this role demand a clearance I can never obtain".
--
-- A US security clearance requires citizenship. Those roles are not a hard
-- application, they are a closed door, and counting them inside the addressable
-- surface would overstate it. Palantir matters here: it invented the FDE role
-- and is the strongest single argument for the switcher path, and a meaningful
-- share of its FDE postings are government work behind a clearance.
--
-- Three separate facts, never collapsed:
--   clearance_required  closed door, not a stretch
--   sponsorship_offered  stated willingness to sponsor
--   sponsorship_denied   stated refusal ("must be authorised to work without
--                        sponsorship now or in the future")
-- Both null means the posting is silent, which is the common case and must be
-- reported as unknown rather than assumed either way.
-- ---------------------------------------------------------------------------
alter table role_snapshot add column if not exists clearance_required  boolean;
alter table role_snapshot add column if not exists sponsorship_offered boolean;
alter table role_snapshot add column if not exists sponsorship_denied  boolean;

create index if not exists role_snapshot_clearance_idx
  on role_snapshot (run_date, clearance_required);

comment on column role_snapshot.clearance_required is
  'US security clearance demanded. Requires citizenship, so these roles are excluded from the addressable surface rather than discounted within it.';


-- ---------------------------------------------------------------------------
-- 2. LEVER — a third ATS shape
-- Palantir and Included Health publish to Lever, which the collector has never
-- parsed. Endpoint: api.lever.co/v0/postings/<slug>?mode=json
-- Already permitted by the 001 check constraint; the parser is the work.
-- ---------------------------------------------------------------------------


-- ---------------------------------------------------------------------------
-- 3. TIER 2 — applied AI. Where the bridge families hire in volume.
-- ---------------------------------------------------------------------------
insert into company (slug, name, ats_type, ats_slug, tier, sector, note) values
  ('palantir',   'Palantir',     'lever',      'palantir',   'applied','defence',
   'Invented the FDE role and hires non-CS backgrounds into it deliberately. Caveat: a material share of postings are government work requiring a clearance, which is citizenship-gated.'),
  ('sierra',     'Sierra',       'ashby',      'sierra',     'applied','general', null),
  ('harvey',     'Harvey',       'ashby',      'harvey',     'applied','legal',   null),
  ('glean',      'Glean',        'greenhouse', 'gleanwork',  'applied','general',
   'Greenhouse slug is gleanwork, not glean.'),
  ('decagon',    'Decagon',      'ashby',      'decagon',    'applied','general', null),
  ('writer',     'Writer',       'ashby',      'writer',     'applied','general', null),
  ('cursor',     'Cursor',       'ashby',      'cursor',     'applied','general',
   'Ashby slug is cursor, not anysphere.'),
  ('databricks', 'Databricks',   'greenhouse', 'databricks', 'applied','general', null),
  ('snowflake',  'Snowflake',    'ashby',      'snowflake',  'applied','general', null),
  ('togetherai', 'Together AI',  'greenhouse', 'togetherai', 'applied','general', null),
  ('fireworksai','Fireworks AI', 'greenhouse', 'fireworksai','applied','general', null),
  ('baseten',    'Baseten',      'ashby',      'baseten',    'applied','general', null),
  ('elevenlabs', 'ElevenLabs',   'ashby',      'elevenlabs', 'applied','general', null)
on conflict (slug) do nothing;


-- ---------------------------------------------------------------------------
-- 4. TIER 3 — health AI. Tests whether domain background carries a price.
-- Pay here sits below frontier, so sector must partition every median rather
-- than filter a blended one.
-- ---------------------------------------------------------------------------
insert into company (slug, name, ats_type, ats_slug, tier, sector, note) values
  ('abridge',        'Abridge',            'ashby',      'abridge',            'health','health', null),
  ('ambience',       'Ambience Healthcare','ashby',      'ambiencehealthcare', 'health','health', null),
  ('nabla',          'Nabla',              'ashby',      'nabla',              'health','health', null),
  ('suki',           'Suki',               'greenhouse', 'suki',               'health','health', null),
  ('openevidence',   'OpenEvidence',       'ashby',      'openevidence',       'health','health', null),
  ('commure',        'Commure',            'ashby',      'commure',            'health','health', null),
  ('flatironhealth', 'Flatiron Health',    'greenhouse', 'flatironhealth',     'health','health', null),
  ('komodohealth',   'Komodo Health',      'greenhouse', 'komodohealth',       'health','health', null),
  ('includedhealth', 'Included Health',    'lever',      'includedhealth',     'health','health', null)
on conflict (slug) do nothing;


-- ---------------------------------------------------------------------------
-- 5. NOT SEEDED — no public Greenhouse, Ashby or Lever board found on
-- 2026-08-04 after exhausting slug variants. Recorded as rows with
-- collect_ok = false so the absence stays visible and is not silently
-- rediscovered every few weeks.
-- ---------------------------------------------------------------------------
insert into company (slug, name, ats_type, ats_slug, tier, sector, collect_ok, note) values
  ('hebbia',       'Hebbia',         'custom', null, 'applied','general', false, 'No public GH/Ashby/Lever board found 2026-08-04.'),
  ('runway',       'Runway',         'custom', null, 'applied','general', false, 'No public GH/Ashby/Lever board found 2026-08-04.'),
  ('hippocratic',  'Hippocratic AI', 'custom', null, 'health','health',   false, 'No public GH/Ashby/Lever board found 2026-08-04.'),
  ('innovaccer',   'Innovaccer',     'custom', null, 'health','health',   false, 'No public GH/Ashby/Lever board found 2026-08-04.'),
  ('vizai',        'Viz.ai',         'custom', null, 'health','health',   false, 'No public GH/Ashby/Lever board found 2026-08-04.'),
  ('aidoc',        'Aidoc',          'custom', null, 'health','health',   false, 'No public GH/Ashby/Lever board found 2026-08-04.'),
  ('tempus',       'Tempus',         'custom', null, 'health','health',   false, 'No public GH/Ashby/Lever board found 2026-08-04.'),
  ('datavant',     'Datavant',       'custom', null, 'health','health',   false, 'No public GH/Ashby/Lever board found 2026-08-04.'),
  ('epic',         'Epic Systems',   'custom', null, 'health','health',   false,
   'No public API board. Hires new graduates into Wisconsin almost exclusively. Kept as a documented closed door rather than an omission.')
on conflict (slug) do nothing;


-- ---------------------------------------------------------------------------
-- 6. PANEL MEMBERSHIP — derived from tier, so adding a company later needs
-- no edit here.
-- ---------------------------------------------------------------------------
insert into panel_member (panel_slug, company_slug)
select 'applied', slug from company where tier = 'applied' and collect_ok
on conflict do nothing;

insert into panel_member (panel_slug, company_slug)
select 'health-ai', slug from company where tier = 'health' and collect_ok
on conflict do nothing;

insert into panel_member (panel_slug, company_slug)
select 'bridge-all', slug from company where collect_ok
on conflict do nothing;
