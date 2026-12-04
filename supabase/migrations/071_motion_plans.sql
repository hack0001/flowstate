-- =============================================================
-- FlowState — Animation Plans
--
-- motion_plans  — one animation plan per video: the script (imported from the
--                 video's Google Doc or pasted), format, accent and status.
--                 Optionally linked to a content_items row (the video).
-- motion_shots  — one row per section / shot: the script excerpt, the
--                 animation idea, mode, estimated length, shot card, status
--                 and the Reference Bank clips attached to it.
--
-- Page: app/motion/plans/page.tsx. Needs 048 (is_app_owner) and 060.
-- Safe to re-run. RUN IN SUPABASE SQL EDITOR
-- =============================================================

create table if not exists motion_plans (
  id               uuid primary key default gen_random_uuid(),
  title            text not null,
  content_item_id  uuid references content_items(id) on delete set null,
  script_url       text,
  script_text      text not null default '',
  format           text not null default 'long' check (format in ('long', 'short')),
  accent           text not null default 'teal' check (accent in ('teal', 'gold')),
  notes            text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create table if not exists motion_shots (
  id               uuid primary key default gen_random_uuid(),
  plan_id          uuid not null references motion_plans(id) on delete cascade,
  position         int not null default 0,
  section          text not null default '',
  script_excerpt   text not null default '',
  idea             text not null default '',
  shot_card        text not null default '',
  mode             text not null default 'signature' check (mode in ('signature', 'document', 'ledger', 'meme', 'none')),
  duration_s       numeric,
  status           text not null default 'idea' check (status in ('idea', 'approved', 'built', 'in-edit', 'skip')),
  clip_ids         uuid[] not null default '{}',
  output_name      text,
  notes            text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists motion_shots_plan_idx on motion_shots(plan_id, position);

alter table motion_plans enable row level security;
drop policy if exists owner_only on motion_plans;
create policy owner_only on motion_plans for all to authenticated
  using (public.is_app_owner()) with check (public.is_app_owner());

alter table motion_shots enable row level security;
drop policy if exists owner_only on motion_shots;
create policy owner_only on motion_shots for all to authenticated
  using (public.is_app_owner()) with check (public.is_app_owner());

-- Make the API see the new tables straight away (otherwise: "Could not find the table … in the schema cache").
notify pgrst, 'reload schema';
