// A simulated Betfair market, to test offering tactics where the free key's data can't.
//
// Each race has six horses whose TRUE chances add up to 100% (a softmax of hidden strengths). The strengths
// drift every second and now and then one jumps (news, a big gamble); because the chances are shares of
// 100%, when one horse comes in the others go out. Each horse has a real order book on Betfair's price
// ladder, with queues that fill first-come first-served. Four kinds of trader:
//   - market makers: rest money around the current price and top it up after it's taken (they know nothing);
//   - noise traders: back or lay at random, for no reason (the source of back-and-forth);
//   - informed traders: know the true chance, a few seconds late, and take any price that's wrong;
//   - your strategy: never takes a price to get in; rests offers, joins the back of the queue, and only
//     fills when the money ahead of it has been matched.
// Run across a grid of worlds (how much of the trading is informed, how quickly informed money reacts),
// each world's minute-level behaviour is compared with your recordings (which the delayed feed captures
// accurately), so you can see which worlds look like the real market and whether the tactics pay there.

import { priceAtIndex, tickIndex } from '../../lib/betfair/ticks'

const N_IDX = 350
const PRICE = Array.from({ length: N_IDX }, (_, i) => priceAtIndex(i))
const COMM = 0.05

export type SimCalibration = { ticksPerMin: number; revMin: number; topSize: number }
type Rng = () => number
function rngFrom(seed: number): Rng { let h = seed >>> 0; return () => { h = (h + 0x6D2B79F5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
const gauss = (r: Rng) => { let u = 0; while (!u) u = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r()) }
const poisson = (r: Rng, lam: number) => { let k = 0, p = Math.exp(-lam), s = p; const u = r(); while (u > s && k < 50) { k++; p *= lam / k; s += p } return k }

// One horse's book: back[i] = money you can back at price i (layers' offers), lay[i] = money you can lay at i (backers' offers)
class Book {
  back = new Float64Array(N_IDX); lay = new Float64Array(N_IDX)
  bestBack() { for (let i = N_IDX - 1; i >= 0; i--) if (this.back[i] > 0.5) return i; return -1 }
  bestLay() { for (let i = 0; i < N_IDX; i++) if (this.lay[i] > 0.5) return i; return -1 }
}
// a resting order of yours: a back offer waits in the lay column, a lay offer in the back column
type Mine = { side: 'back' | 'lay'; i: number; ahead: number; done: boolean }

type Strat = 'band' | 'join'
type Pos = { side: 'back' | 'lay'; entry: number; exitI: number; exitOrder: Mine; at: number }
type SState = { kind: Strat; orders: Mine[] | null; ordersAt: number; pos: Pos | null; lastQuote: number; rets: number[]; exitFilled: number }

function backRet(inP: number, outP: number) { const g = inP / outP - 1; return g > 0 ? g * (1 - COMM) : g }
function layRet(inP: number, outP: number) { const g = 1 - inP / outP; return g > 0 ? g * (1 - COMM) : g }

// Simulate one world; returns market statistics and the strategies' results.
function runWorld(opts: { record?: boolean; informed: number; delay: number; herd: number; value: number; races: number; seed: number; rate: number; depth: number; sigma: number; jumpP: number; jumpSd: number }) {
  const r = rngFrom(opts.seed)
  const strats: Record<Strat, SState> = { band: { kind: 'band', orders: null, ordersAt: 0, pos: null, lastQuote: 0, rets: [], exitFilled: 0 }, join: { kind: 'join', orders: null, ordersAt: 0, pos: null, lastQuote: 0, rets: [], exitFilled: 0 } }
  let minMoves = 0, minN = 0, minRev = 0, minNz = 0, rev5 = 0, nz5 = 0, v5 = 0, n5 = 0, v60 = 0, n60 = 0
  const H = 6, WARM = 120, LEN = 600
  const recorded: Tape[][] = []                                              // per race, per horse: the book every second
  for (let race = 0; race < opts.races; race++) {
    // hidden strengths -> true chances that always add up to 100%
    const base = [0.32, 0.22, 0.15, 0.12, 0.1, 0.09]
    const s = base.map(p => Math.log(p) + 0.25 * gauss(r))
    const probs = () => { const e = s.map(Math.exp), z = e.reduce((a, b) => a + b, 0); return e.map(x => x / z) }
    const books = Array.from({ length: H }, () => new Book())
    const fairHist: number[][] = []
    // open each book around the true price
    const p0 = probs()
    books.forEach((b, h) => { const f = Math.round(tickIndex(1 / p0[h])); for (let k = 0; k < 3; k++) { b.back[Math.max(0, f - k)] = opts.depth; b.lay[Math.min(N_IDX - 1, f + 1 + k)] = opts.depth } })
    const mids: number[][] = Array.from({ length: H }, () => [])
    // per-horse strategy state, reset each race
    const st: Record<Strat, SState[]> = { band: [], join: [] }
    for (const k of ['band', 'join'] as Strat[]) for (let h = 0; h < H; h++) st[k].push({ kind: k, orders: null, ordersAt: 0, pos: null, lastQuote: 0, rets: [], exitFilled: 0 })
    const filt: number[] = new Array(H).fill(NaN), noiseSq: number[] = new Array(H).fill(1)
    const tapes: Tape[] = Array.from({ length: H }, () => ({ bb: [], bl: [], sb: [], sl: [], lt: [], ltAt: [] }))
    const lastTrade = new Array(H).fill(-1), lastTradeAt = new Array(H).fill(-1)
    const anchor: number[] = new Array(H).fill(NaN)                           // value traders' idea of the right price (a 90-second average)

    for (let t = 0; t < WARM + LEN; t++) {
      // true chances move: drift every second, an occasional jump on one horse
      for (let h = 0; h < H; h++) s[h] += opts.sigma * gauss(r)
      if (r() < opts.jumpP) s[Math.floor(r() * H)] += opts.jumpSd * gauss(r)
      const p = probs()
      fairHist.push(p.map(x => tickIndex(1 / x)))
      const seen = fairHist[Math.max(0, fairHist.length - 1 - opts.delay)]          // what informed traders know now

      for (let h = 0; h < H; h++) {
        const b = books[h]
        let bb = b.bestBack(), bl = b.bestLay()
        if (bb < 0 && bl < 0) { const f = Math.round(fairHist[t][h]); bb = f; bl = f + 1; b.back[bb] = opts.depth; b.lay[bl] = opts.depth }
        if (bb < 0) { bb = bl - 1; b.back[bb] = opts.depth }
        if (bl < 0) { bl = bb + 1; b.lay[bl] = opts.depth }
        // market makers: top up the best two levels each side, sometimes improve a wide spread, let far-away money lapse
        for (const [arr, i0, dir] of [[b.back, bb, -1], [b.lay, bl, 1]] as const) for (let k = 0; k < 2; k++) { const i = i0 + dir * k; if (i >= 0 && i < N_IDX && arr[i] < opts.depth) arr[i] += 0.3 * (opts.depth - arr[i]) }
        if (bl - bb > 1 && r() < 0.3) { if (r() < 0.5) b.back[bb + 1] += opts.depth * 0.5; else b.lay[bl - 1] += opts.depth * 0.5 }
        for (let i = 0; i < N_IDX; i++) { if (b.back[i] && i < bb - 3) b.back[i] *= 0.8; if (b.lay[i] && i > bl + 3) b.lay[i] *= 0.8 }

        // the traders who take prices this second
        const take = (side: 'back' | 'lay', size: number) => {
          // backing takes layers' money (the back column) from the best (highest) price down; laying the reverse
          const arr = side === 'back' ? b.back : b.lay
          let rem = size
          while (rem > 0.01) {
            const i = side === 'back' ? b.bestBack() : b.bestLay()
            if (i < 0) break
            // a resting order of yours at a better price than this one would have been matched first
            for (const k of ['band', 'join'] as Strat[]) {
              const ss = st[k][h]
              for (const o of [...(ss.orders ?? []), ...(ss.pos ? [ss.pos.exitOrder] : [])]) {
                if (o.done) continue
                if (side === 'lay' && o.side === 'back' && o.i < i) o.done = true      // your back offer sat below the best lay price
                if (side === 'back' && o.side === 'lay' && o.i > i) o.done = true      // your lay offer sat above the best back price
              }
            }
            const m = Math.min(rem, arr[i]); arr[i] -= m; rem -= m
            if (m > 0) { lastTrade[h] = i; lastTradeAt[h] = t }
            // your resting orders at that price: the matched money clears the queue ahead first
            for (const k of ['band', 'join'] as Strat[]) {
              const ss = st[k][h]
              const mineList = [...(ss.orders ?? []), ...(ss.pos ? [ss.pos.exitOrder] : [])]
              for (const o of mineList) if (!o.done && o.i === i && (side === 'back' ? o.side === 'lay' : o.side === 'back')) { o.ahead -= m; if (o.ahead <= -2) o.done = true }
            }
            if (arr[i] <= 0.5) { arr[i] = 0; for (const k of ['band', 'join'] as Strat[]) { const ss = st[k][h]; for (const o of [...(ss.orders ?? []), ...(ss.pos ? [ss.pos.exitOrder] : [])]) if (!o.done && o.i === i && (side === 'back' ? o.side === 'lay' : o.side === 'back')) o.done = true } }
          }
        }
        const nNoise = poisson(r, opts.rate * (1 - opts.informed)), nInf = poisson(r, opts.rate * opts.informed)
        // herding: some noise traders chase the last 20 seconds' move (back a horse that's shortening, lay one that's drifting)
        const mh = mids[h], recent = mh.length > 20 ? mh[mh.length - 1] - mh[mh.length - 21] : 0
        for (let k = 0; k < nNoise; k++) {
          const size = opts.depth * 0.25 * Math.exp(0.8 * gauss(r))
          if (recent !== 0 && r() < opts.herd) take(recent < 0 ? 'back' : 'lay', size * 1.5)
          else if (r() < 0.7) take(r() < 0.5 ? 'back' : 'lay', size)
          else if (r() < 0.5) { const i = b.bestBack(); if (i >= 0) b.back[i] += size } else { const i = b.bestLay(); if (i >= 0) b.lay[i] += size }
        }
        // value traders: when the price has run 2+ ticks from its recent average, some think it's gone too far and take the other side
        { const cb = b.bestBack(), cl = b.bestLay(); if (cb >= 0 && cl >= 0 && !Number.isNaN(anchor[h])) { const m0 = (cb + cl) / 2
          if (m0 >= anchor[h] + 2 && r() < opts.value) take('back', opts.depth * 0.5)
          else if (m0 <= anchor[h] - 2 && r() < opts.value) take('lay', opts.depth * 0.5) } }
        for (let k = 0; k < nInf; k++) {
          const fair = seen[h], size = opts.depth * 1.2 * Math.exp(0.5 * gauss(r))
          const i1 = b.bestBack(), i2 = b.bestLay()
          if (i1 >= 0 && i1 > fair + 0.5) take('back', size)            // you can back at a bigger price than it should be
          else if (i2 >= 0 && i2 < fair - 0.5) take('lay', size)        // you can lay at a shorter price than it should be
        }

        // what the market shows now (the midpoint, in ticks)
        const nb = b.bestBack(), nl = b.bestLay()
        if (opts.record) { const tp = tapes[h]; tp.bb.push(nb); tp.bl.push(nl); tp.sb.push(nb >= 0 ? b.back[nb] : 0); tp.sl.push(nl >= 0 ? b.lay[nl] : 0); tp.lt.push(lastTrade[h]); tp.ltAt.push(lastTradeAt[h]) }
        if (nb < 0 || nl < 0) continue
        const mid = (nb + nl) / 2
        if (t >= WARM) mids[h].push(mid)
        // your strategies see the midpoint each second: a filter (about a 30-second average) and the noise size around it
        anchor[h] = Number.isNaN(anchor[h]) ? mid : anchor[h] + (1 - Math.exp(-1 / 90)) * (mid - anchor[h])
        if (Number.isNaN(filt[h])) filt[h] = mid
        filt[h] += (1 - Math.exp(-1 / 30)) * (mid - filt[h])
        noiseSq[h] += (1 - Math.exp(-1 / 60)) * ((mid - filt[h]) ** 2 - noiseSq[h])
        if (t < WARM) continue
        const tLeft = WARM + LEN - t
        for (const k of ['band', 'join'] as Strat[]) {
          const ss = st[k][h]
          if (ss.pos) {
            const ps = ss.pos
            if (ps.exitOrder.done) { ss.rets.push(ps.side === 'back' ? backRet(ps.entry, PRICE[ps.exitI]) : layRet(ps.entry, PRICE[ps.exitI])); ss.exitFilled++; ss.pos = null; ss.lastQuote = t }
            else if (t - ps.at >= 60 || tLeft <= 1) { const out = ps.side === 'back' ? PRICE[nl] : PRICE[nb]; ss.rets.push(ps.side === 'back' ? backRet(ps.entry, out) : layRet(ps.entry, out)); ss.pos = null; ss.lastQuote = t }
            continue
          }
          if (ss.orders) {
            const hit = ss.orders.find(o => o.done)
            if (hit) {
              const entry = PRICE[hit.i]
              const fI = Math.round(filt[h])
              const exitI = k === 'band' ? (hit.side === 'back' ? Math.min(fI, hit.i - 1) : Math.max(fI, hit.i + 1)) : (hit.side === 'back' ? hit.i - 1 : hit.i + 1)
              const exitSide = hit.side === 'back' ? 'lay' : 'back'
              // the exit joins the back of the queue at its price (nobody ahead if it's inside the spread)
              const aheadX = exitSide === 'lay' ? (exitI <= nb ? b.back[exitI] : 0) : (exitI >= nl ? b.lay[exitI] : 0)
              ss.pos = { side: hit.side, entry, exitI, exitOrder: { side: exitSide, i: exitI, ahead: aheadX, done: false }, at: t }
              ss.orders = null
              continue
            }
            if (t - ss.ordersAt >= 60) ss.orders = null
            else continue
          }
          if (t - ss.lastQuote < 30 || tLeft < 60) continue
          ss.lastQuote = t
          const n = Math.sqrt(noiseSq[h])
          let upI: number, dnI: number
          if (k === 'band') { upI = Math.max(nl, Math.round(filt[h] + 1.5 * n)); dnI = Math.min(nb, Math.round(filt[h] - 1.5 * n)) }
          else { upI = nl; dnI = nb }
          if (upI >= N_IDX || dnI < 0 || upI <= dnI) continue
          // a back offer joins the backers waiting at its price (the lay column); a lay offer joins the layers (the back column)
          ss.orders = [{ side: 'back', i: upI, ahead: b.lay[upI], done: false }, { side: 'lay', i: dnI, ahead: b.back[dnI], done: false }]
          ss.ordersAt = t
        }
      }
    }
    if (opts.record) recorded.push(tapes)
    // market statistics, the same measures as the recordings
    for (let h = 0; h < H; h++) {
      const m = mids[h]
      for (let i = 60; i + 60 < m.length; i += 60) { const d1 = m[i] - m[i - 60], d2 = m[i + 60] - m[i]; minMoves += Math.abs(d1); minN++; if (d1) { minNz++; if (d2 && Math.sign(d2) !== Math.sign(d1)) minRev++ } }
      for (let i = 5; i + 5 < m.length; i += 5) { const d1 = m[i] - m[i - 5], d2 = m[i + 5] - m[i]; v5 += d1 * d1; n5++; if (d1) { nz5++; if (d2 && Math.sign(d2) !== Math.sign(d1)) rev5++ } }
      for (let i = 60; i < m.length; i += 60) { const d = m[i] - m[i - 60]; v60 += d * d; n60++ }
    }
    for (const k of ['band', 'join'] as Strat[]) for (const ss of st[k]) { strats[k].rets.push(...ss.rets); strats[k].exitFilled += ss.exitFilled }
  }
  return {
    ticksPerMin: minN ? minMoves / minN : 0, revMin: minNz ? minRev / minNz : 0, rev5: nz5 ? rev5 / nz5 : 0,
    vr: n5 && n60 && v5 ? (v60 / n60) / (12 * v5 / n5) : 0,
    band: strats.band, join: strats.join, recorded,
  }
}


// ---------------------------------------------------------------- the delayed feed test
// Betfair's free key returns prices from a variable 1 to 60 seconds ago. Watch a simulated market the way the recorder
// does (a poll every 5 seconds for the last 10 minutes) through such a feed, then measure it exactly as the scout
// measures your recordings. If a plain market, with no traders who push prices too far and pull them back, looks like
// your recordings once it's seen through the feed, then the "snap-back" in your data is the feed, not the market.
type Tape = { bb: number[]; bl: number[]; sb: number[]; sl: number[]; lt: number[]; ltAt: number[] }
type Obs = { band: string; pb: Float64Array; pl: Float64Array; sb: Float64Array; sl: Float64Array; lt: Float64Array }
type Feed = 'live' | 'random' | 'drifting'
function observe(tape: Tape, feed: Feed, skipOld: boolean, r: Rng): Obs | null {
  const WARM = 120, N = 121
  const o: Obs = { band: '', pb: new Float64Array(N).fill(NaN), pl: new Float64Array(N).fill(NaN), sb: new Float64Array(N).fill(NaN), sl: new Float64Array(N).fill(NaN), lt: new Float64Array(N).fill(NaN) }
  let d = 1 + Math.floor(r() * 60), seenTrade = -1
  let last = -1
  for (let i = 0; i < N; i++) {
    const now = WARM + i * 5
    if (feed === 'random') d = 1 + Math.floor(r() * 60)                        // each response a fresh delay of 1 to 60 seconds
    else if (feed === 'drifting') d = Math.max(1, Math.min(60, d + Math.round(gauss(r) * 8)))   // the delay wanders
    else d = 0
    let at = Math.max(0, now - d)
    // the recorder skips a response whose last trade is older than one it has already seen
    if (skipOld && tape.ltAt[at] < seenTrade) at = last >= 0 ? last : at
    seenTrade = Math.max(seenTrade, tape.ltAt[at]); last = at
    const bb = tape.bb[at], bl = tape.bl[at]
    if (bb < 0 || bl < 0) continue
    o.pb[i] = PRICE[bb]; o.pl[i] = PRICE[bl]; o.sb[i] = tape.sb[at]; o.sl[i] = tape.sl[at]; o.lt[i] = tape.lt[at] >= 0 ? PRICE[tape.lt[at]] : NaN
  }
  const p10 = o.pb[0]
  if (!(p10 > 1)) return null
  o.band = p10 < 3 ? 'under 3' : p10 < 6 ? '3 to 6' : p10 < 15 ? '6 to 15' : '15+'
  return o
}
// The scout's signal-and-noise measures, the same way as on your recordings: flicker, movement at each timescale,
// reversals, and the noise-band replay with loose fills (any snapshot through the order) and strict fills.
function noiseStats(NS: Obs[]) {
  const mid = (s: Obs, i: number) => Number.isNaN(s.pb[i]) ? NaN : (s.pb[i] === s.pl[i] ? tickIndex(s.pb[i]) : Math.floor((tickIndex(s.pb[i]) + tickIndex(s.pl[i])) / 2))
  const lags = [1, 2, 6, 12, 24, 60]
  const Vs = (sel: Obs[]) => lags.map(k => { let q = 0, n = 0; for (const s of sel) for (let i = 0; i + k <= 120; i++) { const d = mid(s, i + k) - mid(s, i); if (!Number.isNaN(d)) { q += d * d; n++ } } return n ? q / n : NaN })
  const v = Vs(NS)
  let aba = 0, abN = 0, rev = 0, nz = 0, mRev = 0, mNz = 0
  for (const s of NS) {
    for (let i = 1; i < 120; i++) { const a = mid(s, i - 1), b = mid(s, i), c = mid(s, i + 1); if ([a, b, c].some(Number.isNaN) || a === b) continue; abN++; if (c === a) aba++; nz++; if (c !== b && Math.sign(c - b) !== Math.sign(b - a)) rev++ }
    for (let i = 12; i + 12 <= 120; i += 12) { const d1 = mid(s, i) - mid(s, i - 12), d2 = mid(s, i + 12) - mid(s, i); if (Number.isNaN(d1) || Number.isNaN(d2) || !d1) continue; mNz++; if (d2 && Math.sign(d2) !== Math.sign(d1)) mRev++ }
  }
  // the noise-band replay (1.5 × noise, wait a minute), as in the scout
  const fit = (vv: number[]) => { const mx = lags.reduce((a, b) => a + b, 0) / lags.length, my = vv.reduce((a, b) => a + b, 0) / vv.length; let sxy = 0, sxx = 0; lags.forEach((x, i) => { sxy += (x - mx) * (vv[i] - my); sxx += (x - mx) ** 2 }); const q = Math.max(1e-6, sxy / sxx); return { q, r: Math.max(0, (my - q * mx) / 2) } }
  const params = new Map<string, { q: number; r: number }>()
  for (const b of ['under 3', '3 to 6', '6 to 15', '15+']) { const sel = NS.filter(x => x.band === b); if (sel.length >= 10) params.set(b, fit(Vs(sel))) }
  const loose: number[] = [], strict: number[] = []
  for (const s of NS) {
    const pr = params.get(s.band); if (!pr) continue
    const kf = new Float64Array(121).fill(NaN); let m = NaN, P = 0
    for (let i = 0; i <= 120; i++) { const y = mid(s, i); if (Number.isNaN(m)) { if (!Number.isNaN(y)) { m = y; P = pr.r || 1 } kf[i] = m; continue } P += pr.q; if (!Number.isNaN(y)) { const K = P / (P + pr.r); m += K * (y - m); P *= 1 - K } kf[i] = m }
    const nsd = Math.sqrt(pr.r)
    for (let i = 12; i + 6 <= 120; i += 6) {
      if (Number.isNaN(kf[i]) || Number.isNaN(s.pb[i])) continue
      const bI = tickIndex(s.pb[i]), lI = tickIndex(s.pl[i])
      const upI = Math.max(lI, Math.round(kf[i] + 1.5 * nsd)), dnI = Math.min(bI, Math.round(kf[i] - 1.5 * nsd)), mI = Math.round(kf[i])
      if (upI <= mI || dnI >= mI) continue
      const up = PRICE[upI], dn = PRICE[dnI], mp = PRICE[mI]
      for (const strictMode of [false, true]) {
        const okB = (j: number) => s.pb[j] >= up && (!strictMode || s.sb[j] >= 10), okL = (j: number) => s.pl[j] <= dn && (!strictMode || s.sl[j] >= 10)
        let side: 'back' | 'lay' | null = null, inAt = -1
        for (let j = i + 1; j <= Math.min(120, i + 12); j++) {
          if (Number.isNaN(s.pb[j])) continue
          if (strictMode ? (j > i + 1 && okB(j - 1) && okB(j)) : okB(j)) { side = 'back'; inAt = j; break }
          if (strictMode ? (j > i + 1 && okL(j - 1) && okL(j)) : okL(j)) { side = 'lay'; inAt = j; break }
        }
        if (!side) continue
        let ret: number | null = null
        for (let j = inAt + 1; j <= 120; j++) {
          if (Number.isNaN(s.pb[j])) continue
          const exB = (q: number) => s.pl[q] <= mp && (!strictMode || s.sl[q] >= 10), exL = (q: number) => s.pb[q] >= mp && (!strictMode || s.sb[q] >= 10)
          const hit = side === 'back' ? (strictMode ? exB(j - 1) && exB(j) : exB(j)) : (strictMode ? exL(j - 1) && exL(j) : exL(j))
          if (hit) { ret = side === 'back' ? backRet(up, mp) : layRet(dn, mp); break }
          if (j >= inAt + 12 || j === 120) { ret = side === 'back' ? backRet(up, s.pl[j]) : layRet(dn, s.pb[j]); break }
        }
        if (ret !== null) (strictMode ? strict : loose).push(ret)
      }
    }
  }
  return { flicker: abN ? aba / abN : NaN, rev5: nz ? rev / nz : NaN, revMin: mNz ? mRev / mNz : NaN, vr: lags.map((k, i) => v[i] / (k * v[0])), loose, strict }
}

// Your recordings measured by exactly the same code as the simulated feeds.
export function feedTargets(NS: Obs[]): FeedTargets | null {
  if (NS.length < 50) return null
  const st = noiseStats(NS)
  const avg = (xs: number[]) => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN
  return { flicker: st.flicker, rev5: st.rev5, vr10: st.vr[1], vr60: st.vr[3], vr300: st.vr[5], loose: avg(st.loose), strict: avg(st.strict) }
}
export type FeedTargets = { flicker: number; rev5: number; vr10: number; vr60: number; vr300: number; loose: number; strict: number }
function feedSection(cal: SimCalibration, sigma: number, real: FeedTargets | null, helpers: { pct: (x: number, d?: number) => string; pfmt: (p: number) => string; pOf: (t: number) => number; tStat: (xs: number[]) => number; table: (h: string[], rows: (string | number)[][]) => string }): string[] {
  const { pct, pfmt, pOf, tStat, table } = helpers
  const avg = (xs: number[]) => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN
  const rr = (xs: number[]) => xs.length ? `${pct(avg(xs), 2)}${xs.length > 2 ? ` (p ${pfmt(pOf(tStat(xs)))})` : ''}` : '–'
  const pc = (x: number) => Number.isNaN(x) ? '–' : `${Math.round(x * 100)}%`
  const L = ['', '**The delayed-feed test.** Betfair\'s free key sends prices from a variable 1 to 60 seconds ago. Here two simulated markets are watched the way your recorder watches the real one (every 5 seconds for the last 10 minutes), through three kinds of feed: **live** (no delay), **random delay** (each response a fresh 1 to 60 seconds old) and **drifting delay** (the delay wanders). Then they\'re measured exactly as the scout measures your recordings. The **plain market** has no traders who push prices too far and pull them back: just random noise and informed money. The **snap-back market** has herding and value traders (one of the worlds above that looked like yours). If the plain market seen through a delayed feed looks like your recordings, the snap-back in your data is the feed, not the market, and the noise-band profit isn\'t real.', '']
  const rows: (string | number)[][] = []
  if (real) rows.push(['**Your recordings**', pc(real.flicker), pc(real.rev5), real.vr10.toFixed(2), real.vr60.toFixed(2), real.vr300.toFixed(2), `${pct(real.loose, 2)}`, `${pct(real.strict, 2)}`])
  const worlds = [
    { name: 'Plain market', informed: 0.3, herd: 0, value: 0 },
    { name: 'Snap-back market', informed: 0.15, herd: 0.4, value: 0.5 },
  ]
  const verdicts: { name: string; feed: string; dist: number }[] = []
  for (const w of worlds) {
    const run = runWorld({ record: true, informed: w.informed, delay: 5, herd: w.herd, value: w.value, races: 60, seed: 4242 + Math.round(w.value * 10), rate: 0.6, depth: cal.topSize, sigma, jumpP: 0.01, jumpSd: 0.12 })
    for (const [feed, skip, label] of [['live', false, 'live'], ['random', false, 'random delay'], ['random', true, 'random delay, recorder skips out-of-order'], ['drifting', false, 'drifting delay']] as const) {
      const r = rngFrom(777)
      const NS: Obs[] = []
      for (const race of run.recorded) for (const tape of race) { const o = observe(tape, feed, skip, r); if (o) NS.push(o) }
      const st = noiseStats(NS)
      rows.push([`${w.name}, ${label}`, pc(st.flicker), pc(st.rev5), st.vr[1].toFixed(2), st.vr[3].toFixed(2), st.vr[5].toFixed(2), rr(st.loose), rr(st.strict)])
      if (real) verdicts.push({ name: w.name, feed: label, dist: Math.abs(st.flicker - real.flicker) / 0.1 + Math.abs(st.rev5 - real.rev5) / 0.1 + Math.abs(st.vr[1] - real.vr10) / 0.15 + Math.abs(st.vr[3] - real.vr60) / 0.1 + Math.abs(st.vr[5] - real.vr300) / 0.05 })
    }
  }
  L.push(table(['Market and feed', 'Flicker (A → B → A)', '5-second moves reversed', 'Movement ratio, 10 s', '1 min', '5 min', 'Noise band, loose fills', 'Noise band, strict fills'], rows), '')
  if (real && verdicts.length) {
    const best = verdicts.slice().sort((a, b) => a.dist - b.dist)[0]
    const plainDelayed = verdicts.filter(v => v.name === 'Plain market' && v.feed !== 'live').sort((a, b) => a.dist - b.dist)[0]
    const snapLive = verdicts.find(v => v.name === 'Snap-back market' && v.feed === 'live')!
    L.push(`**Closest match to your recordings: ${best.name.toLowerCase()}, ${best.feed}.** ${best.name === 'Plain market' && best.feed !== 'live'
      ? 'A market with no snap-back traders, seen through a delayed feed, reproduces your recordings\' flicker and fast reversals. So the snap-back in your data is most likely the feed, and the noise-band profit on the free key\'s data isn\'t evidence of a real edge. Real-time data would show whether any real snap-back is left underneath.'
      : best.name === 'Snap-back market' && best.feed !== 'live'
        ? 'Your recordings look like a market with real snap-back, seen through the delayed feed. The feed adds flicker, but it doesn\'t explain everything: there seems to be real overshoot-and-return underneath, which is what the noise tactic needs. That makes the live key worth testing.'
        : 'Your recordings look like a market watched live, which is unexpected for the free key: treat this comparison with caution.'} (How close each was: plain market through a delayed feed ${plainDelayed.dist.toFixed(1)}, snap-back market watched live ${snapLive.dist.toFixed(1)}; lower is closer.)`, '')
  }
  return L
}

export function simulatorLines(cal: SimCalibration, real: FeedTargets | null, helpers: { pct: (x: number, d?: number) => string; pfmt: (p: number) => string; pOf: (t: number) => number; tStat: (xs: number[]) => number; table: (h: string[], rows: (string | number)[][]) => string }): string[] {
  const { pct, pfmt, pOf, tStat, table } = helpers
  const avg = (xs: number[]) => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN
  const rr = (xs: number[]) => xs.length ? `${pct(avg(xs), 2)}${xs.length > 2 ? ` (p ${pfmt(pOf(tStat(xs)))})` : ''}` : '–'
  const L = ['', '### The market simulator', '',
    'A simulated Betfair market, to test offering where the free key\'s delayed seconds can\'t. Six horses whose true chances always add up to 100% (when one comes in, the others go out), drifting every second with occasional jumps. Each horse has a real order book on Betfair\'s ladder with first-come, first-served queues. Market makers rest money around the price and top it up; **noise traders** back and lay at random; **informed traders** know the true chance a few seconds late and take any price that\'s wrong; in the **herding** worlds some noise traders chase the last 20 seconds\' move, which pushes prices too far before informed money pulls them back; in the **value traders** worlds some traders take the other side when a price has run 2+ ticks from its 90-second average, which pulls it back (real reversal that offering could earn from). Your strategies never take a price to get in: their offers join the back of the queue and fill only when the money ahead has been matched. Each row is a different world: how much of the trading is informed, and how quickly informed money reacts.',
    '', `Each world's minute-level behaviour is compared with your recordings, which the delayed feed captures accurately: in the last 10 minutes your prices move about **${cal.ticksPerMin.toFixed(2)} ticks a minute** and **${Math.round(cal.revMin * 100)}%** of minute moves reverse the next minute. A world counts as **like the real market** when it's within 40% on the first and 8 points on the second. Money at the top of the book is set from your recordings (about £${Math.round(cal.topSize)}).`, '']
  // calibrate the true price's drift so that, in a middling world, minute movement roughly matches the recordings
  let sigma = 0.004
  for (let it = 0; it < 6; it++) {
    const w = runWorld({ informed: 0.2, delay: 5, herd: 0.3, value: 0.3, races: 20, seed: 99 + it, rate: 0.6, depth: cal.topSize, sigma, jumpP: 0.01, jumpSd: 0.12 })
    if (w.ticksPerMin > 0) sigma *= Math.max(0.5, Math.min(2, cal.ticksPerMin / w.ticksPerMin))
  }
  const rows: (string | number)[][] = []
  const plausibleBand: number[] = [], plausibleJoin: number[] = []
  let nPlaus = 0
  for (const value of [0, 0.5]) for (const herd of [0, 0.4]) for (const informed of [0.05, 0.15, 0.3, 0.5]) for (const delay of [2, 15]) {
    const w = runWorld({ informed, delay, herd, value, races: 70, seed: Math.round(informed * 1000) + delay + Math.round(herd * 10) + Math.round(value * 100), rate: 0.6, depth: cal.topSize, sigma, jumpP: 0.01, jumpSd: 0.12 })
    const like = Math.abs(w.ticksPerMin / cal.ticksPerMin - 1) <= 0.4 && Math.abs(w.revMin - cal.revMin) <= 0.08
    if (like) { nPlaus++; plausibleBand.push(...w.band.rets); plausibleJoin.push(...w.join.rets) }
    rows.push([`${Math.round(informed * 100)}% informed, ${delay}s late${herd ? ', herding' : ''}${value ? ', value traders' : ''}`, w.ticksPerMin.toFixed(2), `${Math.round(w.revMin * 100)}%`, `${Math.round(w.rev5 * 100)}%`, w.vr.toFixed(2), like ? 'yes' : '–',
      w.band.rets.length.toLocaleString('en-GB'), w.band.rets.length ? `${Math.round(w.band.exitFilled / w.band.rets.length * 100)}%` : '–', rr(w.band.rets), rr(w.join.rets)])
  }
  L.push(table(['World', 'Ticks a minute', 'Minute moves reversed', '5-second moves reversed', 'Movement ratio, 1 min vs 5 s', 'Like the real market?', 'Noise band: trades', 'Exit filled', 'Noise band: return', 'Join both sides: return'], rows), '')
  L.push('**Noise band**: offers at the filtered price ± 1.5 × the noise size, exit at the filtered price (as the paper bot). **Join both sides**: offers at the best price on each side, exit a tick away. Returns per £1 per filled trade, after 5% commission. The movement ratio is the frequency test from the signal-and-noise section: under 1 means fast moves cancel out.', '')
  L.push(nPlaus
    ? `**In the ${nPlaus} world${nPlaus === 1 ? '' : 's'} that look like the real market**: noise band ${rr(plausibleBand)}, join both sides ${rr(plausibleJoin)}. ${avg(plausibleBand) > 0 ? 'The noise tactic pays in market conditions like yours, which makes it worth testing on real-time data (the live key).' : 'The noise tactic loses in market conditions like yours: the informed money that moves real prices takes too much from offers resting at the edges.'}`
    : '**None of these worlds matched the recordings closely**, so the simulator can\'t yet say which kind of market Betfair is. Read the table as a map: where offering pays and where it doesn\'t.', '')
  L.push(...feedSection(cal, sigma, real, helpers))
  L.push('A simulation shows what happens under its assumptions, not what the real market is. Its use: it tells you what the real market would have to be like for offering to pay, and real-time data can then check that before any money goes on it.', '')
  return L
}
