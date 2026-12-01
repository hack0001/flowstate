// Bill Benter's method: a model of each runner's chance from fundamentals (form), then combined
// with the market's own price, and the combination is what you bet from.
//
//   Stage 1 (fundamental model): score = w1·factor1 + w2·factor2 + ...   chance = e^score / Σ e^score
//   Stage 2 (combined):          score = α·log(model chance) + β·log(market chance)
//
// Both are conditional logit models ("which one of these runners wins?"), fitted by maximum
// likelihood. Everything is fitted on the earlier months and judged on the later months only.
//
// The key question for each variable is not "does it predict the winner?" (the price already does
// that) but "does it add anything to the price?". So each variable is tested as price + variable
// against price alone, on months the fit never saw.
//
// Reads only. Places no bets.

import { tickDown, tickUp } from '../../lib/betfair/ticks'

const C = 0.05

// ------------------------------------------------------------------ small helpers (kept local, no import cycle)
const pct = (x: number, dp = 1) => (x >= 0 ? '+' : '−') + Math.abs(x * 100).toFixed(dp) + '%'
const fx = (x: number, dp = 2) => x.toFixed(dp)
const pfmt = (p: number) => p < 0.0001 ? '<0.0001' : p.toFixed(4)
function table(head: string[], rows: (string | number)[][]) {
  return [`| ${head.join(' | ')} |`, `|${head.map((_, i) => i ? '---:' : '---').join('|')}|`, ...rows.map(r => `| ${r.join(' | ')} |`)].join('\n')
}
function normCdf(z: number) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z)), d = 0.3989423 * Math.exp(-z * z / 2)
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))))
  return z > 0 ? 1 - p : p
}
const mean = (xs: ArrayLike<number>) => { let s = 0; for (let i = 0; i < xs.length; i++) s += xs[i]; return xs.length ? s / xs.length : 0 }
function tOf(xs: ArrayLike<number>) {
  const n = xs.length; if (n < 3) return 0
  const m = mean(xs); let v = 0
  for (let i = 0; i < n; i++) v += (xs[i] - m) ** 2
  const sd = Math.sqrt(v / (n - 1))
  return sd > 0 ? m / (sd / Math.sqrt(n)) : 0
}

// The scout's bet helpers, passed in so lay bets get the same exact winner-count check.
export type BetLike = { month: string; value: number; actual: number }
export type Deps = {
  backBet: (month: string, price: number, p: number, won: boolean) => BetLike
  layBet: (month: string, price: number, p: number, won: boolean) => BetLike
  pBets: (bets: BetLike[], t: number) => number
  hedge: (side: 'back' | 'lay', entry: number, exit: number) => number   // in at entry, out one tick worse, after commission, per £1
}

// ------------------------------------------------------------------ the conditional logit
// One group = one race (or one match market): n alternatives, k numbers each (row-major), one winner.
export type Group = { month: string; n: number; X: Float64Array; win: number }

function solve(A: Float64Array, b: Float64Array, k: number): Float64Array {
  const M = Float64Array.from(A), x = Float64Array.from(b)
  for (let c = 0; c < k; c++) {
    let piv = c
    for (let r = c + 1; r < k; r++) if (Math.abs(M[r * k + c]) > Math.abs(M[piv * k + c])) piv = r
    if (piv !== c) { for (let j = 0; j < k; j++) { const t = M[c * k + j]; M[c * k + j] = M[piv * k + j]; M[piv * k + j] = t } const t = x[c]; x[c] = x[piv]; x[piv] = t }
    const d = M[c * k + c] || 1e-12
    for (let r = c + 1; r < k; r++) { const f = M[r * k + c] / d; if (!f) continue; for (let j = c; j < k; j++) M[r * k + j] -= f * M[c * k + j]; x[r] -= f * x[c] }
  }
  for (let c = k - 1; c >= 0; c--) { let s = x[c]; for (let j = c + 1; j < k; j++) s -= M[c * k + j] * x[j]; x[c] = s / (M[c * k + c] || 1e-12) }
  return x
}

// Chances for one group under weights beta.
export function probs(g: Group, beta: Float64Array): Float64Array {
  const k = beta.length, p = new Float64Array(g.n)
  let mx = -Infinity
  for (let i = 0; i < g.n; i++) { let s = 0; for (let j = 0; j < k; j++) s += g.X[i * k + j] * beta[j]; p[i] = s; if (s > mx) mx = s }
  let Z = 0
  for (let i = 0; i < g.n; i++) { p[i] = Math.exp(p[i] - mx); Z += p[i] }
  for (let i = 0; i < g.n; i++) p[i] /= Z
  return p
}
const llOf = (gs: Group[], beta: Float64Array) => gs.reduce((a, g) => a + Math.log(Math.max(1e-300, probs(g, beta)[g.win])), 0)
// log-likelihood of each group (for paired tests between two models on the same races)
export const llEach = (gs: Group[], beta: Float64Array) => Float64Array.from(gs, g => Math.log(Math.max(1e-300, probs(g, beta)[g.win])))

// Newton-Raphson with step halving and a small ridge (keeps rare factors from running away).
export function fit(gs: Group[], k: number, ridge = 0.5): { beta: Float64Array; se: Float64Array; ll: number } {
  let beta = new Float64Array(k), ll = llOf(gs, beta) - 0
  let info = new Float64Array(k * k)
  for (let it = 0; it < 40; it++) {
    const g = new Float64Array(k), H = new Float64Array(k * k)
    for (const G of gs) {
      const p = probs(G, beta), xbar = new Float64Array(k)
      for (let i = 0; i < G.n; i++) for (let j = 0; j < k; j++) xbar[j] += p[i] * G.X[i * k + j]
      for (let j = 0; j < k; j++) g[j] += G.X[G.win * k + j] - xbar[j]
      for (let i = 0; i < G.n; i++) {
        if (p[i] < 1e-12) continue
        for (let a = 0; a < k; a++) { const da = G.X[i * k + a] - xbar[a]; if (!da) continue; for (let b = a; b < k; b++) H[a * k + b] += p[i] * da * (G.X[i * k + b] - xbar[b]) }
      }
    }
    for (let a = 0; a < k; a++) { for (let b = 0; b < a; b++) H[a * k + b] = H[b * k + a]; g[a] -= ridge * beta[a]; H[a * k + a] += ridge }
    info = H
    const step = solve(H, g, k)
    let lam = 1, next = beta, nll = -Infinity
    const pen = (b: Float64Array) => { let s = 0; for (let j = 0; j < k; j++) s += b[j] * b[j]; return ridge * s / 2 }
    for (let h = 0; h < 12; h++) {
      next = Float64Array.from(beta, (b, j) => b + lam * step[j])
      nll = llOf(gs, next)
      if (nll - pen(next) >= ll - pen(beta) - 1e-9) break
      lam /= 2
    }
    let moved = 0
    for (let j = 0; j < k; j++) moved = Math.max(moved, Math.abs(next[j] - beta[j]))
    beta = next; ll = nll
    if (moved < 1e-6) break
  }
  const se = new Float64Array(k)
  for (let j = 0; j < k; j++) { const e = new Float64Array(k); e[j] = 1; se[j] = Math.sqrt(Math.max(0, solve(info, e, k)[j])) }
  return { beta, se, ll }
}

// Pull out columns of a group set (e.g. the price alone, or the price plus one factor).
export function cols(gs: Group[], k: number, pick: number[]): Group[] {
  const m = pick.length
  return gs.map(g => { const X = new Float64Array(g.n * m); for (let i = 0; i < g.n; i++) pick.forEach((c, j) => { X[i * m + j] = g.X[i * k + c] }); return { month: g.month, n: g.n, X, win: g.win } })
}

// Scale each column to mean 0, sd 1 using the training groups only, so weights are comparable.
export function standardise(train: Group[], all: Group[][], k: number, skip: number[] = []) {
  const mu = new Float64Array(k), sd = new Float64Array(k)
  let n = 0
  for (const g of train) for (let i = 0; i < g.n; i++) { n++; for (let j = 0; j < k; j++) mu[j] += g.X[i * k + j] }
  for (let j = 0; j < k; j++) mu[j] /= Math.max(1, n)
  for (const g of train) for (let i = 0; i < g.n; i++) for (let j = 0; j < k; j++) sd[j] += (g.X[i * k + j] - mu[j]) ** 2
  for (let j = 0; j < k; j++) sd[j] = Math.sqrt(sd[j] / Math.max(1, n - 1)) || 1
  for (const set of all) for (const g of set) for (let i = 0; i < g.n; i++) for (let j = 0; j < k; j++) if (!skip.includes(j)) g.X[i * k + j] = (g.X[i * k + j] - mu[j]) / sd[j]
}

// McFadden R² against picking at random (what Benter reported): 1 − LL(model) / LL(random).
export const r2 = (gs: Group[], ll: number) => { const l0 = gs.reduce((a, g) => a + Math.log(1 / g.n), 0); return 1 - ll / l0 }

// "Does adding this make predictions better on months it never saw?" Paired over the test groups.
export function gainTest(testA: Float64Array, testB: Float64Array) {
  const d = Float64Array.from(testB, (v, i) => v - testA[i])
  const t = tOf(d)
  return { perRace: mean(d), t, p: 1 - normCdf(t) }
}

// ------------------------------------------------------------------ known-answer test
// Fake races where we KNOW the answer: each runner has an ability the market knows, a "hidden"
// factor that really matters (weight 0.5) which the market only half prices in, and a "useless"
// factor with no effect at all. If the method works it must (1) find the hidden factor adds to the
// price, with weight close to the half the market missed, (2) find nothing in the useless factor,
// and (3) make money from the hidden factor but not from the useless one.
function rng(seed: number) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 } }
function gauss(r: () => number) { let u = 0, v = 0; while (!u) u = r(); while (!v) v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v) }

export function selfTest(d: Deps): string[] {
  const r = rng(20261128)
  const races = 9000, n = 8, cut = 6000
  type Fake = { month: string; logPm: number[]; hidden: number[]; useless: number[]; price: number[]; pm: number[]; win: number }
  const fakes: Fake[] = []
  for (let k = 0; k < races; k++) {
    const ability = Array.from({ length: n }, () => gauss(r) * 0.9)
    const hidden = Array.from({ length: n }, () => gauss(r)), useless = Array.from({ length: n }, () => gauss(r))
    const truth = ability.map((a, i) => a + 0.5 * hidden[i])
    const market = ability.map((a, i) => a + 0.25 * hidden[i] + gauss(r) * 0.15)    // the market prices in half the hidden factor
    const sm = (s: number[]) => { const m = Math.max(...s), e = s.map(x => Math.exp(x - m)), z = e.reduce((a, b) => a + b, 0); return e.map(x => x / z) }
    const pt = sm(truth), pm = sm(market)
    let u = r(), win = 0
    for (; win < n - 1; win++) { u -= pt[win]; if (u <= 0) break }
    const price = pm.map(p => Math.max(1.01, Math.min(1000, Math.round(1 / p * 100) / 100)))
    fakes.push({ month: k < cut ? `train-${Math.floor(k / 500)}` : `test-${Math.floor(k / 500)}`, logPm: pm.map(Math.log), hidden, useless, price, pm, win })
  }
  const toGroups = (fs: Fake[], extra: 'none' | 'hidden' | 'useless'): Group[] => fs.map(f => {
    const k = extra === 'none' ? 1 : 2, X = new Float64Array(n * k)
    for (let i = 0; i < n; i++) { X[i * k] = f.logPm[i]; if (k === 2) X[i * k + 1] = extra === 'hidden' ? f.hidden[i] : f.useless[i] }
    return { month: f.month, n, X, win: f.win }
  })
  const tr = fakes.slice(0, cut), te = fakes.slice(cut)
  const base = fit(toGroups(tr, 'none'), 1, 0)
  const baseTest = llEach(toGroups(te, 'none'), base.beta)
  const L: string[] = ['### Proof the method works: a known-answer test', '',
    `${races.toLocaleString('en-GB')} made-up races of ${n} runners where the true answer is known. Each runner has an ability the market knows, a **hidden factor** that really matters (true weight 0.50) but which the market only half prices in, and a **useless factor** with no effect. The model is fitted on the first ${cut.toLocaleString('en-GB')} races and judged on the last ${(races - cut).toLocaleString('en-GB')}, the same way as the real data below.`, '']
  const rows: (string | number)[][] = []
  for (const extra of ['hidden', 'useless'] as const) {
    const f = fit(toGroups(tr, extra), 2, 0)
    const gt = gainTest(baseTest, llEach(toGroups(te, extra), f.beta))
    // bet the test races where price + factor says the price is too big
    const bets: BetLike[] = []
    for (const fk of te) {
      const g = toGroups([fk], extra)[0], p = probs(g, f.beta)
      for (let i = 0; i < n; i++) if (p[i] * (fk.price[i] - 1) * (1 - C) - (1 - p[i]) >= 0.1) bets.push(d.backBet(fk.month, fk.price[i], fk.pm[i], i === fk.win))
    }
    const roi = mean(bets.map(b => b.actual)), t = tOf(bets.map(b => b.actual))
    rows.push([extra === 'hidden' ? 'Hidden factor (really matters, true extra weight 0.25)' : 'Useless factor (no effect)', `${fx(f.beta[1], 2)} ± ${fx(f.se[1], 2)}`, fx(gt.perRace * 1000, 2), pfmt(gt.p),
      bets.length ? bets.length.toLocaleString('en-GB') : '0 (model agrees with the price)', bets.length ? pct(roi) : '–', bets.length ? pfmt(d.pBets(bets, t)) : '–'])
  }
  L.push(table(['Factor', 'Weight found', 'Gain per 1,000 races', 'p (better than price alone)', 'Value bets', 'ROI', 'p (profit)'], rows), '')
  L.push(`Price alone gets a weight of ${fx(base.beta[0], 2)} (1.00 would mean the market is exactly right on average). The method should find a weight near 0.25 for the hidden factor (the half the market missed), near 0 for the useless one, a real gain and profit only from the hidden one. If it does, the same test on the real data can be trusted: a variable that "works" there is one the market hasn't fully priced, and one that doesn't is already in the price.`, '')
  return L
}

// ------------------------------------------------------------------ shared report pieces
export type Var = { name: string; col: number }
// Price + each variable against price alone, on the later months.
export function variableTable(train: Group[], test: Group[], k: number, priceCols: number[], vars: Var[], baseTest: Float64Array): (string | number)[][] {
  return vars.map(v => {
    const pick = [...priceCols, v.col]
    const f = fit(cols(train, k, pick), pick.length)
    const g = gainTest(baseTest, llEach(cols(test, k, pick), f.beta))
    const w = f.beta[pick.length - 1], se = f.se[pick.length - 1]
    const z = se ? w / se : 0
    // both halves must agree: a clear weight on the earlier months AND better forecasts on the later months
    const verdict = g.p < 0.05 && g.perRace > 0 ? (Math.abs(z) >= 2 ? '✓ adds to the price' : 'weak: only shows on the later months') : Math.abs(z) >= 2 ? 'real on old months, not on new' : 'already in the price'
    return [v.name, `${fx(w, 3)} (z ${fx(z, 1)})`, fx(g.perRace * 1000, 2), pfmt(g.p), verdict]
  })
}

export function betRows(d: Deps, label: string, bets: BetLike[]): (string | number)[] {
  const byM = new Map<string, number>()
  for (const b of bets) byM.set(b.month, (byM.get(b.month) ?? 0) + b.actual)
  const t = tOf(bets.map(b => b.actual))
  return [label, bets.length.toLocaleString('en-GB'), bets.length ? pct(mean(bets.map(b => b.actual))) : '–', bets.length ? pfmt(d.pBets(bets, t)) : '–', `${[...byM.values()].filter(v => v > 0).length}/${byM.size}`]
}

function calibration(test: Group[], pModel: Float64Array[], pMkt: Float64Array[]): (string | number)[][] {
  const edges = [0, 0.05, 0.1, 0.2, 0.35, 1.01]
  const rows: (string | number)[][] = []
  for (let b = 0; b < edges.length - 1; b++) {
    let n = 0, sm = 0, sk = 0, w = 0
    test.forEach((g, gi) => { for (let i = 0; i < g.n; i++) { const p = pModel[gi][i]; if (p >= edges[b] && p < edges[b + 1]) { n++; sm += p; sk += pMkt[gi][i]; if (i === g.win) w++ } } })
    if (n) rows.push([`${Math.round(edges[b] * 100)}% to ${Math.round(Math.min(1, edges[b + 1]) * 100)}%`, n.toLocaleString('en-GB'), pct(sk / n).replace('+', ''), pct(sm / n).replace('+', ''), pct(w / n).replace('+', '')])
  }
  return rows
}

// ------------------------------------------------------------------ racing
export type RRunner = {
  race: string; month: string; t: number; px: (number | null)[]; sp: number; p: number; won: boolean; imp?: number | null
  h?: { runs: number; days: number; lastWon: boolean; lastFavLost: boolean; lastSp: number; lastMove: number | null; course: boolean; distDelta: number | null; typeChange: boolean }
}

// i20 / i60: where the 20- and 60-minute prices sit in each runner's px array
export function racingBenter(runners: RRunner[], cut: string, i20: number, i60: number, d: Deps): string[] {
  const L: string[] = ['', '### 8. Benter model: form plus the market price', '']
  // features: 0 log market chance at 20 min (the price), 1 today's move 60→20 min, 2 today's price vs last SP,
  // then fundamentals (known before the day): 3.. below
  const FUND = ['First run in the data', 'Days since last run', 'Won last time', 'Beaten favourite last time', 'Chance at last SP', 'Steamed (+) or drifted (−) last time', 'Run at this course before', 'Up 2f+ in distance', 'Down 2f+ in distance', 'Switching race type', 'Number of earlier runs']
  const k = 3 + FUND.length + 1          // the last column: implied rating from earlier SPs, against today's price
  const byRace = new Map<string, RRunner[]>()
  for (const r of runners) if (r.h) { const a = byRace.get(r.race); if (a) a.push(r); else byRace.set(r.race, [r]) }
  type Meta = { rs: RRunner[]; pm: Float64Array; px: number[] }
  const groups: Group[] = [], meta: Meta[] = []
  // missing values (first runs) are filled with the average of the runs that have one; the "first run" flag carries the difference
  const fillMean = (vals: (number | null)[]) => { const ok = vals.filter((v): v is number => v !== null); return ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : 0 }
  const allDays = fillMean(runners.map(r => r.h && r.h.runs ? Math.log1p(r.h.days) : null))
  const allLast = fillMean(runners.map(r => r.h && r.h.runs && r.h.lastSp ? Math.log(1 / r.h.lastSp) : null))
  for (const rs of byRace.values()) {
    if (rs.filter(r => r.won).length !== 1 || rs.length < 3) continue
    const seen = rs.map(r => r.px[i20]).filter((v): v is number => !!v)
    if (seen.length < rs.length * 0.6) continue
    const worst = Math.min(1000, Math.max(...seen) * 1.5)
    const px = rs.map(r => r.px[i20] ?? worst)
    const book = px.reduce((a, v) => a + 1 / v, 0)
    const pm = Float64Array.from(px, v => (1 / v) / book)
    const px60 = rs.map(r => r.px[i60] ?? r.px[i20] ?? worst), b60 = px60.reduce((a, v) => a + 1 / v, 0)
    const X = new Float64Array(rs.length * k)
    rs.forEach((r, i) => {
      const h = r.h!, o = i * k, first = h.runs === 0
      X[o] = Math.log(pm[i])
      X[o + 1] = Math.log(pm[i] / ((1 / px60[i]) / b60))
      X[o + 2] = !first && h.lastSp ? Math.log(h.lastSp / px[i]) : 0
      const f = [first ? 1 : 0, first ? allDays : Math.log1p(h.days), h.lastWon ? 1 : 0, h.lastFavLost ? 1 : 0, first || !h.lastSp ? allLast : Math.log(1 / h.lastSp),
        h.lastMove ?? 0, h.course ? 1 : 0, (h.distDelta ?? 0) >= 2 ? 1 : 0, (h.distDelta ?? 0) <= -2 ? 1 : 0, !first && h.typeChange ? 1 : 0, Math.log1p(h.runs)]
      f.forEach((v, j) => { X[o + 3 + j] = v })
      X[o + k - 1] = r.imp ? Math.log(r.imp) - Math.log(pm[i]) : 0
    })
    groups.push({ month: rs[0].month, n: rs.length, X, win: rs.findIndex(r => r.won) })
    meta.push({ rs, pm, px })
  }
  const isTest = groups.map(g => g.month >= cut)
  const train = groups.filter((_, i) => !isTest[i]), test = groups.filter((_, i) => isTest[i]), testMeta = meta.filter((_, i) => isTest[i])
  if (train.length < 1500 || test.length < 500) { L.push(`Not enough races yet (${train.length} to fit, ${test.length} to check).`); return L }
  standardise(train, [train, test], k, [0])                 // the price stays as log chance, so its weight reads directly

  L.push(`${groups.length.toLocaleString('en-GB')} races with form for every runner (fitted on ${train.length.toLocaleString('en-GB')} races before ${cut}, judged on ${test.length.toLocaleString('en-GB')} from ${cut} on). The market price is the 20-minute price; form uses only runs before the race. Factor weights are per standard deviation, so they compare with each other.`, '')

  // 1. how good is each model, on the later months
  const mkt = fit(cols(train, k, [0]), 1, 0)
  const mktTest = llEach(cols(test, k, [0]), mkt.beta)
  const fundCols = FUND.map((_, j) => 3 + j)
  const fund = fit(cols(train, k, fundCols), fundCols.length)
  const fundP = (gs: Group[]) => gs.map(g => probs(cols([g], k, fundCols)[0], fund.beta))
  // stage 2: log(model chance) and log(market chance)
  const stage2 = (gs: Group[]) => { const fp = fundP(gs); return gs.map((g, gi) => { const X = new Float64Array(g.n * 2); for (let i = 0; i < g.n; i++) { X[i * 2] = Math.log(Math.max(1e-9, fp[gi][i])); X[i * 2 + 1] = g.X[i * k] } return { month: g.month, n: g.n, X, win: g.win } }) }
  const s2train = stage2(train), s2test = stage2(test)
  const comb = fit(s2train, 2, 0)
  const combTest = llEach(s2test, comb.beta)
  const rawTest = test.reduce((a, g) => a + g.X[g.win * k], 0)                  // the price as it stands, no fitting
  const sum = (a: Float64Array) => a.reduce((x, y) => x + y, 0)
  const fundTest = sum(llEach(cols(test, k, fundCols), fund.beta))
  const cg = gainTest(mktTest, combTest)
  L.push('**How well each one predicts the winner on the later months** (R² as Benter reported it: 0 = no better than picking at random, higher is better):', '')
  L.push(table(['Model', 'R² (later months)'], [
    ['The price as it stands', fx(r2(test, rawTest), 4)],
    ['The price, corrected for the favourite-longshot bias', fx(r2(test, sum(mktTest)), 4)],
    ['Form alone (stage 1)', fx(r2(test, fundTest), 4)],
    [`Form + price (Benter stage 2: ${fx(comb.beta[0], 2)} × log form chance + ${fx(comb.beta[1], 2)} × log price chance)`, fx(r2(test, sum(combTest)), 4)],
  ]), '')
  L.push(`Form + price against the price alone: ${cg.perRace > 0 ? 'better' : 'not better'} by ${fx(cg.perRace * 1000, 2)} per 1,000 races, p ${pfmt(cg.p)}. ${cg.p < 0.05 && cg.perRace > 0 ? '**Form adds information the price hasn\'t fully taken in.**' : 'So far the price already contains what this form data knows; better data (ratings, trainer, jockey, times) is what would change this.'}`, '')

  // 2. each variable against the price alone
  L.push('', '**Does each variable add anything to the price?** Price + that one variable, against price alone, on the later months:', '')
  const vars: Var[] = [{ name: "Today's move 60→20 min (market)", col: 1 }, { name: "Today's price vs last SP (market)", col: 2 }, { name: 'Implied rating from earlier SPs, vs the price (market)', col: k - 1 }, ...FUND.map((nm, j) => ({ name: nm, col: 3 + j }))]
  L.push(table(['Variable', 'Weight (z)', 'Gain per 1,000 races', 'p', 'Verdict'], variableTable(train, test, k, [0], vars, mktTest)), '')
  L.push('Weight: + means runners with more of it win more often than their price says, − less often. The z is from the earlier months; the gain and p are on the later months only. A variable only gets ✓ when both agree (z of 2+ on the earlier months and p below 0.05 on the later ones), so one lucky half can\'t pass it.', '')

  // 3. calibration of the combined model
  const pComb = s2test.map(g => probs(g, comb.beta))
  L.push('', '**Calibration on the later months** (when the model says 10%, do 10% win?):', '')
  L.push(table(['Model chance', 'Runners', 'Price says', 'Model says', 'Actually won'], calibration(test, pComb, testMeta.map(m => m.pm))), '')

  // 4. value bets from the combined chance, at the 20-minute price one tick worse
  const rows: (string | number)[][] = []
  for (const thr of [0.05, 0.1, 0.2]) {
    const back: BetLike[] = [], lay: BetLike[] = []
    testMeta.forEach((m, gi) => m.rs.forEach((r, i) => {
      if (!r.px[i20]) return
      const p = pComb[gi][i], B = tickDown(r.px[i20]!), Lp = tickUp(r.px[i20]!)
      if (p * (B - 1) * (1 - C) - (1 - p) >= thr) back.push(d.backBet(r.month, B, r.p, r.won))
      if ((1 - p) * (1 - C) - p * (Lp - 1) >= thr) lay.push(d.layBet(r.month, Lp, r.p, r.won))
    }))
    rows.push(betRows(d, `Back where form + price gives ${thr * 100}%+ edge`, back), betRows(d, `Lay where form + price gives ${thr * 100}%+ edge`, lay))
  }
  L.push('', '**Betting it on the later months** (20-minute price one tick worse, after commission; p is checked on the winner count too):', '')
  L.push(table(['Rule', 'Bets', 'ROI', 'p', 'Months up'], rows), '')
  return L
}

// ------------------------------------------------------------------ football
export type FMatchLike = { t: number; month: string; country: string; home: string; away: string; sels: { key: string; px60: number | null; close: number | null; won: boolean }[] }

// Fundamentals built match by match from results only (no scores needed): Elo ratings, recent
// points, rest days, and how often each team's games go over 2.5. Each match sees only earlier ones.
export function footballBenter(matches: FMatchLike[], cut: string, d: Deps): string[] {
  const L: string[] = ['', '### Benter model for football: team strength plus the market price', '']
  const ms = [...matches].sort((a, b) => a.t - b.t)
  const elo = new Map<string, number>(), pts = new Map<string, number[]>(), overs = new Map<string, number[]>(), lastT = new Map<string, number>(), games = new Map<string, number>()
  const K = 20, HA = 60
  // Match Odds: rows H, D, A. Columns: 0 log price chance, 1 home, 2 draw, 3 Elo, 4 form, 5 rest
  // Over/Under: rows Over, Under. Columns: 0 log price chance, 1 over, 2 teams' over-2.5 rate, 3 Elo gap, 4 combined form
  type MOMeta = { month: string; px: number[]; pm: number[]; won: boolean[] }
  const mo: Group[] = [], moMeta: MOMeta[] = [], ou: Group[] = [], ouMeta: MOMeta[] = []
  const avgLast = (a: number[] | undefined, n: number) => a && a.length ? a.slice(-n).reduce((x, y) => x + y, 0) / Math.min(n, a.length) : null
  for (const m of ms) {
    const hk = m.country + '|' + m.home, ak = m.country + '|' + m.away
    const sel = (key: string) => m.sels.find(s => s.key === key)
    const H = sel('H'), D = sel('D'), A = sel('A'), O = sel('O'), U = sel('U')
    const ready = (games.get(hk) ?? 0) >= 5 && (games.get(ak) ?? 0) >= 5
    const rh = elo.get(hk) ?? 1500, ra = elo.get(ak) ?? 1500
    const de = (rh + HA - ra) / 100
    const fh = avgLast(pts.get(hk), 6) ?? 1.35, fa = avgLast(pts.get(ak), 6) ?? 1.35
    const rest = (k: string) => Math.min(14, lastT.has(k) ? (m.t - lastT.get(k)!) / 86_400_000 : 14)
    const rs = (rest(hk) - rest(ak)) / 7
    if (ready && H?.px60 && D?.px60 && A?.px60 && [H, D, A].filter(s => s.won).length === 1) {
      const px = [H.px60, D.px60, A.px60], book = px.reduce((a, v) => a + 1 / v, 0), pm = px.map(v => (1 / v) / book)
      const X = new Float64Array(3 * 6)
      const row = (i: number, v: number[]) => v.forEach((x, j) => { X[i * 6 + j] = x })
      row(0, [Math.log(pm[0]), 1, 0, de, fh - fa, rs])
      row(1, [Math.log(pm[1]), 0, 1, -Math.abs(de), -Math.abs(fh - fa), 0])
      row(2, [Math.log(pm[2]), 0, 0, -de, fa - fh, -rs])
      mo.push({ month: m.month, n: 3, X, win: [H, D, A].findIndex(s => s.won) })
      moMeta.push({ month: m.month, px, pm, won: [H.won, D.won, A.won] })
    }
    const orh = avgLast(overs.get(hk), 10), ora = avgLast(overs.get(ak), 10)
    if (ready && O?.px60 && U?.px60 && orh !== null && ora !== null && O.won !== U.won) {
      const px = [O.px60, U.px60], book = 1 / px[0] + 1 / px[1], pm = px.map(v => (1 / v) / book)
      const X = Float64Array.from([Math.log(pm[0]), 1, (orh + ora) / 2 - 0.5, Math.abs(de), (fh + fa) / 2 - 1.35, Math.log(pm[1]), 0, 0, 0, 0])
      ou.push({ month: m.month, n: 2, X, win: O.won ? 0 : 1 })
      ouMeta.push({ month: m.month, px, pm, won: [O.won, U.won] })
    }
    // update after the match, from its result
    if (H && D && A && [H, D, A].some(s => s.won)) {
      const s = H.won ? 1 : D.won ? 0.5 : 0, e = 1 / (1 + Math.pow(10, -(rh + HA - ra) / 400))
      elo.set(hk, rh + K * (s - e)); elo.set(ak, ra - K * (s - e))
      const push = (mp: Map<string, number[]>, k: string, v: number) => { const a = mp.get(k) ?? []; a.push(v); if (a.length > 12) a.shift(); mp.set(k, a) }
      push(pts, hk, H.won ? 3 : D.won ? 1 : 0); push(pts, ak, A.won ? 3 : D.won ? 1 : 0)
      games.set(hk, (games.get(hk) ?? 0) + 1); games.set(ak, (games.get(ak) ?? 0) + 1)
      lastT.set(hk, m.t); lastT.set(ak, m.t)
      if (O && U && O.won !== U.won) { push(overs, hk, O.won ? 1 : 0); push(overs, ak, O.won ? 1 : 0) }
    }
  }
  if (mo.length < 3000) { L.push(`Not enough matches with prices an hour before kick-off yet (${mo.length}).`); return L }
  L.push(`Team strength is built match by match from results alone: an Elo rating (home advantage included), points from the last 6 games, rest days, and how often each team's last 10 games went over 2.5 goals. Each match sees only games before it, and teams need 5+ earlier games. The market price is the price an hour before kick-off, when team news is usually out; if you bet later, the later price takes in the news and the model adds the fundamentals on top. Fitted before ${cut}, judged on ${cut} onwards.`, '')

  const section = (title: string, gs: Group[], meta: MOMeta[], k: number, priceCols: number[], fundCols: number[], vars: Var[], names: string[]) => {
    const isT = gs.map(g => g.month >= cut)
    const train = gs.filter((_, i) => !isT[i]), test = gs.filter((_, i) => isT[i]), tMeta = meta.filter((_, i) => isT[i])
    standardise(train, [train, test], k, [0, ...priceCols.filter(c => c !== 0)])
    const base = fit(cols(train, k, priceCols), priceCols.length, 0)
    const baseTest = llEach(cols(test, k, priceCols), base.beta)
    const fund = fit(cols(train, k, fundCols), fundCols.length)
    // stage 2: log model chance, log price chance, plus the same home/draw (or over) constants the price model gets
    const consts = priceCols.filter(c => c !== 0), w2 = 2 + consts.length
    const s2 = (set: Group[]) => set.map(g => { const fp = probs(cols([g], k, fundCols)[0], fund.beta); const X = new Float64Array(g.n * w2); for (let i = 0; i < g.n; i++) { X[i * w2] = Math.log(Math.max(1e-9, fp[i])); X[i * w2 + 1] = g.X[i * k]; consts.forEach((c, j) => { X[i * w2 + 2 + j] = g.X[i * k + c] }) } return { month: g.month, n: g.n, X, win: g.win } })
    const s2tr = s2(train), s2te = s2(test)
    const comb = fit(s2tr, w2, 0), combTest = llEach(s2te, comb.beta)
    const sum = (a: Float64Array) => a.reduce((x, y) => x + y, 0)
    const g = gainTest(baseTest, combTest)
    const out: string[] = [`#### ${title}`, '', `${train.length.toLocaleString('en-GB')} matches to fit, ${test.length.toLocaleString('en-GB')} to check.`, '']
    out.push(table(['Model', 'R² (later months)'], [
      ['The price as it stands', fx(r2(test, test.reduce((a, x) => a + x.X[x.win * k], 0)), 4)],
      ['The price, corrected for bias', fx(r2(test, sum(baseTest)), 4)],
      ['Team strength alone', fx(r2(test, sum(llEach(cols(test, k, fundCols), fund.beta))), 4)],
      [`Team strength + price (${fx(comb.beta[0], 2)} × log model + ${fx(comb.beta[1], 2)} × log price)`, fx(r2(test, sum(combTest)), 4)],
    ]), '')
    out.push(`Team strength + price against the price alone: ${g.perRace > 0 ? 'better' : 'not better'} by ${fx(g.perRace * 1000, 2)} per 1,000 matches, p ${pfmt(g.p)}.`, '')
    out.push('', table(['Variable', 'Weight (z)', 'Gain per 1,000 matches', 'p', 'Verdict'], variableTable(train, test, k, priceCols, vars, baseTest)), '')
    const pC = s2te.map(x => probs(x, comb.beta))
    const rows: (string | number)[][] = []
    for (const thr of [0.03, 0.05, 0.1]) {
      const back: BetLike[] = [], lay: BetLike[] = []
      tMeta.forEach((mm, gi) => mm.px.forEach((raw, i) => {
        const p = pC[gi][i], B = tickDown(raw), Lp = tickUp(raw)
        if (p * (B - 1) * (1 - C) - (1 - p) >= thr) back.push(d.backBet(mm.month, B, mm.pm[i], mm.won[i]))
        if ((1 - p) * (1 - C) - p * (Lp - 1) >= thr) lay.push(d.layBet(mm.month, Lp, mm.pm[i], mm.won[i]))
      }))
      rows.push(betRows(d, `Back where the model gives ${thr * 100}%+ edge`, back), betRows(d, `Lay where the model gives ${thr * 100}%+ edge`, lay))
    }
    out.push('', `Betting it on the later months (price an hour before, one tick worse, after commission; ${names.join(', ')}):`, '', table(['Rule', 'Bets', 'ROI', 'p', 'Months up'], rows), '')
    return out
  }
  L.push(...section('Match Odds (home, draw, away)', mo, moMeta, 6, [0, 1, 2], [1, 2, 3, 4, 5],
    [{ name: 'Elo rating gap', col: 3 }, { name: 'Points from the last 6 games', col: 4 }, { name: 'Rest days', col: 5 }], ['home, draw and away']))
  if (ou.length >= 3000) L.push(...section('Over/Under 2.5 goals', ou, ouMeta, 5, [0, 1], [1, 2, 3, 4],
    [{ name: "Teams' recent over-2.5 rate", col: 2 }, { name: 'Elo gap (mismatch)', col: 3 }, { name: 'Recent form of both teams', col: 4 }], ['Over and Under']))
  return L
}

// ------------------------------------------------------------------ Over 2.5: market + score model, the "disagreement" way
// Three forecasts for the same match, 10 minutes before kick-off (team news is in the price by then):
//   A. the market alone: Over and Under prices, normalised to 100%
//   B. the score model alone: Dixon-Coles chance of 3+ goals, from earlier matches only
//   C. logit(p) = logit(A) + α + β × [logit(B) − logit(A)]
// β is how far to move from the market towards the model: 0 = the model adds nothing, 0.25 = a
// quarter of the way. Starting from the price at bet time means team news already in the price
// isn't counted twice. C is fitted walk-forward: on all earlier matches, then used on the next
// three months, block by block, so every forecast judged is one that could have been made live.
export type OUMatch = { t: number; month: string; dc?: Record<string, number>; sels: { key: string; px60: number | null; px10?: number | null; won: boolean }[] }

const logit = (p: number) => Math.log(p / (1 - p))
const sig = (z: number) => 1 / (1 + Math.exp(-z))
export type LRow = { x: number[]; off: number; y: number }
export function fitLogistic(rows: LRow[], k: number, ridge = 1): { beta: Float64Array; se: Float64Array } {
  let beta = new Float64Array(k)
  let H = new Float64Array(k * k)
  for (let it = 0; it < 30; it++) {
    const g = new Float64Array(k); H = new Float64Array(k * k)
    for (const r of rows) {
      let z = r.off; for (let j = 0; j < k; j++) z += r.x[j] * beta[j]
      const p = sig(z), w = p * (1 - p)
      for (let a = 0; a < k; a++) { g[a] += (r.y - p) * r.x[a]; for (let b = 0; b < k; b++) H[a * k + b] += w * r.x[a] * r.x[b] }
    }
    for (let a = 0; a < k; a++) { g[a] -= ridge * beta[a]; H[a * k + a] += ridge }
    const step = solve(H, g, k)
    let moved = 0
    beta = Float64Array.from(beta, (b, j) => { moved = Math.max(moved, Math.abs(step[j])); return b + step[j] })
    if (moved < 1e-7) break
  }
  const se = new Float64Array(k)
  for (let j = 0; j < k; j++) { const e = new Float64Array(k); e[j] = 1; se[j] = Math.sqrt(Math.max(0, solve(H, e, k)[j])) }
  return { beta, se }
}
export const predLogistic = (r: LRow, beta: Float64Array) => { let z = r.off; for (let j = 0; j < beta.length; j++) z += r.x[j] * beta[j]; return sig(z) }
export const ll1 = (p: number, y: number) => Math.log(Math.max(1e-12, y ? p : 1 - p))

export function overUnderBlend(matches: OUMatch[], d: Deps): string[] {
  const L: string[] = ['', '### Over 2.5: the market plus the score model (does the model\'s disagreement add value?)', '']
  const items: BlendItem[] = []
  for (const m of [...matches].sort((a, b) => a.t - b.t)) {
    const O = m.sels.find(s => s.key === 'O'), U = m.sels.find(s => s.key === 'U')
    if (!m.dc || !O || !U || !O.px10 || !U.px10 || O.won === U.won) continue
    const book = 1 / O.px10 + 1 / U.px10
    if (book < 0.9 || book > 1.15) continue                              // a stale or broken pair of prices
    const pm = (1 / O.px10) / book
    const pm60 = O.px60 && U.px60 ? (1 / O.px60) / (1 / O.px60 + 1 / U.px60) : null
    const pb = Math.min(0.97, Math.max(0.03, m.dc.O))
    items.push({ month: m.month, pm: Math.min(0.97, Math.max(0.03, pm)), pm60, pb, won: O.won, pxO: O.px10, pxU: U.px10 })
  }
  if (items.length < 3000) { L.push(`Needs the Dixon-Coles forecasts from the Correct Score results (${items.length.toLocaleString('en-GB')} matches with a forecast and prices 10 minutes before kick-off so far).`); return L }
  L.push(`${items.length.toLocaleString('en-GB')} matches with Over/Under prices 10 minutes before kick-off and a Dixon-Coles forecast made from earlier matches only.`, '')
  L.push(...blendReport(items, d, 'the score model'))
  return L
}

export type BlendItem = { month: string; pm: number; pm60: number | null; pb: number; won: boolean; pxO: number; pxU: number }
// The shared report: A (market), B (a model), C (market + α + β × disagreement), walk-forward.
export function blendReport(items: BlendItem[], d: Deps, model: string): string[] {
  const L: string[] = []
  const months = Array.from(new Set(items.map(i => i.month))).sort()

  // 1. the disagreement table: no fitting at all, so every month counts
  L.push(`**Where ${model} disagrees with the market** (its chance of Over minus the market's, in points). If the model is just wrong, the actual rate follows the market; if its disagreement carries information, the actual rate moves towards the model. The return backs the side the model prefers, at the 10-minute price one tick worse, after commission.`, '')
  const bands: [number, number, string][] = [[-1, -0.1, '10+ below'], [-0.1, -0.05, '5 to 10 below'], [-0.05, -0.02, '2 to 5 below'], [-0.02, 0.02, 'within 2'], [0.02, 0.05, '2 to 5 above'], [0.05, 0.1, '5 to 10 above'], [0.1, 1, '10+ above']]
  const drows: (string | number)[][] = []
  for (const [lo, hi, nm] of bands) {
    const xs = items.filter(i => i.pb - i.pm >= lo && i.pb - i.pm < hi)
    if (xs.length < 30) continue
    const bets = lo >= 0.02 ? xs.map(i => d.backBet(i.month, tickDown(i.pxO), i.pm, i.won)) : hi <= -0.02 ? xs.map(i => d.backBet(i.month, tickDown(i.pxU), 1 - i.pm, !i.won)) : []
    const t = tOf(bets.map(b => b.actual))
    drows.push([nm, xs.length.toLocaleString('en-GB'), pct(mean(xs.map(i => i.pm))).replace('+', ''), pct(mean(xs.map(i => i.pb))).replace('+', ''), pct(mean(xs.map(i => i.won ? 1 : 0))).replace('+', ''),
      bets.length ? `${lo >= 0 ? 'Over' : 'Under'} ${pct(mean(bets.map(b => b.actual)))}` : '–', bets.length ? pfmt(d.pBets(bets, t)) : '–'])
  }
  L.push(table(['Model vs market', 'Matches', 'Market says', 'Model says', 'Actually over', 'Return', 'p'], drows), '')

  // 2. forecasts A, B, C walk-forward: fit on everything before each 3-month block, predict the block
  type Spec = { name: string; k: number; row: (i: BlendItem) => LRow | null }
  const specs: Spec[] = [
    { name: 'C. Market + α + β × disagreement', k: 2, row: i => ({ x: [1, logit(i.pb) - logit(i.pm)], off: logit(i.pm), y: i.won ? 1 : 0 }) },
    { name: 'C + the price move from 60 to 10 min', k: 3, row: i => i.pm60 === null ? null : ({ x: [1, logit(i.pb) - logit(i.pm), logit(i.pm) - logit(Math.min(0.97, Math.max(0.03, i.pm60)))], off: logit(i.pm), y: i.won ? 1 : 0 }) },
    { name: 'C with the disagreement split by size (small and large separately)', k: 3, row: i => { const dd = logit(i.pb) - logit(i.pm); return { x: [1, Math.abs(dd) < 0.2 ? dd : 0, Math.abs(dd) >= 0.2 ? dd : 0], off: logit(i.pm), y: i.won ? 1 : 0 } } },
  ]
  const warm = 6
  if (months.length < warm + 3) { L.push('Not enough months yet for the walk-forward test.'); return L }
  const blocks: string[][] = []
  for (let s = warm; s < months.length; s += 3) blocks.push(months.slice(s, s + 3))
  const judged = items.filter(i => i.month >= months[warm])
  const llA = Float64Array.from(judged, i => ll1(i.pm, i.won ? 1 : 0)), llB = Float64Array.from(judged, i => ll1(i.pb, i.won ? 1 : 0))
  const res: { name: string; ll: Float64Array; p: Float64Array; betas: number[]; final: { beta: Float64Array; se: Float64Array } }[] = []
  for (const sp of specs) {
    const ll = new Float64Array(judged.length).fill(NaN), pr = new Float64Array(judged.length).fill(NaN), betas: number[] = []
    for (const blk of blocks) {
      const tr = items.filter(i => i.month < blk[0]).map(sp.row).filter((r): r is LRow => !!r)
      if (tr.length < 1500) continue
      const f = fitLogistic(tr, sp.k)
      betas.push(f.beta[1])
      judged.forEach((i, j) => { if (!blk.includes(i.month)) return; const r = sp.row(i); if (!r) return; pr[j] = predLogistic(r, f.beta); ll[j] = ll1(pr[j], r.y) })
    }
    const all = items.map(sp.row).filter((r): r is LRow => !!r)
    res.push({ name: sp.name, ll, p: pr, betas, final: fitLogistic(all, sp.k) })
  }
  const ok = (a: Float64Array, b: Float64Array) => { const ia: number[] = [], ib: number[] = []; a.forEach((v, j) => { if (!Number.isNaN(v) && !Number.isNaN(b[j])) { ia.push(v); ib.push(b[j]) } }); return [Float64Array.from(ia), Float64Array.from(ib)] as const }
  const lossRow = (name: string, ll: Float64Array, vsA: boolean): (string | number)[] => {
    const [a, b] = ok(llA, ll), g = gainTest(a, b)
    return [name, fx(-mean(b), 4), vsA ? `${fx(g.perRace * 1000, 2)} (p ${pfmt(g.p)})` : '–']
  }
  L.push('', `**Forecast quality on ${judged.length.toLocaleString('en-GB')} matches, predicted block by block** (each 3-month block from models fitted only on the months before it; log loss, lower is better):`, '')
  L.push(table(['Forecast', 'Log loss', 'Gain on A per 1,000 matches'], [
    lossRow('A. Market alone (10 min before)', llA, false),
    lossRow(`B. ${model[0].toUpperCase() + model.slice(1)} alone`, llB, true),
    ...res.map(r => lossRow(r.name, r.ll, true)),
  ]), '')
  const c = res[0]
  const bFinal = c.final.beta[1], bSe = c.final.se[1]
  L.push(`**β (how far to move from the market towards the model): ${fx(bFinal, 3)} ± ${fx(bSe, 3)}** on all matches; it ranged from ${fx(Math.min(...c.betas), 3)} to ${fx(Math.max(...c.betas), 3)} across the walk-forward fits. ${bFinal - 2 * bSe > 0 ? `Clearly above 0: ${model}'s disagreement carries information the market hasn't fully priced, and the best blend moves about ${Math.round(bFinal * 100)}% of the way towards the model.` : bFinal + 2 * bSe < 0 ? 'Below 0: when the model disagrees, the market tends to be right and the model wrong (the market knows things the model doesn\'t, such as team news), so the disagreement is a signal to trust the price, not to bet.' : `Not clearly above 0: at 10 minutes before kick-off the market already contains what ${model} knows.`} α (a constant tilt towards Over or Under): ${fx(c.final.beta[0], 3)}.`, '')
  if (res[1] && res[1].final.se[2] < 0.9) L.push(`The price move from 60 to 10 minutes (team news and late money) gets a weight of ${fx(res[1].final.beta[2], 3)} ± ${fx(res[1].final.se[2], 3)}: ${Math.abs(res[1].final.beta[2]) > 2 * res[1].final.se[2] ? (res[1].final.beta[2] > 0 ? 'the move tends to continue (the price under-reacts to news)' : 'the move tends to overshoot (the price over-reacts)') : 'no sign the price under- or over-reacts; the news is priced in'}.`, '')

  // 3. calibration of C
  const edges = [0, 0.4, 0.5, 0.55, 0.6, 0.7, 1.01], crows: (string | number)[][] = []
  for (let b = 0; b < edges.length - 1; b++) {
    const js = judged.map((_, j) => j).filter(j => !Number.isNaN(c.p[j]) && c.p[j] >= edges[b] && c.p[j] < edges[b + 1])
    if (js.length < 30) continue
    crows.push([`${Math.round(edges[b] * 100)}% to ${Math.round(Math.min(1, edges[b + 1]) * 100)}%`, js.length.toLocaleString('en-GB'), pct(mean(js.map(j => judged[j].pm))).replace('+', ''), pct(mean(js.map(j => c.p[j]))).replace('+', ''), pct(mean(js.map(j => judged[j].won ? 1 : 0))).replace('+', '')])
  }
  L.push('', '**Calibration of C** (when the blend says 55%, do about 55% go over?):', '', table(['Blend says', 'Matches', 'Market said', 'Blend said', 'Actually over'], crows), '')

  // 4. betting C at the price you could take (one tick worse than the last trade, commission on winnings)
  const brows: (string | number)[][] = []
  for (const thr of [0, 0.02, 0.05]) {
    const bets: BetLike[] = []
    judged.forEach((i, j) => {
      const p = c.p[j]; if (Number.isNaN(p)) return
      const bo = tickDown(i.pxO), bu = tickDown(i.pxU)
      if (p * (bo - 1) * (1 - C) - (1 - p) > thr) bets.push(d.backBet(i.month, bo, i.pm, i.won))
      else if ((1 - p) * (bu - 1) * (1 - C) - p > thr) bets.push(d.backBet(i.month, bu, 1 - i.pm, !i.won))
    })
    brows.push(betRows(d, thr ? `Back Over or Under where the blend's edge is ${thr * 100}%+` : 'Back Over or Under wherever the blend shows any edge', bets))
  }
  L.push('', '**Betting the blend** (only on forecasts made walk-forward; break-even at 2.10 with 5% commission is 48.9%, so small disagreements rarely clear the costs):', '', table(['Rule', 'Bets', 'ROI', 'p', 'Months up'], brows), '')
  L.push('Not in this yet: expected goals, confirmed line-ups and real back/lay prices with the money available. Each one goes in as one more column in C and gets the same walk-forward test. Your recordings already have real back and lay prices from November.', '')
  return L
}
