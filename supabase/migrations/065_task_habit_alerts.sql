-- Phone alerts (via Google Calendar) for tasks and recurring habit blocks.
-- master_tasks.alert_min: null = default (10 min before), -1 = no alert, otherwise minutes before.
alter table master_tasks add column if not exists alert_min integer;
-- habit_blocks.alert_min: null = no alert / not pushed to Google.
alter table habit_blocks add column if not exists alert_min integer;
alter table habit_blocks add column if not exists google_event_id text;
