-- A tiny log of every scheduled ntfy summary run (morning / afternoon / evening), so a missing notification can be
-- diagnosed from the Calendar > Check connection panel. Safe to re-run.
create table if not exists notify_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  mode text not null,
  ok boolean not null,
  detail text
);
create index if not exists notify_log_at_idx on notify_log (at desc);
alter table notify_log enable row level security;
drop policy if exists "owner only" on notify_log;
create policy "owner only" on notify_log for all
  using (public.is_app_owner()) with check (public.is_app_owner());
