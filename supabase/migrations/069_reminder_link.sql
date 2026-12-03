-- A link on a reminder (Skype / Zoom / any URL), with copy + open buttons in the calendar. Safe to re-run.
alter table reminders add column if not exists link text;
