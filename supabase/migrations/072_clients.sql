-- Client pipeline (/clients): prospective clients for website builds / redesigns, from first email through to launch.
-- Safe to re-run.
create table if not exists clients (
  id               uuid primary key default gen_random_uuid(),
  business         text not null,
  contact_name     text,
  email            text,
  phone            text,
  website          text,
  job_type         text not null default 'New site',      -- New site | Redesign | Other
  value            numeric,                                -- quoted / expected price
  deposit_paid     boolean not null default false,
  stage            text not null default 'Lead',
  follow_up        date,                                   -- "chase on" date (also shown on the calendar + in notifications)
  notes            text,
  log              jsonb not null default '[]'::jsonb,     -- [{ "at": ISO time, "text": "..." }]
  stage_changed_at timestamptz not null default now(),
  created_at       timestamptz not null default now()
);
create index if not exists clients_stage_idx on clients (stage);
create index if not exists clients_follow_up_idx on clients (follow_up);
alter table clients enable row level security;
drop policy if exists "owner only" on clients;
create policy "owner only" on clients for all
  using (public.is_app_owner()) with check (public.is_app_owner());
