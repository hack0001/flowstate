-- X Growth extras: threads, quote-tweets, hook analysis, saved tweets, ideas list. Safe to re-run.
alter table x_drafts  add column if not exists thread         jsonb;      -- follow-up tweets after the first (array of text)
alter table x_drafts  add column if not exists quote_tweet_id text;       -- quote-tweet this tweet
alter table x_scouted add column if not exists analysis       jsonb;      -- { hook, why } from "Why it works"
alter table x_scouted add column if not exists saved          boolean not null default false;

create table if not exists x_notes (                          -- per-account ideas list (and video scripts)
  id          uuid primary key default gen_random_uuid(),
  account_key text not null references x_accounts(key) on delete cascade,
  text        text not null,
  script      text,
  done        boolean not null default false,
  created_at  timestamptz not null default now()
);
alter table x_notes enable row level security;
drop policy if exists "owner only" on x_notes;
create policy "owner only" on x_notes for all using (public.is_app_owner()) with check (public.is_app_owner());
