-- X Growth: scout popular tweets, draft tweets in each account's voice, approve, auto-post on a schedule, track results.
-- Three accounts (SoundMoney, WealthMack, Derivative Media). Safe to re-run.

create table if not exists x_accounts (
  key              text primary key,                       -- soundmoney | wealthmack | derivativemedia
  name             text not null,
  handle           text,                                   -- filled in when the account is connected
  x_user_id        text,
  voice            text not null default '',               -- who they are + how they sound (fed to the AI)
  pillars          text not null default '',               -- content topics, one per line
  posting_enabled  boolean not null default false,         -- master switch for automatic posting
  post_times       jsonb not null default '["08:00","12:00","17:00","20:00"]'::jsonb,   -- UK-time slots approved tweets are scheduled into
  followers        integer,
  following        integer,
  connected_at     timestamptz,
  created_at       timestamptz not null default now()
);

-- OAuth tokens. RLS is on with NO policy: nothing but the server (service role) can ever read these.
create table if not exists x_tokens (
  account_key    text primary key references x_accounts(key) on delete cascade,
  access_token   text not null,
  refresh_token  text,
  expires_at     timestamptz,
  scope          text,
  updated_at     timestamptz not null default now()
);
alter table x_tokens enable row level security;

create table if not exists x_watch (                       -- accounts the scout studies
  id            uuid primary key default gen_random_uuid(),
  account_key   text not null references x_accounts(key) on delete cascade,   -- whose niche it feeds
  handle        text not null,
  x_user_id     text,
  followers     integer,
  note          text,
  active        boolean not null default true,
  last_scanned  timestamptz,
  created_at    timestamptz not null default now(),
  unique (account_key, handle)
);

create table if not exists x_scouted (                     -- popular tweets found by the scout
  tweet_id      text primary key,
  account_key   text not null references x_accounts(key) on delete cascade,
  author        text not null,
  text          text not null,
  posted_at     timestamptz,
  likes         integer not null default 0,
  reposts       integer not null default 0,
  replies       integer not null default 0,
  quotes        integer not null default 0,
  author_followers integer,
  score         numeric not null default 0,                  -- engagement relative to the author's size
  used          boolean not null default false,
  scanned_at    timestamptz not null default now()
);
create index if not exists x_scouted_score_idx on x_scouted (account_key, score desc);

create table if not exists x_drafts (
  id             uuid primary key default gen_random_uuid(),
  account_key    text not null references x_accounts(key) on delete cascade,
  text           text not null,
  original_text  text,                                       -- what the AI first wrote (if you edited it)
  topic          text,
  format         text,                                       -- hot take / stat / list / question / story ...
  inspired_by    text,                                       -- scouted tweet id
  source         text not null default 'ai',                 -- ai | manual
  status         text not null default 'pending',            -- pending | scheduled | posted | rejected | failed
  reject_reason  text,
  scheduled_for  timestamptz,
  posted_at      timestamptz,
  tweet_id       text,
  error          text,
  feedback_used  boolean not null default false,             -- already folded into the learned taste profile
  created_at     timestamptz not null default now()
);
create index if not exists x_drafts_status_idx on x_drafts (account_key, status, scheduled_for);

create table if not exists x_posts (                       -- what was posted + how it did
  tweet_id         text primary key,
  account_key      text not null references x_accounts(key) on delete cascade,
  text             text not null,
  topic            text,
  format           text,
  posted_at        timestamptz not null default now(),
  likes            integer not null default 0,
  reposts          integer not null default 0,
  replies          integer not null default 0,
  quotes           integer not null default 0,
  impressions      integer not null default 0,
  checks           integer not null default 0,               -- how many times metrics were refreshed (1d, 3d, 7d)
  last_metrics_at  timestamptz,
  draft_id         uuid
);
create index if not exists x_posts_acct_idx on x_posts (account_key, posted_at desc);

create table if not exists x_follower_log (
  account_key  text not null references x_accounts(key) on delete cascade,
  day          date not null,
  followers    integer not null,
  following    integer,
  primary key (account_key, day)
);

create table if not exists x_taste (                       -- what the AI has learned you like, per account
  account_key  text primary key references x_accounts(key) on delete cascade,
  profile      text not null default '',
  based_on     integer not null default 0,
  updated_at   timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['x_accounts','x_watch','x_scouted','x_drafts','x_posts','x_follower_log','x_taste'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists "owner only" on %I', t);
    execute format('create policy "owner only" on %I for all using (public.is_app_owner()) with check (public.is_app_owner())', t);
  end loop;
end $$;

insert into x_accounts (key, name, voice, pillars) values
 ('soundmoney', 'SoundMoney',
  'SoundMoney is an Austrian economics / sound money YouTube channel. Voice: plain-spoken, curious and punchy. Explains why money loses value and who benefits, without jargon or preaching. Teaches, never gives financial advice or price predictions.',
  E'Inflation and purchasing power\nThe Cantillon effect\nCentral banks and the Federal Reserve\nGold, silver and Bitcoin as hard money\nSaving vs spending, time preference\nAustrian business cycle\nMises, Hayek, Rothbard ideas made simple'),
 ('wealthmack', 'WealthMack',
  'WealthMack is an options-trading psychology platform. Voice: calm, disciplined and honest about risk. Focuses on the mindset side of trading: fear, FOMO, revenge trading, patience, process over outcome. Never promises returns, never gives trade tips or buy/sell calls.',
  E'Fear, greed and FOMO\nRevenge trading and tilt\nRisk management and position sizing\nProcess vs outcome\nJournaling and review habits\nPatience and discipline\nCommon options-trading mindset mistakes'),
 ('derivativemedia', 'Derivative Media',
  'Derivative Media is a local North Wales web developer helping businesses get online (new sites and redesigns). Also posts about workflow and AI: building with AI tools, automation, shipping fast, behind the scenes. Voice: friendly, practical, plain English, small-business focused, a touch of Welsh warmth.',
  E'Why local businesses need a good website\nWebsite mistakes small businesses make\nGoogle Business Profile and local search basics\nWorkflow and automation tips\nBuilding with AI (what works, what does not)\nBehind the scenes of building client sites\nNorth Wales business and local community')
on conflict (key) do nothing;
