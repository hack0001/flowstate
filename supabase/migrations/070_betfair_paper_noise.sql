-- =============================================================
-- FlowState — noise-band paper bot
--
-- One row per paper trade from the recorder's noise-band bot
-- (recorder/src/noiseBot.ts): in the last 10 minutes before the off it
-- rests paper offers at the edges of each runner's noise band and exits
-- at the filtered price. Paper only: it never places a bet.
-- Only you can read it; the recorder writes it with its server key.
--
-- Needs 050 first. Safe to re-run.
-- RUN IN SUPABASE SQL EDITOR
-- =============================================================

create table if not exists bf_paper_noise (
  id text primary key,
  market_id text not null,
  selection_id bigint not null,
  race text,
  start_at timestamptz,
  side text,
  entry_at timestamptz,
  entry_price double precision,
  filter_price double precision,
  noise_ticks double precision,
  exit_at timestamptz,
  exit_price double precision,
  stake double precision,
  pnl double precision,
  status text,
  updated_at timestamptz default now()
);
create index if not exists bf_paper_noise_entry on bf_paper_noise (entry_at desc);

alter table bf_paper_noise enable row level security;
drop policy if exists bf_paper_noise_owner on bf_paper_noise;
create policy bf_paper_noise_owner on bf_paper_noise for select to authenticated using (public.is_app_owner());
