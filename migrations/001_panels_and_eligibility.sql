-- ============================================================================
-- ERGOSCOPE migration 001 — panels, credential fields, supply side
--
-- Apply with the Supabase MCP (apply_migration) or the SQL editor. Nothing here
-- runs automatically. Reviewable in one sitting on purpose.
--
-- Three things happen:
--   1. A run's company list becomes a first-class object (panel), so each run
--      can carry its own strategy and be re-run or swapped without editing code.
--   2. role_snapshot gains the credential and bridge-role fields that the
--      frontier tab could not previously answer.
--   3. role_holder arrives: the supply side, coded transitions only.
--
-- THE RULE THAT MATTERS
-- A role is a fact about a company on a date. A panel is a lens over those
-- facts. Panels never own rows. If OpenAI sits in three panels it is collected
-- once. This is what stops a panel switch from reading as a company that
-- vanished, which would otherwise trip the source-at-zero gate for no reason.
-- ============================================================================


-- ---------------------------------------------------------------------------
-- 1. COMPANY REGISTRY
-- Replaces the hardcoded source list in the run prompt. ats_slug is the board
-- identifier, not the display name: greenhouse boards/<ats_slug>/jobs,
-- ashby job-board/<ats_slug>.
-- ---------------------------------------------------------------------------
-- JOIN KEY WARNING
-- role_snapshot.company stores the DISPLAY NAME ("Google AI", "Scale AI",
-- "xAI"), not a slug. Verified against the live table on 2026-08-04. So
-- company.name is the join key and carries a unique constraint to enforce it:
--     role_snapshot.company = company.name
-- Joining on company.slug returns zero rows and every panel reads empty, which
-- is a failure that looks exactly like a company with no openings.
create table if not exists company (
  slug        text primary key,
  name        text not null unique,
  ats_type    text not null check (ats_type in ('greenhouse','ashby','lever','custom')),
  ats_slug    text,                       -- null only for ats_type = 'custom'
  tier        text not null check (tier in ('frontier','applied','health','other')),
  sector      text not null check (sector in ('general','health','defence','fintech','other'))
              default 'general',
  active      boolean not null default true,
  -- Set false where automated collection is not permitted. Meta lives here as
  -- a row with collect_ok = false rather than as an absence, so the exclusion
  -- stays visible instead of being forgotten.
  collect_ok  boolean not null default true,
  note        text,
  added_at    timestamptz not null default now()
);

comment on column company.collect_ok is
  'False means do not collect. The row exists so the exclusion is documented rather than silent.';


-- ---------------------------------------------------------------------------
-- 2. PANELS
-- A named company list. Each run declares which panels it collected.
-- ---------------------------------------------------------------------------
create table if not exists panel (
  slug        text primary key,
  name        text not null,
  description text,
  archived    boolean not null default false,
  created_at  timestamptz not null default now()
);

create table if not exists panel_member (
  panel_slug   text not null references panel(slug) on delete cascade,
  company_slug text not null references company(slug) on delete cascade,
  primary key (panel_slug, company_slug)
);

-- Which panels were actually collected on a given run. The dropdown reads this,
-- so the page can never offer a panel/run combination that was never collected.
create table if not exists run_panel (
  run_date     date not null,
  panel_slug   text not null references panel(slug) on delete cascade,
  n_companies  integer not null,
  n_roles      integer not null,
  status       text not null check (status in ('complete','partial','failed'))
               default 'complete',
  created_at   timestamptz not null default now(),
  primary key (run_date, panel_slug)
);

comment on table run_panel is
  'Coverage record. Gates are scoped to this: a company absent by panel design must never read as a company that dropped to zero.';


-- ---------------------------------------------------------------------------
-- 3. ROLE_SNAPSHOT — new columns
-- All nullable. Existing rows keep working; coverage is reported, never assumed.
-- PK is deliberately unchanged: (run_date, company, ats_job_id).
-- ---------------------------------------------------------------------------

-- The credential gate. degree_required is the floor stated in the requirements
-- section only. phd_preferred is a separate wish and must never be read as the
-- floor. equivalent_experience records the "or equivalent practical experience"
-- escape hatch, because a stated MS that can be substituted is not a real MS.
alter table role_snapshot add column if not exists degree_required       text;
alter table role_snapshot add column if not exists phd_preferred         boolean;
alter table role_snapshot add column if not exists equivalent_experience boolean;

-- Orthogonal to `function`, deliberately. A Forward Deployed Engineer is COM by
-- function and FDE by bridge role, and collapsing those was what buried the
-- role family inside Sales and Marketing.
alter table role_snapshot add column if not exists bridge_role text;

-- Controlled vocabulary only. An open vocabulary cannot be re-derived by the
-- audit, which is the whole point of the audit.
alter table role_snapshot add column if not exists skill_tokens text[];

-- Free from Greenhouse, previously discarded.
alter table role_snapshot add column if not exists department text;

do $$ begin
  alter table role_snapshot add constraint role_snapshot_degree_chk
    check (degree_required is null or degree_required in ('none','BS','MS','PHD'));
exception when duplicate_object then null; end $$;

do $$ begin
  alter table role_snapshot add constraint role_snapshot_bridge_chk
    check (bridge_role is null or bridge_role in ('FDE','APPLIED','AIPM','RESENG','NONE'));
exception when duplicate_object then null; end $$;

create index if not exists role_snapshot_bridge_idx on role_snapshot (run_date, bridge_role);
create index if not exists role_snapshot_tokens_idx on role_snapshot using gin (skill_tokens);


-- ---------------------------------------------------------------------------
-- 4. ROLE_HOLDER — the supply side
--
-- Coded fields only. No names, no profile URLs, no free text lifted from a
-- profile. person_hash is a salted digest computed at collection and never
-- reversed; it exists solely to prevent double-counting the same person across
-- runs. If this table were leaked it would say nothing about any individual.
--
-- This is a transition table, not a keyword bag. The question is what someone
-- did immediately before holding the role, and no amount of skill-keyword
-- frequency answers that.
-- ---------------------------------------------------------------------------
create table if not exists role_holder (
  person_hash        text not null,
  collected_at       date not null,
  family             text not null check (family in ('FDE','APPLIED','AIPM','RESENG')),
  company_slug       text references company(slug),

  -- what they did immediately before entering this role
  prior_function     text check (prior_function in
                       ('SWE','CONSULTING','SALES_ENG','PRODUCT','RESEARCH_ACAD',
                        'DATA','OPS','FOUNDER','CLINICAL','OTHER')),

  -- Split deliberately. Health AI companies buy clinical knowledge by hiring
  -- clinicians. Commercial healthcare (pharma strategy, payer consulting) is a
  -- different credential entirely, and merging them would report the doctors'
  -- door as if it were everyone's.
  prior_industry     text check (prior_industry in
                       ('TECH','CLINICAL','COMMERCIAL_HEALTHCARE','FINANCE',
                        'CONSULTING','ACADEMIA','OTHER')),

  -- The hard gate. If this is overwhelmingly true, the degree is not the
  -- binding constraint and "or equivalent experience" is decoration.
  had_swe_role_before boolean,

  highest_degree     text check (highest_degree in ('NONE','BS','MS','PHD')),
  degree_field       text check (degree_field in ('CS','ADJACENT_STEM','NON_STEM','NONE')),

  -- Years between finishing the degree and entering this role. Separates a
  -- mid-career pivot that worked from a degree taken at 23 followed by a
  -- decade of engineering. Those look identical without this column.
  degree_recency_years integer check (degree_recency_years between 0 and 40),

  entry_path         text check (entry_path in
                       ('EXTERNAL_HIRE','INTERNAL_TRANSFER','ACQUISITION','FOUNDER')),
  years_total_exp    integer check (years_total_exp between 0 and 50),

  -- Derived at write time from prior_function and had_swe_role_before.
  -- Stored so the audit can recompute and disagree.
  career_switcher    boolean,

  source             text not null check (source in ('profile','public_bio','manual')),
  primary key (person_hash, family)
);

comment on table role_holder is
  'Supply side. Composition, not probability: this shows who is in the seat, never the odds of getting one, because the applicant denominator is unobservable.';


-- ---------------------------------------------------------------------------
-- 5. SEED — panels and the frontier seven
-- Companies beyond the current seven are intentionally NOT seeded here. Board
-- slugs are unverified until each endpoint has been confirmed to return 200,
-- and a slug that silently returns zero would trip the source-at-zero gate.
-- ---------------------------------------------------------------------------
insert into panel (slug, name, description) values
  ('frontier',  'Frontier labs',
   'The original seven. Kept intact so the 2026-08-04 baseline of 1,558 stays interpretable.'),
  ('applied',   'Applied AI',
   'Tier 2. Where the bridge families are actually hired in volume.'),
  ('health-ai', 'Health AI',
   'Tier 3. Tests whether domain background carries a measurable price.'),
  ('bridge-all','Bridge roles, all tiers',
   'Union of the three panels, read through the bridge-role filter.')
on conflict (slug) do nothing;

insert into company (slug, name, ats_type, ats_slug, tier, sector, collect_ok, note) values
  ('openai',     'OpenAI',      'ashby',      'openai',     'frontier','general', true,  null),
  ('anthropic',  'Anthropic',   'greenhouse', 'anthropic',  'frontier','general', true,  null),
  ('xai',        'xAI',         'greenhouse', 'xai',        'frontier','general', true,  null),
  ('scaleai',    'Scale AI',    'greenhouse', 'scaleai',    'frontier','general', true,  null),
  ('cohere',     'Cohere',      'ashby',      'cohere',     'frontier','general', true,  null),
  ('perplexity', 'Perplexity',  'ashby',      'perplexity', 'frontier','general', true,  null),
  ('googleai',   'Google AI',   'custom',     null,         'frontier','general', true,
   'Careers site, three deduped queries. Publishes no salary, no posting date, no description.'),
  ('meta',       'Meta',        'custom',     null,         'frontier','general', false,
   'Excluded on ToS grounds. Row exists so the exclusion stays visible.')
on conflict (slug) do nothing;

insert into panel_member (panel_slug, company_slug)
select 'frontier', slug from company where tier = 'frontier' and collect_ok
on conflict do nothing;
