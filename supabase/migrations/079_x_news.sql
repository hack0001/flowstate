-- X Growth: current news feed so tweets are timely, not generic. Safe to re-run.
alter table x_accounts add column if not exists news_queries text;     -- topics to watch for news, one per line
alter table x_drafts   add column if not exists news_title   text;     -- the headline a draft reacts to

create table if not exists x_news (
  id           uuid primary key default gen_random_uuid(),
  account_key  text not null references x_accounts(key) on delete cascade,
  title        text not null,
  source       text,
  url          text not null,
  summary      text,
  age          text,
  used         boolean not null default false,
  fetched_at   timestamptz not null default now(),
  unique (account_key, url)
);
alter table x_news enable row level security;
drop policy if exists "owner only" on x_news;
create policy "owner only" on x_news for all using (public.is_app_owner()) with check (public.is_app_owner());

update x_accounts set news_queries = E'Federal Reserve and interest rates\ninflation and cost of living\ngold price\nBitcoin and sound money\ncentral bank policy' where key = 'soundmoney' and news_queries is null;
update x_accounts set news_queries = E'stock market volatility and VIX\noptions market news\ncompany earnings this week\ntrader psychology and retail trading\nmarket moves and Fed decisions' where key = 'wealthmack' and news_queries is null;
update x_accounts set news_queries = E'AI tools and model releases (OpenAI, Anthropic, Google)\nAI automation for small business\nno-code and workflow automation\nweb design and SEO changes\nUK small business and North Wales business news' where key = 'derivativemedia' and news_queries is null;

alter table x_accounts add column if not exists pinned_tweet_id text;   -- current pinned post on the account (read from X)
