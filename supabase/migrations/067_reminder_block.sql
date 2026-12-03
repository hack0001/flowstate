-- Lets a reminder take up its time slot in the calendar grid (as a block) instead of sitting in the strip at the top
-- of the day. Off by default. Safe to re-run.
alter table reminders add column if not exists show_block boolean not null default false;
