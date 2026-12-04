# FlowState Betfair recorder

A small always-on program that runs on its own server in London. It:

- **records GB and IE horse racing prices**: every runner's best back and lay prices, the money available and the last traded price. That's every minute from 75 minutes before the off, every 30 seconds from 30 minutes, and every 5 seconds in the last 10 minutes until the race goes off. A snapshot is skipped when nothing moved.
- **records the big football, tennis and golf markets** (version 1.1):
  - **Football:** Premier League, Championship, FA Cup, League Cup, Champions League, Europa and Conference League, La Liga, Serie A, Bundesliga, Ligue 1, Scottish Premiership, Eredivisie, Primeira Liga, the main domestic cups and international tournaments, plus any match with £200k or more matched. Match Odds, Over/Under 2.5 and Both Teams to Score every 5 minutes from 3 hours before kick-off, every minute from an hour, every 15 seconds in the last 10 minutes, then every minute in-play. Over/Under 1.5 and 3.5 and Correct Score up to kick-off (the football strategies use them).
  - **Tennis:** ATP, WTA, Grand Slam and team-event singles Match Odds: every 5 minutes from 2 hours out, every minute from an hour, every 30 seconds in the last 15 minutes and in-play. Start times are only a guide in tennis, so it keeps checking every 2 minutes until the match starts.
  - **Golf:** the Winner market for the PGA Tour, DP World Tour, majors, LIV and the Ryder and Presidents Cups: every 2 hours from 3 days out, every 30 minutes on the last day, every 10 minutes during the tournament.
  - Results (the winning selections) once Betfair settles each market. These need migration 054; until it's run they're paused and FlowState says so, while racing carries on.
- **saves race details for breakdowns**: race type, the race name (distance, class, handicap), venue, country, runners, jockeys, trainers, ages, weights, official ratings, stalls, forecast prices, total matched, the time of the off, winners, non-runners and Betfair Starting Prices (if your key provides them).
- **keeps the Desk and Strategies paper bots running** after you press Start in FlowState, so the tab can be closed.
- **archives** each day older than three days into one compressed file in Supabase Storage (about a tenth of the size). Downloads and replays in FlowState read those files automatically.
- **writes a heartbeat**, so FlowState's Data and Setup tabs show whether it's online and flag any gaps.

**Paper only.** It can call only Betfair's two read-only operations (listing markets and reading prices), and there is no bet-placing code anywhere in FlowState.

## How it copes with failures

- Every request to Betfair or Supabase has a 15-second time limit and is retried with a pause on network trouble. One failed request skips one check; nothing else stops.
- If Supabase is unreachable, writes wait in order (copied to disk every 30 seconds while they're waiting) and go through when it's back. Duplicate snapshots are ignored, so retries are safe.
- If Betfair refuses the login (wrong password or key, or a locked account), it pauses logins for 30 minutes rather than retrying and getting the account locked.
- If the program crashes or the server reboots, systemd starts it again within 10 seconds.
- Each minute it records how many checks worked and failed, so FlowState can show where prices are missing.

## Costs, and what stops a bug running them up

| Service | What a bug could cost | Why |
|---|---|---|
| AWS Lightsail | Nothing beyond the monthly price | Fixed price; CPU is included. Only outbound data past the plan's allowance (1 to 2 TB a month) is charged, and the recorder uses a few GB. |
| Betfair | Nothing | Reading prices is free. Too many requests get refused for a while, not charged. |
| Supabase (free plan) | Nothing | Free projects aren't billed; going over a limit restricts the project instead. On a paid plan, keep the spend cap switched on. |
| Vercel | Nothing | The recorder never calls your Vercel app. |

Built-in limits on top of that (`src/guard.ts`):

- **Only Betfair and your Supabase project can be contacted.** Any other address is refused.
- **At most 8 requests a second to Betfair and 15 to Supabase.** Extra requests wait their turn instead of bursting.
- **At most 150,000 Betfair and 250,000 Supabase requests a day**, well over twice a busy day with every sport. If a bug ever hits a limit, the recorder stops contacting that service until midnight UK time, and FlowState's Data and Setup tabs show why.
- **Logins are spaced at least a minute apart, even across restarts**, and a refused login pauses logins for 30 minutes.
- **Disk use is capped:** pending writes are limited, and system logs are size-limited by Ubuntu.

For peace of mind, add an AWS budget alert (free): AWS console → **Billing and Cost Management → Budgets → Create budget → Monthly cost budget**, set $10, and add your email. AWS then emails you if the month's bill heads past it.

## Set it up (about 20 minutes)

### 1. Supabase

1. In the Supabase SQL editor, run `supabase/migrations/053_betfair_recorder.sql`, then `054_betfair_more_sports.sql`. It adds the recorder's tables and the private `betfair-archive` storage bucket. It also removes the old once-a-minute schedule if you ever ran it.
2. In Supabase, go to **Project Settings → API Keys** and copy:
   - your **Project URL** (`https://xxxx.supabase.co`)
   - the **secret key**, labelled `service_role` on older projects. Not the anon/publishable key. It lets the recorder write without being logged in as you, so it only ever goes on the server.

### 2. Push FlowState

Commit and push in GitHub Desktop. The server downloads the recorder from GitHub, so it must be there first.

### 3. Create the server (AWS Lightsail)

1. Go to **lightsail.aws.amazon.com** and choose **Create instance**.
2. **Instance location:** London, Zone A (eu-west-2a). It must be in the UK or Ireland because Betfair blocks logins from some countries, including the US.
3. **Platform:** Linux/Unix. **Blueprint:** OS Only → **Ubuntu 24.04 LTS**.
4. **Plan:** the **$7/month** plan (1 GB memory, with an IPv4 address). The $5 plan (512 MB) also works; the setup adds swap space to help. New Lightsail accounts usually get the first three months free on these plans.
5. Name it `flowstate-recorder` and choose **Create instance**.
6. When it's running, open it, go to the **Networking** tab and, under both IPv4 and IPv6 firewall, **delete the HTTP (80) rule**. Keep SSH (22). The recorder accepts no incoming connections at all.

### 4. Install the recorder

1. On the instance page, choose **Connect using SSH**. A terminal opens in your browser.
2. Paste these two lines and press Enter:

   ```
   curl -fsSL https://raw.githubusercontent.com/hack0001/flowstate/main/recorder/deploy/setup.sh -o setup.sh
   sudo bash setup.sh
   ```

3. When asked, enter:
   - your Betfair username, password and app key (the `1.0-DELAY` one)
   - the Supabase Project URL and secret key

   Passwords and keys are hidden as you type. They're saved in `/etc/flowstate-recorder.env`, readable only by root and the recorder.

4. The script runs a setup check (Betfair login, Supabase tables, writes, archive bucket) and, if everything passes, starts the recorder. If something fails it says what; fix it and run `sudo bash setup.sh` again.

### 5. Check it in FlowState

Open Betfair Desk → **Data** or **Setup**. The recorder line should turn green within a minute, and "Races" and "Price snapshots" start rising as the day's races come within 75 minutes of the off.

## Betfair historical data (free)

The Backtest and Insights tabs can also run on Betfair's own historical data, which goes back years. The free **Basic** plan has each selection's last traded price and the result (and SP for racing), with no back/lay prices and no money matched.

1. Go to **historicdata.betfair.com** and log in with your Betfair account. For each sport (Horse Racing, Soccer, Tennis, Golf) choose the **Basic** plan and the dates you want, then check out. It costs £0 and adds the data to your account.
2. Run `supabase/migrations/058_betfair_history.sql` in the Supabase SQL editor (once). It creates the private `betfair-history` storage bucket.
3. On the server, update the recorder and start the import with the same dates and the sports you want:

   ```
   sudo bash /opt/flowstate/recorder/deploy/update.sh
   sudo bash /opt/flowstate/recorder/deploy/history.sh 2025-11-01 2026-11-17 racing,football,tennis,golf
   ```

It runs in the background, one sport after another, at the same 8 requests a second as the recorder: a few hours for a year of all four. Watch it with `sudo journalctl -u flowstate-history -f`; stop it with `sudo systemctl stop flowstate-history`. Days already imported are skipped, so running it again carries on where it left off; add `--force` at the end to redo them.

**What's downloaded:** only the markets FlowState uses, not everything Betfair quotes for the basket (around 1 GB a year for racing alone):

| Sport | Markets | Kept |
|---|---|---|
| Racing | GB and IE Win, and Place | Win: every 5 minutes from 3 hours out, every minute in the last 75. Place: every 5 minutes from an hour out, every minute in the last 10 (about a fifth of the size) |
| Football | Match Odds, Over/Under 2.5, Both Teams to Score, in England/Scotland (GB), Spain, Italy, Germany, France, Netherlands, Portugal | every 5 minutes from 3 hours out, every minute in the last hour and in play (up to 150 minutes) |
| Tennis | singles Match Odds | every 5 minutes from 2 hours out, every minute in the last 30, every 2 minutes in play |
| Golf | tournament Winner | hourly from 3 days out and through the tournament |

**Place markets for days already imported:** `sudo bash /opt/flowstate/recorder/deploy/history.sh 2025-11-01 2026-10-31 racing --only=PLACE` adds just the Place markets. They feed the scout's Win-against-Place test only; every other racing analysis, list and backtest uses Win markets. The live recorder saves Place markets too (a third as often as Win, in the last hour), for the same test on real back and lay prices.

**Storage:** Betfair's files are read on the server and thrown away; only the sample above is kept, as one gzipped file per sport per day (`betfair-history/<sport>/YYYY-MM-DD.json.gz`). Expect roughly 100 to 150 MB a year for all four sports (racing alone 20 to 40 MB), within Supabase's free 1 GB of file storage, and nothing in the database. The download itself is free on Lightsail (incoming data isn't charged).

## The scout: testing ideas on the history

Once history is imported, the scout tests betting ideas on it and writes a report you can read in FlowState (Betfair → Insights → Scout report):

```
sudo bash /opt/flowstate/recorder/deploy/study.sh           # run now (a few minutes)
sudo bash /opt/flowstate/recorder/deploy/study.sh weekly    # also every Monday at 6am
```

It measures every idea against the efficient price (Betfair SP for racing, the last price before kick-off for football): backing earlier only pays if the earlier price beats that, after commission. It reports racing (price 20 minutes out against SP by rank, the best time to back the favourite, steamers and drifters) and football (Over/Under 2.5, Both Teams to Score, Match Odds by entry time), then searches about 2,000 simple rules. A rule only passes if it was profitable on the earlier two-thirds of the months, stayed profitable on the later third, its price beat the efficient price steadily, and most months were up. It says how many rules would pass by luck alone, and keeps a ledger of passed systems that it re-checks every run.

It also fits Bill Benter's model (`src/benter.ts`): a fundamental model of each runner's chance from form (racing) or team strength (football: Elo, recent points, rest, over-2.5 rate), combined with the market price at bet time. Each variable is tested as price + that variable against price alone, on later months only, so you see which ones add something the market hasn't priced. A known-answer test on made-up races runs first, to prove the method finds a real factor and ignores a useless one. To add a new variable later (ratings, trainer, jockey, xG), add it as a column there and it gets the same test.

For football it also tests markets against each other (`src/implied.ts`, ideas from the Sportshacker blog): whether the Match Odds price, turned into a score grid, agrees with the Over/Under price; whether team ratings implied by recent closing prices predict where an early price will move by kick-off (a pre-match trade); and whether the market's view or the Dixon-Coles results model is right when they disagree.

It also tests range trading in stable markets (selling gamma), for racing and football before the off: how to tell a stable market (range width, drift, how often the price turns back, whether it has tested both sides), whether stability lasts, and backing at the top of a range or laying at the bottom, with the same trade checked on your recordings' real back and lay prices.

In-play football is treated as options: the Over/Under price gives the market's implied goal rate for the rest of the match (its implied volatility), checked against what actually happens at each score and minute, with the time-decay check and rules for buying gamma (backing Over) or selling it (backing Under). The goal-timing shape is measured from the data so the maths isn't fooled by goals coming faster late in matches.

Trades are tested two ways: taking the price on offer, and offering prices and waiting to be matched (how FlowState's owner trades). Offering earns the spread instead of paying it, but an offer only fills if the price comes to it, and tends to fill when the price is moving against you. Range trades use resting orders at the edges of the range, the way a range trader works; the report compares being first in the queue at a price with joining the back of it, and the recordings check the same thing on real back and lay prices.

Racing markets are also treated as a whole, since the runners' chances add up to about 100%: volatility is measured as the share of the market moving per minute (the live meter on the Data tab uses the same measure), drifts are split into knock-on drifts (others were backed) and own-news drifts, and the scout tests book pressure (when the chances add up to well over 100%, do the horses that haven't moved drift next?) and steam exhaustion.

## Day to day

| To… | Run on the server |
|---|---|
| Watch what it's doing | `sudo journalctl -u flowstate-recorder -f` |
| Update after you push a change | `sudo bash /opt/flowstate/recorder/deploy/update.sh` |
| Re-run the setup check | `cd /opt/flowstate/recorder && sudo systemd-run --quiet --wait --pipe --collect --uid=recorder -p EnvironmentFile=/etc/flowstate-recorder.env -p WorkingDirectory=$PWD ./node_modules/.bin/tsx src/check.ts` |
| Stop / start it | `sudo systemctl stop flowstate-recorder` / `sudo systemctl start flowstate-recorder` |
| Change a password or key | `sudo nano /etc/flowstate-recorder.env`, then `sudo systemctl restart flowstate-recorder` |
| Record only (don't run the bots) | add `RUN_BOTS=0` to the settings file and restart |

The paper bots only run when you've pressed **Start** in FlowState; **Stop** there stops them on the server too. Recording runs all the time.

## Settings

Timings are in `src/config.ts` (cadence, archive age, time limits). Bot settings stay where they were: `CONFIG` in `lib/betfair/engine.ts` and `STRAT` in `lib/betfair/strategies.ts`. After changing anything, push, then run the update command.

## Storage

A day of GB/IE racing is a few MB in the database; a busy Saturday of football, tennis and golf is roughly 20 to 40 MB more. After three days the recorder moves each day into `betfair-archive/YYYY-MM-DD.json.gz`, about a tenth of the size. Markets still running (a golf tournament, a match awaiting its result) wait until they've settled. It writes the file, reads it back to check it, and only then deletes the database copy. Race details and results stay in the database, as they're small. Supabase's free plan includes 500 MB of database and 1 GB of file storage: the database stays around 100 to 150 MB, and the archive grows by very roughly 0.5 to 1 GB a year with every sport on. Keep an eye on Storage in the Supabase dashboard after a few months.

## Limits of the free (delayed) Betfair key

- **Delay:** prices arrive 1 to 180 seconds late, and the delay varies. That's fine for "20 minutes before the off". For "at the off", backtests should use the last recorded price or the Starting Price, not assume second-level accuracy.
- **Total matched:** the price data doesn't include it, so the recorder takes it from the market list once a minute. It's stored on every snapshot and on the race.
- **Price depth:** only the best three price levels are available. The recorder keeps the best one.

## Security

- Secrets live only in `/etc/flowstate-recorder.env` (mode 640, root:recorder) and in Vercel. Nothing secret is in the code or on GitHub.
- The recorder runs as a dedicated user with no shell, and systemd locks it down: read-only system, no home directories, its own temp space, and writes only to `/var/lib/flowstate-recorder`.
- The server accepts no incoming connections apart from SSH. Ubuntu security updates install automatically.
- Betfair access is limited in code to the two read-only operations.

**Recordings only (default).** The scout now uses only the recorder's real back and lay prices. The Betfair history files hold last traded prices only, which bounce across the spread and made trades look profitable that weren't. The recordings section adds volatility and option checks on real prices: how much prices really move compared with the last trade, whether volatility can be forecast, the barrier formula, how often moves are jumps, whether jumps carry on (buying volatility) and whether stable markets stay stable (selling volatility). It also tests offering on both sides of the spread (market making) and the chance of a resting order filling, with fills judged three ways: the price moving through your order, the money traded at your price clearing the queue ahead of you, and the best case of being first in the queue. To run the old history sections too: `sudo SCOUT_HISTORY=1 bash /opt/flowstate/recorder/deploy/study.sh`.

**Deeper prices and traded money.** The racing recorder asks Betfair for the top 3 prices each side and the money traded at each price on each runner, keeping the prices near the spread (best back − 3 ticks to best lay + 3 ticks) as a small extra item on each runner in a snapshot. That is what lets the scout judge whether a resting order would really have filled. If Betfair refuses traded money on the free key, the recorder carries on with the top 3 prices alone and logs it once. `npm run check` reports which you're getting.

**Football on your recordings.** Four tests on the recorder's real football prices: lines out of step before kick-off (Over/Under 1.5, 2.5 and 3.5 and Correct Score against the score grid the Match Odds price implies: does the gap close by kick-off, and does backing the other market's side pay); overshoot after a goal (are the first prices after the reopen too keen on more goals); time decay by game state (is the Over 2.5 price right at each stage and score situation, i.e. when to sell or buy gamma); and offering on both sides of Under 2.5 in play between goals, with fills judged three ways.

**The random-order experiment.** Instead of hand-picking rules, the scout places 40 imaginary offers per race with every setting random (runner, time, back or lay first, where the entry rests, exit distance, waits, stop) and records what happened to each, with the market conditions at the time. A ridge regression learns from the earlier days which settings and conditions pay, and is judged on the later days it never saw.

**Signal and noise.** The engineer's view of volatility on the last 10 minutes at 5-second steps: frequency analysis (movement at each timescale against a random walk), RMS of the noise and the signal by price band (the local-level model a Kalman filter uses), whether prices come back to a moving average or a Kalman filter, and trading the noise band (offers at the filtered price ± 1 to 2 noise RMS, exit at the filtered price).

**Noise-band paper bot.** `src/noiseBot.ts` trades the scout's signal-and-noise finding live on paper in the last 10 minutes before each race: a Kalman filter tracks each top-six runner's true price, paper offers rest at the filtered price ± 1.5 × the noise size, and the exit is offered at the filtered price (taken after a minute or at the off). Strict fills: the price must stay through the order for two updates with £10+ on the other side. Needs `supabase/migrations/070_betfair_paper_noise.sql`; results show on FlowState's Strategies tab. Paper only. The recorder also skips delayed-feed responses that arrive out of order (an older last-matched time than one already recorded) and logs how many.

**Market simulator.** `src/simulator.ts` builds an artificial Betfair market to test offering where the free key's delayed seconds can't: six horses whose true chances add up to 100% (one comes in, the others go out), real order books with first-come first-served queues, market makers, noise traders, informed traders (a few seconds late), herding traders and value traders. It runs a grid of worlds, marks those whose minute-level behaviour matches your recordings, and reports how the noise-band and join-both-sides tactics do in each. It runs as part of the scout (about a minute).
