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
import { ladderMid, priceAtIndex, tickDown, tickIndex, tickUp, ticksBetween } from '../../lib/betfair/ticks'
import { footballBenter, overUnderBlend, racingBenter, selfTest, type Deps } from './benter'
import { simulatorLines, feedTargets } from './simulator'
import { horseImplied, impliedSection, solveGrid, placeRacesOf, racingPricePath, winVsPlace, type PlaceRace } from './implied'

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
// risk: what's lost per £1 of stake if it loses (1 for backs and hedged trades; price − 1 for lays, the liability)
type Bet = { month: string; value: number; actual: number; ex?: { p: number; won: boolean; lay: boolean }; risk?: number }
const backBet = (month: string, price: number, p: number, won: boolean): Bet => ({ month, value: backValue(price, p), actual: backActual(price, won), ex: { p, won, lay: false } })
const layBet = (month: string, price: number, p: number, won: boolean): Bet => ({ month, value: layValue(price, p), actual: layActual(price, won), ex: { p, won, lay: true }, risk: Math.max(0.01, price - 1) })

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
// Why a sport loaded no data (shown in the report instead of the section silently vanishing).
const loadIssues: Record<string, string[]> = {}
async function forEachDay(store: ReturnType<ReturnType<typeof createClient>['storage']['from']>, sport: 'racing' | 'football' | 'tennis' | 'golf', fn: (d: HistDay) => void): Promise<number> {
  const issues: string[] = (loadIssues[sport] = [])
  const get = async (path: string) => {
    let last = ''
    for (let a = 0; a < 3; a++) {
      const { data, error } = await store.download(path)
      if (data) return data
      last = error ? errText(error) : 'no data'
      await new Promise(r => setTimeout(r, 1000 * (a + 1)))
    }
    issues.push(`${path}: ${last}`)
    return null
  }
  const idxFile = await get(`${sport}/index.json`)
  if (!idxFile) { log.warn(`Scout: ${sport} index could not be loaded:`, issues.join('; ')); return 0 }
  const idx = JSON.parse(await idxFile.text()) as HistIndex
  const q = Object.keys(idx.days).sort()
  const total = q.length
  let n = 0
  const worker = async () => {
    for (let d = q.shift(); d; d = q.shift()) {
      const data = await get(historyPath(sport, d))
      if (!data) continue
      let day: HistDay
      try { day = JSON.parse(zlib.gunzipSync(Buffer.from(await data.arrayBuffer())).toString('utf8')) as HistDay } catch (e) { issues.push(`${d}: unreadable (${errText(e)})`); continue }
      fn(day); n++
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()])
  if (issues.length) log.warn(`Scout: ${sport}: ${issues.length} of ${total} days not loaded, e.g.`, issues.slice(0, 3).join('; '))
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
type Found = { rule: string; train: Summary; test: Summary; all: Summary; pTrain: number; pTest: number; pAll: number; q: number; passed: boolean; staking?: (string | number)[][] }

// ------------------------------------------------------------------ staking plans for systems that pass
// Each passed system's bets in date order, from a £1,000 bank, three ways:
//   level stakes     £10 a bet (for lays that's £10 of backer's stake, so the liability is £10 × (price − 1))
//   1% at risk       1% of the current bank at risk each bet: the stake for backs and trades, the liability for lays
//   quarter Kelly    the share Kelly says, from the edge and spread of the bets in EARLIER months only (no
//                    peeking), a quarter of it, capped at 5% of the bank at risk; nothing until 50 earlier bets
// Every plan is capped at £100 at risk per bet: markets won't take stakes that grow forever without the price moving.
// Return on money at risk matters most for lays: +80% on the backer's stake can be about 2% on the liability.
function stakingPlans(bets: Bet[]): (string | number)[][] {
  const bs = [...bets].sort((a, b) => a.month < b.month ? -1 : a.month > b.month ? 1 : 0)
  const plan = (sizeAt: (bank: number, i: number, risk: number) => number) => {
    let bank = 1000, peak = 1000, mdd = 0
    const byM = new Map<string, number>()
    bs.forEach((b, i) => {
      const risk = b.risk ?? 1, stake = Math.max(0, Math.min(sizeAt(bank, i, risk), 100 / risk, Math.max(0, bank) / risk))
      const pl = stake * b.actual
      bank += pl; byM.set(b.month, (byM.get(b.month) ?? 0) + pl)
      peak = Math.max(peak, bank); mdd = Math.max(mdd, (peak - bank) / peak)
    })
    const months = [...byM.values()]
    return { bank, mdd, worst: Math.min(0, ...months), up: months.filter(v => v > 0).length, n: months.length }
  }
  // edge and spread per £1 at risk, from bets before index i's month
  const monthStart = new Map<string, number>()
  bs.forEach((b, i) => { if (!monthStart.has(b.month)) monthStart.set(b.month, i) })
  const pre: { e: number; v: number; n: number }[] = []
  { let s = 0, s2 = 0; const cum: [number, number][] = []; bs.forEach(b => { const x = b.actual / (b.risk ?? 1); s += x; s2 += x * x; cum.push([s, s2]) })
    bs.forEach((b, i) => { const k = monthStart.get(b.month)!; if (k < 50) { pre.push({ e: 0, v: 1, n: k }); return } const [cs, cs2] = cum[k - 1]; const e = cs / k, v = Math.max(1e-6, cs2 / k - e * e); pre.push({ e, v, n: k }) }) }
  const totalRisk = bs.reduce((a, b) => a + (b.risk ?? 1), 0), totalPl = bs.reduce((a, b) => a + b.actual, 0)
  const rows: (string | number)[][] = []
  const fmt = (r: ReturnType<typeof plan>) => [`£${Math.round(r.bank).toLocaleString('en-GB')}`, `${Math.round(r.mdd * 100)}%`, r.worst < 0 ? `−£${Math.round(-r.worst).toLocaleString('en-GB')}` : 'no losing month', `${r.up}/${r.n}`]
  rows.push(['Level stakes (£10 a bet)', ...fmt(plan(() => 10))])
  rows.push(['1% of the bank at risk each bet', ...fmt(plan((bank, _i, risk) => bank * 0.01 / risk))])
  rows.push(['Quarter Kelly, learned from earlier months (max 5% at risk)', ...fmt(plan((bank, i, risk) => { const p = pre[i]; if (p.n < 50 || p.e <= 0) return 0; return bank * Math.min(0.05, 0.25 * p.e / p.v) / risk }))])
  rows.push([`Return on money at risk: ${totalRisk ? (totalPl / totalRisk * 100).toFixed(2) : '0'}% (${bs.length.toLocaleString('en-GB')} bets)`, '', '', '', ''])
  return rows
}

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
  const where = new Map<string, [typeof rules[number], Combo]>()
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
      if (f) { found.push(f); where.set(f.rule, [r, c]) }
    }
  }
  judge(found, tested)
  // staking plans for the best few that passed (their bets rebuilt, in date order)
  for (const f of found.filter(x => x.passed).slice(0, 3)) {
    const w = where.get(f.rule)
    if (!w) continue
    const [r, c] = w, bets: Bet[] = []
    items.forEach((x, i) => { if (!c.idx.every(k => masks[k][i])) return; const b = r.make(x); if (b) bets.push(b) })
    f.staking = stakingPlans(bets)
  }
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

  // Betfair's history files only have last traded prices, which bounce across the spread. By default the scout
  // now uses only the recorder's real back and lay prices; SCOUT_HISTORY=1 brings the history sections back.
  if (process.env.SCOUT_HISTORY !== '1') {
    L.push('**Recordings only.** The Betfair history files (last traded prices only) are switched off; everything below uses your own recordings of real back and lay prices. To bring the history sections back, run with SCOUT_HISTORY=1.', '')
    try { L.push(...await recordingsStudy(db)) } catch (e) { log.warn('Recordings study skipped:', errText(e)); L.push('', '## Your own recordings', '', `Skipped: ${errText(e)}`) }
    log.info('Scout: football recordings')
    try { L.push(...await footballRecordings(db)) } catch (e) { log.warn('Football recordings skipped:', errText(e)); L.push('', '## Football on your recordings', '', `Skipped: ${errText(e)}`) }
    L.push('', '_Paper research only. Past results don\'t guarantee future ones; stake small and keep testing on new data before trusting any system._')
    const report = L.join('\n')
    console.log('\n' + report + '\n')
    for (const path of [`${REPORT_DIR}/latest.md`, `${REPORT_DIR}/scout-${today}.md`]) {
      const { error } = await store.upload(path, Buffer.from(report), { contentType: 'text/markdown', upsert: true, cacheControl: '60' })
      if (error) log.warn(`Couldn't save ${path}: ${error.message}`)
    }
    log.info('Scout: report saved (recordings only). Open FlowState → Betfair → Insights to read it.')
    return
  }

  // ================================================================ racing
  log.info('Scout: loading racing history')
  const runners: Runner[] = []
  const signals = new Map<string, Ev[]>()
  const samples: Sample[] = []
  const favs: FavPath[] = []
  const placeRaces: PlaceRace[] = []
  const rangePaths: RangePath[] = []
  const mo = newMarketObs()
  const rdayCount = await forEachDay(store, 'racing', d => { for (const r of racingRunners([d])) runners.push(r); collectSignals([d], signals, samples, favs, mo); placeRaces.push(...placeRacesOf(d)); rangePaths.push(...rangePathsOf(d, 'racing')) })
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
  const rg = rangeSection(rangePaths, cut, 'racing')
  L.push(...rg.lines)
  const wm = wholeMarketSection(mo, cut)
  L.push(...wm.lines)
  rangePaths.length = 0                  // free the memory before football
  // 8. Benter: a form model combined with the market price (and a known-answer test of the method first)
  const deps: Deps = { backBet, layBet, pBets: (b, t) => pBets(b as Bet[], t), hedge }
  try { L.push('', ...selfTest(deps)); L.push(...racingBenter(runners, cut, ri(1200), ri(3600), deps)) } catch (e) { log.warn('Benter racing skipped:', errText(e)); L.push('', '### 8. Benter model', '', `Skipped: ${errText(e)}`) }
  try { L.push(...racingPricePath(runners, cut, ri(3600), deps)) } catch (e) { log.warn('Racing price path skipped:', errText(e)); L.push('', '### 10. Predicting the price (racing)', '', `Skipped: ${errText(e)}`) }
  try { L.push(...winVsPlace(placeRaces, cut, deps)) } catch (e) { log.warn('Win against Place skipped:', errText(e)); L.push('', '### 11. Win against Place', '', `Skipped: ${errText(e)}`) }

  // ================================================================ football
  const skippedSections = new Set<string>()   // sports that didn't run: their ledger rules aren't marked as failed
  log.info('Scout: loading football history')
  const sels: Sel[] = []
  const matches: Match[] = []
  const fmatches: FMatch[] = []
  const fRanges: RangePath[] = []
  const fdayCount = await forEachDay(store, 'football', d => { for (const x of footballSelections([d])) sels.push(x); for (const m of inPlayMatches(d)) matches.push(m); for (const m of footballMatches(d)) fmatches.push(m); fRanges.push(...rangePathsOf(d, 'football')) })
  const fdays = { length: fdayCount }
  let footballFound: Found[] = []
  let inPlayFound: Found[] = []
  let dcFound: Found[] = []
  let frFound: Found[] = []
  let foFound: Found[] = []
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
    try { const fo = footballOptions(matches, fcut); L.push(...fo.lines); foFound = fo.found } catch (e) { log.warn('Football options skipped:', errText(e)) }
    const dc = dixonColes(fmatches, fcut)
    L.push(...dc.lines)
    dcFound = dc.found
    try { L.push(...footballBenter(fmatches, fcut, deps)) } catch (e) { log.warn('Benter football skipped:', errText(e)); L.push('', '### Benter model for football', '', `Skipped: ${errText(e)}`) }
    try { const fr = rangeSection(fRanges, fcut, 'football'); L.push(...fr.lines); frFound = fr.found } catch (e) { log.warn('Football ranges skipped:', errText(e)) }
    fRanges.length = 0
    try { L.push(...impliedSection(fmatches, fcut, deps)) } catch (e) { log.warn('Implied section skipped:', errText(e)); L.push('', '## Football: markets against each other', '', `Skipped: ${errText(e)}`) }
    try { L.push(...overUnderBlend(fmatches, deps)) } catch (e) { log.warn('Over/Under blend skipped:', errText(e)); L.push('', '### Over 2.5: market plus the score model', '', `Skipped: ${errText(e)}`) }
  } else {
    skippedSections.add('football')
    L.push('', '## Football', '', `Not run: ${fdays.length} days loaded, ${sels.length} selections.${loadIssues.football?.length ? ' Load problems: ' + loadIssues.football.slice(0, 3).join('; ') : ''} Football rules in the ledger are shown as "not tested this run", not as failures.`, '')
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
  } else skippedSections.add('tennis')

  // ================================================================ ledger: systems that passed, re-checked every run
  const { data: ledgerFile } = await store.download(`${REPORT_DIR}/ledger.json`)
  const ledger: Record<string, { first: string; runs: { date: string; passed: boolean; roi: number; n: number }[] }> = ledgerFile ? JSON.parse(await ledgerFile.text()) : {}
  const passedNow = new Map<string, Found>()
  for (const f of rs.found) if (f.passed) passedNow.set('racing: ' + f.rule, f)
  for (const f of pd.found) if (f.passed) passedNow.set('racing trading: ' + f.rule, f)
  for (const f of hh.found) if (f.passed) passedNow.set('racing form: ' + f.rule, f)
  for (const f of lab.found) if (f.passed) passedNow.set('racing short-term: ' + f.rule, f)
  for (const f of fv.found) if (f.passed) passedNow.set('racing favourite trading: ' + f.rule, f)
  for (const f of rg.found) if (f.passed) passedNow.set('racing range trading: ' + f.rule, f)
  for (const f of wm.found) if (f.passed) passedNow.set('racing whole market: ' + f.rule, f)
  for (const f of footballFound) if (f.passed) passedNow.set('football: ' + f.rule, f)
  for (const f of inPlayFound) if (f.passed) passedNow.set('football in-play: ' + f.rule, f)
  for (const f of dcFound) if (f.passed) passedNow.set('football model: ' + f.rule, f)
  for (const f of frFound) if (f.passed) passedNow.set('football range trading: ' + f.rule, f)
  for (const f of foFound) if (f.passed) passedNow.set('football gamma: ' + f.rule, f)
  for (const f of tennisFound) if (f.passed) passedNow.set('tennis: ' + f.rule, f)
  const notRun = (k: string) => [...skippedSections].some(sp => k.startsWith(sp + ':') || k.startsWith(sp + ' '))
  for (const k of Object.keys(ledger)) if (!passedNow.has(k) && !notRun(k)) ledger[k].runs.push({ date: today, passed: false, roi: NaN, n: 0 })
  for (const [k, f] of passedNow) { (ledger[k] ??= { first: today, runs: [] }).runs.push({ date: today, passed: true, roi: f.all.roi, n: f.all.n }) }
  L.push('', '## Ledger: systems that have passed, re-checked each run', '')
  const lrows = Object.entries(ledger).map(([k, v]) => [k, v.first, `${v.runs.filter(r => r.passed).length}/${v.runs.length}`, notRun(k) ? 'not tested this run' : v.runs[v.runs.length - 1].passed ? 'passing' : 'failed this run'])
  L.push(lrows.length ? table(['System', 'First passed', 'Runs passed', 'Now'], lrows) : 'No system has passed yet. That is normal early on: the bar is set high on purpose.', '')
  L.push('', '_Paper research only. Past results don\'t guarantee future ones; stake small and keep testing on new data before trusting any system._')

  const report = L.join('\n')
  console.log('\n' + report + '\n')
  for (const [path, body, type] of [[`${REPORT_DIR}/latest.md`, report, 'text/markdown'], [`${REPORT_DIR}/scout-${today}.md`, report, 'text/markdown'], [`${REPORT_DIR}/ledger.json`, JSON.stringify(ledger), 'application/json']] as const) {
    // cacheControl 60: otherwise the storage service may keep showing the previous report for up to an hour
    const { error } = await store.upload(path, Buffer.from(body), { contentType: type, upsert: true, cacheControl: '60' })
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
type Ev = { month: string; rt: string; n: number; kind: 'steam' | 'drift' | 'favDrift' | 'favSteam'; ticks: number; entry: number; exits: (number | null)[]; vol: number; mv: number }   // exits: one per HOLDS; vol: ticks moved; mv: share of the market moving per minute
const HOLDS = [2, 5, 10, 0]                    // minutes; 0 = at the off
const holdName = (h: number) => h ? `close after ${h} min` : 'close at the off'

function hedge(side: 'back' | 'lay', entry: number, exit: number) {
  const g = side === 'back' ? entry / tickUp(exit) - 1 : 1 - tickUp(entry) / exit
  return g > 0 ? g * (1 - C) : g
}

// Adds one or more days' signals to groups (key: k|th|kind).
function collectSignals(days: HistDay[], groups: Map<string, Ev[]>, samples?: Sample[], favs?: FavPath[], mo?: MarketObs) {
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
      // the same, in chances: share of the market moving per minute over the 10 minutes before t
      const mvCache = new Map<number, number>()
      const mvAt = (t: number) => { const c = mvCache.get(t); if (c !== undefined) return c; const xs: number[] = []; for (let j = t; j < t + 10; j++) { const s = shareMoved(byMin, j + 1, j); if (s !== null) xs.push(s) } const v = xs.length ? avg(xs) : 0; mvCache.set(t, v); return v }
      if (samples) addSamples(samples, byMin, atOff, month, rt, n, m.market_name, volAt)
      if (favs && m.winners?.length) addFavPaths(favs, byMin, month, rt, n, m.winners, volAt)
      if (mo) marketEvents(mo, byMin, month, rt, n, volAt)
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
            groups.get(key)!.push({ month, rt, n, kind, ticks: mv, entry, exits: exitsFor(id, t - 1), vol: volAt(t), mv: mvAt(t) })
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
                if (e2) groups.get(key2)!.push({ month, rt, n, kind: k2, ticks: mv, entry: e2, exits: exitsFor(order[1][0], t - 1), vol: volAt(t), mv: mvAt(t) })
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
    'Each trade split by how much the race\'s market had been moving in the 10 minutes before the signal: the share of the market changing per minute, in chances (the same measure as the live volatility meter; see section 13). Quiet, normal and volatile are thirds of all signals. A trade worth running should either work in every regime, or clearly in one: then you only run it when the meter says so. Later months only in the last column, as the honest check.', '']
  const all = [...groups.values()].flat()
  if (all.length < 1000) { L.push('Not enough signals yet.'); return L }
  const vols = all.map(e => e.mv).sort((a, b) => a - b), v1 = vols[Math.floor(vols.length / 3)], v2 = vols[Math.floor(vols.length * 2 / 3)]
  const regimes: [string, (e: Ev) => boolean][] = [[`Quiet (under ${(v1 * 100).toFixed(1)}%)`, e => e.mv < v1], ['Normal', e => e.mv >= v1 && e.mv < v2], [`Volatile (${(v2 * 100).toFixed(1)}%+)`, e => e.mv >= v2]]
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

// ------------------------------------------------------------------ offering prices instead of taking them
// You don't take the price on offer: you offer a price one tick better and wait to be matched. That
// earns the spread instead of paying it, but an offer only fills if the price comes to you (some
// trades never happen) and tends to fill when the price is moving against you. Two fill rules:
//   'touch'    you offered a new, better price, so you're first in the queue: filled as soon as
//              anything trades at your price (used for the rule searches)
//   'through'  you joined a queue already there: filled only once the price trades a tick through
//              your level (the cautious check, shown for the top rule)
// within MAKER_WAIT minutes. Stop losses are taken at once; other exits are offered, and if not
// filled in time you take the price to get out.
// Paths are ladder positions: k[t] = ticks, t minutes before the off (−1 = no price).
const MAKER_WAIT = 3
type FillStats = { tried: number; filled: number; exits: number; exitsFilled: number }
type FillMode = 'touch' | 'through'
let FILL: FillMode = 'touch'
function makerIn(k: ArrayLike<number>, side: 'back' | 'lay', t0: number, st?: FillStats): { j: number; e: number } | null {
  const thr = FILL === 'touch' ? 0 : 1
  if (st) st.tried++
  if (k[t0] < 0) return null
  const e = side === 'back' ? k[t0] + 1 : k[t0] - 1                   // back one tick bigger, lay one tick shorter
  for (let j = t0 - 1; j >= Math.max(0, t0 - MAKER_WAIT); j--) {
    if (k[j] < 0) continue
    if (side === 'back' ? k[j] >= e + thr : k[j] <= e - thr) { if (st) st.filled++; return { j, e } }
  }
  return null
}
function makerOut(k: ArrayLike<number>, side: 'back' | 'lay', jx: number, stop: boolean, st?: FillStats): number {
  const take = (j: number) => side === 'back' ? k[j] + 1 : k[j] - 1   // closing a back means laying: taking costs a tick
  if (stop || jx <= 0) return take(Math.max(0, jx))                   // stops, and the off itself, can't wait
  if (st) st.exits++
  const x = side === 'back' ? k[jx] - 1 : k[jx] + 1, thr = FILL === 'touch' ? 0 : 1
  for (let j = jx - 1; j >= Math.max(0, jx - MAKER_WAIT); j--) if (k[j] >= 0 && (side === 'back' ? k[j] <= x - thr : k[j] >= x + thr)) { if (st) st.exitsFilled++; return x }
  return take(Math.max(0, jx - MAKER_WAIT))
}
const tradeRet = (side: 'back' | 'lay', eTick: number, xTick: number) => {
  const pe = priceAtIndex(Math.max(0, Math.min(349, eTick))), px = priceAtIndex(Math.max(0, Math.min(349, xTick)))
  const g = side === 'back' ? pe / px - 1 : 1 - pe / px
  return g > 0 ? g * (1 - C) : g
}
// The top offering rule under both fill rules: if it only pays when you're first in the queue, how
// you place orders decides whether it's worth running.
function fillCompare(run: (mode: FillMode) => { st: FillStats; rs: number[] }): string[] {
  const rows: (string | number)[][] = []
  for (const [mode, nm] of [['touch', 'First in the queue (you offered a new, better price)'], ['through', 'Back of the queue (the price must trade through your level)']] as const) {
    const was = FILL; FILL = mode
    const { st, rs } = run(mode)
    FILL = was
    rows.push([nm, `${st.tried ? Math.round(st.filled / st.tried * 100) : 0}%`, `${st.exits ? Math.round(st.exitsFilled / st.exits * 100) : 0}%`, rs.length.toLocaleString('en-GB'), rs.length ? pct(avg(rs), 2) : '–', rs.length > 2 ? pfmt(pOf(tStat(rs))) : '–'])
  }
  return ['For the top offering rule, how much depends on where your order sits in the queue (all months):', '', table(['Queue position', 'Offers to get in filled', 'Exit offers filled', 'Trades', 'Return', 'p'], rows), '']
}
const fillLine = (st: FillStats) => `${st.tried ? Math.round(st.filled / st.tried * 100) : 0}% of offers to get in filled; ${st.exits ? Math.round(st.exitsFilled / st.exits * 100) : 0}% of exit offers filled (the rest took the price to get out)`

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
function runFav(f: FavPath, r: FavRule, maker = false, st?: FillStats): number | null {
  if (f.T !== r.T) return null
  const entry = f.px[r.T]
  const S = r.stop[0] === 'ticks' ? r.stop[1] : r.stop[0] === 'vol' ? Math.max(2, Math.ceil(r.stop[1] * Math.max(0.3, f.sd) * Math.sqrt(r.T))) : Infinity
  if (maker) {
    const k = Array.from(f.px, v => v ? Math.round(tickIndex(v)) : -1)
    const fill = makerIn(k, 'back', r.T, st)
    if (!fill) return null
    for (let t = fill.j - 1; t >= 1; t--) {
      const mv = k[t] - fill.e, late = !!r.late && t <= 3 && k[t] - k[t + 1] >= r.late
      if (mv >= S || late) return tradeRet('back', fill.e, makerOut(k, 'back', t, true, st))
      if (r.tp && mv <= -r.tp) return tradeRet('back', fill.e, makerOut(k, 'back', t, false, st))
    }
    return r.final === 'off' ? tradeRet('back', fill.e, makerOut(k, 'back', 0, true, st)) : f.won ? (priceAtIndex(fill.e) - 1) * (1 - C) : -1
  }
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
  const rules: { name: string; make: (f: FavPath) => Bet | null }[] = [], makerRules: { name: string; make: (f: FavPath) => Bet | null }[] = [], params = new Map<string, FavRule>()
  const stops: FavRule['stop'][] = [['none', 0], ['ticks', 3], ['ticks', 6], ['ticks', 10], ['vol', 1], ['vol', 1.5], ['vol', 2]]
  for (const T of FAV_T) for (const stop of stops) for (const tp of [0, 3, 6]) for (const late of [0, 1, 2]) for (const final of ['off', 'run'] as const) {
    const r: FavRule = { T, stop, tp, late, final }
    const parts = [`Back the favourite under 2.0 at ${T} min`, stop[0] === 'ticks' ? `stop ${stop[1]} ticks` : stop[0] === 'vol' ? `stop ${stop[1]}× its volatility` : 'no stop', tp ? `take profit ${tp} ticks` : '', late ? `out if it drifts ${late}+ ticks in a minute near the off` : '', final === 'off' ? 'else hedge at the off' : 'else let it run']
    rules.push({ name: parts.filter(Boolean).join(', '), make: f => { const v = runFav(f, r); return v === null ? null : { month: f.month, value: 0, actual: v } } })
    makerRules.push({ name: parts.filter(Boolean).join(', '), make: f => { const v = runFav(f, r, true); return v === null ? null : { month: f.month, value: 0, actual: v } } })
    params.set(parts.filter(Boolean).join(', '), r)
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
  const resM = search(favs, makerRules, F, cut, false)
  L.push('', '**The same rules, offering prices instead of taking them** (back offered one tick bigger than the last trade, exits offered one tick better, first in the queue at that price; filled if something trades there within 3 minutes; stops and unfilled exits take the price):', '')
  L.push(...resultsBlock('favourite trades, offering prices', resM.found, resM.tested, true))
  const top = resM.found[0] ? params.get(resM.found[0].rule.split(' · ')[0]) : undefined
  if (top) L.push(...fillCompare(fm => { const st: FillStats = { tried: 0, filled: 0, exits: 0, exitsFilled: 0 }; const rs = favs.map(f => runFav(f, top, true, st)).filter((v): v is number => v !== null); return { st, rs } }))
  L.push('The late-drift exit uses the price drifting as a stand-in for money coming in against the favourite. With the live key, the recorder sees the money matched on each horse, so this can become the real thing: get out when the money traded at the lay price outweighs the money at the back price.', '')
  return { lines: L, found: [...res.found, ...resM.found.map(f => ({ ...f, rule: '[offering prices] ' + f.rule }))] }
}

// ------------------------------------------------------------------ the whole market: chances add up to 100%
// Before the off the runners' chances (1 ÷ price) add up to about 100%, so no horse can shorten without
// the others drifting between them. Four consequences tested here:
//   market volatility   measured in chances, not ticks: the share of the market that moved in a minute
//                       = half the total change in all runners' chances (5 points in, 5 points out = 5%)
//   knock-on drifts     a horse that drifted because others were backed, not on its own news; it
//                       becomes value, so the drift should stall and come back. Own-news drifts shouldn't.
//   book pressure       when the chances add up to well over 100% (a horse steamed, the rest haven't
//                       adjusted yet), the horses that haven't moved should drift next
//   steam exhaustion    a steamer can't take the whole market: once rivals are value, does it stall?
function chancesAt(byMin: Map<number, Map<number, number>>, t: number): Map<number, number> | null {
  const m = byMin.get(t)
  if (!m || m.size < 2) return null
  let s = 0
  for (const v of m.values()) s += 1 / v
  return new Map([...m.entries()].map(([id, v]) => [id, (1 / v) / s]))
}
// share of the market that moved between two minutes (renormalised over runners priced at both)
function shareMoved(byMin: Map<number, Map<number, number>>, t1: number, t2: number): number | null {
  const a = byMin.get(t1), b = byMin.get(t2)
  if (!a || !b) return null
  const ids = [...a.keys()].filter(id => b.has(id))
  if (ids.length < 2) return null
  const sa = ids.reduce((x, id) => x + 1 / a.get(id)!, 0), sb = ids.reduce((x, id) => x + 1 / b.get(id)!, 0)
  return 0.5 * ids.reduce((x, id) => x + Math.abs((1 / a.get(id)!) / sa - (1 / b.get(id)!) / sb), 0)
}

type DriftEv = { month: string; rt: string; n: number; size: number; win: number; cls: 'knock' | 'own' | 'mixed'; share: number; k: Int16Array; te: number }
type SteamEv = { month: string; gain: number; pNow: number; k: Int16Array; te: number }
type BookCell = { n: number; next: number; drift: number; short: number; lay: number[]; months: string[] }
type MarketObs = { drifts: DriftEv[]; steams: SteamEv[]; book: Map<string, BookCell>; vol: { mvPast: number; mvNext: number; tkPast: number; tkNext: number; t: number }[]; mvByMin: number[][] }
const newMarketObs = (): MarketObs => ({ drifts: [], steams: [], book: new Map(), vol: [], mvByMin: Array.from({ length: 61 }, () => []) })
const BOOK_BANDS: [number, number, string][] = [[0, 0.99, 'under 99%'], [0.99, 1.01, '99% to 101%'], [1.01, 1.03, '101% to 103%'], [1.03, 9, '103% or more']]

function marketEvents(out: MarketObs, byMin: Map<number, Map<number, number>>, month: string, rt: string, n: number, volAt: (t: number) => number) {
  const atOff = byMin.get(0)
  if (!atOff) return
  const pathOf = (id: number) => { const k = new Int16Array(61).fill(-1); let last = -1; for (let t = 60; t >= 0; t--) { const v = byMin.get(t)?.get(id); if (v) last = Math.round(tickIndex(v)); k[t] = last } return k }
  // market volatility, in chances: per-minute share moved, averaged over 10 minutes
  const mvCache = new Map<number, number | null>()
  const mvOver = (t: number) => {   // minutes t..t+9
    if (mvCache.has(t)) return mvCache.get(t)!
    const xs: number[] = []
    for (let j = t; j < t + 10; j++) { const s = shareMoved(byMin, j + 1, j); if (s !== null) xs.push(s) }
    const v = xs.length >= 6 ? avg(xs) : null
    mvCache.set(t, v); return v
  }
  for (let t = 0; t < 60; t++) { const s = shareMoved(byMin, t + 1, t); if (s !== null) out.mvByMin[t].push(s) }
  for (const t of [50, 40, 30, 20, 10]) { const a = mvOver(t), b = mvOver(t - 10); if (a !== null && b !== null) out.vol.push({ mvPast: a, mvNext: b, tkPast: volAt(t), tkNext: volAt(t - 10), t }) }

  // knock-on against own-news drifts: top six at each minute, drifted size+ ticks over the window, still out a minute later
  const seen = new Set<string>()
  for (const win of [2, 3, 5]) for (let t = 60; t >= 6; t--) {
    const now = byMin.get(t), before = byMin.get(t + win), next = byMin.get(t - 1)
    if (!now || !before || !next) continue
    const p0 = chancesAt(byMin, t + win), p1 = chancesAt(byMin, t)
    if (!p0 || !p1) continue
    for (const [id, px] of [...now.entries()].sort((a, b) => a[1] - b[1]).slice(0, 6)) {
      const was = before.get(id), nx = next.get(id)
      if (!was || !nx) continue
      const mv = ticksBetween(was, px)
      for (const size of [8, 15]) {
        if (mv < size || ticksBetween(was, nx) < size) continue
        const key = `${id}|${win}|${size}`
        if (seen.has(key)) continue
        seen.add(key)
        const dpi = (p1.get(id) ?? 0) - (p0.get(id) ?? 0)
        if (dpi >= 0) continue
        // what money going on to the others explains: their gains, shared out over everyone who didn't gain, in proportion
        let gain = 0, nonGainers = 0
        for (const [j, pj0] of p0) { const d = (p1.get(j) ?? pj0) - pj0; if (j !== id && d > 0) gain += d; else if (d <= 0) nonGainers += pj0 }
        const expected = nonGainers > 0 ? -gain * (p0.get(id) ?? 0) / nonGainers : 0
        const share = Math.max(0, Math.min(1.5, expected / dpi))
        out.drifts.push({ month, rt, n, size, win, cls: share >= 0.6 ? 'knock' : share < 0.25 ? 'own' : 'mixed', share, k: pathOf(id), te: t - 1 })
      }
    }
  }

  // book pressure: every 5 minutes, the horses (top eight) that haven't moved in the last 2 minutes
  for (let t = 40; t >= 5; t -= 5) {
    const now = byMin.get(t), was = byMin.get(t + 2), nx = byMin.get(t - 2)
    if (!now || !was || !nx) continue
    let book = 0
    for (const v of now.values()) book += 1 / v
    const band = BOOK_BANDS.findIndex(([lo, hi]) => book >= lo && book < hi)
    const steamed = [...now.entries()].some(([id, v]) => was.get(id) && ticksBetween(was.get(id)!, v) <= -3)
    for (const [id, v] of [...now.entries()].sort((a, b) => a[1] - b[1]).slice(0, 8)) {
      const w = was.get(id), x = nx.get(id)
      if (!w || !x || ticksBetween(w, v) !== 0) continue
      const key = `${band}|${steamed ? 1 : 0}`
      const c = out.book.get(key) ?? { n: 0, next: 0, drift: 0, short: 0, lay: [], months: [] }
      const nxt = ticksBetween(v, x)
      c.n++; c.next += nxt; if (nxt > 0) c.drift++; if (nxt < 0) c.short++
      const r = hedge('lay', v, x)
      c.lay.push(r); c.months.push(month)
      out.book.set(key, c)
    }
  }

  // steam exhaustion: a horse that gained 5+ points of chance in 5 minutes (first time in the race)
  const steamSeen = new Set<number>()
  for (let t = 55; t >= 6; t--) {
    const p0 = chancesAt(byMin, t + 5), p1 = chancesAt(byMin, t)
    if (!p0 || !p1 || !byMin.get(t - 1)) continue
    for (const [id, pNow] of p1) {
      if (steamSeen.has(id)) continue
      const gain = pNow - (p0.get(id) ?? pNow)
      if (gain < 0.05) continue
      steamSeen.add(id)
      out.steams.push({ month, gain, pNow, k: pathOf(id), te: t - 1 })
    }
  }
}

function wholeMarketSection(mo: MarketObs, cut: string): { lines: string[]; found: Found[] } {
  const L: string[] = ['', '### 13. The whole market: chances add up to 100%', '',
    'Before the off the runners\' chances add up to about 100%, so a horse can\'t shorten without the others drifting between them, and no horse can take the whole market: as rivals drift they become value. Four tests of what that means for volatility and trading. Last traded prices; in at the price, out one tick worse, after commission, per £1.', '']
  // A. market volatility in chances
  if (mo.vol.length >= 1000) {
    const corr = (xs: number[], ys: number[]) => { const mx = avg(xs), my = avg(ys); let a = 0, b = 0, c = 0; for (let i = 0; i < xs.length; i++) { a += (xs[i] - mx) * (ys[i] - my); b += (xs[i] - mx) ** 2; c += (ys[i] - my) ** 2 } return b && c ? a / Math.sqrt(b * c) : 0 }
    const mvs = mo.vol.map(v => v.mvPast).sort((a, b) => a - b), q1 = mvs[Math.floor(mvs.length / 3)], q2 = mvs[Math.floor(mvs.length * 2 / 3)]
    const buckets: [number, number, string][] = [[45, 60, '60 to 45 min'], [30, 45, '45 to 30 min'], [15, 30, '30 to 15 min'], [5, 15, '15 to 5 min'], [0, 5, 'last 5 min']]
    L.push('**Market volatility measured in chances.** The share of the market that moved each minute: half the total change in every runner\'s chance (one horse gaining 5 points while the rest lose 5 between them is 5%). Unlike ticks, it doesn\'t exaggerate long shots or shrink favourites.', '')
    L.push(table(['Time before the off', 'Share of the market moving per minute (average)'], buckets.map(([lo, hi, nm]) => { const xs: number[] = []; for (let t = lo; t < hi; t++) xs.push(...mo.mvByMin[t]); return [nm, xs.length ? `${(avg(xs) * 100).toFixed(2)}%` : '–'] })), '')
    L.push(`Quiet, normal and volatile races (thirds, over 10 minutes): under ${(q1 * 100).toFixed(2)}% a minute, ${(q1 * 100).toFixed(2)}% to ${(q2 * 100).toFixed(2)}%, and ${(q2 * 100).toFixed(2)}% or more. These are the live meter's thresholds. **Which measure forecasts the next 10 minutes better?** Correlation between the last 10 minutes and the next 10: chances ${corr(mo.vol.map(v => v.mvPast), mo.vol.map(v => v.mvNext)).toFixed(2)}, ticks ${corr(mo.vol.map(v => v.tkPast), mo.vol.map(v => v.tkNext)).toFixed(2)} (higher means volatility is more predictable when measured that way).`, '')
  }
  // B. knock-on against own-news drifts
  const d = mo.drifts
  const tradeOf = (e: { k: Int16Array; te: number }, hold: number, maker: boolean): number | null => {
    if (!maker) { const x = e.k[Math.max(0, e.te - hold)]; return e.k[e.te] >= 0 && x >= 0 ? hedge('back', priceAtIndex(e.k[e.te]), priceAtIndex(x)) : null }
    const fill = makerIn(e.k, 'back', e.te)
    return fill ? tradeRet('back', fill.e, makerOut(e.k, 'back', Math.max(0, fill.j - hold), false)) : null
  }
  let found: Found[] = []
  if (d.length >= 500) {
    const clsName = { knock: 'Knock-on (others were backed)', mixed: 'Mixed', own: 'Own news (nothing else steamed)' } as const
    const rows: (string | number)[][] = []
    for (const cls of ['knock', 'mixed', 'own'] as const) for (const size of [8, 15]) {
      const xs = d.filter(e => e.cls === cls && e.size === size && e.win === 3)
      if (xs.length < 30) continue
      const tk = xs.map(e => tradeOf(e, 10, false)).filter((v): v is number => v !== null), mk = xs.map(e => tradeOf(e, 10, true)).filter((v): v is number => v !== null)
      const later = xs.filter(e => e.month >= cut).map(e => tradeOf(e, 10, false)).filter((v): v is number => v !== null)
      rows.push([`${clsName[cls]}, ${size}+ ticks in 3 min`, xs.length.toLocaleString('en-GB'), `${Math.round(avg(xs.map(e => Math.min(1, e.share))) * 100)}%`, tk.length ? `${pct(avg(tk), 2)} (t ${tStat(tk).toFixed(1)})` : '–', later.length > 20 ? pct(avg(later), 2) : '–', mk.length ? `${pct(avg(mk), 2)} (${Math.round(mk.length / xs.length * 100)}% filled)` : '–'])
    }
    L.push('', '**Knock-on drifts against own-news drifts.** For each drift, how much of the horse\'s lost chance is explained by money going on to the others (their gains, shared out over everyone who didn\'t gain, in proportion). Knock-on: 60%+ explained; own news: under 25%. Then back it a minute later and close after 10 minutes. If the 100% idea is right, knock-on drifts should come back and own-news drifts shouldn\'t.', '')
    L.push(table(['Drift', 'Cases', 'Explained by others (average)', 'Taking prices: return', 'Later months', 'Offering prices: return'], rows), '')
    const rules: { name: string; make: (e: DriftEv) => Bet | null }[] = []
    for (const cls of ['knock', 'mixed', 'own'] as const) for (const size of [8, 15]) for (const win of [2, 3, 5]) for (const hold of [5, 10]) for (const maker of [false, true])
      rules.push({ name: `Fade a ${cls === 'knock' ? 'knock-on' : cls === 'own' ? 'own-news' : 'mixed'} drifter (back it) after ${size}+ ticks in ${win} min, close after ${hold} min${maker ? ', offering prices' : ''}`,
        make: e => { if (e.cls !== cls || e.size !== size || e.win !== win) return null; const v = tradeOf(e, hold, maker); return v === null ? null : { month: e.month, value: 0, actual: v } } })
    const F: Filter<DriftEv>[] = [{ name: 'all races', group: 'all', test: () => true }]
    for (const [lo, hi] of [[2, 7], [8, 11], [12, 99]]) F.push({ name: `${lo}${hi === 99 ? '+' : ` to ${hi}`} runners`, group: 'field', test: e => e.n >= lo && e.n <= hi })
    for (const rt of Array.from(new Set(d.map(e => e.rt)))) if (d.filter(e => e.rt === rt).length > 300) F.push({ name: rt, group: 'rtype', test: e => e.rt === rt })
    const res = search(d, rules, F, cut, false)
    L.push(...resultsBlock('drift fades split by knock-on or own news (size, speed, hold, taking or offering prices; with filters)', res.found, res.tested, true))
    found = res.found
  }
  // C. book pressure
  if (mo.book.size) {
    const rows: (string | number)[][] = []
    for (let b = 0; b < BOOK_BANDS.length; b++) for (const st of [0, 1]) {
      const c = mo.book.get(`${b}|${st}`)
      if (!c || c.n < 100) continue
      rows.push([`${BOOK_BANDS[b][2]}${st ? ', a horse just steamed' : ''}`, c.n.toLocaleString('en-GB'), (c.next / c.n).toFixed(2), `${Math.round(c.drift / c.n * 100)}% / ${Math.round(c.short / c.n * 100)}%`, `${pct(avg(c.lay), 2)} (t ${tStat(c.lay).toFixed(1)})`, (() => { const lt = c.lay.filter((_, i) => c.months[i] >= cut); return lt.length > 50 ? pct(avg(lt), 2) : '–' })()])
    }
    L.push('', '**Book pressure.** Every 5 minutes, add up the chances (1 ÷ last traded price) of every runner. Over 100% means the prices haven\'t caught up with a move. For the horses (top eight) that haven\'t moved in the last 2 minutes, what happens in the next 2? If they drift when the book is over 100%, laying them is a short-term trade. (Long shots that rarely trade make this total noisy, so treat small differences with care.)', '')
    L.push(table(['Book total', 'Unmoved horses', 'Average next move (ticks, + = drift)', 'Drifted / shortened', 'Lay it, close 2 min later', 'Later months'], rows), '')
  }
  // D. steam exhaustion
  if (mo.steams.length >= 300) {
    const rows: (string | number)[][] = []
    for (const [lo, hi, nm] of [[0.05, 0.1, '5 to 10 points'], [0.1, 0.15, '10 to 15 points'], [0.15, 1, '15+ points']] as const) for (const [plo, phi, pnm] of [[0, 0.3, 'now under 30%'], [0.3, 1, 'now 30%+']] as const) {
      const xs = mo.steams.filter(e => e.gain >= lo && e.gain < hi && e.pNow >= plo && e.pNow < phi)
      if (xs.length < 50) continue
      const nxt = xs.map(e => e.k[Math.max(0, e.te - 10)] - e.k[e.te]).filter((_, i) => xs[i].k[xs[i].te] >= 0)
      const fade = xs.map(e => { const x = e.k[Math.max(0, e.te - 10)]; return e.k[e.te] >= 0 && x >= 0 ? hedge('lay', priceAtIndex(e.k[e.te]), priceAtIndex(x)) : null }).filter((v): v is number => v !== null)
      const follow = xs.map(e => { const x = e.k[Math.max(0, e.te - 10)]; return e.k[e.te] >= 0 && x >= 0 ? hedge('back', priceAtIndex(e.k[e.te]), priceAtIndex(x)) : null }).filter((v): v is number => v !== null)
      rows.push([`Gained ${nm} in 5 min, ${pnm}`, xs.length.toLocaleString('en-GB'), avg(nxt).toFixed(2), `${Math.round(nxt.filter(v => v > 0).length / Math.max(1, nxt.length) * 100)}%`, `${pct(avg(follow), 2)} (t ${tStat(follow).toFixed(1)})`, `${pct(avg(fade), 2)} (t ${tStat(fade).toFixed(1)})`])
    }
    L.push('', '**Steam exhaustion.** A horse that gained a big share of the market in 5 minutes: over the next 10, does it keep shortening, stall, or come back? Split by how much it gained and how big its chance is now (a horse already at 30%+ has less room, because the rest of the field is becoming value).', '')
    L.push(table(['Steamer', 'Cases', 'Average move next 10 min (ticks, minus = kept shortening)', 'Came back', 'Follow it (back, close 10 min later)', 'Fade it (lay, close 10 min later)'], rows), '')
  }
  return { lines: L, found }
}

// ------------------------------------------------------------------ trading ranges in stable markets (selling gamma)
// The profitable traders' approach: find a market whose price is going sideways inside a range,
// then back at the top of the range and lay at the bottom, getting out at the middle. In options
// terms that's selling gamma: you earn while the range holds and lose when it breaks.
//
// "Stable" is measured over the 10 minutes before each check, in ticks:
//   width        top of the range minus the bottom (needs 3+ to beat the spread)
//   drift        where it ended minus where it started (a stable market goes nowhere)
//   reversion    the variance ratio: how big 2-minute moves are against two 1-minute moves. Below 1
//                the price keeps turning back (range-bound); above 1 it keeps going (trending).
//   tested       whether it touched both the top and the bottom at least twice
// Prices are minute by minute, stored as ladder positions (ticks), from 60 minutes before the off.
type RangePath = { month: string; sport: 'racing' | 'football'; grp: string; n: number; k: Int16Array; w: Float32Array }   // k[t] = ladder position t minutes before the off
const RANGE_T = [50, 45, 40, 35, 30, 25, 20, 15, 10]       // the checks; each looks back 10 minutes
const RW = 6                                               // numbers stored per check: width, drift, ratio, top touches, bottom touches, lo

function rangeStats(k: Int16Array, t: number): [number, number, number, number, number, number] | null {
  let hi = -1e9, lo = 1e9
  for (let j = t; j <= t + 10; j++) { if (k[j] < 0) return null; hi = Math.max(hi, k[j]); lo = Math.min(lo, k[j]) }
  const d1: number[] = [], d2: number[] = []
  for (let j = t; j < t + 10; j++) d1.push(k[j] - k[j + 1])
  for (let j = t; j < t + 9; j++) d2.push(k[j] - k[j + 2])
  const v = (xs: number[]) => { const m = avg(xs); return xs.reduce((a, x) => a + (x - m) ** 2, 0) / Math.max(1, xs.length - 1) }
  const v1 = v(d1), vr = v1 > 0 ? v(d2) / (2 * v1) : 1
  let top = 0, bot = 0
  for (let j = t; j <= t + 10; j++) { if (k[j] === hi) top++; if (k[j] === lo) bot++ }
  return [hi - lo, k[t] - k[t + 10], vr, top, bot, lo]
}

function rangePathsOf(d: HistDay, sport: 'racing' | 'football'): RangePath[] {
  const { markets, snaps } = expandHistory(d, sport)
  const out: RangePath[] = []
  for (const m of markets) {
    if (sport === 'racing' ? m.market_type !== 'WIN' : m.market_type !== 'MATCH_ODDS') continue
    const offS = m.off_at ?? m.start_at
    if (!offS) continue
    const off = Date.parse(offS)
    const byMin = new Map<number, Map<number, number>>()
    for (const sn of snaps.get(m.market_id) ?? []) {
      if (sn.inplay) continue
      const mins = Math.round((off - Date.parse(sn.at)) / 60_000)
      if (mins < 0 || mins > 60) continue
      byMin.set(mins, new Map(sn.runners.filter(r => r[5]).map(r => [r[0], r[5] as number])))
    }
    const at30 = byMin.get(30) ?? byMin.get(31) ?? byMin.get(29)
    if (!at30 || byMin.size < 40) continue
    const ids = [...at30.entries()].sort((a, b) => a[1] - b[1]).slice(0, sport === 'racing' ? 6 : 3).map(([id]) => id)
    const grp = sport === 'racing' ? (m.race_type ?? 'Unknown') : (m.country ?? '?')
    for (const id of ids) {
      const k = new Int16Array(61).fill(-1)
      let last = -1, seen = 0
      for (let t = 60; t >= 0; t--) { const px = byMin.get(t)?.get(id); if (px) { last = Math.round(tickIndex(px)); seen++ } k[t] = last }
      if (seen < 40 || k[0] < 0) continue
      const w = new Float32Array(RANGE_T.length * RW).fill(NaN)
      RANGE_T.forEach((t, i) => { const s = rangeStats(k, t); if (s) s.forEach((v, j) => { w[i * RW + j] = v }) })
      out.push({ month: m.start_at.slice(0, 7), sport, grp, n: at30.size, k, w })
    }
  }
  return out
}

type RangeRule = { wLo: number; wHi: number; flat: boolean; revert: boolean; tested: boolean; side: 'top' | 'bottom'; hold: number; early: boolean }
// Is this check a stable range by the rule's definition?
const isStable = (p: RangePath, i: number, r: Pick<RangeRule, 'wLo' | 'wHi' | 'flat' | 'revert' | 'tested'>) => {
  const o = i * RW, width = p.w[o]
  if (Number.isNaN(width) || width < r.wLo || width > r.wHi) return false
  if (r.flat && Math.abs(p.w[o + 1]) > width * 0.25) return false
  if (r.revert && p.w[o + 2] >= 0.8) return false
  if (r.tested && (p.w[o + 3] < 2 || p.w[o + 4] < 2)) return false
  return true
}
// One trade per runner per rule: the first check that qualifies. Get in a minute later if the price
// is still inside the range at that edge; out at the middle, on a break of 2 ticks, or after the hold.
function runRange(p: RangePath, r: RangeRule, maker = false, st?: FillStats): number | null {
  for (let i = 0; i < RANGE_T.length; i++) {
    const t = RANGE_T[i]
    if (r.early ? t < 30 : t >= 30) continue
    if (!isStable(p, i, r)) continue
    const o = i * RW, width = p.w[o], lo = p.w[o + 5], hi = lo + width, mid = lo + width / 2
    const kt = p.k[t]
    if (maker) {
      // How a range trader works: orders rest at the edge in advance (a back offer waiting at the top,
      // or a lay offer at the bottom) while the price is inside the range, and fill when it comes to
      // them; the exit offer then waits at the middle. A break of 2 ticks is taken at once; if the
      // exit hasn't filled by the end of the hold, take the price.
      if (kt <= lo || kt >= hi) continue                               // already at an edge: nothing resting yet
      const side = r.side === 'top' ? 'back' : 'lay', e = r.side === 'top' ? hi : lo, thr = FILL === 'touch' ? 0 : 1
      if (st) st.tried++
      let jf = -1
      for (let j = t - 1; j >= Math.max(1, t - 5); j--) if (r.side === 'top' ? p.k[j] >= e + thr : p.k[j] <= e - thr) { jf = j; break }
      if (jf < 0) return null
      if (st) st.filled++
      const m = Math.round(mid)
      for (let j = jf - 1; j >= Math.max(0, jf - r.hold); j--) {
        const kj = p.k[j]
        if (r.side === 'top' ? kj >= hi + 2 : kj <= lo - 2) return tradeRet(side, e, r.side === 'top' ? kj + 1 : kj - 1)
        if (r.side === 'top' ? kj <= m - thr : kj >= m + thr) { if (st) { st.exits++; st.exitsFilled++ } return tradeRet(side, e, m) }
      }
      if (st) st.exits++
      const jl = Math.max(0, jf - r.hold)
      return tradeRet(side, e, r.side === 'top' ? p.k[jl] + 1 : p.k[jl] - 1)
    }
    if (r.side === 'top' ? kt < hi - width * 0.2 : kt > lo + width * 0.2) continue
    const ke = p.k[t - 1]
    if (ke < lo || ke > hi) continue                                   // broke out before we could get in
    let kx = p.k[Math.max(0, t - 1 - r.hold)]
    for (let j = t - 2; j >= Math.max(0, t - 1 - r.hold); j--) {
      const kj = p.k[j]
      if (r.side === 'top' ? (kj <= mid || kj >= hi + 2) : (kj >= mid || kj <= lo - 2)) { kx = kj; break }
    }
    // top of the range = price high: back it (profit if it comes back down); bottom = price low: lay it
    return r.side === 'top' ? hedge('back', priceAtIndex(ke), priceAtIndex(kx)) : hedge('lay', priceAtIndex(ke), priceAtIndex(kx))
  }
  return null
}

function rangeSection(paths: RangePath[], cut: string, sport: 'racing' | 'football'): { lines: string[]; found: Found[] } {
  const title = sport === 'racing' ? '### 12. Trading ranges in stable markets (selling gamma)' : '### Trading ranges before kick-off (selling gamma)'
  const L: string[] = ['', title, '']
  if (paths.length < 2000) { L.push('Not enough minute-by-minute history yet.'); return { lines: L, found: [] } }
  L.push(`${paths.length.toLocaleString('en-GB')} ${sport === 'racing' ? 'runners (the top six in each race)' : 'Match Odds selections'}, price every minute for the last hour before the off. Checked every 5 minutes; each check looks at the 10 minutes before it. Measures in ticks. Last traded prices: in at the price, out one tick worse, after commission, per £1.`, '')

  // 1. does stability last? one check per runner at 30, 20 and 10 minutes
  type Obs = { kind: string; stayed: boolean; absMove: number; revert: number | null }
  const obs: Obs[] = []
  for (const p of paths) for (const t of [30, 20, 10]) {
    const i = RANGE_T.indexOf(t), o = i * RW, width = p.w[o]
    if (Number.isNaN(width)) continue
    const net = p.w[o + 1], vr = p.w[o + 2], lo = p.w[o + 5], hi = lo + width
    const kind = width < 2 ? 'Flat (under 2 ticks: nothing to trade)' : isStable(p, i, { wLo: 2, wHi: 99, flat: true, revert: true, tested: false }) ? 'Stable: sideways and reverting' : Math.abs(net) >= width * 0.6 ? 'Trending: moved most of its range one way' : 'In between'
    let stayed = true
    for (let j = t - 1; j >= t - 10; j--) if (p.k[j] > hi + 1 || p.k[j] < lo - 1) { stayed = false; break }
    const pos = width ? (p.k[t] - lo) / width : 0.5
    // from an edge, did it come back towards the middle within 10 minutes?
    const revert = width >= 2 && (pos >= 0.8 || pos <= 0.2) ? (pos >= 0.8 ? p.k[t - 10] < p.k[t] : p.k[t - 10] > p.k[t]) ? 1 : 0 : null
    obs.push({ kind, stayed, absMove: Math.abs(p.k[t - 10] - p.k[t]), revert })
  }
  const kinds = ['Stable: sideways and reverting', 'In between', 'Trending: moved most of its range one way', 'Flat (under 2 ticks: nothing to trade)']
  L.push('**How to tell a stable market, and whether it stays stable.** Each check sorted by how its price behaved over the previous 10 minutes; the columns show the next 10. If "stable" markets stay inside their range far more often than trending ones, stability is real and worth trading; if not, it\'s an illusion of the past 10 minutes.', '')
  L.push(table(['Last 10 minutes looked', 'Checks', 'Stayed in its range (±1 tick) for the next 10 min', 'Average move next 10 min (ticks)', 'From an edge: came back towards the middle'],
    kinds.map(k => { const xs = obs.filter(o => o.kind === k), rv = xs.filter(o => o.revert !== null); return [k, xs.length.toLocaleString('en-GB'), xs.length ? `${Math.round(xs.filter(o => o.stayed).length / xs.length * 100)}%` : '–', xs.length ? fx(avg(xs.map(o => o.absMove)), 1) : '–', rv.length >= 30 ? `${Math.round(avg(rv.map(o => o.revert!)) * 100)}%` : '–'] })), '')

  // 2. the rule search
  const rules: { name: string; make: (p: RangePath) => Bet | null }[] = [], makerRules: typeof rules = [], params = new Map<string, RangeRule>()
  for (const [wLo, wHi] of [[3, 5], [4, 8], [8, 30]]) for (const flat of [false, true]) for (const revert of [false, true]) for (const tested of [false, true])
    for (const side of ['top', 'bottom'] as const) for (const hold of [5, 10]) for (const early of [true, false]) {
      const r: RangeRule = { wLo, wHi, flat, revert, tested, side, hold, early }
      const stable = [`range ${wLo}${wHi >= 30 ? '+' : ` to ${wHi}`} ticks`, flat ? 'going nowhere' : '', revert ? 'reverting' : '', tested ? 'tested both sides' : ''].filter(Boolean).join(', ')
      rules.push({ name: `${side === 'top' ? 'Back at the top' : 'Lay at the bottom'} of a stable range (${stable}), ${early ? '50 to 30' : '25 to 10'} min out, out at the middle, a 2-tick break or ${hold} min`,
        make: p => { const v = runRange(p, r); return v === null ? null : { month: p.month, value: 0, actual: v } } })
      const nm = rules[rules.length - 1].name
      makerRules.push({ name: nm, make: p => { const v = runRange(p, r, true); return v === null ? null : { month: p.month, value: 0, actual: v } } })
      params.set(nm, r)
    }
  const F: Filter<RangePath>[] = [{ name: 'all', group: 'all', test: () => true }]
  const band = (p: RangePath) => priceAtIndex(p.k[30] >= 0 ? p.k[30] : p.k[0])
  for (const [lo, hi, nm] of [[1, 2, 'priced under 2.0'], [2, 5, 'priced 2 to 5'], [5, 10, 'priced 5 to 10'], [10, 1001, 'priced 10+']] as const) F.push({ name: nm, group: 'band', test: p => band(p) >= lo && band(p) < hi })
  for (const g of Array.from(new Set(paths.map(p => p.grp)))) if (paths.filter(p => p.grp === g).length > 1000) F.push({ name: g, group: 'grp', test: p => p.grp === g })
  if (sport === 'racing') for (const [lo, hi] of [[2, 7], [8, 11], [12, 99]]) F.push({ name: `${lo}${hi === 99 ? '+' : ` to ${hi}`} runners`, group: 'field', test: p => p.n >= lo && p.n <= hi })
  const res = search(paths, rules, F, cut, false)
  L.push('', '**Rules: trade the range.** Every combination of how wide the range is, whether it must be going nowhere, reverting and tested on both sides, which edge, when, and how long to hold; with price, race type or country, and field-size filters.', '')
  L.push(...resultsBlock('range trades (stable definition, edge, timing, hold; with filters)', res.found, res.tested, true))
  const resM = search(paths, makerRules, F, cut, false)
  L.push('', '**The same rules, the way a range trader places orders: resting offers at the edges.** While the price is inside a stable range, a back offer waits at the top of the range (or a lay offer at the bottom) for up to 5 minutes, first in the queue there; once filled, the exit offer waits at the middle. A break of 2 ticks is taken at once; if the exit hasn\'t filled by the end of the hold, take the price. You earn the spread instead of paying it.', '')
  L.push(...resultsBlock('range trades, offering prices', resM.found, resM.tested, true))
  const top = resM.found[0] ? params.get(resM.found[0].rule.split(' · ')[0]) : undefined
  if (top) L.push(...fillCompare(() => { const st: FillStats = { tried: 0, filled: 0, exits: 0, exitsFilled: 0 }; const rs = paths.map(p => runRange(p, top, true, st)).filter((v): v is number => v !== null); return { st, rs } }))
  L.push('Caution: on last traded prices a 1 or 2 tick "range" can just be trades landing alternately on the back and lay sides, which looks like reversion but can\'t be traded. That\'s why ranges start at 3 ticks, and why the recordings section checks the same trade on real back and lay prices.', '')
  return { lines: L, found: [...res.found, ...resM.found.map(f => ({ ...f, rule: '[offering prices] ' + f.rule }))] }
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

// ------------------------------------------------------------------ football in play as options
// An Over 2.5 bet in play is an option on goals. Its price implies how many goals the market
// expects in the rest of the match: its "implied volatility". With g goals so far, Over needs
// 3 − g more; if goals arrive at random (Poisson) at rate λ for the rest of the match, the chance is
// P(at least 3 − g goals). Solving that for λ gives the market's implied goal rate, scaled to goals
// per 90 minutes so it compares across the match.
//   theta   with no goal, Over loses value every minute (time decay); Under gains it
//   gamma   a goal jumps Over up and Under down
//   buy gamma  = back Over: pay the time decay, win if goals come faster than the price implies
//   sell gamma = back Under: collect the time decay, lose on goals
// The edge, if any, is the gap between the goal rate the price implies and the rate that happens.
const poisAtLeast = (need: number, lam: number) => { if (need <= 0) return 1; let term = Math.exp(-lam), cdf = term; for (let i = 1; i < need; i++) { term *= lam / i; cdf += term } return 1 - cdf }
function impliedRate(need: number, p: number): number {
  let lo = 1e-4, hi = 15
  for (let it = 0; it < 50; it++) { const m = (lo + hi) / 2; if (poisAtLeast(need, m) < p) lo = m; else hi = m }
  return (lo + hi) / 2
}
// the playing minute at a clock minute from kick-off (half-time is roughly clock 47 to 62; about 95 played in all)
const playAt = (k: number) => Math.min(95, k <= 47 ? k : k < 62 ? 47 : k - 15)
// Goals don't come evenly: the scout measures when they actually arrive (per playing minute, from
// every match, smoothed over 5 minutes) and uses that shape, so "time left" means expected
// goal-scoring time left, not clock time. weights average 1 per minute over the match.
function goalShape(matches: Match[]): Float64Array {
  const goals = new Float64Array(96), exposure = new Float64Array(96)
  for (const m of matches) {
    const gp = m.goals.map(playAt)
    let n = 0
    for (let p = 1; p <= 95 && n < 3; p++) { exposure[p]++; const here = gp.filter(x => x === p).length; goals[p] += here; n += here }
  }
  const w = new Float64Array(96)
  for (let p = 1; p <= 95; p++) { let g = 0, e = 0; for (let q = Math.max(1, p - 2); q <= Math.min(95, p + 2); q++) { g += goals[q]; e += exposure[q] } w[p] = e ? g / e : 0 }
  const meanW = w.slice(1).reduce((a, b) => a + b, 0) / 95 || 1
  for (let p = 1; p <= 95; p++) w[p] = w[p] / meanW || 1
  return w
}

function footballOptions(matches: Match[], cut: string): { lines: string[]; found: Found[] } {
  const L: string[] = ['', '### Football in play as options: implied goal rate, time decay and gamma', '',
    'An Over 2.5 bet in play is an option on goals. With g goals so far it needs 3 − g more; if goals arrive at random at rate λ, its fair chance is P(at least 3 − g goals). Solving that for λ from the market price gives the **implied goal rate**, the market\'s "implied volatility", shown per 90 minutes so it compares across the match. Backing Over is buying gamma (paying time decay, winning if goals come faster than implied); backing Under is selling gamma (collecting time decay, losing on goals). The edge, if there is one, is the gap between the goal rate the price implies and the rate that actually happens.', '']
  const MK = [10, 20, 30, 40, 65, 75, 85, 95]
  const shape = goalShape(matches)
  const effLeft = (k: number) => { let s = 0; for (let p = playAt(k) + 1; p <= 95; p++) s += shape[p]; return Math.max(2, s) }   // goal-scoring minutes left
  const firstHalf = shape.slice(1, 46).reduce((a, b) => a + b, 0) / 95
  type Ob = { month: string; m: Match; k: number; g: number; pm: number; rate: number; rate0: number; o: number; u: number }
  const obs: Ob[] = []
  for (const m of matches) {
    if (!m.preOver || m.preOver < 1.1) continue
    const rate0 = impliedRate(3, Math.min(0.95, 1 / m.preOver)) * 90 / 95       // the kick-off price's goals per 90
    for (const k of MK) {
      const g = m.goals.filter(x => x <= k).length
      if (g >= 3) continue
      const lastGoal = m.goals.filter(x => x <= k).pop()
      if (lastGoal !== undefined && lastGoal > k - 4) continue                 // stale prices around a goal
      const o = m.over[k / 5], u = m.under[k / 5]
      if (!o || !u) continue
      const book = 1 / o + 1 / u
      if (book < 0.92 || book > 1.10) continue
      const pm = Math.min(0.98, Math.max(0.02, (1 / o) / book))
      obs.push({ month: m.month, m, k, g, pm, rate: impliedRate(3 - g, pm) * 90 / effLeft(k), rate0, o, u })
    }
  }
  if (obs.length < 5000) { L.push(`Not enough in-play prices yet (${obs.length}).`); return { lines: L, found: [] } }
  L.push(`Goals don't arrive evenly: in this data ${Math.round(firstHalf * 100)}% of goal-scoring time is in the first half and ${100 - Math.round(firstHalf * 100)}% in the second (measured from the goals themselves). The option maths uses that shape, so "time left" means expected goal-scoring time left.`, '')

  // 1. implied against realised: is the option priced right at each stage?
  const rows: (string | number)[][] = []
  for (const g of [0, 1, 2]) for (const k of MK) {
    const xs = obs.filter(x => x.g === g && x.k === k)
    if (xs.length < 300) continue
    const act = avg(xs.map(x => x.m.overWon ? 1 : 0)), mk = avg(xs.map(x => x.pm))
    const se = Math.sqrt(act * (1 - act) / xs.length), z = se ? (act - mk) / se : 0
    rows.push([`${g} goal${g === 1 ? '' : 's'}, minute ${k}${k >= 62 ? ` (about ${k - 15} played)` : ''}`, xs.length.toLocaleString('en-GB'), fx(avg(xs.map(x => x.rate0)), 2), fx(avg(xs.map(x => x.rate)), 2), pct(mk).replace('+', ''), pct(act).replace('+', ''), `${act - mk >= 0 ? '+' : '−'}${Math.abs((act - mk) * 100).toFixed(1)} pts${Math.abs(z) >= 2 ? ` (z ${z.toFixed(1)})` : ''}`])
  }
  L.push('**Implied against what happened.** For each score and minute: the goal rate the kick-off price implied, the rate the price implies now (both per 90 minutes), the market\'s chance of Over, and how often Over actually won. A positive gap means goals came more than the price implied: Over (long gamma) was too cheap. Negative: Under (short gamma, collecting time decay) was the better side. A z of 2+ is unlikely to be luck.', '')
  L.push(table(['Score and clock minute', 'Matches', 'Kick-off rate /90', 'Implied rate now /90', 'Market says Over', 'Over won', 'Gap'], rows), '')

  // 2. time decay: over quiet 10-minute stretches, did the Over price decay as the option maths says?
  const trows: (string | number)[][] = []
  for (const g of [0, 1, 2]) {
    const d: number[] = []
    for (const x of obs) {
      if (x.g !== g || x.k > 85) continue
      const k2 = x.k + 10
      if (x.m.goals.some(gg => gg > x.k && gg <= k2)) continue                // a goal came: not a quiet stretch
      const o2 = x.m.over[k2 / 5], u2 = x.m.under[k2 / 5]
      if (!o2 || !u2) continue
      const p2 = (1 / o2) / (1 / o2 + 1 / u2)
      const lam = x.rate * effLeft(k2) / 90                                    // same implied rate, 10 minutes less to play
      const fair = Math.min(0.98, Math.max(0.02, poisAtLeast(3 - g, lam)))
      d.push((Math.log(p2 / (1 - p2)) - Math.log(x.pm / (1 - x.pm))) - (Math.log(fair / (1 - fair)) - Math.log(x.pm / (1 - x.pm))))
    }
    if (d.length < 300) continue
    const t = tStat(d)
    trows.push([`${g} goal${g === 1 ? '' : 's'}`, d.length.toLocaleString('en-GB'), fx(avg(d), 3), t.toFixed(1), Math.abs(t) < 2 || Math.abs(avg(d)) < 0.02 ? 'as the maths says' : avg(d) < 0 ? 'faster: the market lowers its goal rate in quiet spells' : 'slower: the market keeps expecting goals'])
  }
  L.push('', '**Time decay in quiet spells.** Over 10 minutes with no goal, the Over price should fall exactly as the option maths says if the implied goal rate stays the same. The difference is in log-odds (0 = exactly as predicted; minus = it decayed faster; under 0.02 either way is too small to matter).', '')
  L.push(table(['Score', 'Quiet 10-minute stretches', 'Actual minus predicted decay', 't', 'Decay is'], trows), '')

  // 3. rules: buy or sell gamma depending on how the implied rate compares with the kick-off rate
  const rules: { name: string; make: (x: Ob) => Bet | null }[] = []
  const bands: [number, number, string][] = [[0, 0.8, 'implied rate under 0.8× kick-off'], [0.8, 1, '0.8 to 1.0× kick-off'], [1, 1.25, '1.0 to 1.25× kick-off'], [1.25, 99, 'over 1.25× kick-off']]
  for (const k of MK) for (const g of [0, 1, 2]) for (const [lo, hi, bn] of bands) for (const side of ['over', 'under'] as const) for (const exit of [10, 20, 0]) {
    if (exit && k + exit > 150) continue
    rules.push({ name: `${side === 'over' ? 'Buy gamma: back Over' : 'Sell gamma: back Under'} at minute ${k} with ${g} goal${g === 1 ? '' : 's'}, ${bn}, ${exit ? `close after ${exit} min` : 'let it run'}`,
      make: x => {
        if (x.k !== k || x.g !== g) return null
        const r = x.rate / x.rate0
        if (r < lo || r >= hi) return null
        const entry = side === 'over' ? x.o : x.u, won = side === 'over' ? x.m.overWon : !x.m.overWon
        if (!exit) return { month: x.m.month, value: 0, actual: backActual(tickDown(entry), won) }
        const ex = (side === 'over' ? x.m.over : x.m.under)[(k + exit) / 5]
        return { month: x.m.month, value: 0, actual: ex ? hedge('back', entry, ex) : backActual(tickDown(entry), won) }
      } })
  }
  const F: Filter<Ob>[] = [{ name: 'all matches', group: 'all', test: () => true }]
  for (const c of Array.from(new Set(obs.map(x => x.m.country)))) if (obs.filter(x => x.m.country === c).length > 3000) F.push({ name: `country ${c}`, group: 'country', test: x => x.m.country === c })
  for (const [lo, hi] of [[1, 1.7], [1.7, 2.1], [2.1, 2.6], [2.6, 99]]) F.push({ name: `Over priced ${lo} to ${hi === 99 ? 'any' : hi} at kick-off`, group: 'pre', test: x => !!x.m.preOver && x.m.preOver >= lo && x.m.preOver < hi })
  const res = search(obs, rules, F, cut, false)
  L.push('', '**Rules: buy or sell gamma.** At each score and minute, back Over (buy gamma) or back Under (sell gamma) depending on whether the market now implies a faster or slower goal rate than it did at kick-off; close after 10 or 20 minutes or let it run. Prices one tick worse, after commission; the same stale-price guard as above.', '')
  L.push(...resultsBlock('gamma trades (minute, score, implied rate against kick-off, side, exit; with filters)', res.found, res.tested, true))
  return { lines: L, found: res.found }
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
    rules.push({ name: `${label}, let it run`, make: m => { const p = px(m, k); if (!p || goalsBy(m, k) !== g || !settled(m, k)) return null; return ({ ...mk(m.month, settle(side, side === 'back' ? tickDown(p) : tickUp(p), won(m))), risk: side === 'lay' ? tickUp(p) - 1 : 1 }) } })
    for (const h of [10, 20]) rules.push({ name: `${label}, close after ${h} min`, make: m => { const p = px(m, k); if (!p || goalsBy(m, k) !== g || !settled(m, k) || k + h > 150) return null; return mk(m.month, hedgeOrSettle(side, p, px(m, k + h), won(m))) } })
  }
  // after the first goal: back or lay the Over two minutes later
  for (const by of [20, 35, 60]) for (const side of ['back', 'lay'] as const) {
    const ok = (m: Match) => m.goals.length > 0 && m.goals[0] <= by && m.atGoal2.over
    rules.push({ name: `${side === 'back' ? 'Back' : 'Lay'} Over 2.5 two minutes after a first goal by ${by} min, let it run`, make: m => ok(m) ? { ...mk(m.month, settle(side, side === 'back' ? tickDown(m.atGoal2.over) : tickUp(m.atGoal2.over), m.overWon)), risk: side === 'lay' ? tickUp(m.atGoal2.over) - 1 : 1 } : null })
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
    return { ...mk(m.month, settle('lay', tickUp(m.preDraw), m.drawWon)), risk: tickUp(m.preDraw) - 1 }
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
          const P = tickUp(raw); return (1 - p) * (1 - C) - p * (P - 1) >= thr ? { month: x.month, value: 0, actual: layActual(P, x.won), risk: P - 1 } : null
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
      if (!h) return { month: x.month, value: 0, actual: side === 'back' ? backActual(tickDown(x.entry), x.won) : layActual(tickUp(x.entry), x.won), risk: side === 'lay' ? tickUp(x.entry) - 1 : 1 }
      const ex = x.exits[hi]
      return ex ? { month: x.month, value: 0, actual: hedge(side, x.entry, ex) } : { month: x.month, value: 0, actual: side === 'back' ? backActual(tickDown(x.entry), x.won) : layActual(tickUp(x.entry), x.won), risk: side === 'lay' ? tickUp(x.entry) - 1 : 1 }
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
type RecSnap = { market_id: string; at: string; inplay?: boolean; runners: [number, number | null, number, number | null, number, number | null, { d?: number[]; v?: number; t?: number[] }?][] }
// The chance of a resting order filling, and what the price does after it fills (or doesn't).
function fillLines(F: Map<string, { n: number; within: number[]; after: number[]; missed: number[] }>): string[] {
  const L = ['', '### The chance of getting filled', '',
    'Every minute from 60 to 2 before the off, for each top-six runner priced 1.5 to 15: one offer to back and one offer to lay, left for up to 10 minutes. **Join**: at the best price on your side, at the back of the queue already there. **One tick behind**: a tick further from the market. **Improve**: inside the spread, first in the queue (only when the spread is 2+ ticks wide). Fills judged as in the market-making test: **through** (the price moved past you), **estimate** (money waiting at your price that vanished while trades were at your price, counted as matched), **queue** (the money traded at your price cleared the queue ahead of you plus a £2 stake of your own; needs the newer recordings) and **touch** (anything traded there).',
    '', '**After a fill**: how many ticks the price had moved 5 minutes later, + in your favour, − against (measured from your price, so a spread you earned counts). If fills come mostly just before the price moves against you, this is negative: that\'s adverse selection, the hidden cost of offering. **Not filled**: how the price moved over the 10 minutes for the orders that never filled, + meaning it went the way you wanted. A big positive number there means the trades you miss are the good ones.', '']
  const tk = (xs: number[]) => xs.length ? sgn1(avg(xs), 2) : '–'
  const pc = (a: number, b: number) => b ? `${Math.round(a / b * 100)}%` : '–'
  const sum = (pred: (k: string) => boolean) => { const o = { n: 0, within: [0, 0, 0, 0], after: [] as number[], missed: [] as number[] }; for (const [k, c] of F) if (pred(k)) { o.n += c.n; c.within.forEach((v, i) => o.within[i] += v); o.after.push(...c.after); o.missed.push(...c.missed) } return o }
  const levels: Record<string, string> = { join: 'Join the queue', behind: 'One tick behind', improve: 'Improve (inside the spread)' }
  const rowsA: (string | number)[][] = []
  for (const lv of ['improve', 'join', 'behind']) for (const md of ['through', 'estimate', 'queue', 'touch']) {
    const c = sum(k => k.endsWith(`|${lv}|${md}`))
    if (!c.n) continue
    rowsA.push([`${levels[lv]}, ${md}`, c.n.toLocaleString('en-GB'), pc(c.within[0], c.n), pc(c.within[1], c.n), pc(c.within[2], c.n), pc(c.within[3], c.n), tk(c.after), tk(c.missed)])
  }
  L.push(rowsA.length ? table(['Order, fill judged by', 'Orders', 'Filled in 1 min', '3 min', '5 min', '10 min', 'After a fill (ticks, 5 min)', 'Not filled: price moved (ticks)'], rowsA) : 'No orders yet.', '')
  const rowsB: (string | number)[][] = []
  for (const band of ['60 to 30 min', '30 to 10 min', '10 to 2 min']) for (const quiet of ['quiet', 'normal', 'busy']) {
    const g = (md: string) => F.get(`${band}|${quiet}|join|${md}`)
    const th = g('through'), es = g('estimate'), qu = g('queue'), to = g('touch')
    if (!th?.n) continue
    rowsB.push([`${band}, ${quiet}`, th.n.toLocaleString('en-GB'), pc(th.within[2], th.n), es ? pc(es.within[2], es.n) : '–', qu ? pc(qu.within[2], qu.n) : '–', to ? pc(to.within[2], to.n) : '–', tk(th.after), es ? tk(es.after) : '–', tk(th.missed)])
  }
  L.push('**Joining the queue, by when and how busy the market was** (filled within 5 minutes):', '',
    rowsB.length ? table(['When, how busy', 'Orders', 'Filled: through', 'Filled: estimate', 'Filled: queue', 'Filled: touch', 'After a fill: through (ticks)', 'After a fill: estimate (ticks)', 'Not filled: price moved (ticks)'], rowsB) : 'No orders yet.', '')
  L.push('How to read it: offering pays only where orders fill often enough **and** the price after a fill isn\'t, on average, against you by more than the spread. The queue rows are the realistic ones once there is traded-money data; through is cautious and touch is the best case.', '')
  return L
}

// The noise band over minutes: is there real overshoot-and-return at the 1 to 5 minute scale, where the delayed feed matters less?
function slowBandLines(SB: Map<string, { loose: number[]; strict: number[]; tried: number }>): string[] {
  const rr = (xs: number[]) => xs.length ? `${pct(avg(xs), 2)}${xs.length > 2 ? ` (p ${pfmt(pOf(tStat(xs)))})` : ''}` : '–'
  const rows: (string | number)[][] = []
  for (const k of [1, 1.5]) for (const W of [3, 5]) { const c = SB.get(`${k}|${W}`); if (!c?.tried) continue; rows.push([`${k} × the noise from the average, wait ${W} min`, c.tried.toLocaleString('en-GB'), `${Math.round(c.loose.length / c.tried * 100)}%`, rr(c.loose), `${Math.round(c.strict.length / c.tried * 100)}%`, rr(c.strict)]) }
  return ['', '### The slow noise band (minutes, not seconds)', '',
    'The delayed-feed test showed that the fast back-and-forth in the recordings is mostly the free key\'s delay, but that prices still come back over 1 to 5 minutes more than the delay explains. This tests the noise band at that slower pace, using the minute-by-minute prices from 45 minutes to the off: the true price is a 5-minute average, the noise is the typical gap between the price and that average over the last 10 minutes, and every 3 minutes an offer to back rests at the average plus 1 or 1.5 times the noise and an offer to lay at the average minus it (never inside the spread). Whichever fills first, the exit is offered at the average; if it hasn\'t filled after the same wait, take the price on offer (or at the off). **Loose**: filled if one minute\'s snapshot reaches your price. **Strict**: two minutes in a row, so a single stale snapshot can\'t fill it. Returns per £1 after commission, per filled trade.', '',
    rows.length ? table(['Band and wait', 'Offers', 'Loose: filled', 'Loose: return', 'Strict: filled', 'Strict: return'], rows) : 'Not enough recordings yet.', '']
}

// ---- signal and noise, the electrical engineer's way of measuring a wobbling line, on the last 10 minutes at 5-second steps.
type NoiseSeries = { band: string; day: string; pb: Float64Array; pl: Float64Array; sb: Float64Array; sl: Float64Array; lt: Float64Array }
function noiseLines(NS: NoiseSeries[]): string[] {
  const L = ['', '### Signal and noise (the engineer\'s view of volatility)', '',
    'An engineer sees a wobbling line as a slow **signal** (where the price is really going) with fast **noise** on top (wobble that goes back and forth). The noise is what resting entry and exit orders can harvest without predicting direction; the signal is what runs you over. These tests use the last 10 minutes before the off, where the recorder saves every 5 seconds, on the real midpoint (always a real ladder price) and, for comparison, the last traded price. Top six runners 30 minutes out.', '']
  if (NS.length < 50) { L.push(`Only ${NS.length} runners with 5-second data so far.`); return L }
  const mid = (s: NoiseSeries, i: number) => Number.isNaN(s.pb[i]) ? NaN : tickIndex(ladderMid(s.pb[i], s.pl[i]))
  const ltpT = (s: NoiseSeries, i: number) => Number.isNaN(s.lt[i]) || s.lt[i] <= 1 ? NaN : tickIndex(s.lt[i])
  const lags = [1, 2, 6, 12, 24, 60]                                                   // in 5-second steps: 5s, 10s, 30s, 1 min, 2 min, 5 min
  const lagName = (k: number) => k * 5 < 60 ? `${k * 5} seconds` : `${k * 5 / 60} min`
  // V(h): average squared move over h, in ticks², by price band; for a pure random walk V(h) grows in proportion to h
  const V = (sel: NoiseSeries[], f: (s: NoiseSeries, i: number) => number) => lags.map(k => { let q = 0, n = 0; for (const s of sel) for (let i = 0; i + k <= 120; i++) { const d = f(s, i + k) - f(s, i); if (!Number.isNaN(d)) { q += d * d; n++ } } return n ? q / n : NaN })
  // fit V(h) = h·q + 2r: q = the signal's variance per 5 seconds, r = the noise's variance (the local-level model a Kalman filter uses)
  const fit = (v: number[]) => { const xs = lags, mx = avg(xs), my = avg(v); let sxy = 0, sxx = 0; xs.forEach((x, i) => { sxy += (x - mx) * (v[i] - my); sxx += (x - mx) ** 2 }); const q = Math.max(1e-6, sxy / sxx), r = Math.max(0, (my - q * mx) / 2); return { q, r } }
  const pc = (a: number, b: number) => b ? `${Math.round(a / b * 100)}%` : '–'

  // 1. frequency analysis: how much movement at each timescale
  const vm = V(NS, mid), vl = V(NS, ltpT)
  let revM = 0, nzM = 0, revL = 0, nzL = 0
  for (const s of NS) for (let i = 1; i < 120; i++) for (const [f, k] of [[mid, 'm'], [ltpT, 'l']] as const) { const d1 = f(s, i) - f(s, i - 1), d2 = f(s, i + 1) - f(s, i); if (Number.isNaN(d1) || Number.isNaN(d2) || !d1) continue; if (k === 'm') { nzM++; if (d2 && Math.sign(d2) !== Math.sign(d1)) revM++ } else { nzL++; if (d2 && Math.sign(d2) !== Math.sign(d1)) revL++ } }
  // flicker: a 5-second move that goes back to exactly the same price at the next snapshot (A → B → A)
  let aba = 0, abN = 0
  const flick = (sel: NoiseSeries[]) => { let y = 0, n = 0; for (const s of sel) for (let i = 1; i < 120; i++) { const a = mid(s, i - 1), b = mid(s, i), c = mid(s, i + 1); if (Number.isNaN(a) || Number.isNaN(b) || Number.isNaN(c) || a === b) continue; n++; if (c === a) y++ } return [y, n] }
  ;[aba, abN] = flick(NS)
  // the recorder started skipping out-of-order responses on 4 December 2026: compare flicker before and after
  const [fb, nb0] = flick(NS.filter(s => s.day <= '2026-12-04')), [fa, na] = flick(NS.filter(s => s.day > '2026-12-04'))
  L.push('**1. Frequency analysis: how much movement at each timescale.** For a price that just wanders (a random walk), the typical squared move grows in step with time: twice the time, twice the squared move. The ratio below compares each timescale with 5 seconds scaled up. **Under 1** means the fast moves partly cancel out: noise that comes back, which offering can harvest. **Over 1** means moves build on each other: trends, which run resting orders over. **About 1**: just wandering.', '',
    table(['Over', 'Squared move, midpoint (ticks²)', 'Ratio to 5 seconds scaled up: midpoint', 'Squared move, last traded', 'Ratio: last traded'],
      lags.map((k, i) => [lagName(k), vm[i].toFixed(2), (vm[i] / (k * vm[0])).toFixed(2), vl[i].toFixed(2), (vl[i] / (k * vl[0])).toFixed(2)])), '',
    `5-second moves reversed by the next 5 seconds: midpoint ${pc(revM, nzM)} of ${nzM.toLocaleString('en-GB')} moves, last traded ${pc(revL, nzL)}. Well over a third reversing straight away is the sign of noise (on the last traded price, much of it is trades landing on the back side, then the lay side). **Flicker check:** ${pc(aba, abN)} of midpoint moves went back to exactly the same price 5 seconds later (A → B → A). A very high share can mean the data is flickering (for example, delayed responses arriving out of order, or tiny amounts appearing and vanishing at the top of the book) rather than prices really moving; the stricter trade test below guards against that. **Before and after the recorder's fix** (from 4 December it skips responses that arrive out of order): races up to 4 December ${pc(fb, nb0)} of ${nb0.toLocaleString('en-GB')} moves, races since ${pc(fa, na)} of ${na.toLocaleString('en-GB')}. A big drop means the delayed feed was causing most of the flicker and the newer recordings are cleaner.`, '')

  // 2. RMS: how big the noise and the signal are, by price band (the local-level fit)
  const bands = ['under 3', '3 to 6', '6 to 15', '15+']
  const params = new Map<string, { q: number; r: number }>()
  const rows2: (string | number)[][] = []
  for (const b of bands) {
    const sel = NS.filter(s => s.band === b)
    if (sel.length < 20) continue
    const pr = fit(V(sel, mid)); params.set(b, pr)
    const gain = (() => { let P = pr.r || 1; for (let i = 0; i < 200; i++) { const pp = P + pr.q; P = (1 - pp / (pp + pr.r)) * pp } const pp = P + pr.q; return pp / (pp + pr.r) })()
    rows2.push([`Priced ${b}`, sel.length.toLocaleString('en-GB'), Math.sqrt(pr.r).toFixed(2), Math.sqrt(pr.q * 12).toFixed(2), (Math.sqrt(pr.r) / Math.sqrt(pr.q * 12)).toFixed(2), pr.r > 0 ? gain.toFixed(2) : '1.00'])
  }
  L.push('**2. RMS: how big the noise and the signal are.** RMS (root mean square) is how engineers measure the size of a wobble whatever its direction. Splitting each runner\'s moves into a wandering signal plus short-lived noise (the model a Kalman filter uses), by price band. **Noise RMS** is the typical size of the back-and-forth in ticks: roughly how far from the true price your resting orders need to be to get hit by noise alone. **Signal per minute** is how far the true price typically travels in a minute. Noise bigger than a minute\'s signal means there\'s back-and-forth to harvest before the trend moves the market away. **Filter gain** is how much a Kalman filter trusts each new price (1 = completely, so no noise to remove; near 0 = mostly noise).', '',
    rows2.length ? table(['Price band (10 min out)', 'Runners', 'Noise RMS (ticks)', 'Signal per minute (ticks)', 'Noise ÷ signal', 'Filter gain'], rows2) : 'Not enough runners per band yet.', '')

  // 3. filters: does the price come back to its filtered value? (moving average, and the fitted Kalman filter)
  const ema = (s: NoiseSeries) => { const a = 1 - Math.exp(-5 / 60); const out = new Float64Array(121).fill(NaN); let e = NaN; for (let i = 0; i <= 120; i++) { const y = mid(s, i); if (Number.isNaN(y)) { out[i] = e; continue } e = Number.isNaN(e) ? y : e + a * (y - e); out[i] = e } return out }
  const kal = (s: NoiseSeries) => { const pr = params.get(s.band); const out = new Float64Array(121).fill(NaN); if (!pr) return out; let m = NaN, P = 0; for (let i = 0; i <= 120; i++) { const y = mid(s, i); if (Number.isNaN(m)) { if (!Number.isNaN(y)) { m = y; P = pr.r || 1 } out[i] = m; continue } P += pr.q; if (!Number.isNaN(y)) { const K = P / (P + pr.r); m += K * (y - m); P *= 1 - K } out[i] = m } return out }
  const filt = NS.map(s => ({ s, e: ema(s), k: kal(s) }))
  const rows3: (string | number)[][] = []
  for (const [name, key] of [['1-minute moving average', 'e'], ['Kalman filter (fitted above)', 'k']] as const) for (const [lab, lo, hi] of [['2+ ticks shorter than the filter', -99, -1.5], ['1 tick shorter', -1.5, -0.5], ['on the filter', -0.5, 0.5], ['1 tick bigger', 0.5, 1.5], ['2+ ticks bigger than the filter', 1.5, 99]] as const) {
    const fut: number[] = []; let back = 0
    for (const { s, e, k } of filt) { const f = key === 'e' ? e : k; for (let i = 12; i + 6 <= 120; i += 3) { const y = mid(s, i), y6 = mid(s, i + 6); if (Number.isNaN(y) || Number.isNaN(y6) || Number.isNaN(f[i])) continue; const dev = y - f[i]; if (dev < lo || dev >= hi) continue; const mv = y6 - y; fut.push(mv); if (dev && Math.sign(mv) === -Math.sign(dev)) back++ } }
    if (fut.length) rows3.push([`${name}: price ${lab}`, fut.length.toLocaleString('en-GB'), sgn1(avg(fut), 2), lab === 'on the filter' ? '–' : pc(back, fut.length)])
  }
  L.push('**3. Filters: does the price come back to the filtered value?** A filter estimates the true price by smoothing out the noise. If the price is shorter or bigger than its filtered value, does it come back over the next 30 seconds? Moves are in ticks, + meaning the odds got bigger. If noise is real, prices bigger than the filter should shorten (a minus move) and prices shorter than it should drift (a plus move).', '',
    table(['Filter: where the price was', 'Checks', 'Average move next 30 s (ticks)', 'Moved back towards the filter'], rows3), '')

  // 4. the noise band: offer at the edges, exit at the filtered price
  const rows4: (string | number)[][] = []
  const backRet = (inP: number, outP: number) => { const g = inP / outP - 1; return g > 0 ? g * (1 - C) : g }
  const layRet = (inP: number, outP: number) => { const g = 1 - inP / outP; return g > 0 ? g * (1 - C) : g }
  for (const k of [1, 1.5, 2]) for (const wait of [12, 24]) {
    const res = { through: [] as number[], estimate: [] as number[] }, tried = { through: 0, estimate: 0 }
    for (const { s, k: kf } of filt) {
      const pr = params.get(s.band); if (!pr) continue
      const nsd = Math.sqrt(pr.r)
      for (let i = 12; i + 6 <= 120; i += 6) {
        if (Number.isNaN(kf[i]) || Number.isNaN(s.pb[i])) continue
        const bI = tickIndex(s.pb[i]), lI = tickIndex(s.pl[i])
        const upI = Math.max(lI, Math.round(kf[i] + k * nsd)), dnI = Math.min(bI, Math.round(kf[i] - k * nsd)), mI = Math.round(kf[i])
        if (upI <= mI || dnI >= mI) continue
        const up = priceAtIndex(upI), dn = priceAtIndex(dnI), mp = priceAtIndex(mI)
        for (const model of ['through', 'estimate'] as const) {
          // queue ahead: known only at the best price on each side (inside the spread: nobody)
          const aheadB = upI === lI ? s.sl[i] : upI < lI ? 0 : null, aheadL = dnI === bI ? s.sb[i] : dnI > bI ? 0 : null
          tried[model]++
          let side: 'back' | 'lay' | null = null, inAt = -1, cB = 0, cL = 0
          for (let j = i + 1; j <= Math.min(120, i + wait); j++) {
            if (Number.isNaN(s.pb[j])) continue
            if (model === 'estimate') {
              if (s.lt[j] === up && s.pl[j - 1] === up && s.pl[j] === up && s.sl[j - 1] > s.sl[j]) cB += s.sl[j - 1] - s.sl[j]
              if (s.lt[j] === dn && s.pb[j - 1] === dn && s.pb[j] === dn && s.sb[j - 1] > s.sb[j]) cL += s.sb[j - 1] - s.sb[j]
            }
            if (s.pb[j] >= up || (model === 'estimate' && aheadB !== null && cB >= aheadB + 2)) { side = 'back'; inAt = j; break }
            if (s.pl[j] <= dn || (model === 'estimate' && aheadL !== null && cL >= aheadL + 2)) { side = 'lay'; inAt = j; break }
          }
          if (!side) continue
          // exit offered at the filtered price; taken at the end of the wait or at the off
          let ret: number | null = null
          for (let j = inAt + 1; j <= 120; j++) {
            if (Number.isNaN(s.pb[j])) continue
            if (side === 'back' ? s.pl[j] <= mp : s.pb[j] >= mp) { ret = side === 'back' ? backRet(up, mp) : layRet(dn, mp); break }
            if (j >= inAt + wait || j === 120) { ret = side === 'back' ? backRet(up, s.pl[j]) : layRet(dn, s.pb[j]); break }
          }
          if (ret !== null) res[model].push(ret)
        }
      }
    }
    const rr = (xs: number[]) => xs.length ? `${pct(avg(xs), 2)}${xs.length > 2 ? ` (p ${pfmt(pOf(tStat(xs)))})` : ''}` : '–'
    rows4.push([`${k} × noise RMS from the filter, wait ${wait * 5 / 60} min`, pc(res.through.length, tried.through), rr(res.through), pc(res.estimate.length, tried.estimate), rr(res.estimate)])
  }
  L.push('**4. Peak-to-peak: trading the noise band.** Every 30 seconds, rest an offer to back at the top of the noise band (the filtered price plus 1, 1.5 or 2 times the noise RMS, never inside the spread) and an offer to lay at the bottom. Whichever fills first, cancel the other and offer the exit at the filtered price; take the price on offer if it hasn\'t filled by the end of the wait, or at the off. Fills judged two ways: through (the price moved past your order: cautious) and estimate (as in the other offering tests; only possible when your order sits at the best price on its side, where the queue is known). Returns per £1 after commission, per filled trade.', '',
    table(['Band and wait', 'Through: filled', 'Through: return', 'Estimate: filled', 'Estimate: return'], rows4), '')
  // 4b. the same trade, stricter: a fill must last two snapshots in a row (10 seconds) with at least £10 on the other side,
  // and the results split by spread, price band and earlier/later days, so one quirk can't carry it
  {
    type St = { ret: number; day: number; band: string; spread: number }
    const strict: St[] = []
    const days = NS.length
    filt.forEach(({ s, k: kf }, idx) => {
      const pr = params.get(s.band); if (!pr) return
      const nsd = Math.sqrt(pr.r)
      for (let i = 12; i + 6 <= 120; i += 6) {
        if (Number.isNaN(kf[i]) || Number.isNaN(s.pb[i])) continue
        const bI = tickIndex(s.pb[i]), lI = tickIndex(s.pl[i])
        const upI = Math.max(lI, Math.round(kf[i] + 1.5 * nsd)), dnI = Math.min(bI, Math.round(kf[i] - 1.5 * nsd)), mI = Math.round(kf[i])
        if (upI <= mI || dnI >= mI) continue
        const up = priceAtIndex(upI), dn = priceAtIndex(dnI), mp = priceAtIndex(mI)
        const okB = (j: number) => s.pb[j] >= up && s.sb[j] >= 10, okL = (j: number) => s.pl[j] <= dn && s.sl[j] >= 10
        let side: 'back' | 'lay' | null = null, inAt = -1
        for (let j = i + 2; j <= Math.min(120, i + 12); j++) {
          if (okB(j - 1) && okB(j)) { side = 'back'; inAt = j; break }
          if (okL(j - 1) && okL(j)) { side = 'lay'; inAt = j; break }
        }
        if (!side) continue
        let ret: number | null = null
        for (let j = inAt + 2; j <= 120; j++) {
          if (Number.isNaN(s.pb[j]) || Number.isNaN(s.pb[j - 1])) continue
          const exB = (q: number) => s.pl[q] <= mp && s.sl[q] >= 10, exL = (q: number) => s.pb[q] >= mp && s.sb[q] >= 10
          if (side === 'back' ? exB(j - 1) && exB(j) : exL(j - 1) && exL(j)) { ret = side === 'back' ? backRet(up, mp) : layRet(dn, mp); break }
          if (j >= inAt + 12 || j === 120) { ret = side === 'back' ? backRet(up, s.pl[j]) : layRet(dn, s.pb[j]); break }
        }
        if (ret !== null) strict.push({ ret, day: idx / days, band: s.band, spread: lI - bI })
      }
    })
    const rr = (xs: number[]) => xs.length ? `${pct(avg(xs), 2)}${xs.length > 2 ? ` (p ${pfmt(pOf(tStat(xs)))})` : ''}` : '–'
    const groups: [string, (x: St) => boolean][] = [['All', () => true], ['Spread 1 tick at the start', x => x.spread === 1], ['Spread 2+ ticks', x => x.spread >= 2],
      ['Priced under 3', x => x.band === 'under 3'], ['Priced 3 to 6', x => x.band === '3 to 6'], ['Priced 6 to 15', x => x.band === '6 to 15'], ['Priced 15+', x => x.band === '15+'],
      ['First half of the recordings', x => x.day < 0.5], ['Second half of the recordings', x => x.day >= 0.5]]
    L.push('**4b. The same trade, stricter.** The 1.5 × noise band with a 1-minute wait again, but a fill only counts if the price stays through your order for two snapshots in a row (10 seconds) with at least £10 on the other side, for the entry and the exit alike. Flickering prices or a few pounds appearing for a moment can\'t fill it. Split by the spread when the orders went in, by price band, and by the first and second half of the recordings (in date order), so one quirk or one good week can\'t carry the result.', '',
      table(['Trades', 'Filled trades', 'Return per filled trade'], groups.map(([nm, f]) => { const xs = strict.filter(f).map(x => x.ret); return [nm, xs.length.toLocaleString('en-GB'), rr(xs)] })), '')
  }
  L.push('How to read it: noise worth trading shows up as ratios under 1 in test 1, noise bigger than the signal in test 2, prices coming back to the filter in test 3, and a positive return in test 4. If test 1 shows ratios at or above 1, there\'s nothing to harvest at these timescales on the free key\'s data.', '')
  return L
}

// ---- the random-order experiment: one row per imaginary order
type LabRow = { day: string; model: 'through' | 'estimate'; ret: number | null; how: string; side: 'back' | 'lay'; offset: number; exitT: number; waitIn: number; waitOut: number
  stop: number; T: number; price: number; rank: number; spread: number; moved: number; ahead: number | null; mine: number; theirs: number }
// Every order's settings and market state become yes/no features; a ridge regression learns the return of a filled
// trade from the earlier days and is judged on the later days, which it never saw.
function labFeatures(r: LabRow): [string, boolean][] {
  const imb = r.mine + r.theirs > 0 ? r.mine / (r.mine + r.theirs) : 0.5
  return [
    ['Back first', r.side === 'back'], ['Lay first', r.side === 'lay'],
    ['Entry inside the spread', r.offset === -1], ['Entry joins the queue', r.offset === 0], ['Entry 1 tick behind', r.offset === 1], ['Entry 2 ticks behind', r.offset === 2],
    ['Exit 1 tick away', r.exitT === 1], ['Exit 2 ticks away', r.exitT === 2], ['Exit 3 ticks away', r.exitT === 3], ['Exit 4 ticks away', r.exitT === 4],
    ['Exit waits 1 to 2 min', r.waitOut <= 2], ['Exit waits 3 to 5 min', r.waitOut > 2 && r.waitOut <= 5], ['Exit waits 10 min', r.waitOut === 10],
    ['No stop', r.stop === 0], ['Stop at 2 ticks', r.stop === 2], ['Stop at 3 ticks', r.stop === 3],
    ['60 to 30 min out', r.T > 30], ['30 to 10 min out', r.T > 10 && r.T <= 30], ['Last 10 min', r.T <= 10],
    ['Priced under 3', r.price < 3], ['Priced 3 to 6', r.price >= 3 && r.price < 6], ['Priced 6 to 15', r.price >= 6 && r.price < 15], ['Priced 15+', r.price >= 15],
    ['Favourite', r.rank === 0], ['2nd or 3rd in the betting', r.rank === 1 || r.rank === 2], ['4th to 8th', r.rank >= 3],
    ['Spread 1 tick', r.spread === 1], ['Spread 2+ ticks', r.spread >= 2],
    ['Quiet (0 to 2 ticks in 10 min)', r.moved <= 2], ['Normal (3 to 6)', r.moved > 2 && r.moved <= 6], ['Busy (7+)', r.moved > 6],
    ['More money queued on your side', imb > 0.6], ['Balanced queues', imb >= 0.4 && imb <= 0.6], ['More money on the other side', imb < 0.4],
    ['Queue ahead under £50', (r.ahead ?? 1e9) < 50], ['Queue ahead £50 to £500', (r.ahead ?? -1) >= 50 && (r.ahead ?? -1) < 500], ['Queue ahead £500+', (r.ahead ?? -1) >= 500],
  ]
}
function ridgeFit(X: number[][], y: number[], lam: number): number[] {
  const k = X[0].length, A = Array.from({ length: k }, () => new Array(k).fill(0)), b = new Array(k).fill(0)
  for (let i = 0; i < X.length; i++) { const x = X[i]; for (let a = 0; a < k; a++) { if (!x[a]) continue; b[a] += x[a] * y[i]; for (let c = 0; c < k; c++) if (x[c]) A[a][c] += x[a] * x[c] } }
  for (let a = 1; a < k; a++) A[a][a] += lam                                         // no penalty on the intercept
  for (let c = 0; c < k; c++) {                                                       // Gaussian elimination with partial pivoting
    let piv = c; for (let r = c + 1; r < k; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r
    ;[A[c], A[piv]] = [A[piv], A[c]]; [b[c], b[piv]] = [b[piv], b[c]]
    if (Math.abs(A[c][c]) < 1e-12) continue
    for (let r = 0; r < k; r++) if (r !== c) { const f = A[r][c] / A[c][c]; if (!f) continue; for (let q = c; q < k; q++) A[r][q] -= f * A[c][q]; b[r] -= f * b[c] }
  }
  return b.map((v, i) => Math.abs(A[i][i]) > 1e-12 ? v / A[i][i] : 0)
}
function labLines(LAB: LabRow[]): string[] {
  const L = ['', '### The random-order experiment', '',
    'Instead of guessing which trades might work, the scout places imaginary orders at random and lets the results decide. Every race gets 40 orders with every setting picked at random: which of the top eight runners, when (60 to 2 minutes out), back first or lay first, where the entry rests (inside the spread, joining the queue, or one or two ticks behind it), how far away the exit rests (1 to 4 ticks), how long each waits, and a stop or none. It never takes a price to get in; the exit is offered too and only taken at the end of its wait, on a stop or at the off. Fills are judged two ways: **through** (the price moved past your order: cautious) and **estimate** (money waiting at your price that vanished while trades were there covered the queue ahead of you). Returns per £1 after commission.', '']
  if (LAB.length < 500) { L.push(`Only ${LAB.length} orders so far.`); return L }
  const days = [...new Set(LAB.map(r => r.day))].sort()
  const cut = days[Math.floor(days.length * 2 / 3)]
  L.push(`${LAB.filter(r => r.model === 'through').length.toLocaleString('en-GB')} orders over ${days.length} race days. The model learns from days before ${cut} and is judged on ${cut} onwards, which it never saw.`, '')
  const pc = (a: number, b: number) => b ? `${Math.round(a / b * 100)}%` : '–'
  const rr = (xs: number[]) => xs.length ? `${pct(avg(xs), 2)}${xs.length > 2 ? ` (p ${pfmt(pOf(tStat(xs)))})` : ''}` : '–'
  for (const model of ['estimate', 'through'] as const) {
    const rows = LAB.filter(r => r.model === model)
    if (rows.length < 300) continue
    const filled = rows.filter(r => r.ret !== null)
    const hows = ['exit filled', 'closed at the price', 'stopped']
    L.push(`**Fills judged by ${model === 'estimate' ? 'estimate' : 'through (cautious)'}.** ${rows.length.toLocaleString('en-GB')} orders; the entry filled on ${pc(filled.length, rows.length)}. Of the filled ones: ${hows.map(hw => `${hw} ${pc(filled.filter(r => r.how === hw).length, filled.length)} (average ${filled.some(r => r.how === hw) ? pct(avg(filled.filter(r => r.how === hw).map(r => r.ret!)), 2) : '–'})`).join(', ')}. Average over every filled trade: ${rr(filled.map(r => r.ret!))}.`, '')
    // one setting at a time: earlier days and later days
    const names = labFeatures(rows[0]).map(f => f[0])
    const tr = filled.filter(r => r.day < cut), te = filled.filter(r => r.day >= cut)
    const one: (string | number)[][] = []
    names.forEach((nm, i) => {
      const a = tr.filter(r => labFeatures(r)[i][1]).map(r => r.ret!), b = te.filter(r => labFeatures(r)[i][1]).map(r => r.ret!)
      const all = rows.filter(r => labFeatures(r)[i][1])
      if (a.length + b.length < 30) return
      one.push([nm, pc(all.filter(r => r.ret !== null).length, all.length), a.length.toLocaleString('en-GB'), rr(a), b.length.toLocaleString('en-GB'), rr(b)])
    })
    L.push('One setting at a time (every filled trade with that setting, whatever the others were):', '',
      table(['Setting', 'Entry filled', 'Earlier days: trades', 'Return', 'Later days: trades', 'Return'], one), '')
    // the model: all settings together, learned on the earlier days, ranked on the later days
    if (tr.length >= 300 && te.length >= 100) {
      const X = (r: LabRow) => [1, ...labFeatures(r).map(f => f[1] ? 1 : 0)]
      const w = ridgeFit(tr.map(X), tr.map(r => Math.max(-1, Math.min(1, r.ret!))), 20)
      const pred = (r: LabRow) => X(r).reduce((q, x, i) => q + x * w[i], 0)
      const sorted = te.map(r => ({ r, p: pred(r) })).sort((a, b) => b.p - a.p)
      const q = Math.max(1, Math.floor(sorted.length / 5))
      const qrows: (string | number)[][] = []
      for (let k = 0; k < 5; k++) { const sl = sorted.slice(k * q, k === 4 ? sorted.length : (k + 1) * q); qrows.push([['Top fifth (model likes most)', '2nd fifth', 'Middle fifth', '4th fifth', 'Bottom fifth'][k], sl.length.toLocaleString('en-GB'), pct(avg(sl.map(x => x.p)), 2), rr(sl.map(x => x.r.ret!))]) }
      L.push('**All settings together.** A model (ridge regression) learns the return of a filled trade from every setting and market condition at once, on the earlier days only. Then the later days\' trades are ranked by what it predicts. If it has found something real, the top fifth should make money on days it never saw; if every fifth looks the same, the settings don\'t matter and there\'s no edge to find here.', '',
        table(['Later days, ranked by the model', 'Trades', 'Model predicted', 'Actually returned'], qrows), '')
      const top = names.map((nm, i) => ({ nm, w: w[i + 1] })).sort((a, b) => b.w - a.w)
      L.push(`What the model leans on (change in expected return, in points, against the average): most helpful ${top.slice(0, 5).map(t => `${t.nm} ${sgn1(t.w * 100, 2)}`).join(', ')}; most harmful ${top.slice(-5).reverse().map(t => `${t.nm} ${sgn1(t.w * 100, 2)}`).join(', ')}.`, '')
    }
  }
  L.push('Treat this as a search, not a result: a setting that pays on the later days is a candidate, to be confirmed on new recordings (and, if you choose, with real orders at minimum stakes) before any money goes on it.', '')
  return L
}

// Quoting both sides of a one-tick spread, by time and by how much the price moved in the previous 10 minutes.
function quotingLines(Q: Map<string, { quotes: number; both: number; one: number; oneRet: number[]; perQuote: number[] }>, qTraded: number): string[] {
  const L = ['', '### Offering prices on both sides (market making)', '',
    'The trade you described: never take a price, offer on both sides and wait. At each minute from 60 to 2 before the off, for a top-six runner priced 1.5 to 15 with a one-tick spread: offer to back at the best lay price and offer to lay at the best back price, each at the back of the queue already waiting there, for up to 5 minutes. **Both filled**: you earn the one-tick spread. **One filled**: you\'re left holding a position (the risk: orders tend to fill just as the price moves against you); it\'s closed at the price on offer if the price moves 2 ticks against you, or after 5 minutes. Returns are per £1 after commission, averaged over every quote (a quote where nothing filled counts as 0).',
    '', `Fills judged three ways. **Through**: the price moved past your order, so everyone ahead of you and you were matched (cautious). **Queue**: the money traded at your price since you joined at least equals the queue that was ahead of you (needs the recorder's traded-money data; ${qTraded.toLocaleString('en-GB')} quotes had it). **Estimate**: the money waiting at your price that disappeared while the last trade was at your price is counted as matched; once that covers the queue ahead of you (plus your £2), you're filled. Some of it may be cancellations, and money that joins behind you hides some matching, so it's an estimate between through and touch. **Touch**: anything traded at your price, as if you were first in the queue (the best case). "Quiet" is 0 to 2 ticks of movement in the previous 10 minutes, "normal" 3 to 6, "busy" 7+.`, '']
  const rows: (string | number)[][] = []
  for (const band of ['60 to 30 min', '30 to 10 min', '10 to 2 min']) for (const quiet of ['quiet', 'normal', 'busy']) {
    const th = Q.get(`${band}|${quiet}|through`), qu = Q.get(`${band}|${quiet}|queue`), es = Q.get(`${band}|${quiet}|estimate`), to = Q.get(`${band}|${quiet}|touch`)
    if (!th?.quotes) continue
    const per = (c?: typeof th) => c?.quotes ? `${pct(avg(c.perQuote), 2)}${c.quotes > 2 ? ` (p ${pfmt(pOf(tStat(c.perQuote)))})` : ''}` : '–'
    const fills = (c?: typeof th) => c?.quotes ? `${Math.round(c.both / c.quotes * 100)}% / ${Math.round(c.one / c.quotes * 100)}%` : '–'
    rows.push([`${band}, ${quiet}`, th.quotes.toLocaleString('en-GB'), fills(th), per(th), th.oneRet.length ? pct(avg(th.oneRet), 2) : '–', fills(es), per(es), es?.oneRet.length ? pct(avg(es.oneRet), 2) : '–', fills(qu), per(qu), fills(to), per(to)])
  }
  L.push(rows.length ? table(['When, how busy', 'Quotes', 'Through: both / one filled', 'Through: return per quote', 'Through: when only one filled', 'Estimate: both / one filled', 'Estimate: return per quote', 'Estimate: when only one filled', 'Queue: both / one filled', 'Queue: return per quote', 'Touch: both / one filled', 'Touch: return per quote'], rows) : 'No quotes yet.', '')
  L.push('How to read it: a row worth trading would show a positive return under **queue** or **estimate** (better still, **through**), not just under touch. If only touch pays, the profit depends on being first in the queue, which you usually won\'t be. The "when only one filled" column is the adverse-selection cost: how much the trades that went wrong lose.', '')
  return L
}

// ------------------------------------------------------------------ football on your recordings (real back and lay prices)
// Four tests of where an edge could come from when the market prices goals well on average:
//   1. lines out of step before kick-off (Over/Under 1.5, 2.5, 3.5 and Correct Score against the Match Odds grid)
//   2. overshoot after a goal (does the reopened market overprice more goals?)
//   3. time decay by game state (is the price right at each stage and score situation?)
//   4. offering in play between goals (selling gamma as a market maker), with fills judged three ways
type FRow = [number, number | null, number, number | null, number, number | null, unknown?]
type FSnapR = { at: number; inplay: boolean; rs: Map<number, FRow> }
type FMkt = { market_id: string; market_type: string; event_id: string | null; event: string; start_at: string; off_at: string; runners: { id: number; name: string }[] | null; winners: number[] | null; archived_at: string | null }
// chance of each total number of goals from two goal rates (Poisson, Dixon-Coles correction for low scores)
function goalTotals(lh: number, la: number, rho = -0.1): number[] {
  const P = new Array(13).fill(0)
  const pois = (k: number, l: number) => { let p = Math.exp(-l); for (let i = 1; i <= k; i++) p *= l / i; return p }
  let Z = 0
  for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10; j++) {
    let p = pois(i, lh) * pois(j, la)
    if (i === 0 && j === 0) p *= 1 - lh * la * rho
    else if (i === 0 && j === 1) p *= 1 + lh * rho
    else if (i === 1 && j === 0) p *= 1 + la * rho
    else if (i === 1 && j === 1) p *= 1 - rho
    P[Math.min(12, i + j)] += p; Z += p
  }
  return P.map(x => x / Z)
}
async function footballRecordings(db: SupabaseClient): Promise<string[]> {
  const L = ['', '## Football on your recordings (real back and lay prices)', '']
  const since = new Date(Date.now() - 120 * 86_400_000).toISOString()
  const types = ['MATCH_ODDS', 'OVER_UNDER_15', 'OVER_UNDER_25', 'OVER_UNDER_35', 'CORRECT_SCORE']
  const markets: FMkt[] = []
  for (let i = 0; ; i += 1000) {
    const { data, error } = await db.from('bf_markets').select('market_id, market_type, event_id, event, start_at, off_at, runners, winners, archived_at').eq('sport', 'football').in('market_type', types).not('status', 'is', null).not('off_at', 'is', null).gte('start_at', since).order('start_at').range(i, i + 999)
    if (error) throw new Error(error.message)
    markets.push(...((data ?? []) as FMkt[]))
    if (!data || data.length < 1000) break
  }
  const events = new Map<string, Map<string, FMkt>>()
  for (const m of markets) { const k = m.event_id ?? m.event + m.start_at; const e = events.get(k) ?? new Map(); e.set(m.market_type, m); events.set(k, e) }
  const withMO = [...events.values()].filter(e => e.has('MATCH_ODDS') && e.has('OVER_UNDER_25'))
  if (withMO.length < 30) { L.push(`Only ${withMO.length} settled matches with Match Odds and Over/Under 2.5 recorded so far; this section fills in as the recorder builds up.`); return L }
  // snapshots, day by day (database, or the archive file once moved there)
  const byDay = new Map<string, FMkt[]>()
  for (const m of markets) { const d = m.start_at.slice(0, 10); byDay.set(d, [...(byDay.get(d) ?? []), m]) }
  const snaps = new Map<string, FSnapR[]>()
  const add = (sn: { market_id: string; at: string; inplay?: boolean; runners: FRow[] }) => { const a = snaps.get(sn.market_id) ?? []; a.push({ at: Date.parse(sn.at), inplay: !!sn.inplay, rs: new Map(sn.runners.map(r => [r[0], r])) }); snaps.set(sn.market_id, a) }
  for (const [day, ms] of byDay) {
    if (ms.some(m => m.archived_at)) {
      const { data } = await db.storage.from('betfair-archive').download(`${day}.json.gz`)
      if (data) { const want = new Set(ms.map(m => m.market_id)); const j = JSON.parse(zlib.gunzipSync(Buffer.from(await data.arrayBuffer())).toString('utf8')) as { snaps: { market_id: string; at: string; inplay?: boolean; runners: FRow[] }[] }; for (const sn of j.snaps) if (want.has(sn.market_id)) add(sn) }
    }
    const live = ms.filter(m => !m.archived_at).map(m => m.market_id)
    for (let i = 0; i < live.length; i += 10) for (let p = 0; ; p += 1000) {
      const { data } = await db.from('bf_snaps').select('market_id, at, inplay, runners').in('market_id', live.slice(i, i + 10)).order('market_id').order('at').range(p, p + 999)
      for (const sn of (data ?? []) as { market_id: string; at: string; inplay?: boolean; runners: FRow[] }[]) add(sn)
      if (!data || data.length < 1000) break
    }
  }
  for (const a of snaps.values()) a.sort((x, y) => x.at - y.at)
  const midOf = (r?: FRow) => r ? (r[1] && r[3] ? ladderMid(r[1], r[3]) : r[5]) : null
  // the snapshot nearest a moment (within `tol` ms), optionally only before kick-off / only in play
  const near = (id: string, t: number, tol: number, pre?: boolean) => { let best: FSnapR | null = null; for (const s of snaps.get(id) ?? []) { if (pre !== undefined && s.inplay === pre) continue; if (Math.abs(s.at - t) <= tol && (!best || Math.abs(s.at - t) < Math.abs(best.at - t))) best = s } return best }
  // chances of every runner at a snapshot (from the real midpoint), normalised; null if a price is missing or the book is broken
  const chances = (m: FMkt, s: FSnapR | null) => {
    if (!s || !m.runners) return null
    const raw = m.runners.map(r => { const v = midOf(s.rs.get(r.id)); return v && v > 1 ? 1 / v : 0 })
    const book = raw.reduce((a, b) => a + b, 0)
    if (m.market_type !== 'CORRECT_SCORE' && (raw.some(x => !x) || book < 0.95 || book > 1.1)) return null
    if (m.market_type === 'CORRECT_SCORE' && (book < 0.9 || book > 1.25)) return null
    return new Map(m.runners.map((r, i) => [r.id, raw[i] / book]))
  }
  const backRet = (inP: number, outP: number) => { const g = inP / outP - 1; return g > 0 ? g * (1 - C) : g }
  const layRet = (inP: number, outP: number) => { const g = 1 - inP / outP; return g > 0 ? g * (1 - C) : g }
  const runToEnd = (price: number, won: boolean) => won ? (price - 1) * (1 - C) : -1
  const rr = (xs: number[]) => xs.length ? `${pct(avg(xs), 2)}${xs.length > 2 ? ` (p ${pfmt(pOf(tStat(xs)))})` : ''}` : '–'
  L.push(`${withMO.length.toLocaleString('en-GB')} settled matches recorded since ${markets[0].start_at.slice(0, 10)} with Match Odds and Over/Under 2.5 (and, before kick-off, Over/Under 1.5 and 3.5 and Correct Score where the match has them). Chances come from the middle of the back and lay prices, always a real ladder price; trades use the real best back and lay on offer (delayed on the free key). Early readings: no separate test period yet.`, '')

  // ---------------------------------------------------------------- 1. lines out of step before kick-off
  {
    type LineObs = { line: string; gap: number; closed: number | null; ret: number | null; retOffer: number | null }
    const obs: LineObs[] = []
    for (const e of withMO) {
      const mo = e.get('MATCH_ODDS')!, off = Date.parse(mo.off_at)
      const t10 = off - 10 * 60_000, t1 = off - 60_000
      const s10 = near(mo.market_id, t10, 90_000, true), c10 = chances(mo, s10)
      if (!c10 || !mo.runners || mo.runners.length !== 3) continue
      const draw = mo.runners.find(r => /draw/i.test(r.name))
      const [home, away] = mo.runners.filter(r => r !== draw)
      if (!draw || !home || !away) continue
      const g = solveGrid(c10.get(home.id)!, c10.get(away.id)!)
      if (!g) continue
      const tot = goalTotals(g.lh, g.la)
      const pOver = (n: number) => tot.slice(n + 1).reduce((a, b) => a + b, 0)        // more than n goals
      // Correct Score's view of 3+ goals, as a check on the Over/Under 2.5 market
      const cs = e.get('CORRECT_SCORE'), cc = cs ? chances(cs, near(cs.market_id, t10, 90_000, true)) : null
      let csOver: number | null = null
      if (cs && cc && cs.runners) { let s = 0; for (const r of cs.runners) { const m = /(\d+)\s*-\s*(\d+)/.exec(r.name); if (m ? +m[1] + +m[2] > 2 : /any other/i.test(r.name)) s += cc.get(r.id) ?? 0 } csOver = s }
      for (const [code, n] of [['OVER_UNDER_15', 1], ['OVER_UNDER_25', 2], ['OVER_UNDER_35', 3]] as const) {
        const ou = e.get(code)
        if (!ou?.runners || !ou.winners) continue
        const over = ou.runners.find(r => /over/i.test(r.name)), under = ou.runners.find(r => /under/i.test(r.name))
        if (!over || !under) continue
        const sA = near(ou.market_id, t10, 90_000, true), cA = chances(ou, sA), sB = near(ou.market_id, t1, 45_000, true), cB = chances(ou, sB)
        if (!sA || !cA) continue
        for (const [label, mdl] of [[`Over/Under ${n}.5 against the Match Odds grid`, pOver(n)], ...(n === 2 && csOver !== null ? [['Over/Under 2.5 against Correct Score', csOver] as const] : [])] as const) {
          const mk = cA.get(over.id)!, gap = mk - mdl                                      // + = the line rates Over higher than the other market
          const closed = cB ? ((cB.get(over.id)! - mk) / -gap) : null                       // share of the gap closed by a minute before the off
          // let it run: back the side the other market prefers, at the best price on offer; offering = at the best lay price, filled if
          // the price on offer reaches it before kick-off
          const side = gap > 0 ? under : over, won = ou.winners.includes(side.id), r0 = sA.rs.get(side.id)
          let ret: number | null = null, retOffer: number | null = null
          if (r0?.[1]) ret = runToEnd(r0[1], won)
          if (r0?.[3]) { const want = r0[3]; if ((snaps.get(ou.market_id) ?? []).some(s => !s.inplay && s.at > sA.at && s.at < off && (s.rs.get(side.id)?.[1] ?? 0) >= want)) retOffer = runToEnd(want, won) }
          obs.push({ line: label, gap, closed: Number.isFinite(closed ?? NaN) ? closed : null, ret, retOffer })
        }
      }
    }
    L.push('### 1. Lines out of step before kick-off', '',
      'Every football market is a slice of the final score. The Match Odds price fixes two goal rates (a Poisson score grid with the Dixon-Coles low-score correction), which give a fair chance for each Over/Under line; Correct Score gives its own chance of 3+ goals. Ten minutes before kick-off, where a line disagrees with the other market: does the gap close by a minute before the off (a trade), and does backing the side the other market prefers pay if you let it run? "Gap" is the line\'s chance of Over minus the other market\'s, in points. Taking: the best price on offer. Offering: at the best lay price, counted only if the price on offer reached it before kick-off.', '')
    const rows: (string | number)[][] = []
    for (const line of [...new Set(obs.map(o => o.line))]) for (const [lab, lo, hi] of [['gap under 2 points', 0, 0.02], ['2 to 4 points', 0.02, 0.04], ['4+ points', 0.04, 1]] as const) {
      const xs = obs.filter(o => o.line === line && Math.abs(o.gap) >= lo && Math.abs(o.gap) < hi)
      if (!xs.length) continue
      const cl = xs.map(o => o.closed).filter((x): x is number => x !== null)
      rows.push([`${line}, ${lab}`, xs.length.toLocaleString('en-GB'), (avg(xs.map(o => Math.abs(o.gap))) * 100).toFixed(1), cl.length ? `${Math.round(avg(cl.map(x => Math.max(-2, Math.min(2, x)))) * 100)}%` : '–', rr(xs.map(o => o.ret).filter((x): x is number => x !== null)), rr(xs.map(o => o.retOffer).filter((x): x is number => x !== null))])
    }
    L.push(rows.length ? table(['Line, size of gap', 'Matches', 'Average gap (points)', 'Gap closed by the off', 'Back the other market\'s side, taking: return', 'Offering: return'], rows) : 'Not enough matches with these markets yet.', '')
  }

  // ---------------------------------------------------------------- in-play series per match (Over/Under 2.5 and Match Odds, minute by minute)
  type IP = { ou: FMkt; mo: FMkt; off: number; overId: number; underId: number; home: number; away: number; overWon: boolean; perMin: Map<number, { o?: FRow; u?: FRow; h?: FRow; a?: FRow }>; goals: { k: number; side: 'home' | 'away' | null }[]; preFav: 'home' | 'away' | null }
  const ips: IP[] = []
  for (const e of withMO) {
    const ou = e.get('OVER_UNDER_25')!, mo = e.get('MATCH_ODDS')!
    if (!ou.runners || !mo.runners || !ou.winners) continue
    const overId = ou.runners.find(r => /over/i.test(r.name))?.id, underId = ou.runners.find(r => /under/i.test(r.name))?.id
    const draw = mo.runners.find(r => /draw/i.test(r.name))?.id
    const nonDraw = mo.runners.filter(r => r.id !== draw).map(r => r.id)
    if (overId === undefined || underId === undefined || nonDraw.length !== 2) continue
    const off = Date.parse(ou.off_at)
    const perMin = new Map<number, { o?: FRow; u?: FRow; h?: FRow; a?: FRow }>()
    for (const s of snaps.get(ou.market_id) ?? []) if (s.inplay) { const k = Math.round((s.at - off) / 60_000); const c = perMin.get(k) ?? {}; c.o = s.rs.get(overId); c.u = s.rs.get(underId); perMin.set(k, c) }
    for (const s of snaps.get(mo.market_id) ?? []) if (s.inplay) { const k = Math.round((s.at - off) / 60_000); const c = perMin.get(k) ?? {}; c.h = s.rs.get(nonDraw[0]); c.a = s.rs.get(nonDraw[1]); perMin.set(k, c) }
    if (perMin.size < 30) continue
    const pre = chances(mo, near(mo.market_id, off - 60_000, 120_000, true))
    const preFav = pre ? (pre.get(nonDraw[0])! > pre.get(nonDraw[1])! + 0.05 ? 'home' : pre.get(nonDraw[1])! > pre.get(nonDraw[0])! + 0.05 ? 'away' : null) : null
    // goals: the Over's chance jumps 12+ points within a minute (goals 1 and 2; a 3rd goal settles the market); who scored: whose Match Odds price shortened
    const preOu = chances(ou, near(ou.market_id, off - 60_000, 120_000, true))
    let last = preOu?.get(overId) ?? 0, lastH = pre?.get(nonDraw[0]) ?? 0, lastA = pre?.get(nonDraw[1]) ?? 0
    const goals: IP['goals'] = []
    for (let k = 1; k <= 130; k++) {
      const c = perMin.get(k); if (!c) continue
      const o = midOf(c.o), h = midOf(c.h), a = midOf(c.a)
      const ch = o ? 1 / o : null
      if (ch !== null && ch - last >= 0.12 && goals.length < 2) { const dh = h ? 1 / h - lastH : 0, da = a ? 1 / a - lastA : 0; goals.push({ k, side: dh > da + 0.05 ? 'home' : da > dh + 0.05 ? 'away' : null }) }
      if (ch !== null) last = ch
      if (h) lastH = 1 / h; if (a) lastA = 1 / a
    }
    ips.push({ ou, mo, off, overId, underId, home: nonDraw[0], away: nonDraw[1], overWon: ou.winners.includes(overId), perMin, goals, preFav })
  }
  const at = (ip: IP, k: number) => { for (let j = k; j >= k - 2; j--) { const c = ip.perMin.get(j); if (c?.o && c.u) return { k: j, ...c } } return null }
  const ouChance = (c: { o?: FRow; u?: FRow } | null) => { const o = midOf(c?.o), u = midOf(c?.u); if (!o || !u) return null; const b = 1 / o + 1 / u; return b < 0.92 || b > 1.1 ? null : (1 / o) / b }
  const goalsBy = (ip: IP, k: number) => ip.goals.filter(g => g.k <= k).length
  L.push(`In play: ${ips.length.toLocaleString('en-GB')} matches with minute-by-minute Over/Under 2.5 and Match Odds prices. Goals are worked out from the prices (the Over's chance jumping 12+ points within a minute), so only the first two goals are seen; a third settles the market. Prices in play are delayed on the free key, and goal times are to the nearest minute.`, '')

  // ---------------------------------------------------------------- 2. overshoot after a goal
  {
    const rows: (string | number)[][] = []
    for (const which of [1, 2]) {
      const rateChg: number[] = [], take: number[] = [], offer: number[] = [], noGoalTake: number[] = []
      let n = 0
      for (const ip of ips) {
        const g = ip.goals[which - 1]
        if (!g || g.k > 80) continue
        const next = ip.goals[which]
        const a0 = at(ip, g.k + 1), a5 = at(ip, g.k + 6)
        if (!a0 || !a5 || (next && next.k <= a5.k)) continue
        const p0 = ouChance(a0), p5 = ouChance(a5)
        if (p0 === null || p5 === null) continue
        n++
        const need = 3 - which
        const left = (k: number) => Math.max(5, 95 - playAt(k))
        rateChg.push(impliedRate(need, p5) * 90 / left(a5.k) - impliedRate(need, p0) * 90 / left(a0.k))
        // the trade: back Under as soon as you can after the reopen, close 5 minutes later
        if (a0.u?.[1] && a5.u?.[3]) take.push(backRet(a0.u[1], a5.u[3]))
        if (a0.u?.[3]) { const want = a0.u[3]; let filled = false; for (let j = a0.k + 1; j <= a0.k + 3; j++) { const c = ip.perMin.get(j); if ((c?.u?.[1] ?? 0) >= want) { filled = true; break } } if (filled && a5.u?.[3]) offer.push(backRet(want, a5.u[3])) }
      }
      // baseline: back Under at minute 30 and 60 with no goal in the last 10 minutes, close 5 later
      for (const ip of ips) for (const k of [30, 60]) {
        if (goalsBy(ip, k) !== which - 1 || ip.goals.some(g => g.k > k - 10 && g.k <= k + 5)) continue
        const a0 = at(ip, k), a5 = at(ip, k + 5)
        if (a0?.u?.[1] && a5?.u?.[3]) noGoalTake.push(backRet(a0.u[1], a5.u[3]))
      }
      rows.push([which === 1 ? 'After the first goal' : 'After the second goal', n.toLocaleString('en-GB'), rateChg.length ? sgn1(avg(rateChg), 2) : '–', rr(take), rr(offer), rr(noGoalTake)])
    }
    L.push('### 2. Overshoot after a goal', '',
      'When the market reopens after a goal, are the first prices too keen on more goals? For each of the first two goals (before minute 80, no further goal in the next 5 minutes): the implied goal rate (goals per 90 left) a minute after the goal against 5 minutes later. A fall means the reopened market overpriced goals. The trade: back Under at the first price after the reopen and close 5 minutes later. The last column is the same trade at a quiet moment with the same number of goals, so you can see how much is ordinary time decay.', '',
      table(['Goal', 'Goals', 'Implied goal rate, next 5 min (change per 90)', 'Back Under, taking: return', 'Offering: return', 'Same trade, quiet moment: return'], rows), '')
  }

  // ---------------------------------------------------------------- 3. time decay by game state
  {
    const states: { name: string; test: (ip: IP, k: number) => boolean; ks: number[] }[] = [
      { name: '0 goals, 20 to 30 min', test: (ip, k) => goalsBy(ip, k) === 0, ks: [25] },
      { name: '0 goals at half-time (45 min)', test: (ip, k) => goalsBy(ip, k) === 0, ks: [50] },
      { name: '0 goals, 60 to 70 min', test: (ip, k) => goalsBy(ip, k) === 0, ks: [80] },
      { name: '1 goal, 20 to 30 min', test: (ip, k) => goalsBy(ip, k) === 1, ks: [25] },
      { name: '1 goal at half-time', test: (ip, k) => goalsBy(ip, k) === 1, ks: [50] },
      { name: '1 goal, 60 to 70 min', test: (ip, k) => goalsBy(ip, k) === 1, ks: [80] },
      { name: '1 goal, the favourite behind, 60 to 70 min', test: (ip, k) => goalsBy(ip, k) === 1 && !!ip.preFav && ip.goals[0].side !== null && ip.goals[0].side !== ip.preFav, ks: [80] },
      { name: '2 goals, 60 to 70 min', test: (ip, k) => goalsBy(ip, k) === 2, ks: [80] },
      { name: '2 goals, 75 to 85 min', test: (ip, k) => goalsBy(ip, k) === 2, ks: [95] },
      { name: '2 goals, stoppage time (88+ min)', test: (ip, k) => goalsBy(ip, k) === 2, ks: [104] },
      { name: '1 goal, stoppage time (88+ min)', test: (ip, k) => goalsBy(ip, k) === 1, ks: [104] },
    ]
    const rows: (string | number)[][] = []
    for (const st of states) {
      const said: number[] = [], won: number[] = [], bo: number[] = [], bu: number[] = []
      for (const ip of ips) for (const k of st.ks) {
        if (!st.test(ip, k) || ip.goals.some(g => g.k > k - 3 && g.k <= k)) continue
        const a = at(ip, k), p = ouChance(a)
        if (!a || p === null) continue
        said.push(p); won.push(ip.overWon ? 1 : 0)
        if (a.o?.[1]) bo.push(runToEnd(a.o[1], ip.overWon))
        if (a.u?.[1]) bu.push(runToEnd(a.u[1], !ip.overWon))
      }
      if (said.length) rows.push([st.name, said.length.toLocaleString('en-GB'), `${(avg(said) * 100).toFixed(1)}%`, `${(avg(won) * 100).toFixed(1)}%`, rr(bo), rr(bu)])
    }
    L.push('### 3. Time decay by game state', '',
      'Is the Over 2.5 price right at each stage of a match? For each state (clock minutes from kick-off; half-time adds about 15), what the market said the chance of 3+ goals was, how often it happened, and what backing Over (buying gamma) or Under (selling gamma) at the best price on offer returned if left to the end. Where the market is consistently too high or too low in one state, that tells you when to sell gamma and when to buy it.', '',
      rows.length ? table(['State', 'Matches', 'Market says Over', 'Actually Over', 'Back Over (buy gamma): return', 'Back Under (sell gamma): return'], rows) : 'Not enough matches yet.', '')
  }

  // ---------------------------------------------------------------- 4. offering in play between goals
  {
    const Q = new Map<string, { quotes: number; both: number; one: number; oneRet: number[]; perQuote: number[] }>()
    const cell = (k: string) => { let c = Q.get(k); if (!c) Q.set(k, c = { quotes: 0, both: 0, one: 0, oneRet: [], perQuote: [] }); return c }
    for (const ip of ips) for (let k = 5; k <= 100; k += 6) {
      if (ip.goals.some(g => g.k > k - 4 && g.k <= k) || goalsBy(ip, k) >= 2) continue
      const a = at(ip, k)
      const PB = a?.u?.[1], PL = a?.u?.[3]
      if (!a || !PB || !PL || ticksBetween(PB, PL) !== 1 || PB < 1.05 || PB > 10) continue
      const half = k <= 47 ? 'first half' : 'second half'
      for (const model of ['through', 'estimate', 'touch'] as const) {
        let bF = false, lF = false, ret: number | null = null, cumB = 0, cumL = 0, prev = a.u, endU: FRow | undefined = a.u
        for (let j = a.k + 1; j <= a.k + 5; j++) {
          const c = ip.perMin.get(j), u = c?.u
          if (!u) continue
          endU = u
          const goal = ip.goals.some(g => g.k === j)
          if (model === 'estimate') { if (u[5] === PL && prev?.[3] === PL && u[3] === PL && prev[4] > u[4]) cumB += prev[4] - u[4]; if (u[5] === PB && prev?.[1] === PB && u[1] === PB && prev[2] > u[2]) cumL += prev[2] - u[2] }
          prev = u
          // a goal suspends the market: unmatched orders are cancelled, a one-sided position takes the new price
          if (goal) { if (bF !== lF) ret = bF ? (u[3] ? backRet(PL, u[3]) : -0.5) : (u[1] ? layRet(PB, u[1]) : -0.5); break }
          if (!bF) bF = (u[1] ?? 0) >= PL || (model === 'estimate' && cumB >= a.u![4] + 2) || (model === 'touch' && u[5] === PL)
          if (!lF) lF = (!!u[3] && u[3] <= PB) || (model === 'estimate' && cumL >= a.u![2] + 2) || (model === 'touch' && u[5] === PB)
          if (bF && lF) { ret = backRet(PL, PB); break }
        }
        if (ret === null && bF !== lF) ret = bF ? (endU?.[3] ? backRet(PL, endU[3]) : 0) : (endU?.[1] ? layRet(PB, endU[1]) : 0)
        const c = cell(`${half}|${model}`)
        c.quotes++
        if (bF && lF) c.both++; else if (bF || lF) { c.one++; if (ret !== null) c.oneRet.push(ret) }
        c.perQuote.push(ret ?? 0)
      }
    }
    const rows: (string | number)[][] = []
    for (const half of ['first half', 'second half']) {
      const g = (m: string) => Q.get(`${half}|${m}`)
      const th = g('through'), es = g('estimate'), to = g('touch')
      if (!th?.quotes) continue
      const f = (c?: typeof th) => c?.quotes ? `${Math.round(c.both / c.quotes * 100)}% / ${Math.round(c.one / c.quotes * 100)}%` : '–'
      const pq = (c?: typeof th) => c?.quotes ? rr(c.perQuote) : '–'
      rows.push([half, th.quotes.toLocaleString('en-GB'), f(th), pq(th), th.oneRet.length ? pct(avg(th.oneRet), 2) : '–', f(es), pq(es), f(to), pq(to)])
    }
    L.push('### 4. Offering in play between goals (market making on Under 2.5)', '',
      'Every 6 minutes in play, with no goal in the last 4 minutes and a one-tick spread on Under 2.5: offer to back Under at the best lay price and offer to lay it at the best back price, for up to 5 minutes. Both filled: you earn the spread. One filled: you hold a position, closed at the price on offer after 5 minutes, or at the reopened price if a goal comes (a goal cancels the unmatched order). Fills judged as in the racing test: through (cautious), estimate (money waiting at your price that vanished while trades were there) and touch (best case). Prices are only recorded once a minute in play, so fills are rough. Returns per £1 per quote, after commission.', '',
      rows.length ? table(['Half', 'Quotes', 'Through: both / one filled', 'Through: return per quote', 'Through: when only one filled', 'Estimate: both / one filled', 'Estimate: return per quote', 'Touch: both / one filled', 'Touch: return per quote'], rows) : 'Not enough in-play prices yet.', '')
  }
  return L
}

// Volatility and option ideas checked on the recorder's real back and lay prices: how much prices really move,
// whether the barrier formula holds, how often moves are jumps, whether jumps carry on, and whether stability lasts.
type RecVol = {
  bands: { hi: number; lo: number; mid: number[]; ltp: number[]; revMid: number[]; revLtp: number[] }[]
  fc: { mid: [number, number][]; ltp: [number, number][] }
  barrier: { m: number; mid: number[]; ltp: number[] }[]
  z: { mid: number[]; ltp: number[] }
  jumps: { when: 'early' | 'late'; dir: 'short' | 'drift'; n: number; cont: number[]; followTake: number[]; fadeTake: number[]; followOffer: number[]; fadeOffer: number[]; tried: number }[]
  stab: Record<string, number[]>
}
function recordedVolatilityLines(V: RecVol): string[] {
  const L: string[] = ['', '### Volatility and option ideas on real prices', '',
    'The same questions as the history sections, answered with the recorder\'s real back and lay prices (the midpoint is always a real ladder price), minute by minute, for the top six runners 30 minutes before the off. Each check also runs on the last traded price, so you can see how much of the "volatility" in the history files was just trades landing on the back side, then the lay side.', '']
  const pc = (a: number, b: number) => b ? `${(a / b * 100).toFixed(1)}%` : '–'
  const corr = (xy: [number, number][]) => { if (xy.length < 10) return NaN; const mx = avg(xy.map(p => p[0])), my = avg(xy.map(p => p[1])); let sxy = 0, sxx = 0, syy = 0; for (const [x, y] of xy) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; syy += (y - my) ** 2 } return sxx && syy ? sxy / Math.sqrt(sxx * syy) : NaN }
  L.push('**1. How much prices really move.** Ticks per minute on the real midpoint against the last traded price, and how often a move is reversed the very next minute. A last traded price that keeps flipping back is bouncing across the spread, not moving.', '',
    table(['Time before the off', 'Minutes', 'Ticks a minute: real midpoint', 'Ticks a minute: last traded', 'Reversed next minute: midpoint', 'Reversed next minute: last traded'],
      V.bands.map(b => [b.lo === 0 ? 'last 5 min' : `${b.hi} to ${b.lo} min`, b.mid.length.toLocaleString('en-GB'), b.mid.length ? avg(b.mid).toFixed(2) : '–', b.ltp.length ? avg(b.ltp).toFixed(2) : '–', pc(b.revMid[1], b.revMid[0]), pc(b.revLtp[1], b.revLtp[0])])), '')
  const cm = corr(V.fc.mid), cl = corr(V.fc.ltp)
  L.push(`**2. Can volatility be forecast?** Correlation between ticks moved in the last 10 minutes and the next 10 (40, 30 and 20 minutes out): real midpoint ${Number.isNaN(cm) ? '–' : cm.toFixed(2)} (${V.fc.mid.length.toLocaleString('en-GB')} checks), last traded ${Number.isNaN(cl) ? '–' : cl.toFixed(2)}. Higher means a busy market tends to stay busy, which is what any volatility trade relies on.`, '')
  L.push('**3. The barrier formula on real prices.** For a level 1, 1.5 or 2 "usual moves" (σ√10, σ from the last 10 minutes) away, the formula 2(1 − Φ) gives the chance of touching it within 10 minutes. Checked every minute, not continuously, so the formula should slightly overstate. If real prices touch far more often, moves come in jumps; if only the last traded price does, the extra touches were the spread.', '',
    table(['Level', 'Formula says', 'Touched: real midpoint', 'Touched: last traded', 'Checks (midpoint)'],
      V.barrier.map(b => [`${b.m} σ√10`, `${(2 * (1 - normCdf(b.m)) * 100).toFixed(1)}%`, pc(b.mid[1], b.mid[0]), pc(b.ltp[1], b.ltp[0]), b.mid[0].toLocaleString('en-GB')])), '')
  L.push(`**4. How often a minute's move is a jump.** Moves of 3 or more times the usual size (σ from the previous 10 minutes). A normal distribution gives 0.27% for 3σ and 0.006% for 4σ. Real midpoint: ${pc(V.z.mid[1], V.z.mid[0])} and ${pc(V.z.mid[2], V.z.mid[0])} of ${V.z.mid[0].toLocaleString('en-GB')} minutes. Last traded: ${pc(V.z.ltp[1], V.z.ltp[0])} and ${pc(V.z.ltp[2], V.z.ltp[0])}. (Flat spells, where σ is zero, are left out.)`, '')
  const r = (xs: number[]) => xs.length ? `${pct(avg(xs), 2)}${xs.length > 2 ? ` (p ${pfmt(pOf(tStat(xs)))})` : ''}` : '–'
  L.push('**5. Do jumps carry on? (buying volatility)** A jump: the real midpoint moves 3+ ticks and 3σ+ in one minute. You get on a minute later (the delayed key) and close 5 minutes after that. "Carried on" is the average further move in the jump\'s direction once you could get on. Follow = back a shortener or lay a drifter; fade = the opposite. Taking prices: the best price on offer. Offering: your order rests on your side of the spread for up to 3 minutes; the exit is offered the same way (taken if it hasn\'t filled 3 minutes later). Returns per £1 after commission; p is the chance of a return this good with no real edge.', '',
    table(['Jump', 'Jumps', 'Carried on (ticks)', 'Follow, taking', 'Fade, taking', 'Follow, offering', 'Fade, offering', 'Offers filled'],
      V.jumps.map(j => [`${j.dir === 'short' ? 'Shortened' : 'Drifted'}, ${j.when === 'early' ? '50 to 15 min out' : 'last 15 min'}`, j.n.toLocaleString('en-GB'), j.cont.length ? sgn1(avg(j.cont), 2) : '–', r(j.followTake), r(j.fadeTake), r(j.followOffer), r(j.fadeOffer), j.tried ? pc(j.followOffer.length + j.fadeOffer.length, 2 * j.tried) : '–'])), '')
  const names: Record<string, string> = { stable: 'Stable: range 3+ ticks, ended near where it started', between: 'In between', trending: 'Trending: moved most of its range one way', flat: 'Flat (under 2 ticks)' }
  L.push('**6. Does stability last? (selling volatility)** Each check sorted by how the real midpoint behaved over the previous 10 minutes; the columns show the next 10. Range trading only makes sense if stable markets stay in range more often than the rest.', '',
    table(['Last 10 minutes looked', 'Checks', 'Stayed in its range (±1 tick) next 10 min', 'Average move next 10 min (ticks)'],
      ['stable', 'between', 'trending', 'flat'].map(k => { const x = V.stab[k]; return [names[k], x[0].toLocaleString('en-GB'), pc(x[1], x[0]), x[0] ? (x[2] / x[0]).toFixed(1) : '–'] })), '')
  return L
}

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
  const fadeV = FADE_VARIANTS.map(() => ({ real: [] as number[], ltp: [] as number[], maker: [] as number[], tried: 0 }))
  // offering prices on the real book: to back, offer at the current best lay price (joining the backers waiting there);
  // it fills only if, within 3 minutes, someone is offering to lay at that price or bigger (the queue cleared).
  // Exits are offered the same way; if they don't fill, take the price 3 minutes later.
  const offerBack = (byM: Map<number, Map<number, Mid>>, id: number, t0: number) => { const at = byM.get(t0)?.get(id); if (!at?.lay) return null; for (let j = t0 - 1; j >= Math.max(0, t0 - 3); j--) { const v = byM.get(j)?.get(id); if (v?.back && v.back >= at.lay) return { j, price: at.lay } } return null }
  const offerLay = (byM: Map<number, Map<number, Mid>>, id: number, t0: number) => { const at = byM.get(t0)?.get(id); if (!at?.back) return null; for (let j = t0 - 1; j >= Math.max(0, t0 - 3); j--) { const v = byM.get(j)?.get(id); if (v?.lay && v.lay <= at.back) return { j, price: at.back } } return null }
  const exitLay = (byM: Map<number, Map<number, Mid>>, id: number, jx: number) => offerLay(byM, id, jx)?.price ?? byM.get(Math.max(0, jx - 3))?.get(id)?.lay ?? byM.get(jx)?.get(id)?.lay ?? null
  const exitBack = (byM: Map<number, Map<number, Mid>>, id: number, jx: number) => offerBack(byM, id, jx)?.price ?? byM.get(Math.max(0, jx - 3))?.get(id)?.back ?? byM.get(jx)?.get(id)?.back ?? null
  // range trades in stable markets: back at the top, lay at the bottom (stable judged on the midpoint)
  // drift fades split by knock-on or own news (chances from the midpoint of every runner)
  const driftCls = { knock: { taker: [] as number[], maker: [] as number[], n: 0 }, mixed: { taker: [] as number[], maker: [] as number[], n: 0 }, own: { taker: [] as number[], maker: [] as number[], n: 0 } }
  const rangeR = { top: { real: [] as number[], ltp: [] as number[], maker: [] as number[], tried: 0 }, bottom: { real: [] as number[], ltp: [] as number[], maker: [] as number[], tried: 0 } }
  // quoting both sides (market making): see the block at the end of the race loop
  const Q = new Map<string, { quotes: number; both: number; one: number; oneRet: number[]; perQuote: number[] }>()
  const qCell = (k: string) => { let c = Q.get(k); if (!c) Q.set(k, c = { quotes: 0, both: 0, one: 0, oneRet: [], perQuote: [] }); return c }
  let qTraded = 0
  // signal and noise: each top-six runner's last 10 minutes on a 5-second grid (see noiseLines)
  const NS: NoiseSeries[] = []
  // the slow noise band: the same idea over minutes instead of seconds (see slowBandLines)
  const SB = new Map<string, { loose: number[]; strict: number[]; tried: number }>()
  // the random-order experiment: thousands of offers with every setting chosen at random (see labLines)
  const LAB: LabRow[] = []
  // the chance of a resting order filling, by when, how busy, where it sits and how fills are judged
  const F = new Map<string, { n: number; within: number[]; after: number[]; missed: number[] }>()
  const fCell = (k: string) => { let c = F.get(k); if (!c) F.set(k, c = { n: 0, within: [0, 0, 0, 0], after: [], missed: [] }); return c }
  // volatility and option checks on real prices (see the block at the end of the race loop)
  const V = {
    bands: [[60, 45], [45, 30], [30, 15], [15, 5], [5, 0]].map(([hi, lo]) => ({ hi, lo, mid: [] as number[], ltp: [] as number[], revMid: [0, 0], revLtp: [0, 0] })),
    fc: { mid: [] as [number, number][], ltp: [] as [number, number][] },
    barrier: [1, 1.5, 2].map(m => ({ m, mid: [0, 0], ltp: [0, 0] })),
    z: { mid: [0, 0, 0], ltp: [0, 0, 0] },                                     // minutes, 3σ+ moves, 4σ+ moves
    jumps: (['early', 'late'] as const).flatMap(when => (['short', 'drift'] as const).map(dir => ({ when, dir, n: 0, cont: [] as number[], followTake: [] as number[], fadeTake: [] as number[], followOffer: [] as number[], fadeOffer: [] as number[], tried: 0 }))),
    stab: { stable: [0, 0, 0], between: [0, 0, 0], trending: [0, 0, 0], flat: [0, 0, 0] } as Record<string, number[]>,   // checks, stayed in range, total move
  }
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
            // offering instead: back at the best lay a minute after the signal, out by offering to lay after the hold
            fadeV[vi].tried++
            const fin = offerBack(byMin, id, t - 1)
            if (fin) { const xp = exitLay(byMin, id, Math.max(0, fin.j - v.hold)); if (xp) { const g = fin.price / xp - 1; fadeV[vi].maker.push(g > 0 ? g * (1 - C) : g) } }
          }
        }
      })
      // range trades: stable = 3 to 8 ticks wide on the midpoint, going nowhere, reverting; checks every 5 min.
      // Real fills: back at the best back, out at the best lay (or lay at the best lay, out at the best back).
      {
        const at30 = byMin.get(30)
        const ids = at30 ? [...at30.entries()].sort((a, b) => a[1].mid - b[1].mid).slice(0, 6).map(([id]) => id) : []
        for (const id of ids) {
          const k = new Int16Array(61).fill(-1)
          let last = -1
          for (let t = 60; t >= 0; t--) { const v = byMin.get(t)?.get(id); if (v?.mid) last = Math.round(tickIndex(v.mid)); k[t] = last }
          for (const t of RANGE_T) {
            const st = rangeStats(k, t)
            if (!st) continue
            const [width, net, vr, , , lo] = st, hi = lo + width, mid = lo + width / 2
            if (width < 3 || width > 8 || Math.abs(net) > width * 0.25 || vr >= 0.8) continue
            const side = k[t] >= hi - width * 0.2 ? 'top' : k[t] <= lo + width * 0.2 ? 'bottom' : null
            if (!side || k[t - 1] < lo || k[t - 1] > hi) continue
            const inAt = byMin.get(t - 1)?.get(id)
            let xMin = Math.max(0, t - 11)
            for (let j = t - 2; j >= Math.max(0, t - 11); j--) { const kj = k[j]; if (side === 'top' ? (kj <= mid || kj >= hi + 2) : (kj >= mid || kj <= lo - 2)) { xMin = j; break } }
            const outAt = (byMin.get(xMin) ?? atOff).get(id)
            if (!inAt || !outAt) continue
            if (side === 'top' && inAt.back && outAt.lay) { const g = inAt.back / outAt.lay - 1; rangeR.top.real.push(g > 0 ? g * (1 - C) : g) }
            if (side === 'bottom' && inAt.lay && outAt.back) { const g = 1 - inAt.lay / outAt.back; rangeR.bottom.real.push(g > 0 ? g * (1 - C) : g) }
            if (inAt.ltp && outAt.ltp) rangeR[side].ltp.push(hedge(side === 'top' ? 'back' : 'lay', inAt.ltp, outAt.ltp))
            break                                    // one trade per runner per race
          }
        }
      }
      // knock-on or own-news drifts, 8+ ticks in 3 minutes on the midpoint, still out a minute later; close after 10
      {
        const chance = (t: number) => { const m = byMin.get(t); if (!m || m.size < 3) return null; let s = 0; for (const v of m.values()) s += 1 / v.mid; return new Map([...m.entries()].map(([id, v]) => [id, (1 / v.mid) / s])) }
        const usedD = new Set<number>()
        for (let t = 60; t >= 12; t--) {
          const now = byMin.get(t), before = byMin.get(t + 3), next = byMin.get(t - 1), p0 = chance(t + 3), p1 = chance(t)
          if (!now || !before || !next || !p0 || !p1) continue
          for (const [id, cur] of [...now.entries()].sort((a, b) => a[1].mid - b[1].mid).slice(0, 6)) {
            const was = before.get(id), nx = next.get(id)
            if (usedD.has(id) || !was || !nx || ticksBetween(was.mid, cur.mid) < 8 || ticksBetween(was.mid, nx.mid) < 8) continue
            usedD.add(id)
            const dpi = (p1.get(id) ?? 0) - (p0.get(id) ?? 0)
            if (dpi >= 0) continue
            let gain = 0, non = 0
            for (const [j, pj0] of p0) { const dd = (p1.get(j) ?? pj0) - pj0; if (j !== id && dd > 0) gain += dd; else if (dd <= 0) non += pj0 }
            const share = non > 0 ? Math.max(0, (-gain * (p0.get(id) ?? 0) / non) / dpi) : 0
            const cls = share >= 0.6 ? 'knock' : share < 0.25 ? 'own' : 'mixed'
            driftCls[cls].n++
            const out = (byMin.get(t - 11) ?? atOff).get(id)
            if (nx.back && out?.lay) { const g = nx.back / out.lay - 1; driftCls[cls].taker.push(g > 0 ? g * (1 - C) : g) }
            const fin = offerBack(byMin, id, t - 1)
            if (fin) { const xp = exitLay(byMin, id, Math.max(0, fin.j - 10)); if (xp) { const g = fin.price / xp - 1; driftCls[cls].maker.push(g > 0 ? g * (1 - C) : g) } }
          }
        }
      }
      // range trades the way a range trader places orders: while the midpoint is inside a stable range,
      // a back offer rests at the top-of-range price (or a lay offer at the bottom) for up to 5 minutes,
      // filled when something trades there (or the price on offer reaches it); the exit offer then rests
      // at the middle. A break of 2 ticks takes the best price on offer at once; so does the end of the hold.
      {
        const at30 = byMin.get(30)
        const ids = at30 ? [...at30.entries()].sort((a, b) => a[1].mid - b[1].mid).slice(0, 6).map(([id]) => id) : []
        for (const id of ids) {
          const k = new Int16Array(61).fill(-1)
          let last = -1
          for (let t = 60; t >= 0; t--) { const v = byMin.get(t)?.get(id); if (v?.mid) last = Math.round(tickIndex(v.mid)); k[t] = last }
          for (const side of ['top', 'bottom'] as const) for (const t of RANGE_T) {
            const st = rangeStats(k, t)
            if (!st) continue
            const [width, net, vr, , , lo] = st, hi = lo + width, m = Math.round(lo + width / 2)
            if (width < 3 || width > 8 || Math.abs(net) > width * 0.25 || vr >= 0.8 || k[t] <= lo || k[t] >= hi) continue
            rangeR[side].tried++
            const pe = priceAtIndex(side === 'top' ? hi : lo), pm = priceAtIndex(m)
            let jf = -1
            for (let j = t - 1; j >= Math.max(1, t - 5); j--) { const v = byMin.get(j)?.get(id); if (v && (side === 'top' ? ((v.ltp ?? 0) >= pe || (v.back ?? 0) >= pe) : ((v.ltp && v.ltp <= pe) || (v.lay && v.lay <= pe)))) { jf = j; break } }
            if (jf < 0) break
            let xp: number | null = null
            for (let j = jf - 1; j >= Math.max(0, jf - 10) && xp === null; j--) {
              const v = byMin.get(j)?.get(id)
              if (!v) continue
              if (side === 'top' ? k[j] >= hi + 2 : k[j] <= lo - 2) xp = side === 'top' ? v.lay : v.back
              else if (side === 'top' ? ((v.ltp && v.ltp <= pm) || (v.lay && v.lay <= pm)) : ((v.ltp ?? 0) >= pm || (v.back ?? 0) >= pm)) xp = pm
            }
            if (xp === null) { const v = (byMin.get(Math.max(0, jf - 10)) ?? atOff).get(id); xp = (side === 'top' ? v?.lay : v?.back) ?? null }
            if (xp) { const g = side === 'top' ? pe / xp - 1 : 1 - pe / xp; rangeR[side].maker.push(g > 0 ? g * (1 - C) : g) }
            break                                    // one resting order per runner per race
          }
        }
      }
      // ---- quoting both sides in quiet markets (selling volatility the way a market maker does). At each minute
      // from 60 to 2 out, for a top-six runner with a one-tick spread: offer to back at the best lay price and
      // offer to lay at the best back price, each joining the back of the queue already waiting there. Hold for up
      // to 5 minutes. Both filled = the spread earned. One filled = you hold a position: closed at the price on offer
      // if the price moves 2 ticks against you, or at the end. Three ways of judging a fill:
      //   through: the price moved past your order (every order ahead of yours, and yours, was matched);
      //   queue: money traded at your price since you joined is at least the queue that was ahead of you
      //          (needs the recorder's traded-money data; newer recordings only);
      //   touch: anything traded at your price (as if you were first in the queue: the optimistic bound).
      {
        const seq = (snaps.get(m.market_id) ?? []).filter(x => !x.inplay)
          .map(x => ({ min: (off - Date.parse(x.at)) / 60_000, rs: new Map(x.runners.map(r => [r[0], r] as const)) }))
          .filter(x => x.min >= 0 && x.min <= 75).sort((a, b) => b.min - a.min)
        const at30q = byMin.get(30) ?? byMin.get(31) ?? byMin.get(29)
        const qids = at30q ? [...at30q.entries()].sort((a, b) => a[1].mid - b[1].mid).slice(0, 6).map(([id]) => id) : []
        const tradedAt = (r: RecSnap['runners'][number] | undefined, price: number) => { const t = r?.[6]?.t; if (!t) return null; for (let i = 0; i < t.length; i += 2) if (Math.abs(t[i] - price) < 1e-6) return t[i + 1]; return 0 }
        // money waiting at a price on your side of the book: a back offer waits with the other backers (the lay
        // column), a lay offer with the other layers (the back column); top 3 levels where recorded
        const sizeAt = (r: RecSnap['runners'][number] | undefined, side: 'back' | 'lay', price: number) => {
          if (!r) return null
          const lv: [number | null, number][] = side === 'back' ? [[r[3], r[4]]] : [[r[1], r[2]]]
          const d = r[6]?.d
          if (d) { if (side === 'back') lv.push([d[4], d[5]], [d[6], d[7]]); else lv.push([d[0], d[1]], [d[2], d[3]]) }
          for (const [p, sz] of lv) if (p && Math.abs(p - price) < 1e-6) return sz
          return null
        }
        // estimated matching at a price: money waiting there that disappeared while the last trade was at that price
        const matchedEst = (prev: RecSnap['runners'][number] | undefined, r: RecSnap['runners'][number], side: 'back' | 'lay', price: number) => {
          if (r[5] !== price) return 0
          const a = sizeAt(prev, side, price), b = sizeAt(r, side, price)
          return a !== null && b !== null && a > b ? a - b : 0
        }
        const backRet = (inP: number, outP: number) => { const g = inP / outP - 1; return g > 0 ? g * (1 - C) : g }
        const layRet = (inP: number, outP: number) => { const g = 1 - inP / outP; return g > 0 ? g * (1 - C) : g }
        for (const id of qids) {
          for (let T = 60; T >= 2; T--) {
            const i0 = seq.findIndex(x => x.min <= T)
            if (i0 < 0 || seq[i0].min < T - 0.5) continue
            const r0 = seq[i0].rs.get(id)
            const PB = r0?.[1], PL = r0?.[3]
            if (!r0 || !PB || !PL || PB < 1.5 || PB > 15 || ticksBetween(PB, PL) !== 1) continue
            // how much the real midpoint moved over the previous 10 minutes (the volatility filter)
            let moved = 0, okM = true
            for (let j = T; j < T + 10; j++) { const a1 = byMin.get(j + 1)?.get(id)?.mid, a2 = byMin.get(j)?.get(id)?.mid; if (!a1 || !a2) { okM = false; break } moved += Math.abs(tickIndex(a2) - tickIndex(a1)) }
            if (!okM) continue
            const quiet = moved <= 2 ? 'quiet' : moved <= 6 ? 'normal' : 'busy'
            const band = T > 30 ? '60 to 30 min' : T > 10 ? '30 to 10 min' : '10 to 2 min'
            const qB = r0[4], qL = r0[2]                      // money already waiting: backers at PL, layers at PB
            const tB0 = tradedAt(r0, PL), tL0 = tradedAt(r0, PB)
            const hasT = tB0 !== null && tL0 !== null
            if (hasT) qTraded++
            for (const model of ['through', 'queue', 'estimate', 'touch'] as const) {
              if (model === 'queue' && !hasT) continue
              let backFill = false, layFill = false, ret: number | null = null, jEnd = i0, cumB = 0, cumL = 0, prev = r0
              for (let j = i0 + 1; j < seq.length && seq[j].min >= T - 5; j++) {
                const r = seq[j].rs.get(id)
                if (!r) continue
                jEnd = j
                if (model === 'estimate') { cumB += matchedEst(prev, r, 'back', PL); cumL += matchedEst(prev, r, 'lay', PB) }
                prev = r
                const tB = tradedAt(r, PL), tL = tradedAt(r, PB)
                const thruB = (r[1] ?? 0) >= PL, thruL = !!r[3] && r[3] <= PB
                if (!backFill) backFill = thruB || (model === 'queue' && tB !== null && tB - tB0! >= qB + 2) || (model === 'estimate' && cumB >= qB + 2) || (model === 'touch' && (r[5] === PL || (tB !== null && tB0 !== null && tB > tB0)))
                if (!layFill) layFill = thruL || (model === 'queue' && tL !== null && tL - tL0! >= qL + 2) || (model === 'estimate' && cumL >= qL + 2) || (model === 'touch' && (r[5] === PB || (tL !== null && tL0 !== null && tL > tL0)))
                if (backFill && layFill) { ret = backRet(PL, PB); break }
                // one side filled: stop out if the price has moved 2 ticks against the position
                const midNow = r[1] && r[3] ? tickIndex(ladderMid(r[1], r[3])) : null
                if (midNow !== null && backFill && midNow >= tickIndex(PL) + 2 && r[3]) { ret = backRet(PL, r[3]); break }
                if (midNow !== null && layFill && midNow <= tickIndex(PB) - 2 && r[1]) { ret = layRet(PB, r[1]); break }
              }
              if (ret === null && (backFill !== layFill)) {
                const r = seq[jEnd]?.rs.get(id)
                if (backFill && r?.[3]) ret = backRet(PL, r[3])
                if (layFill && r?.[1]) ret = layRet(PB, r[1])
              }
              const c = qCell(`${band}|${quiet}|${model}`)
              c.quotes++
              if (backFill && layFill) c.both++
              else if (backFill || layFill) { c.one++; if (ret !== null) c.oneRet.push(ret) }
              c.perQuote.push(ret ?? 0)
            }
            T -= 5                                            // next quote after this one's hold
          }
        }
        // ---- the chance of a resting order filling, and what the price does next. Every minute from 60 to 2 out,
        // for each top-six runner, one back offer and one lay offer at three levels: joining the queue at the best
        // price on your side, one tick further back, or improving inside the spread (only when it's 2+ ticks wide).
        const midTick = (r?: RecSnap['runners'][number]) => r?.[1] && r[3] ? tickIndex(ladderMid(r[1], r[3])) : null
        const tickAfter = (i: number, id: number, mins: number) => { const tgt = seq[i].min - mins; let best: RecSnap['runners'][number] | undefined; for (let j = i; j < seq.length && seq[j].min >= tgt - 0.5; j++) { const r = seq[j].rs.get(id); if (r) best = r; if (seq[j].min <= tgt) break } return midTick(best) }
        for (const id of qids) for (let T = 60; T >= 2; T--) {
          const i0 = seq.findIndex(x => x.min <= T)
          if (i0 < 0 || seq[i0].min < T - 0.5) continue
          const r0 = seq[i0].rs.get(id)
          const PB = r0?.[1], PL = r0?.[3]
          if (!r0 || !PB || !PL || PB < 1.5 || PB > 15) continue
          let moved = 0, okM = true
          for (let j = T; j < T + 10; j++) { const a1 = byMin.get(j + 1)?.get(id)?.mid, a2 = byMin.get(j)?.get(id)?.mid; if (!a1 || !a2) { okM = false; break } moved += Math.abs(tickIndex(a2) - tickIndex(a1)) }
          if (!okM) continue
          const quiet = moved <= 2 ? 'quiet' : moved <= 6 ? 'normal' : 'busy'
          const band = T > 30 ? '60 to 30 min' : T > 10 ? '30 to 10 min' : '10 to 2 min'
          const spread = ticksBetween(PB, PL), m0 = midTick(r0)!
          const d = r0[6]?.d                                    // [back2, £, back3, £, lay2, £, lay3, £]
          for (const side of ['back', 'lay'] as const) for (const level of ['join', 'behind', 'improve'] as const) {
            if (level === 'improve' && spread < 2) continue
            // your price, and the money already waiting there ahead of you
            const P = side === 'back' ? (level === 'join' ? PL : level === 'behind' ? priceAtIndex(tickIndex(PL) + 1) : priceAtIndex(tickIndex(PL) - 1))
                                      : (level === 'join' ? PB : level === 'behind' ? priceAtIndex(tickIndex(PB) - 1) : priceAtIndex(tickIndex(PB) + 1))
            const ahead = level === 'improve' ? 0 : level === 'join' ? (side === 'back' ? r0[4] : r0[2])
              : d ? (side === 'back' ? (Math.abs(d[4] - P) < 1e-6 ? d[5] : null) : (Math.abs(d[0] - P) < 1e-6 ? d[1] : null)) : null
            const t0 = tradedAt(r0, P)
            const aheadEst = level === 'improve' ? 0 : sizeAt(r0, side, P)
            for (const model of ['through', 'queue', 'estimate', 'touch'] as const) {
              if (model === 'queue' && (t0 === null || ahead === null)) continue
              if (model === 'estimate' && aheadEst === null) continue
              let fillMin: number | null = null, fillIdx = -1, cum = 0, prev = r0
              for (let j = i0 + 1; j < seq.length && seq[j].min >= T - 10; j++) {
                const r = seq[j].rs.get(id)
                if (!r) continue
                if (model === 'estimate') cum += matchedEst(prev, r, side, P)
                prev = r
                const tr = tradedAt(r, P)
                const thru = side === 'back' ? (r[1] ?? 0) >= P : !!r[3] && r[3] <= P
                const hit = thru || (model === 'queue' && tr !== null && tr - t0! >= ahead! + 2) || (model === 'estimate' && cum >= aheadEst! + 2) || (model === 'touch' && (r[5] === P || (tr !== null && t0 !== null && tr > t0)))
                if (hit) { fillMin = T - seq[j].min; fillIdx = j; break }
              }
              const c = fCell(`${band}|${quiet}|${level}|${model}`)
              c.n++
              for (const [k, lim] of [[0, 1], [1, 3], [2, 5], [3, 10]] as const) if (fillMin !== null && fillMin <= lim) c.within[k]++
              const sgn = side === 'back' ? -1 : 1                // backing gains when the price shortens (tick index falls)
              if (fillIdx >= 0) { const mk = tickAfter(fillIdx, id, 5); if (mk !== null) c.after.push(sgn * (mk - tickIndex(P))) }
              else { const mk = tickAfter(i0, id, 10); if (mk !== null) c.missed.push(sgn * (mk - m0)) }
            }
          }
        }
        // ---- signal and noise: the last 10 minutes of each top-six runner on a 5-second grid (121 points, 600s to 0s
        // before the off), carrying the last snapshot forward. Best back and lay with the money at each, and the last trade.
        for (const id of qids) {
          const g = { pb: new Float64Array(121).fill(NaN), pl: new Float64Array(121).fill(NaN), sb: new Float64Array(121).fill(NaN), sl: new Float64Array(121).fill(NaN), lt: new Float64Array(121).fill(NaN) }
          let j = 0, cur: RecSnap['runners'][number] | undefined, seen = 0
          for (let i = 0; i <= 120; i++) {
            const tMin = (600 - i * 5) / 60
            while (j < seq.length && seq[j].min >= tMin - 1e-9) { const r = seq[j].rs.get(id); if (r) { cur = r; if (seq[j].min <= 10.05) seen++ } j++ }
            if (cur?.[1] && cur[3]) { g.pb[i] = cur[1]; g.pl[i] = cur[3]; g.sb[i] = cur[2]; g.sl[i] = cur[4]; g.lt[i] = cur[5] ?? NaN }
          }
          const p10 = g.pb[0]
          if (seen >= 60 && p10 > 1) NS.push({ ...g, day: m.start_at.slice(0, 10), band: p10 < 3 ? 'under 3' : p10 < 6 ? '3 to 6' : p10 < 15 ? '6 to 15' : '15+' })
        }
        // ---- the random-order experiment. 40 orders per race, every setting random: which of the top eight runners,
        // when (60 to 2 minutes out), back first or lay first, where the entry rests (join the queue on your side,
        // one or two ticks behind it, or inside the spread), how far away the exit rests (1 to 4 ticks), how long
        // each waits, and whether there's a stop. Never takes a price to get in; the exit is offered too, and only
        // taken at the end of its wait, on a stop, or at the off. Same random choices every run (seeded by race).
        {
          let h = 2166136261; for (const ch of m.market_id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
          const rnd = () => { h = (h + 0x6D2B79F5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
          const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)]
          const top8 = at30q ? [...at30q.entries()].sort((a, b) => a[1].mid - b[1].mid).slice(0, 8).map(([rid]) => rid) : []
          const firstAt = (T: number) => seq.findIndex(x => x.min <= T)
          for (let n = 0; n < 40 && top8.length; n++) {
            const rank = Math.floor(rnd() * top8.length), id = top8[rank]
            const T = 2 + rnd() * 58
            const side = pick(['back', 'lay'] as const), offset = pick([-1, 0, 0, 1, 2] as const), exitT = pick([1, 2, 3, 4] as const)
            const waitIn = pick([1, 2, 3, 5, 10] as const), waitOut = pick([1, 2, 3, 5, 10] as const), stop = pick([0, 2, 3] as const)
            const i0 = firstAt(T)
            if (i0 < 0 || seq[i0].min < T - 1) continue
            const r0 = seq[i0].rs.get(id)
            const PB = r0?.[1], PL = r0?.[3]
            if (!r0 || !PB || !PL || PB < 1.2 || PL > 50) continue
            const spread = ticksBetween(PB, PL)
            if (offset === -1 && spread < 2) continue
            // entry price: a back offer rests with the backers (at the best lay price or bigger), a lay offer with the layers
            const P = side === 'back' ? priceAtIndex(tickIndex(PL) + offset) : priceAtIndex(tickIndex(PB) - offset)
            const X = side === 'back' ? priceAtIndex(tickIndex(P) - exitT) : priceAtIndex(tickIndex(P) + exitT)   // exit: lay lower / back higher
            if (!(P > 1.01) || !(X > 1.01)) continue
            const exitSide = side === 'back' ? 'lay' : 'back'
            // the market at the start: movement over the last 10 minutes, money on each side at the top, queue ahead of you
            let moved = 0
            for (let j = Math.ceil(T); j < Math.ceil(T) + 10; j++) { const a1 = byMin.get(j + 1)?.get(id)?.mid, a2 = byMin.get(j)?.get(id)?.mid; if (a1 && a2) moved += Math.abs(tickIndex(a2) - tickIndex(a1)) }
            const ahead0 = offset === -1 ? 0 : sizeAt(r0, side, P)
            const mine = side === 'back' ? r0[4] : r0[2], theirs = side === 'back' ? r0[2] : r0[4]   // money queued on your side vs the other side
            const filledThru = (r: RecSnap['runners'][number], s: 'back' | 'lay', price: number) => s === 'back' ? (r[1] ?? 0) >= price : !!r[3] && r[3] <= price
            for (const model of ['through', 'estimate'] as const) {
              if (model === 'estimate' && ahead0 === null) continue
              // wait for the entry
              let cum = 0, prev = r0, inIdx = -1
              for (let j = i0 + 1; j < seq.length && seq[j].min >= Math.max(0, T - waitIn); j++) {
                const r = seq[j].rs.get(id); if (!r) continue
                if (model === 'estimate') cum += matchedEst(prev, r, side, P)
                prev = r
                if (filledThru(r, side, P) || (model === 'estimate' && cum >= ahead0! + 2)) { inIdx = j; break }
              }
              let ret: number | null = null, how = 'no fill'
              if (inIdx >= 0) {
                const rIn = seq[inIdx].rs.get(id)!
                const better = side === 'back' ? X < (rIn[1] ?? 0) : X > (rIn[3] ?? Infinity)   // exit inside the spread: nobody ahead
                const aheadX = better ? 0 : sizeAt(rIn, exitSide, X)
                let cumX = 0, prevX = rIn
                const tIn = seq[inIdx].min
                for (let j = inIdx + 1; j < seq.length; j++) {
                  const r = seq[j].rs.get(id); if (!r) continue
                  const atOff = seq[j].min <= 0.05, timeUp = seq[j].min <= tIn - waitOut
                  if (model === 'estimate') cumX += matchedEst(prevX, r, exitSide, X)
                  prevX = r
                  if (filledThru(r, exitSide, X) || (model === 'estimate' && aheadX !== null && cumX >= aheadX + 2)) { ret = side === 'back' ? backRet(P, X) : layRet(P, X); how = 'exit filled'; break }
                  const mt = r[1] && r[3] ? tickIndex(ladderMid(r[1], r[3])) : null
                  const against = mt === null ? 0 : side === 'back' ? mt - tickIndex(P) : tickIndex(P) - mt
                  if ((stop && against >= stop) || timeUp || atOff) {
                    const out = side === 'back' ? r[3] : r[1]
                    if (out) { ret = side === 'back' ? backRet(P, out) : layRet(P, out); how = stop && against >= stop ? 'stopped' : 'closed at the price' }
                    break
                  }
                }
              }
              LAB.push({ day: m.start_at.slice(0, 10), model, ret, how, side, offset, exitT, waitIn, waitOut, stop, T, price: P, rank, spread, moved, ahead: ahead0, mine, theirs })
            }
          }
        }
      }
      // ---- volatility and option checks on real prices: top six runners 30 minutes out, minute by minute
      {
        const at30 = byMin.get(30) ?? byMin.get(31) ?? byMin.get(29)
        const ids = at30 ? [...at30.entries()].sort((a, b) => a[1].mid - b[1].mid).slice(0, 6).map(([id]) => id) : []
        const sd = (xs: number[]) => { if (xs.length < 2) return 0; const mu = avg(xs); return Math.sqrt(xs.reduce((q, x) => q + (x - mu) ** 2, 0) / (xs.length - 1)) }
        for (const id of ids) {
          // carried-forward series, index = minutes before the off (0..60): tick index and log price, on the midpoint and on the last trade
          const km = new Float64Array(61).fill(NaN), kl = new Float64Array(61).fill(NaN), gm = new Float64Array(61).fill(NaN), gl = new Float64Array(61).fill(NaN)
          let a1 = NaN, a2 = NaN, a3 = NaN, a4 = NaN
          for (let t = 60; t >= 0; t--) {
            const v = byMin.get(t)?.get(id)
            if (v?.mid) { a1 = tickIndex(v.mid); a3 = Math.log(v.mid) }
            if (v?.ltp && v.ltp > 1) { a2 = tickIndex(v.ltp); a4 = Math.log(v.ltp) }
            km[t] = a1; kl[t] = a2; gm[t] = a3; gl[t] = a4
          }
          // 1. movement per minute and how often a move is reversed the next minute (bouncing between back and lay)
          for (let t = 59; t >= 1; t--) {
            const b = V.bands.find(x => t < x.hi && t >= x.lo)!
            for (const [k, arr, rev] of [[km, b.mid, b.revMid], [kl, b.ltp, b.revLtp]] as const) {
              const d1 = k[t] - k[t + 1], d2 = k[t - 1] - k[t]
              if (Number.isNaN(d1) || Number.isNaN(d2)) continue
              arr.push(Math.abs(d1))
              if (d1 !== 0) { rev[0]++; if (d2 !== 0 && Math.sign(d2) !== Math.sign(d1)) rev[1]++ }
            }
          }
          for (const t of [40, 30, 20]) {
            // 2. does the last 10 minutes' movement forecast the next 10?
            for (const [k, arr] of [[km, V.fc.mid], [kl, V.fc.ltp]] as const) {
              let past = 0, next = 0, ok = true
              for (let j = t; j < t + 10; j++) { const d = Math.abs(k[j] - k[j + 1]); if (Number.isNaN(d)) ok = false; else past += d }
              for (let j = t - 10; j < t; j++) { const d = Math.abs(k[j] - k[j + 1]); if (Number.isNaN(d)) ok = false; else next += d }
              if (ok) arr.push([past, next])
            }
            // 3. barrier test: chance of touching a level b away within 10 minutes, 2(1 − Φ(b ÷ σ√10)), against what happened
            for (const [g, key] of [[gm, 'mid'], [gl, 'ltp']] as const) {
              const ch: number[] = []
              for (let j = t; j < t + 10; j++) { const d = g[j] - g[j + 1]; if (!Number.isNaN(d)) ch.push(d) }
              const sig = sd(ch)
              if (ch.length < 8 || sig <= 0 || Number.isNaN(g[t])) continue
              let up = -Infinity, dn = Infinity
              for (let j = t - 1; j >= t - 10; j--) { if (Number.isNaN(g[j])) continue; up = Math.max(up, g[j] - g[t]); dn = Math.min(dn, g[j] - g[t]) }
              if (up === -Infinity) continue
              for (const br of V.barrier) { const lvl = br.m * sig * Math.sqrt(10); br[key][0] += 2; if (up >= lvl) br[key][1]++; if (-dn >= lvl) br[key][1]++ }
            }
          }
          // 4. how often a single minute's move is 3 or 4 times the usual size (a normal distribution: 0.27% and 0.006%)
          for (let t = 50; t >= 1; t--) for (const [g, key] of [[gm, 'mid'], [gl, 'ltp']] as const) {
            const ch: number[] = []
            for (let j = t + 1; j <= t + 10; j++) { const d = g[j] - g[j + 1]; if (!Number.isNaN(d)) ch.push(d) }
            const sig = sd(ch), d = g[t] - g[t + 1]
            if (ch.length < 8 || sig <= 0 || Number.isNaN(d)) continue
            V.z[key][0]++; if (Math.abs(d) >= 3 * sig) V.z[key][1]++; if (Math.abs(d) >= 4 * sig) V.z[key][2]++
          }
          // 5. jumps on the midpoint (3+ ticks and 3σ+ in a minute): does the move carry on once you could get on (a minute later)?
          for (let t = 50; t >= 7; t--) {
            const d = km[t] - km[t + 1]
            if (Number.isNaN(d) || Math.abs(d) < 3) continue
            const ch: number[] = []
            for (let j = t + 1; j <= t + 10; j++) { const x = gm[j] - gm[j + 1]; if (!Number.isNaN(x)) ch.push(x) }
            const sig = sd(ch)
            if (ch.length < 8 || sig <= 0 || Math.abs(gm[t] - gm[t + 1]) < 3 * sig) continue
            const dir = d < 0 ? 'short' : 'drift', when = t > 15 ? 'early' : 'late'
            const J = V.jumps.find(x => x.dir === dir && x.when === when)!
            J.n++
            const H = 5, tin = t - 1, tout = t - 1 - H
            if (!Number.isNaN(km[tin]) && !Number.isNaN(km[tout])) J.cont.push((dir === 'short' ? -1 : 1) * (km[tout] - km[tin]))
            const vin = byMin.get(tin)?.get(id), vout = (byMin.get(tout) ?? atOff).get(id)
            const backRet = (inP: number, outP: number) => { const g = inP / outP - 1; return g > 0 ? g * (1 - C) : g }
            const layRet = (inP: number, outP: number) => { const g = 1 - inP / outP; return g > 0 ? g * (1 - C) : g }
            // taking: back at the best back on offer (out at the best lay), or lay at the best lay (out at the best back)
            if (vin?.back && vout?.lay) (dir === 'short' ? J.followTake : J.fadeTake).push(backRet(vin.back, vout.lay))
            if (vin?.lay && vout?.back) (dir === 'short' ? J.fadeTake : J.followTake).push(layRet(vin.lay, vout.back))
            // offering: rest an order on your side of the spread for up to 3 minutes; exit offered the same way
            J.tried++
            const fb = offerBack(byMin, id, tin)
            if (fb) { const xp = exitLay(byMin, id, Math.max(0, fb.j - H)); if (xp) (dir === 'short' ? J.followOffer : J.fadeOffer).push(backRet(fb.price, xp)) }
            const fl = offerLay(byMin, id, tin)
            if (fl) { const xp = exitBack(byMin, id, Math.max(0, fl.j - H)); if (xp) (dir === 'short' ? J.fadeOffer : J.followOffer).push(layRet(fl.price, xp)) }
            t -= H                                                                     // don't count the same move twice
          }
          // 6. does a market that looked stable for 10 minutes stay in its range for the next 10?
          for (const t of [50, 40, 30, 20]) {
            let lo = Infinity, hi = -Infinity, ok = true
            for (let j = t; j <= t + 10; j++) { if (Number.isNaN(km[j])) { ok = false; break } lo = Math.min(lo, km[j]); hi = Math.max(hi, km[j]) }
            if (!ok || Number.isNaN(km[t - 10])) continue
            const w = hi - lo, net = Math.abs(km[t] - km[t + 10])
            const cls = w < 2 ? 'flat' : w >= 3 && net <= 0.25 * w ? 'stable' : net >= 0.75 * w ? 'trending' : 'between'
            let stayed = 1
            for (let j = t - 1; j >= t - 10; j--) if (km[j] < lo - 1 || km[j] > hi + 1) { stayed = 0; break }
            V.stab[cls][0]++; V.stab[cls][1] += stayed; V.stab[cls][2] += Math.abs(km[t - 10] - km[t])
          }
          // 7. the slow noise band: a 5-minute average as the true price, the typical size of the wobble around it over
          // the last 10 minutes as the noise, offers at the average ± 1 or 1.5 × the noise, exit at the average
          {
            const f = new Float64Array(61).fill(NaN), a = 1 - Math.exp(-1 / 5)
            const backRet = (inP: number, outP: number) => { const g = inP / outP - 1; return g > 0 ? g * (1 - C) : g }
            const layRet = (inP: number, outP: number) => { const g = 1 - inP / outP; return g > 0 ? g * (1 - C) : g }
            let e = NaN
            for (let t = 60; t >= 0; t--) { if (!Number.isNaN(km[t])) e = Number.isNaN(e) ? km[t] : e + a * (km[t] - e); f[t] = e }
            const px = (t: number) => byMin.get(t)?.get(id)
            for (const k of [1, 1.5]) for (const W of [3, 5]) {
              const cell = SB.get(`${k}|${W}`) ?? { loose: [], strict: [], tried: 0 }; SB.set(`${k}|${W}`, cell)
              for (let t = 45; t >= W * 2 + 1; t -= 3) {
                const p0 = px(t)
                if (!p0?.back || !p0.lay || Number.isNaN(f[t])) continue
                let q = 0, n = 0
                for (let j = t; j < t + 10; j++) if (!Number.isNaN(km[j]) && !Number.isNaN(f[j])) { q += (km[j] - f[j]) ** 2; n++ }
                if (n < 8) continue
                const nz = Math.sqrt(q / n)
                if (nz < 0.5) continue
                const bI = tickIndex(p0.back), lI = tickIndex(p0.lay), mI = Math.round(f[t])
                const upI = Math.max(lI, Math.round(f[t] + k * nz)), dnI = Math.min(bI, Math.round(f[t] - k * nz))
                if (upI <= mI || dnI >= mI) continue
                const up = priceAtIndex(upI), dn = priceAtIndex(dnI), mp = priceAtIndex(mI)
                cell.tried++
                for (const strictMode of [false, true]) {
                  const okB = (j: number) => (px(j)?.back ?? 0) >= up, okL = (j: number) => { const l = px(j)?.lay; return !!l && l <= dn }
                  let side: 'back' | 'lay' | null = null, inAt = -1
                  for (let j = t - 1; j >= t - W; j--) {
                    if (strictMode ? okB(j + 1 === t ? -1 : j + 1) && okB(j) : okB(j)) { side = 'back'; inAt = j; break }
                    if (strictMode ? okL(j + 1 === t ? -1 : j + 1) && okL(j) : okL(j)) { side = 'lay'; inAt = j; break }
                  }
                  if (!side) continue
                  let ret: number | null = null
                  for (let j = inAt - 1; j >= 0; j--) {
                    const pj = px(j), pp = px(j + 1)
                    const exB = (x?: Mid) => !!x?.lay && x.lay <= mp, exL = (x?: Mid) => (x?.back ?? 0) >= mp
                    const hit = side === 'back' ? (strictMode ? exB(pp) && exB(pj) && j + 1 !== inAt : exB(pj)) : (strictMode ? exL(pp) && exL(pj) && j + 1 !== inAt : exL(pj))
                    if (hit) { ret = side === 'back' ? backRet(up, mp) : layRet(dn, mp); break }
                    if (j <= inAt - W || j === 0) { const out = side === 'back' ? (pj?.lay ?? atOff.get(id)?.lay) : (pj?.back ?? atOff.get(id)?.back); if (out) ret = side === 'back' ? backRet(up, out) : layRet(dn, out); break }
                  }
                  if (ret !== null) (strictMode ? cell.strict : cell.loose).push(ret)
                }
              }
            }
          }
        }
      }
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
  L.push('**The whole drift-fade family on real prices** (back a horse that drifted this far this fast, still out a minute later; close after the hold). Taking prices: in at the best back on offer, out at the best lay. Offering prices (how you trade): offer to back at the best lay price and wait up to 3 minutes; it counts as filled only if layers then offer that price or bigger; exits are offered the same way, taking the price if not filled. "Filled" is the share of signals that got matched: the ones that didn\'t are often the best trades, which is the hidden cost of offering. Last traded: the same trades priced the way the history does. If a variant pays on last traded prices but not on real fills, the history result was the price bouncing between the back and lay sides, not a real edge.', '',
    vrows.length ? table(['Variant', 'Trades', 'Taking prices: return', 'p', 'Offering prices: filled', 'Offering: return', 'p', 'Last traded: return'], vrows.map(x => [
      `${x.v.size}+ ticks in ${x.v.win} min, close after ${x.v.hold} min${x.v.small ? ', 2 to 7 runners' : ''}`, x.real.length, pct(avg(x.real), 2), x.real.length > 2 ? pfmt(pOf(tStat(x.real))) : '–',
      x.tried ? `${Math.round(x.maker.length / x.tried * 100)}%` : '–', x.maker.length ? pct(avg(x.maker), 2) : '–', x.maker.length > 2 ? pfmt(pOf(tStat(x.maker))) : '–', x.ltp.length ? pct(avg(x.ltp), 2) : '–'])) : 'No signals yet.', '')
  L.push('**Range trades in stable markets on real prices** (stable: 3 to 8 ticks wide on the midpoint, going nowhere, reverting; out at the middle, a 2-tick break or 10 minutes). Taking prices: in at the best price on offer when the price is at an edge. Offering prices (how a range trader works): an order rests at the edge while the price is inside the range and fills when the price comes to it; the exit rests at the middle. "Filled" is the share of resting orders that got matched. The last column prices the taking version on last traded prices: if only that pays, the history result was the price bouncing between the back and lay sides.', '',
    table(['Trade', 'Trades', 'Taking prices: return', 'p', 'Offering prices: filled', 'Offering: return', 'p', 'Last traded: return'], (['top', 'bottom'] as const).map(sd => { const x = rangeR[sd]; return [sd === 'top' ? 'Back at the top of the range' : 'Lay at the bottom of the range', x.real.length, x.real.length ? pct(avg(x.real), 2) : '–', x.real.length > 2 ? pfmt(pOf(tStat(x.real))) : '–', x.tried ? `${Math.round(x.maker.length / x.tried * 100)}%` : '–', x.maker.length ? pct(avg(x.maker), 2) : '–', x.maker.length > 2 ? pfmt(pOf(tStat(x.maker))) : '–', x.ltp.length ? pct(avg(x.ltp), 2) : '–'] })), '')
  L.push('**Knock-on against own-news drifts on real prices** (8+ ticks in 3 minutes on the midpoint, still out a minute later; close after 10). Knock-on: 60%+ of the lost chance is explained by money going on to the others; own news: under 25%. The 100% idea says knock-on drifts should come back and own-news drifts shouldn\'t.', '',
    table(['Drift', 'Signals', 'Taking prices: return', 'p', 'Offering prices: filled', 'Offering: return', 'p'], (['knock', 'mixed', 'own'] as const).map(c => { const x = driftCls[c]; return [c === 'knock' ? 'Knock-on (others were backed)' : c === 'own' ? 'Own news (nothing else steamed)' : 'Mixed', x.n, x.taker.length ? pct(avg(x.taker), 2) : '–', x.taker.length > 2 ? pfmt(pOf(tStat(x.taker))) : '–', x.n ? `${Math.round(x.maker.length / x.n * 100)}%` : '–', x.maker.length ? pct(avg(x.maker), 2) : '–', x.maker.length > 2 ? pfmt(pOf(tStat(x.maker))) : '–'] })), '')
  L.push(...recordedVolatilityLines(V))
  L.push(...quotingLines(Q, qTraded))
  L.push(...fillLines(F))
  L.push(...noiseLines(NS))
  L.push(...slowBandLines(SB))
  // the market simulator, calibrated to what the delayed feed measures accurately: minute-level movement and reversal in
  // the last 15 minutes, and the money at the top of the book
  try {
    const late = V.bands.filter(b => b.hi <= 15)
    const mv = late.flatMap(b => b.mid), revN = late.reduce((a, b) => a + b.revMid[0], 0), revY = late.reduce((a, b) => a + b.revMid[1], 0)
    const tops: number[] = []
    for (const s of NS) for (let i = 0; i <= 120; i += 6) { if (s.sb[i] > 0) tops.push(s.sb[i]); if (s.sl[i] > 0) tops.push(s.sl[i]) }
    tops.sort((a, b) => a - b)
    if (mv.length > 500 && revN > 100 && tops.length > 100) {
      log.info('Scout: market simulator')
      L.push(...simulatorLines({ ticksPerMin: avg(mv), revMin: revY / revN, topSize: Math.max(20, Math.min(2000, tops[Math.floor(tops.length / 2)])) }, feedTargets(NS), { pct, pfmt, pOf, tStat, table }))
    }
  } catch (e) { log.warn('Simulator skipped:', errText(e)); L.push('', '### The market simulator', '', `Skipped: ${errText(e)}`) }
  L.push(...labLines(LAB))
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
  for (const f of found.filter(x => x.staking).slice(0, 3)) {
    L.push(`**Staking plans: ${f.rule}** (from a £1,000 bank, every bet in date order, at most £100 at risk on any bet; paper only)`, '')
    L.push(table(['Plan', 'Bank at the end', 'Worst drawdown', 'Worst month', 'Months up'], f.staking!), '')
  }
  return L
}

if (process.env.SCOUT_NO_MAIN !== '1') main().then(() => process.exit(0), e => { log.error('Scout stopped:', errText(e)); process.exit(1) })

export { recordingsStudy, footballRecordings, tennisSwings, tennisInPlay, favouriteTrading, rangeSection, rangeStats, RANGE_T, footballOptions, impliedRate, poisAtLeast, marketEvents, wholeMarketSection, newMarketObs, stakingPlans }
