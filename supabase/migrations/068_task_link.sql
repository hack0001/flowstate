-- A link on a task (Skype / Zoom / Meet / any URL), with copy + open buttons in the calendar. Safe to re-run.
alter table master_tasks add column if not exists link text;
