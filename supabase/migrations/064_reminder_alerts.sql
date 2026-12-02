-- Reminders can now carry an alert (minutes before) and be pushed to Google Calendar so the phone buzzes.
-- alert_min null = no alert / not pushed to Google.
alter table reminders add column if not exists alert_min integer;
alter table reminders add column if not exists google_event_id text;
