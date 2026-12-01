// The "scout": tests betting ideas on the imported Betfair history and writes a
// report FlowState shows on the Insights tab.
//
//   sudo bash /opt/flowstate/recorder/deploy/study.sh
//
// The yardstick is the efficient market idea: Betfair's starting price (racing)
// and the last price before kick-off (football) have the most money behind them,
// so they are the best estimate of each selection's real chance. Backing earlier
// only pays if the earlier price is better than that, after commission. Every
// idea is measured two ways:
//   value   the price you got compared with the efficient price: if SP is fair, this
//           is what the bet is worth on average (steady, needs fewer races)
//   actual  what really happened, win or lose (the real test, but noisier)
//
// The scout guards against luck: rules are found on the earlier two-thirds of the
// months and must also pay on the later third, most months must be profitable, and
// it reports how many rules it tried and how many would pass by chance alone.
// Systems that pass are kept in a ledger and re-checked every run on new data.
//
// Reads only. Places no bets.

import zlib from 'zlib'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { loadConfig } from './config'
import { installGuard } from './guard'
import { errText, log } from './log'
import { HISTORY_BUCKET, expandHistory, historyPath, type HistDay, type HistIndex } from '../../lib/betfair/history'
import { pickPath, OFF } from '../../lib/betfair/insights'
import { ladderMid, tickDown, tickUp, ticksBetween } from '../../lib/betfair/ticks'
import { footballBenter, overUnderBlend, racingBenter, selfTest, type Deps } from './benter'
import { horseImplied, impliedSection, placeRacesOf, racingPricePath, winVsPlace, type PlaceRace } from './implied'

const C = 0.05                                      // commission on net winnings
const REPORT_DIR = 'reports'

// ------------------------------------------------------------------ helpers
const avg = (xs: number[]) => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0
function tStat(xs: number[]) {
  if (xs.length < 3) return 0
  const m = avg(xs), sd = Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1))
  return sd > 0 ? m / (sd / Math.sqrt(xs.length)) : 0
}
const pct = (x: number, dp = 1) => (x >= 0 ? '+' : '−') + Math.abs(x * 100).toFixed(dp) + '%'
const fx = (x: number, dp = 2) => x.toFixed(dp)
const band = (v: number, edges: number[], labels: string[]) => { for (let i = 0; i < edges.length; i++) if (v < edges[i]) return labels[i]; return labels[labels.length - 1] }
function table(head: string[], rows: (string | number)[][]) {
  return [`| ${head.join(' | ')} |`, `|${head.map((_, i) => i ? '---:' : '---').join('|')}|`, ...rows.map(r => `| ${r.join(' | ')} |`)].join('\n')
}

// One bet's two measures, per £1 staked (back) or £1 lay stake (lay).
// p = the efficient market's chance (from SP or the closing price, overround removed).
function backValue(price: number, p: number) { return p * (price - 1) * (1 - C) - (1 - p) }
function backActual(price: number, won: boolean) { return won ? (price - 1) * (1 - C) : -1 }
function layValue(price: number, p: number) { return (1 - p) * (1 - C) - p * (price - 1) }
function layActual(price: number, won: boolean) { return won ? -(price - 1) : 1 - C }

// `ex` (when the market's chance is known): lets the scout run an exact check on the number of winners,
// which matters for lay bets at big prices (rare, huge losses) where the t-test is badly fooled.
type Bet = { month: string; value: number; actual: number; ex?: { p: number; won: boolean; lay: boolean } }
const backBet = (month: string, price: number, p: number, won: boolean): Bet => ({ month, value: backValue(price, p), actual: backActual(price, won), ex: { p, won, lay: false } })
const layBet = (month: string, price: number, p: number, won: boolean): Bet => ({ month, value: layValue(price, p), actual: layActual(price, won), ex: { p, won, lay: true } })

// Chance of a winner count at least this good if the market's chances were right
// (lay: this few winners or fewer; back: this many or more). Exact (Poisson-binomial) while
// the expected number of winners is small, which is where the t-test goes wrong; null otherwise.
function exactP(bets: Bet[]): number | null {
  if (!bets.length || bets.some(b => !b.ex) || new Set(bets.map(b => b.ex!.lay)).size > 1) return null
  const lay = bets[0].ex!.lay
  const ps = bets.map(b => b.ex!.p), w = bets.filter(b => b.ex!.won).length
  if (ps.reduce((a, b) => a + b, 0) > 60) return null
  // dist[k] = chance of exactly k winners, tracked up to K (the rest lumped into the last cell)
  const K = lay ? w + 1 : w
  let dist = new Float64Array(K + 1); dist[0] = 1
  for (const p of ps) {
    const nx = new Float64Array(K + 1)
    for (let k = 0; k <= K; k++) { if (!dist[k]) continue; nx[k] += dist[k] * (1 - p); nx[Math.min(K, k + 1)] += dist[k] * p }
    dist = nx
  }
  let below = 0
  for (let k = 0; k < (lay ? w + 1 : w); k++) below += dist[k]
  return Math.min(1, Math.max(0, lay ? below : 1 - below))
}
// p-value for a set of bets: the t-test, or the exact winner count if that's stricter
const pBets = (bets: Bet[], t: number) => Math.max(pOf(t), exactP(bets) ?? 0)
type Summary = { n: number; value: number; roi: number; t: number; vt: number; monthsUp: number; months: number; beatEff: number }
function summarise(bets: Bet[], beat?: number[]): Summary {
  const byMonth = new Map<string, number>()
  for (const b of bets) byMonth.set(b.month, (byMonth.get(b.month) ?? 0) + b.actual)
  const months = [...byMonth.values()]
  return { n: bets.length, value: avg(bets.map(b => b.value)), roi: avg(bets.map(b => b.actual)), t: tStat(bets.map(b => b.actual)), vt: tStat(bets.map(b => b.value)),
    monthsUp: months.filter(v => v > 0).length, months: months.length, beatEff: beat ? avg(beat) : NaN }
}

// ------------------------------------------------------------------ data
type Runner = {
  race: string; month: string; day: string; venue: string; rt: string; hcap: boolean; furlongs: number | null; n: number; hour: number
  px: (number | null)[]; rank: number[]; sp: number; p: number; won: boolean
  horse: string; t: number; spRank: number
  e2: number | null; e3: number | null; last: number | null   // prices 2 and 3 hours before, and the last before the off
  imp?: number | null                   // chance from implied ratings (earlier SPs only), set after loading
  h?: HorseHistory                      // the horse's earlier runs in the data (filled in after loading)
}
type HorseHistory = { runs: number; days: number; lastWon: boolean; lastFavLost: boolean; lastSp: number; lastMove: number | null; course: boolean; distDelta: number | null; typeChange: boolean }
const R_OFFSETS = [3600, 1800, 1200, 600, 300]
const F_OFFSETS = [10800, 7200, 3600, 1800, 600]
// prices and ranks are kept as short arrays (one slot per time above) to keep memory down
const ri = (o: number) => R_OFFSETS.indexOf(o)
const fi = (o: number) => F_OFFSETS.indexOf(o)

function furlongs(name?: string | null) {
  const m = (name ?? '').match(/(?:(\d+)m)?\s*(?:(\d+)f)?/i)
  const mi = Number(m?.[1] ?? 0), f = Number(m?.[2] ?? 0)
  return mi || f ? mi * 8 + f : null
}

// Reads each day's file in turn and hands it to fn, so only a few days are in memory at once.
async function forEachDay(store: ReturnType<ReturnType<typeof createClient>['storage']['from']>, sport: 'racing' | 'football' | 'tennis' | 'golf', fn: (d: HistDay) => void): Promise<number> {
  const { data: idxFile } = await store.download(`${sport}/index.json`)
  if (!idxFile) return 0
  const idx = JSON.parse(await idxFile.text()) as HistIndex
  const q = Object.keys(idx.days).sort()
  let n = 0
  const worker = async () => {
    for (let d = q.shift(); d; d = q.shift()) {
      const { data } = await store.download(historyPath(sport, d))
      if (!data) continue
      let day: HistDay
      try { day = JSON.parse(zlib.gunzipSync(Buffer.from(await data.arrayBuffer())).toString('utf8')) as HistDay } catch { continue }
      fn(day); n++
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()])
  return n
}

function racingRunners(days: HistDay[]): Runner[] {
  const rows: Runner[] = []
  for (const d of days) {
    const { markets, snaps } = expandHistory(d, 'racing')
    for (const m of markets) {
      if (m.market_type !== 'WIN') continue           // Place markets are only for the Win-against-Place test
      const path = pickPath(m, snaps.get(m.market_id) ?? [], [...R_OFFSETS, 7200, 10800], 180)
      const sps = m.runners.filter(r => !m.removed?.includes(r.id) && m.bsp[String(r.id)]).map(r => ({ id: r.id, sp: m.bsp[String(r.id)] }))
      if (sps.length < 3 || !m.winners?.length) continue
      const book = sps.reduce((a, r) => a + 1 / r.sp, 0)
      const priceAt = (o: number, id: number) => { const r = path[String(o)]?.runners.find(x => x[0] === id); return r ? (r[1] ?? r[5]) : null }
      const ranks: Record<number, Map<number, number>> = {}
      for (const o of R_OFFSETS) {
        const pr = sps.map(r => [r.id, priceAt(o, r.id)] as const).filter(([, v]) => v).sort((a, b) => a[1]! - b[1]!)
        ranks[o] = new Map(pr.map(([id], i) => [id, i + 1]))
      }
      const start = new Date(m.start_at)
      const spRank = new Map([...sps].sort((a, b) => a.sp - b.sp).map((r, i) => [r.id, i + 1]))
      for (const r of sps) {
        const px = R_OFFSETS.map(o => priceAt(o, r.id)), rank = R_OFFSETS.map(o => ranks[o].get(r.id) ?? 99)
        rows.push({ race: m.market_id, month: m.start_at.slice(0, 7), day: '', venue: m.venue ?? m.event, rt: m.race_type ?? 'Unknown', hcap: /hcap|handicap/i.test(m.market_name ?? ''),
          furlongs: furlongs(m.market_name), n: sps.length, hour: start.getUTCHours(), px, rank, sp: r.sp, p: (1 / r.sp) / book, won: m.winners.includes(r.id),
          horse: (m.runners.find(x => x.id === r.id)?.name ?? '').replace(/^\d+\.\s*/, '').toLowerCase(), t: start.getTime(), spRank: spRank.get(r.id) ?? 99,
          e2: priceAt(7200, r.id), e3: priceAt(10800, r.id), last: (() => { const x = path[OFF]?.runners.find(q => q[0] === r.id); return x ? (x[1] ?? x[5]) : null })() })
      }
    }
  }
  return rows
}

type Sel = { month: string; country: string; type: string; side: string; px: (number | null)[]; close: number; p: number; won: boolean }
function footballSelections(days: HistDay[]): Sel[] {
  const rows: Sel[] = []
  for (const d of days) {
    const { markets, snaps } = expandHistory(d, 'football')
    for (const m of markets) {
      if (!['OVER_UNDER_25', 'BOTH_TEAMS_TO_SCORE', 'MATCH_ODDS'].includes(m.market_type) || !m.winners?.length) continue
      const path = pickPath(m, snaps.get(m.market_id) ?? [], F_OFFSETS, 300)
      const close = path[OFF]
      if (!close) continue
      const closePx = new Map(close.runners.map(r => [r[0], r[1] ?? r[5]]))
      const book = [...closePx.values()].reduce((acc: number, v) => acc + (v ? 1 / v : 0), 0)
      if (!book) continue
      m.runners.forEach((r, i) => {
        const c = closePx.get(r.id)
        if (!c) return
        const side = m.market_type === 'MATCH_ODDS' ? (/draw/i.test(r.name) ? 'Draw' : i === 0 ? 'Home' : 'Away') : r.name.replace(/ 2\.5 Goals/i, '')
        const px = F_OFFSETS.map(o => { const x = path[String(o)]?.runners.find(q => q[0] === r.id); return x ? (x[1] ?? x[5]) : null })
        rows.push({ month: m.start_at.slice(0, 7), country: m.country ?? '?', type: m.market_type, side, px, close: c, p: (1 / c) / Math.max(1, book), won: m.winners!.includes(r.id) })
      })
    }
  }
  return rows
}

// ------------------------------------------------------------------ rule search with a time split
// knownAt (on filters): seconds before the start when the filter's information is available;
// a rule that bets earlier than that can't use it (that would be using the future).
type Cond = Filter<Runner>
type Found = { rule: string; train: Summary; test: Summary; all: Summary; pTrain: number; pTest: number; pAll: number; q: number; passed: boolean }

// ------------------------------------------------------------------ p-values and the luck check
// p: the chance of a profit at least this big if the rule really had no edge (one-sided, from t).
// With thousands of rules tried, some will have tiny p-values by luck, so each rule also gets a
// q-value (Benjamini-Hochberg): roughly, the share of rules this good that would be luck. A rule
// passes only if all of these hold:
//   p (all months) below ALPHA, the threshold you set (default 0.05)
//   p on the later months alone below 0.05 (it kept working on data it wasn't found on)
//   q below 0.10 (unlikely to be one of the lucky ones out of everything tried)
//   at least 60% of months profitable
export const ALPHA = Number(process.env.SCOUT_ALPHA ?? 0.05)
function normCdf(z: number) {   // Abramowitz-Stegun approximation
  const t = 1 / (1 + 0.2316419 * Math.abs(z)), d = 0.3989423 * Math.exp(-z * z / 2)
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))))
  return z > 0 ? 1 - p : p
}
const pOf = (t: number) => 1 - normCdf(t)
const pfmt = (p: number) => p < 0.0001 ? '<0.0001' : p.toFixed(4)

// Fills q-values (over `tested` rules, untested ones counting as p = 1) and the pass flag.
function judge(found: Found[], tested: number) {
  const order = [...found].sort((a, b) => a.pTrain - b.pTrain)
  let minQ = 1
  for (let i = order.length - 1; i >= 0; i--) { minQ = Math.min(minQ, order[i].pTrain * tested / (i + 1)); order[i].q = minQ }
  for (const f of found) f.passed = f.pAll < ALPHA && f.pTest < 0.05 && f.test.roi > 0 && f.q < 0.10 && f.all.monthsUp / Math.max(1, f.all.months) >= 0.6
  found.sort((a, b) => (Number(b.passed) - Number(a.passed)) || a.pAll - b.pAll)
}

function makeFound(rule: string, bets: Bet[], cut: string, valueCheck: boolean): Found | null {
  const train: Bet[] = [], test: Bet[] = []
  for (const b of bets) (b.month < cut ? train : test).push(b)
  if (train.length < 150 || test.length < 50) return null
  const s = summarise(train)
  if (s.roi <= 0 || s.t < 1.5 || (valueCheck && s.value <= -0.02)) return null
  const t = summarise(test), a = summarise(bets)
  return { rule, train: s, test: t, all: a, pTrain: pBets(train, s.t), pTest: pBets(test, t.t), pAll: pBets(bets, a.t), q: 1, passed: false }
}

type Filter<T> = { name: string; group: string; test: (x: T) => boolean; knownAt?: number }

// Every rule with every filter, and every pair of filters from different groups
// (e.g. "Hurdle" and "8 to 11 runners"). Masks are worked out once, so pairs stay quick.
function search<T extends { month: string }>(items: T[], rules: { name: string; at?: number; make: (x: T) => Bet | null }[], filters: Filter<T>[], cut: string, valueCheck = true) {
  const masks = filters.map(f => Uint8Array.from(items, x => f.test(x) ? 1 : 0))
  type Combo = { name: string; idx: number[]; knownAt: number }
  const combos: Combo[] = filters.map((f, i) => ({ name: f.name, idx: [i], knownAt: f.knownAt ?? Infinity }))
  for (let i = 0; i < filters.length; i++) for (let j = i + 1; j < filters.length; j++) {
    if (filters[i].group === filters[j].group || filters[i].group === 'all' || filters[j].group === 'all') continue
    combos.push({ name: `${filters[i].name} + ${filters[j].name}`, idx: [i, j], knownAt: Math.min(filters[i].knownAt ?? Infinity, filters[j].knownAt ?? Infinity) })
  }
  const found: Found[] = []
  let tested = 0
  for (const r of rules) {
    const rb: [number, Bet][] = []
    items.forEach((x, i) => { const b = r.make(x); if (b) rb.push([i, b]) })
    if (rb.length < 200) continue
    for (const c of combos) {
      if (r.at !== undefined && r.at > c.knownAt) continue           // no peeking: the filter must be known when the bet is placed
      tested++
      const bets: Bet[] = []
      if (c.idx.length === 1) { const m = masks[c.idx[0]]; for (const [i, b] of rb) if (m[i]) bets.push(b) }
      else { const m1 = masks[c.idx[0]], m2 = masks[c.idx[1]]; for (const [i, b] of rb) if (m1[i] && m2[i]) bets.push(b) }
      const f = makeFound(`${r.name} · ${c.name}`, bets, cut, valueCheck)
      if (f) found.push(f)
    }
  }
  judge(found, tested)
  return { found, tested }
}

// ------------------------------------------------------------------ the report
async function main() {
  const cfg = loadConfig()
  installGuard(cfg.supabase.url)
  const db = createClient(cfg.supabase.url, cfg.supabase.key, { auth: { persistSession: false, autoRefreshToken: false } })
  const store = db.storage.from(HISTORY_BUCKET)
  const L: string[] = []
  const today = new Date().toISOString().slice(0, 10)
  L.push(`# Scout report, ${today}`, '')
  L.push(`Systems must reach p below ${ALPHA} (the chance of results this good from a rule with no real edge), keep working on months they weren't found on, and survive a check for luck across everything tried.`, '')
  L.push(`Commission ${C * 100}% on winnings. "Value" = what each bet is worth if the efficient price (Betfair SP for racing, the last price before kick-off for football) is the true chance. "Actual" = the real result. "Cautious" assumes you got one tick worse than the last traded price (the free history has no back/lay prices).`, '')

  // ================================================================ racing
  log.info('Scout: loading racing history')
  const runners: Runner[] = []
  const signals = new Map<string, Ev[]>()
  const samples: Sample[] = []
  const favs: FavPath[] = []
  const placeRaces: PlaceRace[] = []
  const rdayCount = await forEachDay(store, 'racing', d => { for (const r of racingRunners([d])) runners.push(r); collectSignals([d], signals, samples, favs); placeRaces.push(...placeRacesOf(d)) })
  horseImplied(runners)                 // each runner's chance from implied ratings (earlier SPs only)
  const rdays = { length: rdayCount }
  log.info(`Scout: ${rdayCount} racing days, ${runners.length} runners`)
  const months = Array.from(new Set(runners.map(r => r.month))).sort()
  const cut = months[Math.floor(months.length * 2 / 3)] ?? months[months.length - 1]
  L.push(`## Horse racing: back early, let it run`, '', `${rdays.length} days (${months[0]} to ${months[months.length - 1]}), ${new Set(runners.map(r => r.race)).size.toLocaleString('en-GB')} races, ${runners.length.toLocaleString('en-GB')} runners. Systems are found on ${months[0]} to the month before ${cut} and checked on ${cut} onwards.`, '')

  const backAt = (o: number, cautious: boolean) => (x: Runner): Bet | null => {
    const raw = x.px[ri(o)]; if (!raw) return null
    const price = cautious ? tickDown(raw) : raw
    return backBet(x.month, price, x.p, x.won)
  }
  const layAt = (o: number, cautious: boolean) => (x: Runner): Bet | null => {
    const raw = x.px[ri(o)]; if (!raw) return null
    const price = cautious ? tickUp(raw) : raw
    return layBet(x.month, price, x.p, x.won)
  }
  const spBack = (x: Runner): Bet => backBet(x.month, x.sp, x.p, x.won)

  // 1. Does the 20-minute price beat SP, by rank?
  const rankName = (k: number) => k === 1 ? 'Favourite' : k === 2 ? '2nd fav' : k === 3 ? '3rd fav' : k <= 6 ? '4th to 6th' : '7th or longer'
  const groups = ['Favourite', '2nd fav', '3rd fav', '4th to 6th', '7th or longer']
  const rows1 = groups.map(g => {
    const xs = runners.filter(x => x.px[ri(1200)] && rankName(x.rank[ri(1200)]) === g)
    const early = summarise(xs.map(backAt(1200, false)).filter((b): b is Bet => !!b), xs.map(x => x.px[ri(1200)]! > x.sp ? 1 : 0))
    const caut = summarise(xs.map(backAt(1200, true)).filter((b): b is Bet => !!b))
    const sp = summarise(xs.map(spBack))
    return [g, early.n.toLocaleString('en-GB'), fx(avg(xs.map(x => x.px[ri(1200)]! / x.sp))), Math.round(early.beatEff * 100) + '%', pct(early.value), pct(early.roi), pct(caut.roi), pct(sp.roi), fx(early.t, 1)]
  })
  L.push('### 1. Is the price 20 minutes before the off better than SP?', '', table(['Rank at 20 min', 'Runners', 'Price ÷ SP', 'Beat SP', 'Value', 'Actual', 'Actual (cautious)', 'Back at SP', 't'], rows1), '')
  L.push('Price ÷ SP above 1 means the early price was bigger than the starting price on average. If SP is efficient, Value is the long-run return of backing at the early price; Actual should drift towards it as the sample grows.', '')

  // 2. Timing: favourites at each entry time
  const rows2 = R_OFFSETS.map(o => {
    const xs = runners.filter(x => x.px[ri(o)] && x.rank[ri(o)] === 1)
    const s = summarise(xs.map(backAt(o, false)).filter((b): b is Bet => !!b), xs.map(x => x.px[ri(o)]! > x.sp ? 1 : 0))
    const c = summarise(xs.map(backAt(o, true)).filter((b): b is Bet => !!b))
    return [`${o / 60} min`, s.n.toLocaleString('en-GB'), fx(avg(xs.map(x => x.px[ri(o)]! / x.sp))), Math.round(s.beatEff * 100) + '%', pct(s.value), pct(s.roi), pct(c.roi), `${s.monthsUp}/${s.months}`]
  })
  L.push('### 2. When to back the favourite', '', table(['Back at', 'Bets', 'Price ÷ SP', 'Beat SP', 'Value', 'Actual', 'Actual (cautious)', 'Months up'], rows2), '')

  // 3. Moves before the entry: steamers and drifters (60 → 20 minutes)
  const move = (x: Runner) => { const a = x.px[ri(3600)], b = x.px[ri(1200)]; if (!a || !b) return null; const ch = (1 / b) / (1 / a) - 1; return ch >= 0.15 ? 'Steamed (chance up 15%+)' : ch >= 0.05 ? 'Shortened 5 to 15%' : ch > -0.05 ? 'Steady' : ch > -0.15 ? 'Drifted 5 to 15%' : 'Drifted (chance down 15%+)' }
  const mg = ['Steamed (chance up 15%+)', 'Shortened 5 to 15%', 'Steady', 'Drifted 5 to 15%', 'Drifted (chance down 15%+)']
  const rows3 = mg.filter(g => runners.some(x => move(x) === g && x.rank[ri(1200)] <= 6)).map(g => {
    const xs = runners.filter(x => move(x) === g && x.rank[ri(1200)] <= 6)
    const b = summarise(xs.map(backAt(1200, false)).filter((v): v is Bet => !!v), xs.map(x => x.px[ri(1200)]! > x.sp ? 1 : 0))
    const l = summarise(xs.map(layAt(1200, false)).filter((v): v is Bet => !!v))
    return [g, b.n.toLocaleString('en-GB'), fx(avg(xs.map(x => x.px[ri(1200)]! / x.sp))), pct(b.value), pct(b.roi), pct(l.value), pct(l.roi)]
  })
  L.push('### 3. Steamers and drifters (top six, move from 60 to 20 minutes, then back or lay at 20)', '', table(['Move 60→20 min', 'Runners', 'Price ÷ SP', 'Back value', 'Back actual', 'Lay value', 'Lay actual'], rows3), '')

  // 4. System search
  const pband = (p: number | null) => p === null ? '?' : band(p, [2, 3, 4, 6, 10, 20], ['under 2.0', '2.0 to 3.0', '3.0 to 4.0', '4.0 to 6.0', '6.0 to 10', '10 to 20', '20+'])
  const conds: Cond[] = [{ name: 'all races', group: 'all', test: () => true }]
  for (const rt of Array.from(new Set(runners.map(r => r.rt)))) conds.push({ name: rt, group: 'type', test: x => x.rt === rt })
  conds.push({ name: 'handicaps', group: 'hcap', test: x => x.hcap }, { name: 'non-handicaps', group: 'hcap', test: x => !x.hcap })
  for (const [lo, hi] of [[2, 7], [8, 11], [12, 16], [17, 99]]) conds.push({ name: `${lo}${hi === 99 ? '+' : ` to ${hi}`} runners`, group: 'field', test: x => x.n >= lo && x.n <= hi })
  for (const g of mg) conds.push({ name: g.toLowerCase(), group: 'move', test: x => move(x) === g, knownAt: 1200 })
  for (const h of [[0, 14], [14, 17], [17, 24]]) conds.push({ name: h[0] === 0 ? 'before 2pm' : h[0] === 14 ? '2pm to 5pm' : 'after 5pm', group: 'time', test: x => x.hour >= h[0] && x.hour < h[1] })
  for (const [lo, hi, nm] of [[0, 9, 'up to 1m1f'], [9, 14, '1m1f to 1m6f'], [14, 20, '1m6f to 2m4f'], [20, 99, '2m4f+']] as const) conds.push({ name: nm, group: 'dist', test: x => x.furlongs !== null && x.furlongs >= lo && x.furlongs < hi })
  const rules: { name: string; at?: number; make: (x: Runner) => Bet | null }[] = []
  for (const o of R_OFFSETS) for (const side of ['Back', 'Lay'] as const) {
    for (const g of ['Favourite', '2nd fav', '3rd fav', '4th to 6th']) rules.push({ name: `${side} ${g.toLowerCase()} ${o / 60} min out (cautious price)`, at: o, make: x => rankName(x.rank[ri(o)]) === g ? (side === 'Back' ? backAt(o, true) : layAt(o, true))(x) : null })
    for (const pb of ['under 2.0', '2.0 to 3.0', '3.0 to 4.0', '4.0 to 6.0', '6.0 to 10', '10 to 20']) rules.push({ name: `${side} any runner priced ${pb} ${o / 60} min out (cautious price)`, at: o, make: x => pband(x.px[ri(o)]) === pb ? (side === 'Back' ? backAt(o, true) : layAt(o, true))(x) : null })
  }
  const rs = search(runners, rules, conds, cut)
  L.push(...systemsSection('racing', rs.found, rs.tested))
  const hh = horseHistory(runners, cut)
  L.push(...hh.lines)
  const lab = signalLab(samples, cut)
  L.push(...lab.lines)
  const pd = priceDiscovery(signals, cut)
  L.push(...pd.lines)
  L.push(...volatilityRegimes(signals, cut))
  const fv = favouriteTrading(favs, cut)
  L.push(...fv.lines)
  // 8. Benter: a form model combined with the market price (and a known-answer test of the method first)
  const deps: Deps = { backBet, layBet, pBets: (b, t) => pBets(b as Bet[], t), hedge }
  try { L.push('', ...selfTest(deps)); L.push(...racingBenter(runners, cut, ri(1200), ri(3600), deps)) } catch (e) { log.warn('Benter racing skipped:', errText(e)); L.push('', '### 8. Benter model', '', `Skipped: ${errText(e)}`) }
  try { L.push(...racingPricePath(runners, cut, ri(3600), deps)) } catch (e) { log.warn('Racing price path skipped:', errText(e)); L.push('', '### 10. Predicting the price (racing)', '', `Skipped: ${errText(e)}`) }
  try { L.push(...winVsPlace(placeRaces, cut, deps)) } catch (e) { log.warn('Win against Place skipped:', errText(e)); L.push('', '### 11. Win against Place', '', `Skipped: ${errText(e)}`) }

  // ================================================================ football
  log.info('Scout: loading football history')
  const sels: Sel[] = []
  const matches: Match[] = []
  const fmatches: FMatch[] = []
  const fdayCount = await forEachDay(store, 'football', d => { for (const x of footballSelections([d])) sels.push(x); for (const m of inPlayMatches(d)) matches.push(m); for (const m of footballMatches(d)) fmatches.push(m) })
  const fdays = { length: fdayCount }
  let footballFound: Found[] = []
  let inPlayFound: Found[] = []
  let dcFound: Found[] = []
  let tennisFound: Found[] = []
  log.info(`Scout: ${fdays.length} football days, ${sels.length} selections`)
  if (sels.length) {
    const fm = Array.from(new Set(sels.map(s => s.month))).sort()
    const fcut = fm[Math.floor(fm.length * 2 / 3)] ?? fm[fm.length - 1]
    L.push('', `## Football: back early, let it run`, '', `${fdays.length} days (${fm[0]} to ${fm[fm.length - 1]}), ${sels.length.toLocaleString('en-GB')} selections. The efficient price is the last price before kick-off. Checked on ${fcut} onwards.`, '')
    const fBack = (o: number, cautious: boolean) => (s: Sel): Bet | null => { const raw = s.px[fi(o)]; if (!raw) return null; const pr = cautious ? tickDown(raw) : raw; return backBet(s.month, pr, s.p, s.won) }
    const fLay = (o: number, cautious: boolean) => (s: Sel): Bet | null => { const raw = s.px[fi(o)]; if (!raw) return null; const pr = cautious ? tickUp(raw) : raw; return layBet(s.month, pr, s.p, s.won) }
    const fClose = (s: Sel): Bet => ({ month: s.month, value: backValue(s.close, s.p), actual: backActual(s.close, s.won) })
    for (const type of ['OVER_UNDER_25', 'BOTH_TEAMS_TO_SCORE', 'MATCH_ODDS']) {
      const ts = sels.filter(s => s.type === type)
      if (!ts.length) continue
      const sides = Array.from(new Set(ts.map(s => s.side))).sort()
      const rowsF: (string | number)[][] = []
      for (const sd of sides) for (const o of F_OFFSETS) {
        const xs = ts.filter(s => s.side === sd && s.px[fi(o)])
        const e = summarise(xs.map(fBack(o, false)).filter((b): b is Bet => !!b), xs.map(s => s.px[fi(o)]! > s.close ? 1 : 0))
        const c = summarise(xs.map(fBack(o, true)).filter((b): b is Bet => !!b))
        const cl = summarise(xs.map(fClose))
        rowsF.push([sd, `${o / 60} min`, e.n.toLocaleString('en-GB'), fx(avg(xs.map(s => s.px[fi(o)]! / s.close))), Math.round(e.beatEff * 100) + '%', pct(e.value), pct(e.roi), pct(c.roi), pct(cl.roi)])
      }
      const title = type === 'OVER_UNDER_25' ? 'Over/Under 2.5 goals' : type === 'BOTH_TEAMS_TO_SCORE' ? 'Both teams to score' : 'Match Odds'
      L.push(`### ${title}`, '', table(['Selection', 'Back at', 'Bets', 'Price ÷ close', 'Beat close', 'Value', 'Actual', 'Actual (cautious)', 'Back at close'], rowsF), '')
    }
    const fconds: Filter<Sel>[] = [{ name: 'all matches', group: 'all', test: () => true }]
    for (const cc of Array.from(new Set(sels.map(s => s.country)))) fconds.push({ name: `country ${cc}`, group: 'country', test: s => s.country === cc })
    const fmove = (s: Sel) => { const a = s.px[fi(10800)] ?? s.px[fi(7200)], b = s.px[fi(3600)]; if (!a || !b) return null; const ch = (1 / b) / (1 / a) - 1; return ch >= 0.05 ? 'shortened' : ch <= -0.05 ? 'drifted' : 'steady' }
    for (const g of ['shortened', 'drifted', 'steady']) fconds.push({ name: `${g} from 3h to 1h out`, group: 'move', test: s => fmove(s) === g, knownAt: 3600 })
    for (const [lo, hi] of [[1, 1.7], [1.7, 2.2], [2.2, 3], [3, 5], [5, 1000]]) fconds.push({ name: `priced ${lo} to ${hi === 1000 ? 'any' : hi} an hour out`, group: 'price', test: s => !!s.px[fi(3600)] && s.px[fi(3600)]! >= lo && s.px[fi(3600)]! < hi, knownAt: 3600 })
    const frules: { name: string; at?: number; make: (s: Sel) => Bet | null }[] = []
    for (const type of ['OVER_UNDER_25', 'BOTH_TEAMS_TO_SCORE', 'MATCH_ODDS']) for (const sd of Array.from(new Set(sels.filter(s => s.type === type).map(s => s.side)))) for (const o of F_OFFSETS) for (const side of ['Back', 'Lay'] as const)
      frules.push({ name: `${side} ${sd} (${type === 'OVER_UNDER_25' ? 'O/U 2.5' : type === 'BOTH_TEAMS_TO_SCORE' ? 'BTTS' : 'Match Odds'}) ${o / 60} min out (cautious price)`, at: o, make: s => s.type === type && s.side === sd ? (side === 'Back' ? fBack(o, true) : fLay(o, true))(s) : null })
    const fs = search(sels, frules, fconds, fcut)
    footballFound = fs.found
    L.push(...systemsSection('football', fs.found, fs.tested))
    const ip = footballInPlay(matches, fcut)
    L.push(...ip.lines)
    inPlayFound = ip.found
    const dc = dixonColes(fmatches, fcut)
    L.push(...dc.lines)
    dcFound = dc.found
    try { L.push(...footballBenter(fmatches, fcut, deps)) } catch (e) { log.warn('Benter football skipped:', errText(e)); L.push('', '### Benter model for football', '', `Skipped: ${errText(e)}`) }
    try { L.push(...impliedSection(fmatches, fcut, deps)) } catch (e) { log.warn('Implied section skipped:', errText(e)); L.push('', '## Football: markets against each other', '', `Skipped: ${errText(e)}`) }
    try { L.push(...overUnderBlend(fmatches, deps)) } catch (e) { log.warn('Over/Under blend skipped:', errText(e)); L.push('', '### Over 2.5: market plus the score model', '', `Skipped: ${errText(e)}`) }
  }

  // ================================================================ your own recordings (real back and lay prices)
  try { L.push(...await recordingsStudy(db)) } catch (e) { log.warn('Recordings study skipped:', errText(e)); L.push('', '## Your own recordings', '', `Skipped: ${errText(e)}`) }

  // ================================================================ tennis
  log.info('Scout: loading tennis history')
  const swings: TSwing[] = []
  const tdays = await forEachDay(store, 'tennis', d => { for (const x of tennisSwings(d)) swings.push(x) })
  log.info(`Scout: ${tdays} tennis days, ${swings.length} swings`)
  if (swings.length) {
    const tm = Array.from(new Set(swings.map(x => x.month))).sort()
    const tcut = tm[Math.floor(tm.length * 2 / 3)] ?? tm[tm.length - 1]
    L.push('', '## Tennis', '')
    const tr = tennisInPlay(swings, tcut)
    L.push(...tr.lines)
    tennisFound = tr.found
  }

  // ================================================================ ledger: systems that passed, re-checked every run
  const { data: ledgerFile } = await store.download(`${REPORT_DIR}/ledger.json`)
  const ledger: Record<string, { first: string; runs: { date: string; passed: boolean; roi: number; n: number }[] }> = ledgerFile ? JSON.parse(await ledgerFile.text()) : {}
  const passedNow = new Map<string, Found>()
  for (const f of rs.found) if (f.passed) passedNow.set('racing: ' + f.rule, f)
  for (const f of pd.found) if (f.passed) passedNow.set('racing trading: ' + f.rule, f)
  for (const f of hh.found) if (f.passed) passedNow.set('racing form: ' + f.rule, f)
  for (const f of lab.found) if (f.passed) passedNow.set('racing short-term: ' + f.rule, f)
  for (const f of fv.found) if (f.passed) passedNow.set('racing favourite trading: ' + f.rule, f)
  for (const f of footballFound) if (f.passed) passedNow.set('football: ' + f.rule, f)
  for (const f of inPlayFound) if (f.passed) passedNow.set('football in-play: ' + f.rule, f)
  for (const f of dcFound) if (f.passed) passedNow.set('football model: ' + f.rule, f)
  for (const f of tennisFound) if (f.passed) passedNow.set('tennis: ' + f.rule, f)
  for (const k of Object.keys(ledger)) if (!passedNow.has(k)) ledger[k].runs.push({ date: today, passed: false, roi: NaN, n: 0 })
  for (const [k, f] of passedNow) { (ledger[k] ??= { first: today, runs: [] }).runs.push({ date: today, passed: true, roi: f.all.roi, n: f.all.n }) }
  L.push('', '## Ledger: systems that have passed, re-checked each run', '')
  const lrows = Object.entries(ledger).map(([k, v]) => [k, v.first, `${v.runs.filter(r => r.passed).length}/${v.runs.length}`, v.runs[v.runs.length - 1].passed ? 'passing' : 'failed this run'])
  L.push(lrows.length ? table(['System', 'First passed', 'Runs passed', 'Now'], lrows) : 'No system has passed yet. That is normal early on: the bar is set high on purpose.', '')
  L.push('', '_Paper research only. Past results don\'t guarantee future ones; stake small and keep testing on new data before trusting any system._')

  const report = L.join('\n')
  console.log('\n' + report + '\n')
  for (const [path, body, type] of [[`${REPORT_DIR}/latest.md`, report, 'text/markdown'], [`${REPORT_DIR}/scout-${today}.md`, report, 'text/markdown'], [`${REPORT_DIR}/ledger.json`, JSON.stringify(ledger), 'application/json']] as const) {
    const { error } = await store.upload(path, Buffer.from(body), { contentType: type, upsert: true })
    if (error) log.warn(`Couldn't save ${path}: ${error.message}`)
  }
  log.info('Scout: report saved. Open FlowState → Betfair → Insights to read it.')
}

// ------------------------------------------------------------------ horse history ("form" from the data itself)
// Each horse's earlier runs in the history (matched by name): days since it last ran, whether it
// won, whether it was a beaten favourite, its last starting price, whether it drifted or steamed
// last time, whether it has run at this course before, and changes in distance or race type.
// Then: does any of that make backing or laying it (at the 20-minute price or at SP) pay?
function horseHistory(runners: Runner[], cut: string): { lines: string[]; found: Found[] } {
  const byHorse = new Map<string, Runner[]>()
  for (const r of runners) if (r.horse) { const a = byHorse.get(r.horse); if (a) a.push(r); else byHorse.set(r.horse, [r]) }
  for (const runs of byHorse.values()) {
    runs.sort((a, b) => a.t - b.t)
    runs.forEach((r, i) => {
      if (i === 0) { r.h = { runs: 0, days: -1, lastWon: false, lastFavLost: false, lastSp: 0, lastMove: null, course: false, distDelta: null, typeChange: false }; return }
      const last = runs[i - 1]
      const a = last.px[ri(3600)], b = last.px[ri(1200)]
      r.h = {
        runs: i, days: (r.t - last.t) / 86_400_000, lastWon: last.won, lastFavLost: last.spRank === 1 && !last.won, lastSp: last.sp,
        lastMove: a && b ? (1 / b) / (1 / a) - 1 : null, course: runs.slice(0, i).some(x => x.venue === r.venue),
        distDelta: r.furlongs !== null && last.furlongs !== null ? r.furlongs - last.furlongs : null, typeChange: r.rt !== last.rt,
      }
    })
  }
  const items = runners.filter(r => r.h)
  const F: Filter<Runner>[] = [{ name: 'all runners', group: 'all', test: () => true }]
  const h = (r: Runner) => r.h!
  for (const [lo, hi, nm] of [[-1, 0, 'first run in the data'], [0, 15, 'ran within 14 days'], [15, 31, '15 to 30 days since last run'], [31, 91, '1 to 3 months off'], [91, 9999, 'off 3+ months']] as const)
    F.push({ name: nm, group: 'days', test: r => lo === -1 ? h(r).days === -1 : h(r).days >= lo && h(r).days < hi })
  F.push({ name: 'won last time', group: 'last', test: r => h(r).runs > 0 && h(r).lastWon }, { name: 'lost last time', group: 'last', test: r => h(r).runs > 0 && !h(r).lastWon })
  F.push({ name: 'beaten favourite last time', group: 'fav', test: r => h(r).lastFavLost })
  F.push({ name: 'much shorter than last SP', group: 'sp', test: r => !!h(r).lastSp && !!r.px[ri(1200)] && r.px[ri(1200)]! / h(r).lastSp < 0.6 },
    { name: 'similar to last SP', group: 'sp', test: r => !!h(r).lastSp && !!r.px[ri(1200)] && r.px[ri(1200)]! / h(r).lastSp >= 0.6 && r.px[ri(1200)]! / h(r).lastSp <= 1.6 },
    { name: 'much bigger than last SP', group: 'sp', test: r => !!h(r).lastSp && !!r.px[ri(1200)] && r.px[ri(1200)]! / h(r).lastSp > 1.6 })
  F.push({ name: 'steamed last time', group: 'move', test: r => (h(r).lastMove ?? 0) >= 0.15 }, { name: 'drifted last time', group: 'move', test: r => (h(r).lastMove ?? 0) <= -0.15 })
  F.push({ name: 'run at this course before', group: 'course', test: r => h(r).runs > 0 && h(r).course }, { name: 'new to this course', group: 'course', test: r => h(r).runs > 0 && !h(r).course })
  F.push({ name: 'up 2f+ in distance', group: 'dist', test: r => (h(r).distDelta ?? 0) >= 2 }, { name: 'down 2f+ in distance', group: 'dist', test: r => (h(r).distDelta ?? 0) <= -2 },
    { name: 'same distance', group: 'dist', test: r => h(r).distDelta !== null && Math.abs(h(r).distDelta!) < 2 })
  F.push({ name: 'switching race type', group: 'type', test: r => h(r).runs > 0 && h(r).typeChange })
  for (const [lo, hi, nm] of [[1, 3, '1 or 2 earlier runs'], [3, 6, '3 to 5 earlier runs'], [6, 999, '6+ earlier runs']] as const) F.push({ name: nm, group: 'runs', test: r => h(r).runs >= lo && h(r).runs < hi })
  for (const rt of Array.from(new Set(items.map(r => r.rt)))) F.push({ name: rt, group: 'rtype', test: r => r.rt === rt })
  F.push({ name: 'handicaps', group: 'hcap', test: r => r.hcap }, { name: 'non-handicaps', group: 'hcap', test: r => !r.hcap })

  const rankName = (k: number) => k === 1 ? 'favourite' : k === 2 ? '2nd fav' : k === 3 ? '3rd fav' : k <= 6 ? '4th to 6th' : '7th or longer'
  const pb = (p: number) => band(p, [2, 3, 4, 6, 10, 20], ['under 2.0', '2.0 to 3.0', '3.0 to 4.0', '4.0 to 6.0', '6.0 to 10', '10 to 20', '20+'])
  const rules: { name: string; make: (x: Runner) => Bet | null }[] = []
  for (const side of ['Back', 'Lay'] as const) {
    for (const at of ['20 min', 'SP'] as const) {
      const price = (x: Runner) => at === 'SP' ? x.sp : x.px[ri(1200)] ? (side === 'Back' ? tickDown(x.px[ri(1200)]!) : tickUp(x.px[ri(1200)]!)) : null
      const bet = (x: Runner): Bet | null => { const p = price(x); if (!p) return null; return side === 'Back' ? backBet(x.month, p, x.p, x.won) : layBet(x.month, p, x.p, x.won) }
      const where = at === 'SP' ? 'at SP' : '20 min out (cautious price)'
      rules.push({ name: `${side} any runner ${where}`, make: bet })
      for (const g of ['favourite', '2nd fav', '3rd fav', '4th to 6th', '7th or longer']) rules.push({ name: `${side} the ${g} ${where}`, make: x => rankName(x.rank[ri(1200)]) === g ? bet(x) : null })
      for (const b of ['under 2.0', '2.0 to 3.0', '3.0 to 4.0', '4.0 to 6.0', '6.0 to 10', '10 to 20', '20+']) rules.push({ name: `${side} runners priced ${b} ${where}`, make: x => x.px[ri(1200)] && pb(x.px[ri(1200)]!) === b ? bet(x) : null })
    }
  }
  const res = search(items, rules, F, cut, false)
  const L = ['', '### 5. Horse form from the data (back or lay, let it run)', '',
    `Each horse's earlier runs in the history, matched by name (${byHorse.size.toLocaleString('en-GB')} horses, ${items.filter(r => r.h!.runs > 0).length.toLocaleString('en-GB')} runs with at least one earlier run to look back on). Form signals tested: days since the last run, won or lost last time, beaten favourite last time, today's price against last time's SP, steamed or drifted last time, course before or new, distance up or down, switching race type, number of earlier runs; alone and in pairs, and with race type and handicaps. Backed or laid at the 20-minute price (one tick worse) or at Betfair SP (exact). Trainer and jockey aren't in the free history; your recordings have them from 19 November.`, '']
  L.push('Lay returns are per £1 of the backer\'s stake. Laying at 30 risks £29 to win 95p, so one winner wipes out about 30 winning lays: a rule with very few or no winners can show a huge ROI by luck. Lay rules are therefore also checked on the winner count itself (how likely this few winners would be if SP were right), not only the t-test.', '')
  L.push(...resultsBlock('form rules', res.found, res.tested, false))
  return { lines: L, found: res.found }
}

// ------------------------------------------------------------------ signal lab: predicting the next few minutes
// At 60, 48, 36, 24 and 12 minutes before the off (far enough apart that one horse's trades don't
// overlap), every top-six horse gets a set of signals, and we record what its price did over the
// next 5 and 10 minutes. Then: which signals predict the move, and can a back or lay trade
// (one tick worse each way, hedged) make money from it?
//
// Crossover points: Betfair's tick size doubles at 2.0 (0.01 → 0.02), and changes again at 3, 4,
// 6, 10, 20, 30, 50 and 100. Lay just below a crossover and each tick it drifts past is worth
// more than each tick it shortens, so the same number of ticks either way is a profit. The lab
// tests whether that asymmetry pays, after the spread.
const BOUNDS = [2, 3, 4, 6, 10, 20, 30, 50, 100]
type Sample = {
  month: string; rt: string; n: number; hcap: boolean; t: number; rank: number; price: number
  mom3: number; mom10: number; rangePos: number | null; vol: number; below: number; above: number
  fut5: number | null; fut10: number | null; x5: number | null; x10: number | null   // ticks moved, and the price, 5 and 10 minutes later
  xOff: number | null
}
// ticks to the next crossover above the price (how far below it the price sits), and to the one below
function crossoverDistance(p: number) {
  const up = BOUNDS.find(b => b > p + 1e-9), dn = [...BOUNDS].reverse().find(b => b < p - 1e-9)
  return { below: up ? ticksBetween(p, up) : 999, above: dn ? ticksBetween(dn, p) : 999 }
}
function addSamples(out: Sample[], byMin: Map<number, Map<number, number>>, atOff: Map<number, number>, month: string, rt: string, n: number, name: string | null | undefined, volAt: (t: number) => number) {
  const hcap = /hcap|handicap/i.test(name ?? '')
  for (const t of [60, 48, 36, 24, 12]) {
    const now = byMin.get(t)
    if (!now) continue
    const order = [...now.entries()].sort((a, b) => a[1] - b[1]).slice(0, 6)
    order.forEach(([id, px], i) => {
      const p3 = byMin.get(t + 3)?.get(id), p10 = byMin.get(t + 10)?.get(id)
      const hist: number[] = []
      for (let j = t; j <= t + 10; j++) { const v = byMin.get(j)?.get(id); if (v) hist.push(v) }
      const lo = Math.min(...hist), hi = Math.max(...hist)
      const x5 = byMin.get(t - 5)?.get(id) ?? null, x10 = byMin.get(t - 10)?.get(id) ?? null
      const { below, above } = crossoverDistance(px)
      out.push({ month, rt, n, hcap, t, rank: i + 1, price: px, mom3: p3 ? ticksBetween(p3, px) : 0, mom10: p10 ? ticksBetween(p10, px) : 0,
        rangePos: hist.length >= 5 && hi > lo ? (ticksBetween(lo, px)) / ticksBetween(lo, hi) : null, vol: volAt(t), below, above,
        fut5: x5 ? ticksBetween(px, x5) : null, fut10: x10 ? ticksBetween(px, x10) : null, x5, x10, xOff: atOff.get(id) ?? null })
    })
  }
}

function signalLab(samples: Sample[], cut: string): { lines: string[]; found: Found[] } {
  const L: string[] = ['', '### 7. Predicting the next few minutes (signal lab)', '']
  if (samples.length < 5000) { L.push('Not enough minute-by-minute history yet.'); return { lines: L, found: [] } }
  // A. how well each signal predicts the next 5 minutes (rank correlation), and the move by fifths of the signal
  const sigs: { name: string; get: (x: Sample) => number | null }[] = [
    { name: 'move in the last 3 min (ticks)', get: x => x.mom3 }, { name: 'move in the last 10 min (ticks)', get: x => x.mom10 },
    { name: 'place in its 10-min range (0 = low, 1 = high)', get: x => x.rangePos }, { name: 'race volatility (ticks/min)', get: x => x.vol },
    { name: 'ticks below the next crossover', get: x => Math.min(x.below, 30) }, { name: 'price', get: x => x.price }, { name: 'minutes before the off', get: x => x.t },
  ]
  const spearman = (xs: number[], ys: number[]) => {
    const rank = (v: number[]) => { const o = v.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0]); const r = new Array(v.length); o.forEach(([, i], k) => { r[i] = k }); return r as number[] }
    const rx = rank(xs), ry = rank(ys), n = xs.length, mx = (n - 1) / 2
    let c = 0, vx = 0, vy = 0
    for (let i = 0; i < n; i++) { c += (rx[i] - mx) * (ry[i] - mx); vx += (rx[i] - mx) ** 2; vy += (ry[i] - mx) ** 2 }
    return c / Math.sqrt(vx * vy)
  }
  const rowsA: (string | number)[][] = []
  for (const sg of sigs) {
    const pairs = samples.map(x => [sg.get(x), x.fut5] as const).filter((p): p is readonly [number, number] => p[0] !== null && p[1] !== null)
    if (pairs.length < 1000) continue
    const r = spearman(pairs.map(p => p[0]), pairs.map(p => p[1]))
    const tr = r * Math.sqrt((pairs.length - 2) / Math.max(1e-9, 1 - r * r))
    const sorted = [...pairs].sort((a, b) => a[0] - b[0]), q = (k: number) => sorted.slice(Math.floor(sorted.length * k / 5), Math.floor(sorted.length * (k + 1) / 5))
    rowsA.push([sg.name, pairs.length.toLocaleString('en-GB'), fx(r, 3), pfmt(2 * (1 - normCdf(Math.abs(tr)))), ...[0, 1, 2, 3, 4].map(k => sgn1(avg(q(k).map(p => p[1])), 2))])
  }
  L.push('How each signal relates to the price move over the next 5 minutes (in ticks; minus = shortened). The last five columns are the average next move for the lowest fifth of the signal up to the highest. A correlation near zero means the signal tells you little; the p-value says whether it is more than chance.', '')
  L.push(table(['Signal', 'Cases', 'Correlation', 'p', 'Lowest 5th', '2nd', '3rd', '4th', 'Highest 5th'], rowsA), '')

  // B. crossover points: the same number of ticks is worth more on one side of 2.0 (and 3, 4, 6, 10...)
  const near = samples.filter(x => x.below >= 1 && x.below <= 3 && x.fut10 !== null), far = samples.filter(x => x.below >= 8 && x.above >= 8 && x.fut10 !== null)
  const layRet = (x: Sample, exit: number | null) => exit ? hedge('lay', x.price, exit) : null
  const cell = (xs: Sample[], f: (x: Sample) => number | null) => { const v = xs.map(f).filter((z): z is number => z !== null); return v.length ? `${pct(avg(v), 2)} (n ${v.length.toLocaleString('en-GB')}, p ${pfmt(pOf(tStat(v)))})` : '—' }
  L.push('Crossover points: lay a horse 1 to 3 ticks below a crossover (just under 2.0, 3.0, 4.0, 6.0, 10...) against horses well away from one, then hedge. Return per £1, one tick worse each way, after commission:', '')
  L.push(table(['Hedge after', 'Just below a crossover', 'Away from crossovers'], [['5 min', cell(near, x => layRet(x, x.x5)), cell(far, x => layRet(x, x.x5))], ['10 min', cell(near, x => layRet(x, x.x10)), cell(far, x => layRet(x, x.x10))], ['at the off', cell(near, x => layRet(x, x.xOff)), cell(far, x => layRet(x, x.xOff))]]), '')

  // C. rule search: back or lay, hedge after 5 or 10 minutes or at the off, with signal filters (alone and in pairs)
  const rules: { name: string; make: (x: Sample) => Bet | null }[] = []
  for (const side of ['back', 'lay'] as const) for (const [h, nm] of [['x5', 'hedge after 5 min'], ['x10', 'hedge after 10 min'], ['xOff', 'hedge at the off']] as const)
    rules.push({ name: `${side === 'back' ? 'Back' : 'Lay'}, ${nm}`, make: x => { const e = x[h]; return e ? { month: x.month, value: 0, actual: hedge(side, x.price, e) } : null } })
  const F: Filter<Sample>[] = [{ name: 'all', group: 'all', test: () => true }]
  for (const [lo, hi, nm] of [[-999, -6, 'shortened 6+ ticks in 3 min'], [-5, -2, 'shortened 2 to 5 ticks'], [-1, 1, 'steady'], [2, 5, 'drifted 2 to 5 ticks'], [6, 999, 'drifted 6+ ticks in 3 min']] as const) F.push({ name: nm, group: 'mom3', test: x => x.mom3 >= lo && x.mom3 <= hi })
  for (const [lo, hi, nm] of [[-999, -10, 'shortened 10+ ticks in 10 min'], [10, 999, 'drifted 10+ ticks in 10 min']] as const) F.push({ name: nm, group: 'mom10', test: x => x.mom10 >= lo && x.mom10 <= hi })
  F.push({ name: 'at the bottom of its 10-min range', group: 'range', test: x => x.rangePos !== null && x.rangePos <= 0.1 }, { name: 'at the top of its 10-min range', group: 'range', test: x => x.rangePos !== null && x.rangePos >= 0.9 })
  F.push({ name: '1 to 3 ticks below a crossover', group: 'cross', test: x => x.below >= 1 && x.below <= 3 }, { name: '1 to 3 ticks above a crossover', group: 'cross', test: x => x.above >= 1 && x.above <= 3 })
  const vs = samples.map(x => x.vol).sort((a, b) => a - b), v1 = vs[Math.floor(vs.length / 3)], v2 = vs[Math.floor(vs.length * 2 / 3)]
  F.push({ name: 'quiet race', group: 'vol', test: x => x.vol < v1 }, { name: 'volatile race', group: 'vol', test: x => x.vol >= v2 })
  for (const [lo, hi, nm] of [[1, 1, 'favourite'], [2, 3, '2nd or 3rd fav'], [4, 6, '4th to 6th']] as const) F.push({ name: nm, group: 'rank', test: x => x.rank >= lo && x.rank <= hi })
  for (const tt of [60, 48, 36, 24, 12]) F.push({ name: `${tt} min before the off`, group: 'time', test: x => x.t === tt })
  for (const rt of Array.from(new Set(samples.map(x => x.rt)))) F.push({ name: rt, group: 'rtype', test: x => x.rt === rt })
  for (const [lo, hi] of [[2, 7], [8, 11], [12, 99]]) F.push({ name: `${lo}${hi === 99 ? '+' : ` to ${hi}`} runners`, group: 'field', test: x => x.n >= lo && x.n <= hi })
  const res = search(samples, rules, F, cut, false)
  L.push(...resultsBlock('short-term trades (back or lay, hedged after 5 or 10 minutes or at the off; with signals for recent moves, place in the range, crossover points, volatility, rank, time, race type and field size, alone and in pairs)', res.found, res.tested, true))
  L.push('Not in these tests yet: traded volume and which way it pushed the price (the pressure signal). That needs the money matched on each horse, from the live key or Betfair\'s Pro data.', '')
  return { lines: L, found: res.found }
}
const sgn1 = (v: number, dp = 1) => (v < 0 ? '−' : v > 0 ? '+' : '') + Math.abs(v).toFixed(dp)

// ------------------------------------------------------------------ price discovery: trading the moves
// Minute-by-minute last traded prices in the last hour. A "signal" fires the first time
// in a race that a runner (top six) moves by at least `th` ticks over `k` minutes. Then:
//   follow  back a steamer / lay a drifter, and close (hedge) h minutes later or at the off
//   fade    the opposite: bet on the move overshooting and coming back
//   other   when the favourite drifts (or steams), back (or lay) the 2nd favourite:
//           the money leaving one horse has to go somewhere
// Prices: get in at the last traded price (back) or one tick above (lay), and get out one
// tick worse, so every trade pays a spread. Per £1 hedged stake, after commission.
type Ev = { month: string; rt: string; n: number; kind: 'steam' | 'drift' | 'favDrift' | 'favSteam'; ticks: number; entry: number; exits: (number | null)[]; vol: number }   // exits: one per HOLDS; vol: the race's recent movement
const HOLDS = [2, 5, 10, 0]                    // minutes; 0 = at the off
const holdName = (h: number) => h ? `close after ${h} min` : 'close at the off'

function hedge(side: 'back' | 'lay', entry: number, exit: number) {
  const g = side === 'back' ? entry / tickUp(exit) - 1 : 1 - tickUp(entry) / exit
  return g > 0 ? g * (1 - C) : g
}

// Adds one or more days' signals to groups (key: k|th|kind).
function collectSignals(days: HistDay[], groups: Map<string, Ev[]>, samples?: Sample[], favs?: FavPath[]) {
  for (const d of days) {
    const { markets, snaps } = expandHistory(d, 'racing')
    for (const m of markets) {
      if (!m.off_at || m.market_type !== 'WIN') continue
      const off = Date.parse(m.off_at)
      const byMin = new Map<number, Map<number, number>>()
      for (const sn of snaps.get(m.market_id) ?? []) {
        if (sn.inplay) continue
        const mins = Math.round((off - Date.parse(sn.at)) / 60_000)
        if (mins < 0 || mins > 75) continue
        byMin.set(mins, new Map(sn.runners.filter(r => r[5]).map(r => [r[0], r[5] as number])))
      }
      const atOff = byMin.get(0)
      if (!atOff || atOff.size < 3) continue
      const month = m.start_at.slice(0, 7), rt = m.race_type ?? 'Unknown', n = atOff.size
      const exitsFor = (id: number, t: number) => HOLDS.map(h => (h ? byMin.get(t - h) : atOff)?.get(id) ?? null)
      // volatility: average ticks moved per minute by the top six over the 10 minutes before minute t
      const volCache = new Map<number, number>()
      const volAt = (t: number) => {
        const c = volCache.get(t); if (c !== undefined) return c
        let sum = 0, cnt = 0
        for (let j = t; j < t + 10; j++) {
          const a = byMin.get(j), b = byMin.get(j + 1)
          if (!a || !b) continue
          for (const [id, px] of [...a.entries()].sort((x, y) => x[1] - y[1]).slice(0, 6)) { const q = b.get(id); if (q) { sum += Math.abs(ticksBetween(q, px)); cnt++ } }
        }
        const v = cnt ? sum / cnt : 0
        volCache.set(t, v); return v
      }
      if (samples) addSamples(samples, byMin, atOff, month, rt, n, m.market_name, volAt)
      if (favs && m.winners?.length) addFavPaths(favs, byMin, month, rt, n, m.winners, volAt)
      for (const k of [2, 3, 5]) for (const th of [4, 8, 15]) {
        const seen = new Set<string>()
        for (let t = 60; t >= 4; t--) {
          const now = byMin.get(t), before = byMin.get(t + k)
          if (!now || !before) continue
          const order = [...now.entries()].sort((a, b) => a[1] - b[1])
          order.slice(0, 6).forEach(([id, px], i) => {
            const was = before.get(id)
            if (!was) return
            const mv = ticksBetween(was, px)
            const kind = mv <= -th ? 'steam' : mv >= th ? 'drift' : null
            if (!kind || seen.has(id + kind)) return
            seen.add(id + kind)
            const key = `${k}|${th}|${kind}`
            if (!groups.has(key)) groups.set(key, [])
            // get in a minute after the signal (reaction time, and the live prices are delayed),
            // and only if the move is still there then: one stray trade at an odd price shows
            // up as a spike in the last traded price that you could never have traded at
            const entry = byMin.get(t - 1)?.get(id)
            if (!entry) return
            const held = ticksBetween(was, entry)
            if (kind === 'steam' ? held > -th : held < th) return
            groups.get(key)!.push({ month, rt, n, kind, ticks: mv, entry, exits: exitsFor(id, t - 1), vol: volAt(t) })
            // the favourite moved: what happens to the 2nd favourite?
            if (i === 0 && order[1]) {
              const k2 = kind === 'drift' ? 'favDrift' : 'favSteam'
              if (!seen.has('fav' + k2)) {
                seen.add('fav' + k2)
                const key2 = `${k}|${th}|${k2}`
                if (!groups.has(key2)) groups.set(key2, [])
                const favNext = byMin.get(t - 1)?.get(id)
                const favHeld = favNext ? ticksBetween(was, favNext) : 0
                if (kind === 'steam' ? favHeld > -th : favHeld < th) return
                const e2 = byMin.get(t - 1)?.get(order[1][0])
                if (e2) groups.get(key2)!.push({ month, rt, n, kind: k2, ticks: mv, entry: e2, exits: exitsFor(order[1][0], t - 1), vol: volAt(t) })
              }
            }
          })
        }
      }
    }
  }

}

// Volatility regimes: the same trades, split by how busy the race's prices were in the 10 minutes
// before the signal (known at the time, so no peeking). In options terms: does a trade only work
// when volatility is high (overreactions to fade) or low (calm, where moves are information)?
function volatilityRegimes(groups: Map<string, Ev[]>, cut: string): string[] {
  const L: string[] = ['', '### 6b. Volatility regimes: which trade works in which market', '',
    'Each trade split by how much the race\'s prices had been moving in the 10 minutes before the signal (ticks per minute across the top six, the same measure as the live volatility meter). Quiet, normal and volatile are thirds of all signals. A trade worth running should either work in every regime, or clearly in one: then you only run it when the meter says so. Later months only in the last column, as the honest check.', '']
  const all = [...groups.values()].flat()
  if (all.length < 1000) { L.push('Not enough signals yet.'); return L }
  const vols = all.map(e => e.vol).sort((a, b) => a - b), v1 = vols[Math.floor(vols.length / 3)], v2 = vols[Math.floor(vols.length * 2 / 3)]
  const regimes: [string, (e: Ev) => boolean][] = [[`Quiet (under ${v1.toFixed(1)})`, e => e.vol < v1], ['Normal', e => e.vol >= v1 && e.vol < v2], [`Volatile (${v2.toFixed(1)}+)`, e => e.vol >= v2]]
  const trades: [string, string, 'back' | 'lay', number[]][] = [
    ['3|15|drift', 'Fade a drifter (back it) after 15+ ticks in 3 min', 'back', [5, 10]],
    ['3|8|drift', 'Fade a drifter (back it) after 8+ ticks in 3 min', 'back', [5, 10]],
    ['3|8|drift', 'Follow a drifter (lay it) after 8+ ticks in 3 min', 'lay', [5, 10]],
    ['3|15|steam', 'Fade a steamer (lay it) after 15+ ticks in 3 min', 'lay', [5, 10]],
    ['3|8|steam', 'Follow a steamer (back it) after 8+ ticks in 3 min', 'back', [5, 10]],
    ['3|8|favDrift', 'Favourite drifts: back the 2nd favourite', 'back', [5, 10]],
    ['3|8|favSteam', 'Favourite steams: lay the 2nd favourite', 'lay', [5, 10]],
  ]
  const rows: (string | number)[][] = []
  for (const [key, name, side, holds] of trades) {
    const evs = groups.get(key) ?? []
    for (const h of holds) {
      const cell = (test: (e: Ev) => boolean, later = false) => {
        const rs = evs.filter(e => test(e) && (!later || e.month >= cut)).map(e => { const x = e.exits[HOLDS.indexOf(h)]; return x ? hedge(side, e.entry, x) : null }).filter((v): v is number => v !== null)
        if (rs.length < 30) return '–'
        const t = tStat(rs)
        return `${pct(avg(rs), 1)} (${rs.length.toLocaleString('en-GB')}${t > 2 ? ', t ' + t.toFixed(1) : ''})`
      }
      rows.push([`${name}, close after ${h} min`, ...regimes.map(([, f]) => cell(f)), regimes.map(([nm, f]) => `${nm.split(' ')[0]} ${cell(f, true).split(' (')[0]}`).join(' · ')])
    }
  }
  L.push(table(['Trade', ...regimes.map(([nm]) => nm), `Later months (${cut} on)`], rows), '')
  L.push('Return per £1 (trades; t shown when above 2). These use last traded prices; the recordings section checks the same trades on real back and lay prices.', '')
  return L
}

function priceDiscovery(groups: Map<string, Ev[]>, cut: string): { lines: string[]; found: Found[] } {
  // the actions to test on each kind of signal
  const actions: { kind: Ev['kind']; name: string; side: 'back' | 'lay' }[] = [
    { kind: 'steam', name: 'Follow a steamer (back it)', side: 'back' }, { kind: 'steam', name: 'Fade a steamer (lay it)', side: 'lay' },
    { kind: 'drift', name: 'Follow a drifter (lay it)', side: 'lay' }, { kind: 'drift', name: 'Fade a drifter (back it)', side: 'back' },
    { kind: 'favDrift', name: 'Favourite drifts: back the 2nd favourite', side: 'back' }, { kind: 'favDrift', name: 'Favourite drifts: lay the 2nd favourite', side: 'lay' },
    { kind: 'favSteam', name: 'Favourite steams: lay the 2nd favourite', side: 'lay' }, { kind: 'favSteam', name: 'Favourite steams: back the 2nd favourite', side: 'back' },
  ]
  const L: string[] = ['', '### 6. Trading the price discovery (hedged, minute by minute)', '',
    'Signals from the minute-by-minute prices in the last hour: the first time a top-six runner moves 8+ ticks within 3 minutes (other sizes and speeds are in the search below). Each trade gets in one minute after the signal, only if the move is still there (time to react, the delay on the free key, and to skip one-off spikes from a single stray trade), and in and out one tick worse than the last traded price, so it pays a spread both ways. Figures per £1 hedged stake, after commission.', '']
  const tbl: (string | number)[][] = []
  for (const a of actions) {
    const evs = groups.get(`3|8|${a.kind}`) ?? []
    for (const h of HOLDS) {
      const r = evs.map(e => { const x = e.exits[HOLDS.indexOf(h)]; return x ? { month: e.month, value: 0, actual: hedge(a.side, e.entry, x) } : null }).filter((b): b is Bet => !!b)
      if (r.length < 30) continue
      const sm = summarise(r)
      tbl.push([a.name, holdName(h), sm.n.toLocaleString('en-GB'), Math.round(r.filter(b => b.actual > 0).length / r.length * 100) + '%', pct(sm.roi, 2), fx(sm.t, 1), `${sm.monthsUp}/${sm.months}`])
    }
  }
  L.push(tbl.length ? table(['Trade', 'Exit', 'Trades', 'Won', 'Return per £1', 't', 'Months up'], tbl) : 'Not enough minute-by-minute history yet.', '')
  L.push('Spreads matter here: one tick each way costs roughly 1% to 4% of the stake depending on the price, so a move has to be large and predictable to pay.', '')

  // search: every speed, size, action, exit and filter, with the same time split as above
  const filters: { name: string; test: (e: Ev) => boolean }[] = [{ name: 'all races', test: () => true }]
  for (const rt of Array.from(new Set([...groups.values()].flat().map(e => e.rt)))) filters.push({ name: rt, test: e => e.rt === rt })
  for (const [lo, hi] of [[2, 7], [8, 11], [12, 99]]) filters.push({ name: `${lo}${hi === 99 ? '+' : ` to ${hi}`} runners`, test: e => e.n >= lo && e.n <= hi })
  // volatility thirds (how much the race's prices had been moving in the 10 minutes before the signal)
  const vols = [...groups.values()].flat().map(e => e.vol).sort((a, b) => a - b)
  const v1 = vols[Math.floor(vols.length / 3)] ?? 0, v2 = vols[Math.floor(vols.length * 2 / 3)] ?? 0
  filters.push({ name: `quiet market (under ${v1.toFixed(1)} ticks/min)`, test: e => e.vol < v1 }, { name: 'normal market', test: e => e.vol >= v1 && e.vol < v2 }, { name: `volatile market (${v2.toFixed(1)}+ ticks/min)`, test: e => e.vol >= v2 })
  const found: Found[] = []
  let tested = 0
  for (const [key, evs] of groups) {
    const [k, th, kind] = key.split('|')
    for (const a of actions.filter(x => x.kind === kind)) for (const h of HOLDS) for (const f of filters) {
      tested++
      const bets = evs.filter(f.test).map(e => { const x = e.exits[HOLDS.indexOf(h)]; return x ? { month: e.month, value: 0, actual: hedge(a.side, e.entry, x) } : null }).filter((b): b is Bet => !!b)
      const fd = makeFound(`${a.name} after ${th}+ ticks in ${k} min, ${holdName(h)} · ${f.name}`, bets, cut, false)
      if (fd) found.push(fd)
    }
  }
  judge(found, tested)
  L.push(...resultsBlock('trading rules (move speed, size, follow or fade, the other-horse trades, exit time, race filters)', found, tested, true))
  L.push('Not tested yet, because the data doesn\'t have it: weight of money across the full ladder, and the money traded on each runner. Betfair\'s free history has only the last traded price, and the free live key gives no traded volume. See the Setup tab for what would add them.', '')
  return { lines: L, found }
}

// ------------------------------------------------------------------ trading the favourite: volatility, stops, option ideas
// A clear favourite (under 2.0) at 30, 20 or 10 minutes before the off, and its last traded price
// every minute from 10 minutes before that to the off. Option ideas carried across:
//   volatility   how much the price wobbles per minute (the standard deviation of minute moves, in ticks)
//   clustering   is the wobble predictable? (in options, today's volatility forecasts tomorrow's)
//   barriers     a stop loss is a barrier: option maths says the chance a random walk with
//                volatility σ touches a level S ticks away within T minutes is 2 × (1 − Φ(S / (σ√T))).
//                If betting prices follow it, a stop can be sized so noise rarely trips it.
//   theta        does the price drift one way as the off approaches (like time decay)?
type FavPath = { month: string; rt: string; n: number; T: number; px: Float32Array; won: boolean; sd: number; raceVol: number }   // px[t] = price t minutes before the off
const FAV_T = [30, 20, 10]

function addFavPaths(out: FavPath[], byMin: Map<number, Map<number, number>>, month: string, rt: string, n: number, winners: number[], volAt: (t: number) => number) {
  for (const T of FAV_T) {
    const now = byMin.get(T)
    if (!now || now.size < 3) continue
    const [id, px] = [...now.entries()].sort((a, b) => a[1] - b[1])[0]
    if (px >= 2) continue
    const path = new Float32Array(T + 11)
    let last = 0
    for (let t = T + 10; t >= 0; t--) { const v = byMin.get(t)?.get(id); if (v) last = v; path[t] = last }     // a minute with no trade keeps the last price
    if (!path[0] || !path[T]) continue
    const mv: number[] = []
    for (let t = T + 10; t > T; t--) if (path[t] && path[t - 1]) mv.push(ticksBetween(path[t], path[t - 1]))
    if (mv.length < 6) continue
    const m = avg(mv), sd = Math.sqrt(mv.reduce((a, x) => a + (x - m) ** 2, 0) / (mv.length - 1))
    out.push({ month, rt, n, T, px: path, won: winners.includes(id), sd, raceVol: volAt(T) })
  }
}

type FavRule = { T: number; stop: ['none', 0] | ['ticks', number] | ['vol', number]; tp: number; late: number; final: 'off' | 'run' }
// One trade: back at the price at T, walk minute by minute to the off. Out (lay one tick worse) if it
// drifts to the stop, shortens to the take-profit, or (late) drifts this many ticks in one minute in
// the last 3 minutes (money coming in against it; a stand-in until there's volume data). Otherwise
// hedge at the off, or let the back bet run to the result.
function runFav(f: FavPath, r: FavRule): number | null {
  if (f.T !== r.T) return null
  const entry = f.px[r.T]
  const S = r.stop[0] === 'ticks' ? r.stop[1] : r.stop[0] === 'vol' ? Math.max(2, Math.ceil(r.stop[1] * Math.max(0.3, f.sd) * Math.sqrt(r.T))) : Infinity
  for (let t = r.T - 1; t >= 1; t--) {
    const p = f.px[t], mv = ticksBetween(entry, p)
    if (mv >= S || (r.tp && mv <= -r.tp) || (r.late && t <= 3 && ticksBetween(f.px[t + 1], p) >= r.late)) return hedge('back', entry, p)
  }
  return r.final === 'off' ? hedge('back', entry, f.px[0]) : f.won ? (entry - 1) * (1 - C) : -1
}

function favouriteTrading(favs: FavPath[], cut: string): { lines: string[]; found: Found[] } {
  const L: string[] = ['', '### 9. Trading a clear favourite: volatility, stop losses and option ideas', '']
  if (favs.length < 2000) { L.push('Not enough minute-by-minute history for favourites under 2.0 yet.'); return { lines: L, found: [] } }
  L.push(`${favs.length.toLocaleString('en-GB')} cases of a favourite priced under 2.0 at 30, 20 or 10 minutes before the off, with its price every minute to the off. Prices are last traded prices; in at the price, out one tick worse, after commission, per £1.`, '')

  // A. drift and wobble by time and price (theta and volatility)
  const rowsA: (string | number)[][] = []
  for (const T of FAV_T) for (const [lo, hi, nm] of [[1, 1.5, 'under 1.5'], [1.5, 2, '1.5 to 2.0']] as const) {
    const xs = favs.filter(f => f.T === T && f.px[T] >= lo && f.px[T] < hi)
    if (xs.length < 100) continue
    const mv = xs.map(f => ticksBetween(f.px[T], f.px[0]))
    const m = avg(mv), sd = Math.sqrt(mv.reduce((a, x) => a + (x - m) ** 2, 0) / Math.max(1, mv.length - 1))
    const held = xs.map(f => hedge('back', f.px[T], f.px[0])), run = xs.map(f => f.won ? (f.px[T] - 1) * (1 - C) : -1)
    rowsA.push([`${T} min, ${nm}`, xs.length.toLocaleString('en-GB'), sgn1(m, 2), `${Math.round(mv.filter(v => v < 0).length / mv.length * 100)}% / ${Math.round(mv.filter(v => v > 0).length / mv.length * 100)}%`, fx(sd, 1), fx(sd / Math.sqrt(T), 2), pct(avg(held), 2), pct(avg(run), 2)])
  }
  L.push('**How a clear favourite\'s price behaves on the way to the off.** Move in ticks (minus = shortened). Wobble = the spread of where it ends up; per minute = that ÷ √minutes, the volatility an options trader would quote. If prices were a fair random walk, the average move would be about 0 and the returns slightly negative (the spread and commission).', '')
  L.push(table(['Back at', 'Cases', 'Average move to the off', 'Shortened / drifted', 'Wobble (ticks)', 'Per minute', 'Back, hedge at the off', 'Back, let it run'], rowsA), '')

  // B. volatility clustering: does the wobble before entry predict the wobble after?
  const sds = favs.map(f => f.sd).sort((a, b) => a - b), q1 = sds[Math.floor(sds.length / 3)], q2 = sds[Math.floor(sds.length * 2 / 3)]
  const realised = (f: FavPath) => { const mv: number[] = []; for (let t = f.T; t > 0; t--) mv.push(ticksBetween(f.px[t], f.px[t - 1])); const m = avg(mv); return Math.sqrt(mv.reduce((a, x) => a + (x - m) ** 2, 0) / Math.max(1, mv.length - 1)) }
  const rowsB: (string | number)[][] = []
  for (const [nm, test] of [[`quiet (under ${fx(q1, 2)})`, (f: FavPath) => f.sd < q1], ['normal', (f: FavPath) => f.sd >= q1 && f.sd < q2], [`volatile (${fx(q2, 2)}+)`, (f: FavPath) => f.sd >= q2]] as const) {
    const xs = favs.filter(test)
    rowsB.push([nm, xs.length.toLocaleString('en-GB'), fx(avg(xs.map(f => f.sd)), 2), fx(avg(xs.map(realised)), 2), fx(avg(xs.map(f => Math.abs(ticksBetween(f.px[f.T], f.px[0])))), 1), sgn1(avg(xs.map(f => ticksBetween(f.px[f.T], f.px[0]))), 2)])
  }
  L.push('', '**Is volatility predictable?** Favourites split by how much their price wobbled in the 10 minutes before the bet (ticks per minute), against how much it wobbled afterwards. In options, volatility clusters: calm stays calm, busy stays busy, even though the direction can\'t be predicted. If that holds here, stops and targets can be sized to the market instead of fixed.', '')
  L.push(table(['Wobble before (ticks/min)', 'Cases', 'Before', 'After (to the off)', 'Average size of move', 'Average direction'], rowsB), '')

  // C. barrier test: does option maths predict how often a drift stop gets hit?
  const rowsC: (string | number)[][] = []
  const bins = [[0, 0.1], [0.1, 0.25], [0.25, 0.5], [0.5, 0.75], [0.75, 1.01]]
  const pred: { p: number; hit: boolean }[] = []
  for (const f of favs) for (const S of [3, 6, 10]) {
    const sig = Math.max(0.3, f.sd) * Math.sqrt(f.T)
    let hit = false
    for (let t = f.T - 1; t >= 0 && !hit; t--) if (ticksBetween(f.px[f.T], f.px[t]) >= S) hit = true
    pred.push({ p: Math.min(1, 2 * (1 - normCdf(S / sig))), hit })
  }
  for (const [lo, hi] of bins) {
    const xs = pred.filter(x => x.p >= lo && x.p < hi)
    if (xs.length < 100) continue
    rowsC.push([`${Math.round(lo * 100)}% to ${Math.round(Math.min(1, hi) * 100)}%`, xs.length.toLocaleString('en-GB'), pct(avg(xs.map(x => x.p))).replace('+', ''), pct(xs.filter(x => x.hit).length / xs.length).replace('+', '')])
  }
  L.push('', '**Do stop losses behave like option barriers?** For stops 3, 6 and 10 ticks above the entry, the chance option maths gives of the price touching the stop before the off (from the volatility before the bet), against how often it really did. If the two columns match, the cost of a stop can be worked out in advance; if stops get hit more often, betting prices jump more than a random walk (fat tails, like markets in a panic).', '')
  L.push(table(['Option maths says', 'Cases', 'Predicted', 'Actually hit'], rowsC), '')

  // D. the rules: back the favourite with stops, targets and a late-drift exit
  const rules: { name: string; make: (f: FavPath) => Bet | null }[] = []
  const stops: FavRule['stop'][] = [['none', 0], ['ticks', 3], ['ticks', 6], ['ticks', 10], ['vol', 1], ['vol', 1.5], ['vol', 2]]
  for (const T of FAV_T) for (const stop of stops) for (const tp of [0, 3, 6]) for (const late of [0, 1, 2]) for (const final of ['off', 'run'] as const) {
    const r: FavRule = { T, stop, tp, late, final }
    const parts = [`Back the favourite under 2.0 at ${T} min`, stop[0] === 'ticks' ? `stop ${stop[1]} ticks` : stop[0] === 'vol' ? `stop ${stop[1]}× its volatility` : 'no stop', tp ? `take profit ${tp} ticks` : '', late ? `out if it drifts ${late}+ ticks in a minute near the off` : '', final === 'off' ? 'else hedge at the off' : 'else let it run']
    rules.push({ name: parts.filter(Boolean).join(', '), make: f => { const v = runFav(f, r); return v === null ? null : { month: f.month, value: 0, actual: v } } })
  }
  const F: Filter<FavPath>[] = [{ name: 'all', group: 'all', test: () => true }]
  F.push({ name: 'priced under 1.5', group: 'band', test: f => f.px[f.T] < 1.5 }, { name: 'priced 1.5 to 2.0', group: 'band', test: f => f.px[f.T] >= 1.5 })
  F.push({ name: 'quiet price', group: 'vol', test: f => f.sd < q1 }, { name: 'normal price', group: 'vol', test: f => f.sd >= q1 && f.sd < q2 }, { name: 'volatile price', group: 'vol', test: f => f.sd >= q2 })
  for (const [lo, hi, nm] of [[-99, -3, 'shortened 3+ ticks in the 10 min before'], [-2, 2, 'steady in the 10 min before'], [3, 99, 'drifted 3+ ticks in the 10 min before']] as const) F.push({ name: nm, group: 'trend', test: f => { const v = ticksBetween(f.px[f.T + 10] || f.px[f.T], f.px[f.T]); return v >= lo && v <= hi } })
  for (const rt of Array.from(new Set(favs.map(f => f.rt)))) F.push({ name: rt, group: 'rtype', test: f => f.rt === rt })
  for (const [lo, hi] of [[2, 7], [8, 11], [12, 99]]) F.push({ name: `${lo}${hi === 99 ? '+' : ` to ${hi}`} runners`, group: 'field', test: f => f.n >= lo && f.n <= hi })
  const res = search(favs, rules, F, cut, false)
  L.push('', '**Rules: back the favourite with a stop loss.** Every combination of entry time, stop (fixed ticks or sized to the price\'s own volatility, the option way), take profit, a late-drift exit, and hedging at the off or letting it run; with price, volatility, recent trend, race type and field-size filters.', '')
  L.push(...resultsBlock('favourite trades (entry time, stop loss, take profit, late-drift exit, hedge or let it run; with filters)', res.found, res.tested, true))
  L.push('The late-drift exit uses the price drifting as a stand-in for money coming in against the favourite. With the live key, the recorder sees the money matched on each horse, so this can become the real thing: get out when the money traded at the lay price outweighs the money at the back price.', '')
  return { lines: L, found: res.found }
}

// ------------------------------------------------------------------ football in play: Over/Under 2.5 and the draw
// The free history has each market's last traded price every minute in play, but not the
// score. Goals are worked out from the Over 2.5 price: when a goal goes in, the Over's chance
// jumps (by 12 points or more within a minute). Minutes are clock minutes from kick-off,
// so half-time sits between about 47 and 62.
type Match = {
  month: string; country: string; preOver: number | null; preDraw: number | null
  over: Float32Array; under: Float32Array; draw: Float32Array   // last traded price at each 5-minute mark (0, 5, ... 150); 0 = none
  goals: number[]                                                 // minutes of the goals worked out from the prices
  atGoal2: { over: number; under: number; draw: number }        // prices 2 minutes after the first goal (0 = none)
  atGoal17: { over: number; draw: number }                      // and 17 minutes after it
  overWon: boolean; drawWon: boolean
  mo: { before: [number, number]; at2: [number, number]; at17: [number, number]; won: [boolean, boolean] } | null   // home, away prices around the first goal
}
const MARKS = Array.from({ length: 31 }, (_, i) => i * 5)

function inPlayMatches(d: HistDay): Match[] {
  const { markets, snaps } = expandHistory(d, 'football')
  const byEvent = new Map<string, { ou?: (typeof markets)[number]; mo?: (typeof markets)[number] }>()
  for (const m of markets) {
    if (!m.off_at || !m.winners?.length) continue
    const k = m.event + '|' + m.start_at
    const e = byEvent.get(k) ?? {}
    if (m.market_type === 'OVER_UNDER_25') e.ou = m
    if (m.market_type === 'MATCH_ODDS') e.mo = m
    byEvent.set(k, e)
  }
  const out: Match[] = []
  for (const { ou, mo } of byEvent.values()) {
    if (!ou) continue
    const off = Date.parse(ou.off_at!)
    const overId = ou.runners.find(r => /over/i.test(r.name))?.id, underId = ou.runners.find(r => /under/i.test(r.name))?.id
    if (overId === undefined || underId === undefined) continue
    const drawId = mo?.runners.find(r => /draw/i.test(r.name))?.id
    // minute-by-minute prices in play (and the last price before kick-off)
    const series = (mk: typeof ou | undefined, id: number | undefined) => {
      const perMin = new Map<number, number>()
      let pre: number | null = null
      if (!mk || id === undefined) return { perMin, pre }
      for (const sn of snaps.get(mk.market_id) ?? []) {
        const px = sn.runners.find(r => r[0] === id)?.[5]
        if (!px) continue
        if (!sn.inplay) { pre = px; continue }
        perMin.set(Math.round((Date.parse(sn.at) - off) / 60_000), px)
      }
      return { perMin, pre }
    }
    const O = series(ou, overId), U = series(ou, underId), D = series(mo, drawId)
    const H = series(mo, mo?.runners[0]?.id), A = series(mo, mo?.runners[1]?.id)
    if (!O.perMin.size) continue
    const at = (m: Map<number, number>, k: number) => { for (let j = k; j >= Math.max(0, k - 2); j--) { const v = m.get(j); if (v) return v } return 0 }
    // goals: a jump in the Over's chance within a minute
    const goals: number[] = []
    let last = O.pre ? 1 / O.pre : 0
    for (let k = 1; k <= 150; k++) {
      const v = O.perMin.get(k)
      if (!v) continue
      const ch = 1 / v
      if (ch - last >= 0.12 && goals.length < 3) goals.push(k)
      last = ch
    }
    const g1 = goals[0]
    out.push({
      month: ou.start_at.slice(0, 7), country: ou.country ?? '?', preOver: O.pre, preDraw: D.pre,
      over: Float32Array.from(MARKS, k => at(O.perMin, k)), under: Float32Array.from(MARKS, k => at(U.perMin, k)), draw: Float32Array.from(MARKS, k => at(D.perMin, k)),
      goals, atGoal2: { over: g1 ? at(O.perMin, g1 + 2) : 0, under: g1 ? at(U.perMin, g1 + 2) : 0, draw: g1 ? at(D.perMin, g1 + 2) : 0 },
      atGoal17: { over: g1 ? at(O.perMin, g1 + 17) : 0, draw: g1 ? at(D.perMin, g1 + 17) : 0 },
      overWon: ou.winners!.includes(overId), drawWon: !!(mo && drawId !== undefined && mo.winners?.includes(drawId)),
      mo: mo && g1 && mo.winners?.length ? { before: [at(H.perMin, g1 - 1) || H.pre || 0, at(A.perMin, g1 - 1) || A.pre || 0], at2: [at(H.perMin, g1 + 2), at(A.perMin, g1 + 2)],
        at17: [at(H.perMin, g1 + 17), at(A.perMin, g1 + 17)], won: [mo.winners.includes(mo.runners[0].id), mo.winners.includes(mo.runners[1].id)] } : null,
    })
  }
  return out
}

function footballInPlay(matches: Match[], cut: string): { lines: string[]; found: Found[] } {
  const L: string[] = ['', '### Football in play: Over/Under 2.5 and the draw', '']
  if (matches.length < 500) { L.push('Not enough in-play history yet.'); return { lines: L, found: [] } }
  const goalsBy = (m: Match, k: number) => m.goals.filter(g => g <= k).length
  const settle = (side: 'back' | 'lay', price: number, won: boolean) => side === 'back' ? backActual(price, won) : layActual(price, won)
  const mk = (month: string, actual: number): Bet => ({ month, value: 0, actual })
  // a hedge after h minutes; if the market has gone (Over already won) settle on the result instead
  const hedgeOrSettle = (side: 'back' | 'lay', entry: number, exit: number, won: boolean) => exit ? hedge(side, entry, exit) : settle(side, side === 'back' ? tickDown(entry) : tickUp(entry), won)

  type R = { name: string; make: (m: Match) => Bet | null }
  const rules: R[] = []
  const idx = (k: number) => k / 5
  // No stale prices: the price at a minute can come from up to 2 minutes earlier, and a goal suspends
  // the market, so a price "with 1 goal" could really be from before the goal (laying Under at its
  // pre-goal price then looks like free money). Only bet when the last goal was 4+ minutes before
  // and the Over and Under prices agree with each other (their chances add up to 92-110%).
  const settled = (m: Match, k: number) => {
    const lastGoal = m.goals.filter(x => x <= k).pop()
    if (lastGoal !== undefined && lastGoal > k - 4) return false
    const o = m.over[idx(k)], u = m.under[idx(k)]
    if (!o || !u) return false
    const book = 1 / o + 1 / u
    return book >= 0.92 && book <= 1.10
  }
  for (const k of [10, 20, 30, 40, 65, 75, 85]) for (const g of [0, 1, 2]) for (const sel of ['Over', 'Under'] as const) for (const side of ['back', 'lay'] as const) {
    const px = (m: Match, kk: number) => (sel === 'Over' ? m.over : m.under)[idx(kk)]
    const won = (m: Match) => sel === 'Over' ? m.overWon : !m.overWon
    const label = `${side === 'back' ? 'Back' : 'Lay'} ${sel} 2.5 at ${k} min with ${g} goal${g === 1 ? '' : 's'}`
    rules.push({ name: `${label}, let it run`, make: m => { const p = px(m, k); if (!p || goalsBy(m, k) !== g || !settled(m, k)) return null; return mk(m.month, settle(side, side === 'back' ? tickDown(p) : tickUp(p), won(m))) } })
    for (const h of [10, 20]) rules.push({ name: `${label}, close after ${h} min`, make: m => { const p = px(m, k); if (!p || goalsBy(m, k) !== g || !settled(m, k) || k + h > 150) return null; return mk(m.month, hedgeOrSettle(side, p, px(m, k + h), won(m))) } })
  }
  // after the first goal: back or lay the Over two minutes later
  for (const by of [20, 35, 60]) for (const side of ['back', 'lay'] as const) {
    const ok = (m: Match) => m.goals.length > 0 && m.goals[0] <= by && m.atGoal2.over
    rules.push({ name: `${side === 'back' ? 'Back' : 'Lay'} Over 2.5 two minutes after a first goal by ${by} min, let it run`, make: m => ok(m) ? mk(m.month, settle(side, side === 'back' ? tickDown(m.atGoal2.over) : tickUp(m.atGoal2.over), m.overWon)) : null })
    rules.push({ name: `${side === 'back' ? 'Back' : 'Lay'} Over 2.5 two minutes after a first goal by ${by} min, close 15 min later`, make: m => ok(m) ? mk(m.month, hedgeOrSettle(side, m.atGoal2.over, m.atGoal17.over, m.overWon)) : null })
  }
  // Match Odds after the first goal: the scorer is the side whose price fell. Back the scorer
  // (follow) or the side that conceded (fade: the market overreacting), let it run or close 15 min later.
  for (const by of [20, 45, 70]) for (const who of ['scorer', 'conceder'] as const) for (const exit of ['run', '15'] as const) rules.push({
    name: `Back the ${who === 'scorer' ? 'team that scored' : 'team that conceded'} first, 2 min after a goal by ${by} min, ${exit === 'run' ? 'let it run' : 'close 15 min later'}`,
    make: m => {
      const g = m.mo, g1 = m.goals[0]
      if (!g || !g1 || g1 > by || !g.before[0] || !g.at2[0] || !g.at2[1]) return null
      const homeScored = g.at2[0] < g.before[0]
      const i = (who === 'scorer') === homeScored ? 0 : 1
      return mk(m.month, exit === 'run' ? settle('back', tickDown(g.at2[i]), g.won[i]) : hedgeOrSettle('back', g.at2[i], g.at17[i], g.won[i]))
    } })
  // lay the draw before kick-off; get out two minutes after the first goal, or at a set time, or let it run
  for (const stop of [60, 70, 80, 0]) rules.push({ name: `Lay the draw at kick-off, close 2 min after the first goal${stop ? ` or at ${stop} min` : ', or let it run'}`, make: m => {
    if (!m.preDraw) return null
    const g1 = m.goals[0]
    if (g1 && (!stop || g1 < stop)) return m.atGoal2.draw ? mk(m.month, hedge('lay', m.preDraw, m.atGoal2.draw)) : null
    if (stop) { const x = m.draw[idx(stop)]; return x ? mk(m.month, hedge('lay', m.preDraw, x)) : null }
    return mk(m.month, settle('lay', tickUp(m.preDraw), m.drawWon))
  } })

  const filters: Filter<Match>[] = [{ name: 'all matches', group: 'all', test: () => true }]
  for (const cc of Array.from(new Set(matches.map(m => m.country)))) filters.push({ name: `country ${cc}`, group: 'country', test: m => m.country === cc })
  for (const [lo, hi] of [[1, 1.7], [1.7, 2.1], [2.1, 2.6], [2.6, 100]]) filters.push({ name: `Over priced ${lo} to ${hi === 100 ? 'any' : hi} at kick-off`, group: 'price', test: m => !!m.preOver && m.preOver >= lo && m.preOver < hi })
  for (const [lo, hi] of [[1, 3.2], [3.2, 3.8], [3.8, 100]]) filters.push({ name: `draw priced ${lo} to ${hi === 100 ? 'any' : hi} at kick-off`, group: 'dprice', test: m => !!m.preDraw && m.preDraw >= lo && m.preDraw < hi })
  const res = search(matches, rules, filters, cut, false)
  const goalRate = avg(matches.map(m => m.goals.length ? 1 : 0))
  L.push(`${matches.length.toLocaleString('en-GB')} matches with in-play prices. The score isn't in the free history, so goals are worked out from sudden jumps in the Over 2.5 price (a goal was spotted in ${Math.round(goalRate * 100)}% of matches). Minutes are clock minutes from kick-off, so half-time falls at about 47 to 62. Prices one tick worse than the last trade, after commission. To avoid stale prices from before a goal, bets at a set minute are only placed when the last goal was at least 4 minutes earlier and the Over and Under prices agree with each other.`, '')
  L.push(...resultsBlock('in-play rules (Over/Under at each time and score, after the first goal, laying the draw; with country and kick-off price filters)', res.found, res.tested, false))
  return { lines: L, found: res.found }
}

// ------------------------------------------------------------------ Dixon-Coles: a score model learned from earlier results
// Each team has an attack and a defence strength, plus a home advantage; expected goals
//   home = attack(home) × defence(away) × home advantage,  away = attack(away) × defence(home)
// Goals follow a Poisson distribution, with Dixon and Coles' correction (rho) for 0-0, 1-0,
// 0-1 and 1-1, and older matches count less (time decay, xi per day). The model is refitted at
// the start of every month using only earlier matches, so every prediction is made the way it
// would have been at the time. Scores come from the Correct Score market's result.
type FSel = { key: 'H' | 'D' | 'A' | 'O' | 'U' | 'BY' | 'BN'; px120: number | null; px60: number | null; px10: number | null; close: number | null; won: boolean }
// dc: the Dixon-Coles forecast for this match, made from earlier matches only (filled in by dixonColes)
type FMatch = { t: number; month: string; country: string; home: string; away: string; hg: number | null; ag: number | null; sels: FSel[]; dc?: Record<FSel['key'], number> }

function footballMatches(d: HistDay): FMatch[] {
  const { markets, snaps } = expandHistory(d, 'football')
  const by = new Map<string, FMatch>()
  for (const m of markets) {
    const [home, away] = m.event.split(/\s+v\s+/i)
    if (!home || !away || !m.winners?.length) continue
    const k = m.event + '|' + m.start_at
    let f = by.get(k)
    if (!f) { f = { t: Date.parse(m.start_at), month: m.start_at.slice(0, 7), country: m.country ?? '?', home: home.trim().toLowerCase(), away: away.trim().toLowerCase(), hg: null, ag: null, sels: [] }; by.set(k, f) }
    if (m.market_type === 'CORRECT_SCORE') {
      const w = m.runners.find(r => m.winners!.includes(r.id))?.name ?? ''
      const sc = w.match(/(\d+)\s*-\s*(\d+)/)
      if (sc) { f.hg = Number(sc[1]); f.ag = Number(sc[2]) }
      else if (/any other home/i.test(w)) { f.hg = 4; f.ag = 1 } else if (/any other away/i.test(w)) { f.hg = 1; f.ag = 4 } else if (/any other draw/i.test(w)) { f.hg = 4; f.ag = 4 }
      continue
    }
    const path = pickPath(m, snaps.get(m.market_id) ?? [], [7200, 3600, 600], 300)
    const px = (o: string, id: number) => { const r = path[o]?.runners.find(x => x[0] === id); return r ? (r[1] ?? r[5]) : null }
    const add = (key: FSel['key'], id: number | undefined) => { if (id === undefined) return; f!.sels.push({ key, px120: px('7200', id), px60: px('3600', id), px10: px('600', id), close: px(OFF, id), won: m.winners!.includes(id) }) }
    if (m.market_type === 'MATCH_ODDS') { add('H', m.runners[0]?.id); add('A', m.runners[1]?.id); add('D', m.runners.find(r => /draw/i.test(r.name))?.id) }
    if (m.market_type === 'OVER_UNDER_25') { add('O', m.runners.find(r => /over/i.test(r.name))?.id); add('U', m.runners.find(r => /under/i.test(r.name))?.id) }
    if (m.market_type === 'BOTH_TEAMS_TO_SCORE') { add('BY', m.runners.find(r => /yes/i.test(r.name))?.id); add('BN', m.runners.find(r => /no/i.test(r.name))?.id) }
  }
  return [...by.values()]
}

const pois = (k: number, l: number) => { let p = Math.exp(-l); for (let i = 1; i <= k; i++) p *= l / i; return p }
const tau = (x: number, y: number, l: number, m: number, rho: number) =>
  x === 0 && y === 0 ? 1 - l * m * rho : x === 0 && y === 1 ? 1 + l * rho : x === 1 && y === 0 ? 1 + m * rho : x === 1 && y === 1 ? 1 - rho : 1

type DCVariant = { name: string; xi: number; perCountryHome: boolean }
const DC_VARIANTS: DCVariant[] = [
  { name: 'standard (results fade over about a year)', xi: 0.0019, perCountryHome: false },
  { name: 'home advantage by country', xi: 0.0019, perCountryHome: true },
  { name: 'no fading', xi: 0, perCountryHome: false },
  { name: 'fast fading (about 4 months)', xi: 0.0065, perCountryHome: false },
]

function fitDC(train: FMatch[], at: number, v: DCVariant) {
  const att = new Map<string, number>(), def = new Map<string, number>(), homeAdv = new Map<string, number>()
  const games = new Map<string, number>()
  const w = train.map(m => Math.exp(-v.xi * (at - m.t) / 86_400_000))
  for (const m of train) { for (const tm of [m.home, m.away]) { att.set(tm, 1); def.set(tm, 1); games.set(tm, (games.get(tm) ?? 0) + 1) } }
  const hk = (m: FMatch) => v.perCountryHome ? m.country : 'all'
  for (const m of train) homeAdv.set(hk(m), 1.3)
  for (let it = 0; it < 25; it++) {
    const aNum = new Map<string, number>(), aDen = new Map<string, number>(), dNum = new Map<string, number>(), dDen = new Map<string, number>()
    const add = (mp: Map<string, number>, k: string, x: number) => mp.set(k, (mp.get(k) ?? 0) + x)
    train.forEach((m, i) => {
      const h = homeAdv.get(hk(m))!, wi = w[i]
      add(aNum, m.home, wi * m.hg!); add(aDen, m.home, wi * h * def.get(m.away)!)
      add(aNum, m.away, wi * m.ag!); add(aDen, m.away, wi * def.get(m.home)!)
    })
    for (const [k, n] of aNum) att.set(k, Math.max(0.05, (n + 0.5) / ((aDen.get(k) ?? 0) + 0.5)))   // small pull towards average
    train.forEach((m, i) => {
      const h = homeAdv.get(hk(m))!, wi = w[i]
      add(dNum, m.away, wi * m.hg!); add(dDen, m.away, wi * h * att.get(m.home)!)
      add(dNum, m.home, wi * m.ag!); add(dDen, m.home, wi * att.get(m.away)!)
    })
    for (const [k, n] of dNum) def.set(k, Math.max(0.05, (n + 0.5) / ((dDen.get(k) ?? 0) + 0.5)))
    const hNum = new Map<string, number>(), hDen = new Map<string, number>()
    train.forEach((m, i) => { add(hNum, hk(m), w[i] * m.hg!); add(hDen, hk(m), w[i] * att.get(m.home)! * def.get(m.away)!) })
    for (const [k, n] of hNum) homeAdv.set(k, n / Math.max(1e-9, hDen.get(k)!))
    // keep attack centred on 1
    const meanA = [...att.values()].reduce((a, b) => a + b, 0) / att.size
    for (const [k, x] of att) att.set(k, x / meanA)
    for (const [k, x] of def) def.set(k, x * meanA)
  }
  // rho: the low-score correction, by a simple search
  let best = 0, bestLL = -Infinity
  for (let r = -0.2; r <= 0.1001; r += 0.02) {
    let ll = 0
    train.forEach((m, i) => { if (m.hg! <= 1 && m.ag! <= 1) { const h = homeAdv.get(hk(m))!; ll += w[i] * Math.log(Math.max(1e-9, tau(m.hg!, m.ag!, h * att.get(m.home)! * def.get(m.away)!, att.get(m.away)! * def.get(m.home)!, r))) } })
    if (ll > bestLL) { bestLL = ll; best = r }
  }
  return { att, def, homeAdv, rho: best, games, hk }
}

function predictDC(f: ReturnType<typeof fitDC>, m: FMatch) {
  const a1 = f.att.get(m.home), d1 = f.def.get(m.home), a2 = f.att.get(m.away), d2 = f.def.get(m.away), h = f.homeAdv.get(f.hk(m)) ?? f.homeAdv.get('all')
  if (!a1 || !a2 || !d1 || !d2 || !h || (f.games.get(m.home) ?? 0) < 8 || (f.games.get(m.away) ?? 0) < 8) return null
  const l = h * a1 * d2, mu = a2 * d1
  let H = 0, D = 0, A = 0, O = 0, BY = 0, tot = 0
  for (let x = 0; x <= 10; x++) for (let y = 0; y <= 10; y++) {
    const p = pois(x, l) * pois(y, mu) * tau(x, y, l, mu, f.rho)
    tot += p
    if (x > y) H += p; else if (x === y) D += p; else A += p
    if (x + y >= 3) O += p
    if (x > 0 && y > 0) BY += p
  }
  return { H: H / tot, D: D / tot, A: A / tot, O: O / tot, U: 1 - O / tot, BY: BY / tot, BN: 1 - BY / tot } as Record<FSel['key'], number>
}

type DCItem = { month: string; country: string; mkt: 'MO' | 'OU' | 'BTTS'; key: FSel['key']; px60: number | null; close: number | null; won: boolean; pm: Float32Array; pmk: number }

function dixonColes(matches: FMatch[], cut: string): { lines: string[]; found: Found[] } {
  const L: string[] = ['', '### Dixon-Coles score model (football, let it run)', '']
  const scored = matches.filter(m => m.hg !== null).sort((a, b) => a.t - b.t)
  if (scored.length < 2000) { L.push(`Needs the Correct Score results (${scored.length.toLocaleString('en-GB')} matches with a final score so far). Import them with: sudo bash /opt/flowstate/recorder/deploy/history.sh 2023-07-01 2026-06-30 football --only=CORRECT_SCORE`); return { lines: L, found: [] } }
  const months = Array.from(new Set(scored.map(m => m.month))).sort()
  const items: DCItem[] = []
  const ll = DC_VARIANTS.map(() => ({ model: 0, market: 0, n: 0 }))
  for (const mo of months.slice(6)) {                       // first six months only train the model
    const start = Date.parse(mo + '-01T00:00:00Z')
    const train = scored.filter(m => m.t < start && m.t > start - 2 * 365 * 86_400_000)
    const fits = DC_VARIANTS.map(v => fitDC(train, start, v))
    for (const m of matches.filter(x => x.month === mo)) {
      const preds = fits.map(f => predictDC(f, m))
      if (!preds[0]) continue
      m.dc = preds[0]
      const groups: [DCItem['mkt'], FSel['key'][]][] = [['MO', ['H', 'D', 'A']], ['OU', ['O', 'U']], ['BTTS', ['BY', 'BN']]]
      for (const [mkt, keys] of groups) {
        const ss = keys.map(k => m.sels.find(x => x.key === k)).filter((x): x is FSel => !!x && !!x.close)
        if (ss.length !== keys.length) continue
        const book = ss.reduce((a, x) => a + 1 / x.close!, 0)
        for (const x of ss) {
          const pmk = (1 / x.close!) / Math.max(1, book)
          items.push({ month: m.month, country: m.country, mkt, key: x.key, px60: x.px60, close: x.close, won: x.won, pm: Float32Array.from(preds, p => p ? p[x.key] : NaN), pmk })
          if (mkt === 'MO') preds.forEach((p, i) => { if (p) { ll[i].model -= Math.log(Math.max(1e-6, x.won ? p[x.key] : 1 - p[x.key])); ll[i].market -= Math.log(Math.max(1e-6, x.won ? pmk : 1 - pmk)); ll[i].n++ } })
        }
      }
    }
  }
  L.push(`${scored.length.toLocaleString('en-GB')} matches with a final score; refitted every month on the two years before it, predicting ${new Set(items.map(i => i.month)).size} months of matches (${items.length.toLocaleString('en-GB')} selections). Teams need 8+ earlier matches.`, '')
  L.push('How the model compares with the market at kick-off (Match Odds, lower is better; the market usually wins):', '')
  L.push(table(['Model version', 'Model log loss', 'Market log loss', 'Selections'], DC_VARIANTS.map((v, i) => [v.name, fx(ll[i].model / Math.max(1, ll[i].n), 4), fx(ll[i].market / Math.max(1, ll[i].n), 4), ll[i].n.toLocaleString('en-GB')])), '')

  const NAMES: Record<FSel['key'], string> = { H: 'home win', D: 'draw', A: 'away win', O: 'Over 2.5', U: 'Under 2.5', BY: 'BTTS yes', BN: 'BTTS no' }
  const rules: { name: string; make: (x: DCItem) => Bet | null }[] = []
  for (const mkt of ['MO', 'OU', 'BTTS'] as const) for (const side of ['back', 'lay'] as const) for (const at of ['60', 'close'] as const)
    DC_VARIANTS.forEach((v, vi) => { for (const wgt of [1, 0.5]) for (const thr of [0.02, 0.05, 0.1]) {
      rules.push({ name: `${side === 'back' ? 'Back' : 'Lay'} where the model ${wgt === 1 ? '' : '(50/50 with the market) '}gives ${thr * 100}%+ edge, ${mkt === 'MO' ? 'Match Odds' : mkt === 'OU' ? 'Over/Under 2.5' : 'BTTS'}, ${at === '60' ? 'an hour before' : 'at kick-off'}, ${v.name}`,
        make: x => {
          if (x.mkt !== mkt) return null
          const raw = at === '60' ? x.px60 : x.close
          const pmod = x.pm[vi]
          if (!raw || !Number.isFinite(pmod)) return null
          const p = wgt * pmod + (1 - wgt) * x.pmk
          if (side === 'back') { const P = tickDown(raw); return p * (P - 1) * (1 - C) - (1 - p) >= thr ? { month: x.month, value: 0, actual: backActual(P, x.won) } : null }
          const P = tickUp(raw); return (1 - p) * (1 - C) - p * (P - 1) >= thr ? { month: x.month, value: 0, actual: layActual(P, x.won) } : null
        } })
    } })
  const F: Filter<DCItem>[] = [{ name: 'all', group: 'all', test: () => true }]
  for (const k of Object.keys(NAMES) as FSel['key'][]) F.push({ name: NAMES[k], group: 'sel', test: x => x.key === k })
  for (const cc of Array.from(new Set(items.map(i => i.country)))) F.push({ name: `country ${cc}`, group: 'country', test: x => x.country === cc })
  for (const [lo, hi] of [[1, 2], [2, 3], [3, 5], [5, 1000]]) F.push({ name: `priced ${lo} to ${hi === 1000 ? 'any' : hi}`, group: 'price', test: x => !!x.close && x.close >= lo && x.close < hi })
  const res = search(items, rules, F, cut, false)
  L.push(...resultsBlock('model rules (back or lay where the model disagrees with the price by 2%, 5% or 10%, alone or blended 50/50 with the market; an hour before or at kick-off; four model versions; with selection, country and price filters)', res.found, res.tested, false))
  return { lines: L, found: res.found }
}

// ------------------------------------------------------------------ tennis in play: fading or following big swings
// The free history has the last traded price every 2 minutes in play. A "swing" is when a player's
// chance jumps by 15 or 25 points between two readings (usually a break of serve). Bet a reading
// later, only if the swing is still there; then close after 4, 10 or 20 minutes or let it run.
type TSwing = { month: string; dropFav: boolean; size: number; minute: number; entry: number; exits: (number | null)[]; won: boolean }
const T_HOLDS = [4, 10, 20, 0]
function tennisSwings(d: HistDay): TSwing[] {
  const { markets, snaps } = expandHistory(d, 'tennis')
  const out: TSwing[] = []
  for (const m of markets) {
    if (!m.off_at || !m.winners?.length || m.runners.length !== 2) continue
    const off = Date.parse(m.off_at)
    const pts = (snaps.get(m.market_id) ?? []).filter(s => s.inplay).map(s => ({ t: Math.round((Date.parse(s.at) - off) / 60_000), px: new Map(s.runners.map(r => [r[0], r[5] as number])) }))
    const pre = (snaps.get(m.market_id) ?? []).filter(s => !s.inplay).pop()
    if (pts.length < 10 || !pre) continue
    const favId = [...pre.runners].sort((a, b) => (a[5] ?? 99) - (b[5] ?? 99))[0]?.[0]
    const seen = new Set<string>()
    for (let i = 1; i < pts.length - 1; i++) for (const r of m.runners) {
      const a = pts[i - 1].px.get(r.id), b = pts[i].px.get(r.id), c = pts[i + 1].px.get(r.id)
      if (!a || !b || !c) continue
      const drop = 1 / a - 1 / b                       // how far this player's chance fell
      for (const size of [0.15, 0.25]) {
        if (drop < size || 1 / a - 1 / c < size || seen.has(r.id + ':' + size)) continue   // still down a reading later
        seen.add(r.id + ':' + size)
        const tEntry = pts[i + 1].t
        const exitAt = (h: number) => { if (!h) return null; const q = pts.find(p => p.t >= tEntry + h); return q?.px.get(r.id) ?? null }
        out.push({ month: m.start_at.slice(0, 7), dropFav: r.id === favId, size, minute: pts[i].t, entry: c, exits: T_HOLDS.map(exitAt), won: m.winners.includes(r.id) })
      }
    }
  }
  return out
}
function tennisInPlay(sw: TSwing[], cut: string): { lines: string[]; found: Found[] } {
  const L = ['', '### Tennis in play: big swings', '']
  if (sw.length < 500) { L.push('Not enough tennis in-play history yet.'); return { lines: L, found: [] } }
  const rules: { name: string; make: (x: TSwing) => Bet | null }[] = []
  for (const size of [0.15, 0.25]) for (const side of ['back', 'lay'] as const) T_HOLDS.forEach((h, hi) => rules.push({
    name: `${side === 'back' ? 'Back' : 'Lay'} the player whose chance just fell ${size * 100}+ points, ${h ? `close after ${h} min` : 'let it run'}`,
    make: x => {
      if (x.size !== size) return null
      if (!h) return { month: x.month, value: 0, actual: side === 'back' ? backActual(tickDown(x.entry), x.won) : layActual(tickUp(x.entry), x.won) }
      const ex = x.exits[hi]
      return ex ? { month: x.month, value: 0, actual: hedge(side, x.entry, ex) } : { month: x.month, value: 0, actual: side === 'back' ? backActual(tickDown(x.entry), x.won) : layActual(tickUp(x.entry), x.won) }
    } }))
  const F: Filter<TSwing>[] = [{ name: 'all matches', group: 'all', test: () => true },
    { name: 'the pre-match favourite fell', group: 'fav', test: x => x.dropFav }, { name: 'the underdog fell', group: 'fav', test: x => !x.dropFav },
    { name: 'first 40 min', group: 'time', test: x => x.minute < 40 }, { name: '40 to 90 min', group: 'time', test: x => x.minute >= 40 && x.minute < 90 }, { name: 'after 90 min', group: 'time', test: x => x.minute >= 90 },
    { name: 'priced under 2.0 after the swing', group: 'price', test: x => x.entry < 2 }, { name: 'priced 2.0 to 4.0', group: 'price', test: x => x.entry >= 2 && x.entry < 4 }, { name: 'priced 4.0+', group: 'price', test: x => x.entry >= 4 }]
  const res = search(sw, rules, F, cut, false)
  L.push(`${sw.length.toLocaleString('en-GB')} swings found in the tennis history (a player's chance falling 15+ points between two readings, still down at the next one). Bets go on at the reading after the swing, one tick worse than the last trade.`, '')
  L.push(...resultsBlock('swing rules (back or lay the player who fell, close after 4, 10 or 20 minutes or let it run; by favourite, time in the match and price)', res.found, res.tested, false))
  return { lines: L, found: res.found }
}

// ------------------------------------------------------------------ your own recordings: real back and lay prices
// The recorder saves the best back and lay prices (delayed on the free key) for every GB and IE race.
// Signals use the middle of the back and lay prices, always a real price on the ladder (the tick
// halfway between them; with a one-tick gap, the back price), so a trade bouncing between the back
// and lay side doesn't look like a move. Trades never use it: they're priced at what was on offer.
// Trades are priced at what was really on offer: back at the best back, hedge at the best lay.
type RecSnap = { market_id: string; at: string; inplay?: boolean; runners: [number, number | null, number, number | null, number, number | null][] }
async function recordingsStudy(db: SupabaseClient): Promise<string[]> {
  const L = ['', '## Your own recordings (real back and lay prices)', '']
  const since = new Date(Date.now() - 120 * 86_400_000).toISOString()
  const markets: { market_id: string; start_at: string; off_at: string | null; runners: { id: number; name: string; jockey?: string | null }[] | null; winners: number[] | null; removed: number[] | null; bsp: Record<string, number> | null; archived_at: string | null }[] = []
  for (let i = 0; ; i += 1000) {
    const { data, error } = await db.from('bf_markets').select('market_id, start_at, off_at, runners, winners, removed, bsp, archived_at').eq('sport', 'racing').eq('market_type', 'WIN').not('status', 'is', null).not('off_at', 'is', null).gte('start_at', since).order('start_at').range(i, i + 999)
    if (error) throw new Error(error.message)
    markets.push(...((data ?? []) as typeof markets))
    if (!data || data.length < 1000) break
  }
  if (markets.length < 50) { L.push(`Only ${markets.length} settled races recorded so far; this section fills in as the recorder builds up.`); return L }
  // snapshots: from the database, or the day's archive file once moved there
  const byDay = new Map<string, typeof markets>()
  for (const m of markets) { const d = m.start_at.slice(0, 10); byDay.set(d, [...(byDay.get(d) ?? []), m]) }
  type Mid = { mid: number; back: number | null; lay: number | null; ltp: number | null }
  // the drift-fade family that passed on history: move size × window × hold, plus small fields
  const FADE_VARIANTS: { size: number; win: number; hold: number; small: boolean }[] = []
  for (const size of [8, 15]) for (const win of [2, 3, 5]) for (const hold of [5, 10]) for (const small of [false, true]) FADE_VARIANTS.push({ size, win, hold, small })
  const fadeV = FADE_VARIANTS.map(() => ({ real: [] as number[], ltp: [] as number[] }))
  const fade: { month: string; ret: number }[] = [], support: { group: string; jockey: string; ret: number; won: boolean }[] = []
  for (const [day, ms] of byDay) {
    const snaps = new Map<string, RecSnap[]>()
    const archived = ms.filter(m => m.archived_at)
    if (archived.length) {
      const { data } = await db.storage.from('betfair-archive').download(`${day}.json.gz`)
      if (data) { const j = JSON.parse(zlib.gunzipSync(Buffer.from(await data.arrayBuffer())).toString('utf8')) as { snaps: RecSnap[] }; for (const sn of j.snaps) snaps.set(sn.market_id, [...(snaps.get(sn.market_id) ?? []), sn]) }
    }
    const live = ms.filter(m => !m.archived_at).map(m => m.market_id)
    for (let i = 0; i < live.length; i += 10) {
      for (let p = 0; ; p += 1000) {
        const { data } = await db.from('bf_snaps').select('market_id, at, inplay, runners').in('market_id', live.slice(i, i + 10)).order('market_id').order('at').range(p, p + 999)
        for (const sn of (data ?? []) as RecSnap[]) snaps.set(sn.market_id, [...(snaps.get(sn.market_id) ?? []), sn])
        if (!data || data.length < 1000) break
      }
    }
    for (const m of ms) {
      const off = Date.parse(m.off_at!)
      const byMin = new Map<number, Map<number, Mid>>()
      for (const sn of snaps.get(m.market_id) ?? []) {
        if (sn.inplay) continue
        const mins = Math.round((off - Date.parse(sn.at)) / 60_000)
        if (mins < 0 || mins > 75) continue
        byMin.set(mins, new Map(sn.runners.map(r => [r[0], { mid: r[1] && r[3] ? ladderMid(r[1], r[3]) : (r[5] ?? 0), back: r[1], lay: r[3], ltp: r[5] }] as const).filter(([, v]) => v.mid > 1)))
      }
      const atOff = byMin.get(0) ?? byMin.get(1)
      if (!atOff) continue
      // fade-drift on the midpoint: 15+ ticks in 5 min, still out a minute later; back at the best back, hedge 10 min later at the best lay
      const used = new Set<number>()
      for (let t = 60; t >= 4; t--) {
        const now = byMin.get(t), before = byMin.get(t + 5), next = byMin.get(t - 1)
        if (!now || !before || !next) continue
        for (const [id, v] of [...now.entries()].sort((a, b) => a[1].mid - b[1].mid).slice(0, 6)) {
          const was = before.get(id), nx = next.get(id)
          if (used.has(id) || !was || !nx?.back) continue
          if (ticksBetween(was.mid, v.mid) < 15 || ticksBetween(was.mid, nx.mid) < 15) continue
          used.add(id)
          const exit = (byMin.get(t - 11) ?? atOff).get(id)?.lay
          if (!exit) continue
          const g = nx.back / exit - 1
          fade.push({ month: m.start_at.slice(0, 7), ret: g > 0 ? g * (1 - C) : g })
        }
      }
      // the whole family: each variant on real fills (best back in, best lay out) and on last traded
      // prices the way the history does it (in at the price, out one tick worse). If only the second
      // makes money, the history result came from prices bouncing between the back and lay sides.
      const fieldSize = atOff.size
      FADE_VARIANTS.forEach((v, vi) => {
        if (v.small && fieldSize > 7) return
        const usedV = new Set<number>()
        for (let t = 60; t >= v.hold + 1; t--) {
          const now = byMin.get(t), before = byMin.get(t + v.win), next = byMin.get(t - 1)
          if (!now || !before || !next) continue
          for (const [id, cur] of [...now.entries()].sort((a, b) => a[1].mid - b[1].mid).slice(0, 6)) {
            const was = before.get(id), nx = next.get(id)
            if (usedV.has(id) || !was || !nx) continue
            if (ticksBetween(was.mid, cur.mid) < v.size || ticksBetween(was.mid, nx.mid) < v.size) continue
            usedV.add(id)
            const out = (byMin.get(t - 1 - v.hold) ?? atOff).get(id)
            if (nx.back && out?.lay) { const g = nx.back / out.lay - 1; fadeV[vi].real.push(g > 0 ? g * (1 - C) : g) }
            if (nx.ltp && out?.ltp) fadeV[vi].ltp.push(hedge('back', nx.ltp, out.ltp))
          }
        }
      })
      // jockey plus market support: did the horse shorten or drift (midpoint) in the last 5 minutes? Back at SP.
      const five = byMin.get(5)
      if (five && m.bsp && m.winners) for (const r of m.runners ?? []) {
        if (m.removed?.includes(r.id)) continue
        const a = five.get(r.id)?.mid, b = atOff.get(r.id)?.mid, sp = m.bsp[String(r.id)]
        if (!a || !b || !sp) continue
        const ch = (1 / b) / (1 / a) - 1
        const won = m.winners.includes(r.id)
        support.push({ group: ch >= 0.05 ? 'Shortened 5%+ in the last 5 min' : ch <= -0.05 ? 'Drifted 5%+ in the last 5 min' : 'Steady', jockey: r.jockey ?? '?', ret: backActual(sp, won), won })
      }
    }
  }
  L.push(`${markets.length.toLocaleString('en-GB')} settled races recorded since ${markets[0].start_at.slice(0, 10)}. Signals use the middle of the back and lay prices, always a real ladder price; trades use the real best back and lay on offer (delayed on the free key).`, '')
  const fr = fade.map(f => f.ret)
  L.push('**Fade-drift on your recordings** (the scout\'s best history system, checked on prices you could really take):', '',
    fr.length ? `${fr.length} trades, return per £1 ${pct(avg(fr), 2)}, won ${Math.round(fr.filter(x => x > 0).length / fr.length * 100)}%, p ${pfmt(pOf(tStat(fr)))}.${fr.length < 100 ? ' Too few trades to judge yet.' : ''}` : 'No signals yet.', '')
  const vrows = FADE_VARIANTS.map((v, i) => ({ v, ...fadeV[i] })).filter(x => x.real.length >= 10)
  L.push('**The whole drift-fade family on real prices** (back a horse that drifted this far this fast, still out a minute later; close after the hold). Real fills: in at the best back on offer, out at the best lay. Last traded: the same trades priced the way the history does. If a variant pays on last traded prices but not on real fills, the history result was the price bouncing between the back and lay sides, not a real edge.', '',
    vrows.length ? table(['Variant', 'Trades', 'Real fills: return', 'p', 'Last traded: return', 'Gap'], vrows.map(x => [
      `${x.v.size}+ ticks in ${x.v.win} min, close after ${x.v.hold} min${x.v.small ? ', 2 to 7 runners' : ''}`, x.real.length, pct(avg(x.real), 2), x.real.length > 2 ? pfmt(pOf(tStat(x.real))) : '–',
      x.ltp.length ? pct(avg(x.ltp), 2) : '–', x.ltp.length ? pct(avg(x.real) - avg(x.ltp), 2) : '–'])) : 'No signals yet.', '')
  const groups = ['Shortened 5%+ in the last 5 min', 'Steady', 'Drifted 5%+ in the last 5 min']
  L.push('**Market support in the last 5 minutes** (back at Betfair SP):', '', table(['Group', 'Runners', 'Won', 'Return at SP', 'p'], groups.map(g => {
    const xs = support.filter(x => x.group === g).map(x => x.ret)
    return [g, xs.length.toLocaleString('en-GB'), xs.length ? Math.round(support.filter(x => x.group === g && x.won).length / xs.length * 100) + '%' : '—', xs.length ? pct(avg(xs), 1) : '—', xs.length > 2 ? pfmt(pOf(tStat(xs))) : '—']
  })), '')
  // jockeys with enough rides, by support
  const jk = new Map<string, number[]>()
  for (const x of support) if (x.jockey !== '?' && x.group !== 'Steady') { const k = `${x.jockey} · ${x.group.startsWith('Short') ? 'shortened' : 'drifted'}`; jk.set(k, [...(jk.get(k) ?? []), x.ret]) }
  const jrows = [...jk.entries()].filter(([, v]) => v.length >= 20).map(([k, v]) => ({ k, n: v.length, roi: avg(v), p: pOf(tStat(v)) })).sort((a, b) => a.p - b.p).slice(0, 12)
  L.push('**Jockey plus market support** (jockeys with 20+ such rides; back at SP):', '',
    jrows.length ? table(['Jockey · last 5 min', 'Rides', 'Return at SP', 'p'], jrows.map(r => [r.k, r.n, pct(r.roi, 1), pfmt(r.p)])) : 'Not enough rides per jockey yet: this needs a few months of recordings.', '')
  L.push('These figures have no separate test period yet, so treat them as early readings. Once there are a few months of recordings, a promising result here gets the same checks as the history systems.', '')
  return L
}

function systemsSection(sport: string, found: Found[], tested: number): string[] {
  return ['', `### ${sport === 'racing' ? '4' : 'Systems'}. Systems the scout found (${sport}, back or lay and let it run)`, '',
    ...resultsBlock('rules (timing, back or lay, rank or price band, and up to two filters together)', found, tested, false)]
}

function resultsBlock(what: string, found: Found[], tested: number, trading: boolean): string[] {
  const passed = found.filter(f => f.passed)
  const tiny = found.filter(f => f.pAll < ALPHA).length
  const L = [`Tried ${tested.toLocaleString('en-GB')} ${what}. ${tiny} had p below ${ALPHA} on all the months; by luck alone you'd expect about ${Math.max(0, Math.round(tested * ALPHA))} from this many tries. **${passed.length} passed every check**: p below ${ALPHA} overall, p below 0.05 on the later months alone (data it wasn't found on), q below 0.10 (unlikely to be a lucky one out of all the tries), and at least 60% of months up.`, '']
  const show = found.slice(0, 20)
  if (show.length) L.push(table(['Rule', 'Bets', trading ? 'Return' : 'ROI', 'p (all)', 'Later: bets', trading ? 'Return' : 'ROI', 'p (later)', 'q', 'Months up', 'Passed'],
    show.map(f => [f.rule, f.all.n, pct(f.all.roi, 2), pfmt(f.pAll), f.test.n, pct(f.test.roi, 2), pfmt(f.pTest), fx(Math.min(1, f.q), 3), `${f.all.monthsUp}/${f.all.months}`, f.passed ? '✓' : '✗'])), '')
  else L.push('Nothing was profitable enough to list.', '')
  return L
}

if (process.env.SCOUT_NO_MAIN !== '1') main().then(() => process.exit(0), e => { log.error('Scout stopped:', errText(e)); process.exit(1) })

export { tennisSwings, tennisInPlay, favouriteTrading }
