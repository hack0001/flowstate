-- Ticks on the mobile calendar (/cal) for items that aren't tasks (reminders, routines, calendar events),
-- so a tick on the phone also shows on the Mac. Tasks use their own status instead. Safe to re-run.
create table if not exists calendar_ticks (
  tick_date date not null,
  item_key text not null,
  created_at timestamptz not null default now(),
  primary key (tick_date, item_key)
);
alter table calendar_ticks enable row level security;
drop policy if exists "owner only" on calendar_ticks;
create policy "owner only" on calendar_ticks for all
  using (public.is_app_owner()) with check (public.is_app_owner());
