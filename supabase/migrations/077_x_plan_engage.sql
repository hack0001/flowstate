-- X Growth: weekly content plan + engagement hunter. Safe to re-run.
create table if not exists x_plan (
  id          uuid primary key default gen_random_uuid(),
  account_key text not null references x_accounts(key) on delete cascade,
  items       jsonb not null default '[]',      -- [{day, topic, format, angle, hook}]
  created_at  timestamptz not null default now()
);
create table if not exists x_engage (
  id               uuid primary key default gen_random_uuid(),
  account_key      text not null references x_accounts(key) on delete cascade,
  tweet_id         text not null,
  author           text not null,
  author_followers integer,
  text             text not null,
  likes            integer not null default 0,
  replies          integer not null default 0,
  posted_at        timestamptz,
  reply_options    jsonb not null default '[]', -- drafted replies (you post them yourself)
  status           text not null default 'new', -- new | done | skipped
  created_at       timestamptz not null default now(),
  unique (account_key, tweet_id)
);
do $$ declare t text; begin
  foreach t in array array['x_plan','x_engage'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists "owner only" on %I', t);
    execute format('create policy "owner only" on %I for all using (public.is_app_owner()) with check (public.is_app_owner())', t);
  end loop;
end $$;
