// Ideas from Sportshacker (2013-14), turned into tests on Betfair's own prices.
//
//   1. Cross-market check. Every football market is a slice of one thing: the final score. So the
//      Match Odds price implies a score grid (two Poisson goal rates), and that grid implies a fair
//      Over 2.5 price. Different crowds price the two markets; if they disagree, which one is right?
//
//   2. Implied ratings, to predict the price rather than the result. Like implied volatility in
//      options: each team's strength is backed out of recent closing prices. That predicts where the
//      next match's price should settle. If an early price disagrees, does it move towards the
//      forecast by kick-off? If so: back early, close out near the off.
//
//   3. Implied versus fundamental. When the market's view (the price, or its recent implied ratings)
//      and a results model (Dixon-Coles) disagree, which way does the result go?
//
// Reads only. Places no bets.

import { betRows, blendReport, cols, fit, fitLogistic, gainTest, ll1, llEach, predLogistic, standardise, variableTable, type BlendItem, type Deps, type Group, type LRow } from './benter'
import { expandHistory, type HistDay } from '../../lib/betfair/history'
import { pickPath, OFF } from '../../lib/betfair/insights'
import { tickDown, tickUp } from '../../lib/betfair/ticks'

export type IMatch = {
  t: number; month: string; country: string; home: string; away: string; dc?: Record<string, number>
  sels: { key: string; px120?: number | null; px60: number | null; px10?: number | null; close: number | null; won: boolean }[]
}

const pct = (x: number, dp = 1) => (x >= 0 ? '+' : '−') + Math.abs(x * 100).toFixed(dp) + '%'
const fx = (x: number, dp = 2) => x.toFixed(dp)
const pfmt = (p: number) => p < 0.0001 ? '<0.0001' : p.toFixed(4)
const mean = (xs: number[]) => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0
const logit = (p: number) => Math.log(p / (1 - p))
const clamp = (p: number) => Math.min(0.97, Math.max(0.03, p))
function table(head: string[], rows: (string | number)[][]) {
  return [`| ${head.join(' | ')} |`, `|${head.map((_, i) => i ? '---:' : '---').join('|')}|`, ...rows.map(r => `| ${r.join(' | ')} |`)].join('\n')
}
function normCdf(z: number) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z)), d = 0.3989423 * Math.exp(-z * z / 2)
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))))
  return z > 0 ? 1 - p : p
}

// ------------------------------------------------------------------ the score grid
// Home goals ~ Poisson(lh), away ~ Poisson(la), with the Dixon-Coles correction for 0-0, 1-0, 0-1, 1-1.
const RHO = -0.1
const N = 11
function pois(l: number): number[] { const r = [Math.exp(-l)]; for (let k = 1; k < N; k++) r.push(r[k - 1] * l / k); return r }
export function grid(lh: number, la: number, rho = RHO) {
  const a = pois(lh), b = pois(la)
  let H = 0, D = 0, A = 0, O = 0, Z = 0
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    let p = a[i] * b[j]
    if (i === 0 && j === 0) p *= 1 - lh * la * rho
    else if (i === 0 && j === 1) p *= 1 + lh * rho
    else if (i === 1 && j === 0) p *= 1 + la * rho
    else if (i === 1 && j === 1) p *= 1 - rho
    Z += p
    if (i > j) H += p; else if (i === j) D += p; else A += p
    if (i + j > 2) O += p
  }
  return { H: H / Z, D: D / Z, A: A / Z, O: O / Z }
}
// The two goal rates that reproduce a Match Odds price (Newton's method on log rates).
export function solveGrid(pH: number, pA: number): { lh: number; la: number } | null {
  let x = [Math.log(1.4), Math.log(1.1)]
  for (let it = 0; it < 30; it++) {
    const f = (v: number[]) => { const g = grid(Math.exp(v[0]), Math.exp(v[1])); return [g.H - pH, g.A - pA] }
    const f0 = f(x)
    if (Math.abs(f0[0]) + Math.abs(f0[1]) < 1e-6) break
    const h = 1e-4, fa = f([x[0] + h, x[1]]), fb = f([x[0], x[1] + h])
    const J = [[(fa[0] - f0[0]) / h, (fb[0] - f0[0]) / h], [(fa[1] - f0[1]) / h, (fb[1] - f0[1]) / h]]
    const det = J[0][0] * J[1][1] - J[0][1] * J[1][0]
    if (Math.abs(det) < 1e-12) return null
    const dx = [(J[1][1] * f0[0] - J[0][1] * f0[1]) / det, (-J[1][0] * f0[0] + J[0][0] * f0[1]) / det]
    const step = Math.min(1, 0.7 / Math.max(Math.abs(dx[0]), Math.abs(dx[1]), 1e-9))
    x = [x[0] - step * dx[0], x[1] - step * dx[1]]
    if (x.some(v => v < -4 || v > 2.5)) return null
  }
  const g = grid(Math.exp(x[0]), Math.exp(x[1]))
  return Math.abs(g.H - pH) + Math.abs(g.A - pA) < 0.005 ? { lh: Math.exp(x[0]), la: Math.exp(x[1]) } : null
}

const sel = (m: IMatch, k: string) => m.sels.find(s => s.key === k)
// Match Odds chances at a moment, normalised to 100%; null if any price is missing or the book looks broken
function moAt(m: IMatch, at: 'px120' | 'px60' | 'px10' | 'close') {
  const H = sel(m, 'H'), D = sel(m, 'D'), A = sel(m, 'A')
  const ph = H?.[at], pd = D?.[at], pa = A?.[at]
  if (!ph || !pd || !pa) return null
  const book = 1 / ph + 1 / pd + 1 / pa
  if (book < 0.95 || book > 1.12) return null
  return { H: (1 / ph) / book, D: (1 / pd) / book, A: (1 / pa) / book, px: [ph, pd, pa] }
}

// ------------------------------------------------------------------ 1. cross-market
function crossMarket(ms: IMatch[], d: Deps): string[] {
  const L: string[] = ['', '### Two markets, one score: does the Match Odds price agree with the Over/Under price?', '',
    'Every football market is a slice of the final score. The Match Odds price fixes two goal rates (a Poisson score grid with the Dixon-Coles low-score correction), and those rates give a fair chance of 3+ goals. The Over/Under market is priced by a different crowd. Below, "the Match Odds grid" plays the model and the Over/Under price plays the market, both 10 minutes before kick-off. Needs no results data at all.', '']
  const items: BlendItem[] = []
  const gaps: number[] = []
  for (const m of ms) {
    const mo = moAt(m, 'px10'), O = sel(m, 'O'), U = sel(m, 'U')
    if (!mo || !O?.px10 || !U?.px10 || O.won === U.won) continue
    const book = 1 / O.px10 + 1 / U.px10
    if (book < 0.9 || book > 1.15) continue
    const g = solveGrid(mo.H, mo.A)
    if (!g) continue
    const pm = clamp((1 / O.px10) / book), pb = clamp(grid(g.lh, g.la).O)
    const pm60 = O.px60 && U.px60 ? (1 / O.px60) / (1 / O.px60 + 1 / U.px60) : null
    items.push({ month: m.month, pm, pm60, pb, won: O.won, pxO: O.px10, pxU: U.px10 })
    gaps.push(pb - pm)
  }
  if (items.length < 3000) { L.push(`Not enough matches with both markets priced 10 minutes before kick-off (${items.length}).`); return L }
  const sd = Math.sqrt(mean(gaps.map(g => g * g)) - mean(gaps) ** 2)
  L.push(`${items.length.toLocaleString('en-GB')} matches. On average the grid's Over chance is ${pct(mean(gaps))} away from the Over/Under market (a typical gap either way of ${fx(sd * 100, 1)} points): ${Math.abs(mean(gaps)) > 0.01 ? 'the plain Poisson grid is a little off on goal totals, which α in the blend corrects for' : 'the two markets agree closely on average'}. The question is whether the match-by-match gaps carry information.`, '')
  L.push(...blendReport(items, d, 'the Match Odds grid'))
  return L
}

// ------------------------------------------------------------------ 2. implied ratings → price prediction
// Ratings follow the market: after each match, its closing Match Odds price nudges both teams'
// ratings towards what the price implied. Supremacy s = logit(home chance ÷ (home + away chance)).
// The forecast for a match uses only closing prices of earlier matches.
type Pred = { m: IMatch; month: string; g: number; move: number; sEarly: number; sClose: number; pxE: [number, number]; pxC: [number, number]; imp: [number, number, number] }
const ETA = 0.3            // how far each new closing price moves a rating (about the last 5 or 6 matches count)
// Sportshacker's draw curve: the draw chance as a function of how even the match is
const drawFromX = (x: number) => Math.min(0.34, Math.max(0.05, 0.2969 - 0.7744 * (x - 0.4995) ** 2))

function impliedPredictions(ms: IMatch[]): Pred[] {
  const r = new Map<string, number>(), n = new Map<string, number>(), hfa = new Map<string, number>()
  const out: Pred[] = []
  for (const m of ms) {
    const hk = m.country + '|' + m.home, ak = m.country + '|' + m.away
    const close = moAt(m, 'close')
    const pred = (r.get(hk) ?? 0) - (r.get(ak) ?? 0) + (hfa.get(m.country) ?? 0.35)
    const early = moAt(m, 'px120')
    if (close && early && (n.get(hk) ?? 0) >= 4 && (n.get(ak) ?? 0) >= 4) {
      const sE = logit(early.H / (early.H + early.A)), sC = logit(close.H / (close.H + close.A))
      const x = 1 / (1 + Math.exp(-pred)), dr = drawFromX(x)
      out.push({ m, month: m.month, g: pred - sE, move: sC - sE, sEarly: sE, sClose: sC, pxE: [early.px[0], early.px[2]], pxC: [close.px[0], close.px[2]], imp: [x * (1 - dr), dr, (1 - x) * (1 - dr)] })
    }
    if (close) {
      const s = logit(close.H / (close.H + close.A)), e = s - pred
      r.set(hk, (r.get(hk) ?? 0) + ETA * e / 2); r.set(ak, (r.get(ak) ?? 0) - ETA * e / 2)
      hfa.set(m.country, (hfa.get(m.country) ?? 0.35) + 0.01 * e)
      n.set(hk, (n.get(hk) ?? 0) + 1); n.set(ak, (n.get(ak) ?? 0) + 1)
    }
  }
  return out
}

function pricePrediction(preds: Pred[], cut: string, d: Deps): string[] {
  const L: string[] = ['', '### Predicting the price, not the result: implied team ratings', '',
    'Like implied volatility in options: each team\'s strength is backed out of the closing Match Odds prices of its recent matches (no results used). That gives a forecast of where the next match\'s price should settle. The test: when the price 2 hours before kick-off disagrees with the forecast, does it move towards the forecast by the off? If it does, the early price is beatable: back early and close out at the off.', '']
  if (preds.length < 3000) { L.push(`Not enough matches with prices 2 hours before and at kick-off yet (${preds.length}).`); return L }
  // slope: what fraction of the gap closes by the off
  const fitSlope = (xs: Pred[]) => {
    const sxx = xs.reduce((a, p) => a + p.g * p.g, 0), sxy = xs.reduce((a, p) => a + p.g * p.move, 0), b = sxx ? sxy / sxx : 0
    const res = xs.map(p => p.move - b * p.g), s2 = res.reduce((a, v) => a + v * v, 0) / Math.max(1, xs.length - 1)
    const se = Math.sqrt(s2 / Math.max(1e-12, sxx))
    return { b, se, t: se ? b / se : 0 }
  }
  const early = preds.filter(p => p.month < cut), later = preds.filter(p => p.month >= cut)
  const all = fitSlope(preds), e = fitSlope(early), l = fitSlope(later)
  L.push(`${preds.length.toLocaleString('en-GB')} matches. **Share of the gap that closes by kick-off: ${Math.round(all.b * 100)}%** (± ${Math.round(all.se * 100)}; earlier months ${Math.round(e.b * 100)}%, later months ${Math.round(l.b * 100)}%, p on the later months ${pfmt(1 - normCdf(l.t))}). 0% would mean the forecast tells you nothing about where the price goes; 100% that the price always ends where the forecast said.`, '')
  const bands: [number, number, string][] = [[-9, -0.3, 'forecast says away much shorter'], [-0.3, -0.1, 'away a little shorter'], [-0.1, 0.1, 'agree'], [0.1, 0.3, 'home a little shorter'], [0.3, 9, 'home much shorter']]
  const rows: (string | number)[][] = []
  for (const [lo, hi, nm] of bands) {
    const xs = preds.filter(p => p.g >= lo && p.g < hi)
    if (xs.length < 50) continue
    const toward = xs.filter(p => Math.sign(p.move) === Math.sign(p.g) && p.move !== 0).length
    rows.push([nm, xs.length.toLocaleString('en-GB'), fx(mean(xs.map(p => p.g)), 3), fx(mean(xs.map(p => p.move)), 3), lo < -0.1 || hi > 0.1 ? `${Math.round(toward / xs.length * 100)}%` : '–'])
  }
  L.push('**Gap against move** (in supremacy units: log-odds of home against away; 0.1 is roughly 2 to 3 points of home-win chance):', '', table(['Forecast vs the 2-hour price', 'Matches', 'Average gap', 'Average move to the off', 'Moved towards the forecast'], rows), '')
  // trades: back the side the forecast prefers 2 hours out, lay it at the off (one tick worse each way)
  const trows: (string | number)[][] = []
  for (const thr of [0.1, 0.2, 0.3]) for (const set of [preds, later]) {
    const ok = (p: Pred) => { const e = p.g > 0 ? p.pxE[0] : p.pxE[1], c = p.g > 0 ? p.pxC[0] : p.pxC[1]; return e >= 1.1 && e <= 30 && c >= 1.1 && c <= 30 }
    const bets = set.filter(p => Math.abs(p.g) >= thr && ok(p)).map(p => ({ month: p.month, value: 0, actual: p.g > 0 ? d.hedge('back', p.pxE[0], p.pxC[0]) : d.hedge('back', p.pxE[1], p.pxC[1]) }))
    trows.push(betRows(d, `Gap ${thr}+: back the side the forecast prefers 2 hours out (priced 1.1 to 30), lay at the off${set === later ? ` (later months, ${cut} on)` : ''}`, bets))
  }
  L.push('**Trading it** (in at the 2-hour price, out one tick worse at the off, after commission, per £1):', '', table(['Rule', 'Trades', 'Return', 'p', 'Months up'], trows), '')
  return L
}

// ------------------------------------------------------------------ 3. implied versus fundamental
function impliedVsFundamental(ms: IMatch[], preds: Map<IMatch, Pred>, cut: string): string[] {
  const L: string[] = ['', '### The market\'s view against a results model: who is right when they disagree?', '',
    'Match Odds, 10 minutes before kick-off. Starting from the price, does adding each of these improve the forecast of the result, on months the fit never saw? Dixon-Coles is the results model (fundamental, backward-looking); implied ratings are the market\'s own view from recent matches (forward-looking); the 2-hour price shows whether late moves overshoot.', '']
  // columns: 0 log price chance, 1 home, 2 draw, 3 log Dixon-Coles chance, 4 log implied-ratings chance, 5 log 2-hour price chance
  const k = 6, gs: Group[] = [], hasDc: boolean[] = []
  for (const m of ms) {
    const mo = moAt(m, 'px10'), p = preds.get(m), early = moAt(m, 'px120')
    const H = sel(m, 'H'), D = sel(m, 'D'), A = sel(m, 'A')
    if (!mo || !p || !early || !H || !D || !A || [H, D, A].filter(s => s.won).length !== 1) continue
    const dc = m.dc ? [m.dc.H, m.dc.D, m.dc.A] : [mo.H, mo.D, mo.A]
    const pm = [mo.H, mo.D, mo.A], pe = [early.H, early.D, early.A]
    const X = new Float64Array(3 * k)
    for (let i = 0; i < 3; i++) { const o = i * k; X[o] = Math.log(pm[i]); X[o + 1] = i === 0 ? 1 : 0; X[o + 2] = i === 1 ? 1 : 0; X[o + 3] = Math.log(Math.max(0.01, dc[i])) - Math.log(pm[i]); X[o + 4] = Math.log(p.imp[i]) - Math.log(pm[i]); X[o + 5] = Math.log(pe[i]) - Math.log(pm[i]) }
    gs.push({ month: m.month, n: 3, X, win: [H, D, A].findIndex(s => s.won) })
    hasDc.push(!!m.dc)
  }
  const run = (set: Group[], vars: { name: string; col: number }[], label: string) => {
    const train = set.filter(g => g.month < cut), test = set.filter(g => g.month >= cut)
    if (train.length < 1500 || test.length < 500) return [`${label}: not enough matches yet (${train.length} to fit, ${test.length} to check).`, '']
    standardise(train, [train, test], k, [0, 1, 2])
    const base = fit(cols(train, k, [0, 1, 2]), 3, 0)
    const baseTest = llEach(cols(test, k, [0, 1, 2]), base.beta)
    const allCols = [0, 1, 2, ...vars.map(v => v.col)]
    const full = fit(cols(train, k, allCols), allCols.length)
    const g = gainTest(baseTest, llEach(cols(test, k, allCols), full.beta))
    return [`${label} (${train.length.toLocaleString('en-GB')} matches to fit, ${test.length.toLocaleString('en-GB')} to check). Each variable is the gap between it and the price, so its weight says which way to lean: + towards it, − away from it.`, '',
      table(['Variable (its gap from the price)', 'Weight (z)', 'Gain per 1,000 matches', 'p', 'Verdict'], variableTable(train, test, k, [0, 1, 2], vars, baseTest)), '',
      `All of them together: ${g.perRace > 0 ? 'better' : 'not better'} than the price alone by ${fx(g.perRace * 1000, 2)} per 1,000 matches, p ${pfmt(g.p)}.`, '']
  }
  const imp = { name: "Implied ratings (the market's view from recent matches)", col: 4 }, early = { name: 'The price 2 hours before (did the late move overshoot?)', col: 5 }
  L.push(...run(gs.map(g => ({ ...g, X: Float64Array.from(g.X) })), [imp, early], 'All matches with implied ratings'))
  const withDc = gs.filter((_, i) => hasDc[i]).map(g => ({ ...g, X: Float64Array.from(g.X) }))
  if (withDc.length >= 2000) L.push(...run(withDc, [{ name: 'Dixon-Coles (the results model)', col: 3 }, imp, early], 'Matches with a Dixon-Coles forecast too'))
  else L.push('The Dixon-Coles comparison needs the Correct Score results imported first.', '')
  return L
}

// ------------------------------------------------------------------ all three
export function impliedSection(matches: IMatch[], cut: string, d: Deps): string[] {
  const ms = [...matches].sort((a, b) => a.t - b.t)
  const L: string[] = ['', '## Football: markets against each other (ideas from Sportshacker)']
  L.push(...crossMarket(ms, d))
  const preds = impliedPredictions(ms)
  L.push(...pricePrediction(preds, cut, d))
  const pm = new Map<IMatch, Pred>(preds.map(p => [p.m, p]))
  L.push(...impliedVsFundamental(ms, pm, cut))
  return L
}

// ================================================================== racing

// ------------------------------------------------------------------ implied horse ratings
// Each horse's strength is backed out of the Starting Prices of its earlier races: after each race,
// every runner's rating moves towards what its SP implied, relative to the others in that race.
// Because a rating only means something against the rest of a field, horses who have met better
// or worse fields carry that through. Today's forecast uses earlier races only.
export type RRow = { race: string; month: string; t: number; horse: string; n: number; rt: string; p: number; won: boolean
  e2: number | null; px: (number | null)[]; last: number | null; imp?: number | null }
const ETA_H = 0.5

export function horseImplied(rows: RRow[]) {
  const byRace = new Map<string, RRow[]>()
  for (const r of rows) { const a = byRace.get(r.race); if (a) a.push(r); else byRace.set(r.race, [r]) }
  const races = [...byRace.values()].sort((a, b) => a[0].t - b[0].t)
  const rating = new Map<string, number>()
  for (const rs of races) {
    const known = rs.filter(r => rating.has(r.horse))
    const avgR = known.length ? known.reduce((a, r) => a + rating.get(r.horse)!, 0) / known.length : 0
    const cur = rs.map(r => rating.get(r.horse) ?? avgR)
    const mx = Math.max(...cur), ex = cur.map(v => Math.exp(v - mx)), z = ex.reduce((a, b) => a + b, 0)
    // a forecast only when most of the field has run before
    const ok = rs.length >= 4 && known.length >= 0.6 * rs.length
    rs.forEach((r, i) => { r.imp = ok && rating.has(r.horse) ? ex[i] / z : null })
    // update: move each rating towards its SP (new horses jump straight there)
    const lz = Math.log(z) + mx
    rs.forEach((r, i) => {
      const err = Math.log(Math.max(1e-4, r.p)) - (cur[i] - lz)
      rating.set(r.horse, cur[i] + (rating.has(r.horse) ? ETA_H : 1) * err)
    })
  }
}

// ------------------------------------------------------------------ racing price path
export function racingPricePath(rows: RRow[], cut: string, i60: number, d: Deps): string[] {
  const L: string[] = ['', '### 10. Predicting the price, not the result (racing): implied horse ratings', '',
    'Each horse\'s strength is backed out of the Starting Prices of its earlier races, relative to the fields it met (no results used, only prices). That forecasts each runner\'s chance in today\'s race before the market forms. The test: when the price 2 hours or 60 minutes before the off disagrees with the forecast, does it move towards it by the off? If so, back the horses the forecast likes early and lay them at the off (or the reverse).', '']
  const byRace = new Map<string, RRow[]>()
  for (const r of rows) { const a = byRace.get(r.race); if (a) a.push(r); else byRace.set(r.race, [r]) }
  type P = { month: string; g: number; move: number; e: number; c: number }
  for (const [label, at] of [['2 hours before', (r: RRow) => r.e2], ['60 minutes before', (r: RRow) => r.px[i60]]] as const) {
    const ps: P[] = []
    for (const rs of byRace.values()) {
      if (rs.some(r => r.imp == null) || rs.filter(r => at(r) && r.last).length < rs.length * 0.8) continue
      const be = rs.reduce((a, r) => a + (at(r) ? 1 / at(r)! : 0), 0), bc = rs.reduce((a, r) => a + (r.last ? 1 / r.last : 0), 0)
      for (const r of rs) {
        const e = at(r), c = r.last
        if (!e || !c || e < 1.5 || e > 30 || c > 50) continue
        const pe = (1 / e) / be, pc = (1 / c) / bc
        ps.push({ month: r.month, g: Math.log(r.imp!) - Math.log(pe), move: Math.log(pc) - Math.log(pe), e, c })
      }
    }
    if (ps.length < 3000) { L.push(`**${label}:** not enough races yet where most of the field has run before (${ps.length} runners).`, ''); continue }
    const sxx = ps.reduce((a, p) => a + p.g * p.g, 0), b = ps.reduce((a, p) => a + p.g * p.move, 0) / sxx
    const later = ps.filter(p => p.month >= cut), lx = later.reduce((a, p) => a + p.g * p.g, 0), lb = lx ? later.reduce((a, p) => a + p.g * p.move, 0) / lx : 0
    const res = later.map(p => p.move - lb * p.g), se = Math.sqrt(res.reduce((a, v) => a + v * v, 0) / Math.max(1, later.length - 1) / Math.max(1e-12, lx))
    L.push(`**${label}:** ${ps.length.toLocaleString('en-GB')} runners priced 1.5 to 30. Share of the gap that closes by the off: **${Math.round(b * 100)}%** (later months ${Math.round(lb * 100)}%, p ${pfmt(1 - normCdf(se ? lb / se : 0))}).`, '')
    const bands: [number, number, string][] = [[-9, -0.7, 'forecast much bigger than the price'], [-0.7, -0.3, 'a little bigger'], [-0.3, 0.3, 'agree'], [0.3, 0.7, 'a little shorter'], [0.7, 9, 'forecast much shorter than the price']]
    const rowsB: (string | number)[][] = []
    for (const [lo, hi, nm] of bands) {
      const xs = ps.filter(p => p.g >= lo && p.g < hi)
      if (xs.length < 100) continue
      const toward = xs.filter(p => Math.sign(p.move) === Math.sign(p.g) && p.move !== 0).length
      rowsB.push([nm, xs.length.toLocaleString('en-GB'), fx(mean(xs.map(p => p.g)), 2), fx(mean(xs.map(p => p.move)), 3), lo < -0.3 || hi > 0.3 ? `${Math.round(toward / xs.length * 100)}%` : '–'])
    }
    L.push(table(['Forecast vs the price', 'Runners', 'Average gap (log chance)', 'Average move to the off', 'Moved towards the forecast'], rowsB), '')
    const trows: (string | number)[][] = []
    for (const thr of [0.3, 0.5, 0.8]) {
      const back = ps.filter(p => p.g >= thr).map(p => ({ month: p.month, value: 0, actual: d.hedge('back', p.e, p.c) }))
      const lay = ps.filter(p => p.g <= -thr).map(p => ({ month: p.month, value: 0, actual: d.hedge('lay', p.e, p.c) }))
      trows.push(betRows(d, `Forecast ${thr}+ shorter: back ${label}, lay at the off`, back), betRows(d, `Forecast ${thr}+ bigger: lay ${label}, back at the off`, lay))
      trows.push(betRows(d, `… the same back trade, later months only (${cut} on)`, back.filter(b => b.month >= cut)))
    }
    L.push(table(['Rule', 'Trades', 'Return', 'p', 'Months up'], trows), '')
  }
  return L
}

// ------------------------------------------------------------------ Win against Place
// The Win market implies each horse's chance of finishing in the places. The textbook way is the
// Harville formula (if the favourite wins, the rest share 2nd place in proportion to their win
// chances); Benter found it overrates favourites for 2nd and 3rd, and damped it with powers 0.81
// and 0.65. Both are compared with the Place market itself.
export type PlaceRace = { month: string; rt: string; n: number; nw: number; pw: number[]; px: number[]; placed: boolean[] }

export function placeRacesOf(d: HistDay): PlaceRace[] {
  const { markets, snaps } = expandHistory(d, 'racing')
  const nwOf = new Map(d.markets.map(m => [m.id, m.nw]))
  const win = new Map<string, typeof markets[number]>()
  for (const m of markets) if (m.market_type === 'WIN') win.set(`${m.event}|${m.start_at}`, m)
  const out: PlaceRace[] = []
  for (const pm of markets) {
    if (pm.market_type !== 'PLACE' || !pm.winners?.length) continue
    const wm = win.get(`${pm.event}|${pm.start_at}`)
    if (!wm || !wm.winners?.length) continue
    const nw = nwOf.get(pm.market_id) ?? pm.winners.length
    const wp = pickPath(wm, snaps.get(wm.market_id) ?? [], [300], 120), pp = pickPath(pm, snaps.get(pm.market_id) ?? [], [300], 120)
    const w5 = wp['300'] ?? wp[OFF], p5 = pp['300'] ?? pp[OFF]
    if (!w5 || !p5) continue
    const ids = wm.runners.map(r => r.id).filter(id => !wm.removed?.includes(id) && !pm.removed?.includes(id))
    const wpx = ids.map(id => { const x = w5.runners.find(q => q[0] === id); return x ? (x[1] ?? x[5]) : null })
    const ppx = ids.map(id => { const x = p5.runners.find(q => q[0] === id); return x ? (x[1] ?? x[5]) : null })
    if (ids.length < 5 || nw < 2 || nw > 3 || wpx.some(v => !v) || ppx.filter(v => v).length < ids.length * 0.8) continue
    const bw = wpx.reduce((a: number, v) => a + 1 / v!, 0)
    const worst = Math.max(...ppx.filter((v): v is number => !!v)) * 1.5
    out.push({ month: pm.start_at.slice(0, 7), rt: pm.race_type ?? 'Unknown', n: ids.length, nw, pw: wpx.map(v => (1 / v!) / bw), px: ppx.map(v => v ?? worst), placed: ids.map(id => pm.winners!.includes(id)) })
  }
  return out
}

// Chance of each horse finishing in the first nw (2 or 3), Harville with damping powers g2, g3
export function harvillePlace(p: number[], nw: number, g2 = 1, g3 = 1): number[] {
  const n = p.length
  const pow = (g: number) => { const s = p.map(v => Math.pow(v, g)), z = s.reduce((a, b) => a + b, 0); return s.map(v => v / z) }
  const s2 = pow(g2), s3 = pow(g3)
  const out = [...p]
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
    if (b === a) continue
    const pab = p[a] * s2[b] / (1 - s2[a])
    out[b] += pab
    if (nw >= 3) { const rest = 1 - s3[a] - s3[b]; if (rest > 1e-9) for (let c = 0; c < n; c++) if (c !== a && c !== b) out[c] += pab * s3[c] / rest }
  }
  return out.map(v => Math.min(0.995, v))
}

export function winVsPlace(races: PlaceRace[], cut: string, d: Deps): string[] {
  const L: string[] = ['', '### 11. Win market against Place market', '',
    'The Win market implies each horse\'s chance of placing. Two ways of working it out: Harville (if one horse wins, the others share second place in proportion to their win chances) and Benter\'s version, which damps the favourites for 2nd and 3rd (powers 0.81 and 0.65) because Harville is known to overrate them. Both are compared with the Place market, 5 minutes before the off, in races paying 2 or 3 places. If the Place market is the sloppier one, backing or laying places where it\'s out of line with the Win market should pay.', '']
  if (races.length < 1500) { L.push(`Needs Place markets: ${races.length} races with both markets so far. Import them with: sudo bash /opt/flowstate/recorder/deploy/history.sh 2025-11-01 2026-10-31 racing --only=PLACE`, ''); return L }
  type H = { month: string; pm: number; ph: number; pb: number; placed: boolean; px: number; fav: boolean }
  const hs: H[] = []
  for (const r of races) {
    const ph = harvillePlace(r.pw, r.nw), pb = harvillePlace(r.pw, r.nw, 0.81, 0.65)
    const bk = r.px.reduce((a, v) => a + 1 / v, 0)
    const favIdx = r.pw.indexOf(Math.max(...r.pw))
    r.px.forEach((px, i) => {
      if (px < 1.05 || px > 30) return
      hs.push({ month: r.month, pm: clamp((1 / px) / bk * r.nw), ph: clamp(ph[i]), pb: clamp(pb[i]), placed: r.placed[i], px, fav: i === favIdx })
    })
  }
  const months = Array.from(new Set(hs.map(h => h.month))).sort()
  L.push(`${races.length.toLocaleString('en-GB')} races, ${hs.length.toLocaleString('en-GB')} runners (${months[0]} to ${months[months.length - 1]}).`, '')
  // forecast quality: log loss of each, on every runner (nothing fitted)
  const lossOf = (f: (h: H) => number) => -mean(hs.map(h => ll1(f(h), h.placed ? 1 : 0)))
  const favs = hs.filter(h => h.fav)
  L.push(table(['Forecast of placing', 'Log loss (lower is better)', 'Favourites: says', 'Favourites: actually placed'], [
    ['The Place market', fx(lossOf(h => h.pm), 4), pct(mean(favs.map(h => h.pm))).replace('+', ''), pct(mean(favs.map(h => h.placed ? 1 : 0))).replace('+', '')],
    ['Win market through Harville', fx(lossOf(h => h.ph), 4), pct(mean(favs.map(h => h.ph))).replace('+', ''), '″'],
    ['Win market through Benter\'s damped Harville', fx(lossOf(h => h.pb), 4), pct(mean(favs.map(h => h.pb))).replace('+', ''), '″'],
  ]), '')
  // disagreement bands (Benter version vs Place market)
  const bands: [number, number, string][] = [[-1, -0.08, '8+ points below'], [-0.08, -0.03, '3 to 8 below'], [-0.03, 0.03, 'within 3'], [0.03, 0.08, '3 to 8 above'], [0.08, 1, '8+ above']]
  const drows: (string | number)[][] = []
  for (const [lo, hi, nm] of bands) {
    const xs = hs.filter(h => h.pb - h.pm >= lo && h.pb - h.pm < hi)
    if (xs.length < 50) continue
    const bets = lo >= 0.03 ? xs.map(h => d.backBet(h.month, tickDown(h.px), h.pm, h.placed)) : hi <= -0.03 ? xs.map(h => d.layBet(h.month, tickUp(h.px), h.pm, h.placed)) : []
    const t = bets.length > 2 ? (() => { const a = bets.map(b => b.actual), m = mean(a), sd = Math.sqrt(a.reduce((x, v) => x + (v - m) ** 2, 0) / (a.length - 1)); return sd ? m / (sd / Math.sqrt(a.length)) : 0 })() : 0
    drows.push([nm, xs.length.toLocaleString('en-GB'), pct(mean(xs.map(h => h.pm))).replace('+', ''), pct(mean(xs.map(h => h.pb))).replace('+', ''), pct(mean(xs.map(h => h.placed ? 1 : 0))).replace('+', ''),
      bets.length ? `${lo >= 0 ? 'Back' : 'Lay'} the place ${pct(mean(bets.map(b => b.actual)))}` : '–', bets.length ? pfmt(d.pBets(bets, t)) : '–'])
  }
  L.push('', '**Where the Win market (damped Harville) disagrees with the Place market.** Return: back the place where the Win market says it\'s more likely, lay it where it says less, one tick worse, after commission (lay returns per £1 of the backer\'s stake).', '',
    table(['Win market vs Place market', 'Runners', 'Place market says', 'Win market says', 'Actually placed', 'Return', 'p'], drows), '')
  // blend: logit(place) = logit(Place market) + α + β × (logit(Win-implied) − logit(Place market)), fitted before the cut, judged after
  const rowOf = (h: H): LRow => ({ x: [1, logit(h.pb) - logit(h.pm)], off: logit(h.pm), y: h.placed ? 1 : 0 })
  const tr = hs.filter(h => h.month < cut), te = hs.filter(h => h.month >= cut)
  if (tr.length > 3000 && te.length > 1000) {
    const f = fitLogistic(tr.map(rowOf), 2)
    const base = te.map(h => ll1(h.pm, h.placed ? 1 : 0)), blend = te.map(h => ll1(predLogistic(rowOf(h), f.beta), h.placed ? 1 : 0))
    const g = gainTest(Float64Array.from(base), Float64Array.from(blend))
    L.push(`**β = ${fx(f.beta[1], 3)} ± ${fx(f.se[1], 3)}** (fitted before ${cut}): ${f.beta[1] - 2 * f.se[1] > 0 ? `the Win market carries information the Place market misses; the best forecast moves about ${Math.round(f.beta[1] * 100)}% of the way from the Place price towards the Win market's view` : 'no sign the Win market knows more than the Place market'}. On ${cut} onwards that blend is ${g.perRace > 0 ? 'better' : 'not better'} than the Place market by ${fx(g.perRace * 1000, 2)} per 1,000 runners, p ${pfmt(g.p)}.`, '')
    const brows: (string | number)[][] = []
    for (const thr of [0.02, 0.05, 0.1]) {
      const back: ReturnType<Deps['backBet']>[] = [], lay: ReturnType<Deps['layBet']>[] = []
      for (const h of te) {
        const p = predLogistic(rowOf(h), f.beta), B = tickDown(h.px), Lp = tickUp(h.px)
        if (p * (B - 1) * 0.95 - (1 - p) >= thr) back.push(d.backBet(h.month, B, h.pm, h.placed))
        else if ((1 - p) * 0.95 - p * (Lp - 1) >= thr) lay.push(d.layBet(h.month, Lp, h.pm, h.placed))
      }
      brows.push(betRows(d, `Back the place where the blend's edge is ${thr * 100}%+`, back), betRows(d, `Lay the place where the blend's edge is ${thr * 100}%+`, lay))
    }
    L.push(`**Betting the blend on ${cut} onwards** (Place price 5 minutes before the off, one tick worse, after commission):`, '', table(['Rule', 'Bets', 'ROI', 'p', 'Months up'], brows), '')
  }
  L.push('These use last traded prices. The recorder now saves Place markets with real back and lay prices too, so this can be rechecked on prices you could actually take.', '')
  return L
}
