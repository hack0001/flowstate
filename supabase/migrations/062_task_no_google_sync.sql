-- Tasks brought in from Google Calendar ("Move to FlowState only") must stay
-- FlowState-only: never pushed back to Google when edited or moved.
alter table master_tasks add column if not exists no_google_sync boolean not null default false;
