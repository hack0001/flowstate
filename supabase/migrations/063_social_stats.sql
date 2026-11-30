-- Follower counts for the Home dashboard "socials" boxes. Entered by hand
-- (click a box on Home); prev_followers keeps the last value for the +/- delta.
create table if not exists social_stats (
  platform text primary key,
  handle text,
  followers integer not null default 0,
  prev_followers integer,
  updated_at timestamptz not null default now()
);
alter table social_stats enable row level security;
drop policy if exists "owner only" on social_stats;
create policy "owner only" on social_stats for all
  using (public.is_app_owner()) with check (public.is_app_owner());
