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
function runWorld(opts: { informed: number; delay: number; herd: number; value: number; races: number; seed: number; rate: number; depth: number; sigma: number; jumpP: number; jumpSd: number }) {
  const r = rngFrom(opts.seed)
  const strats: Record<Strat, SState> = { band: { kind: 'band', orders: null, ordersAt: 0, pos: null, lastQuote: 0, rets: [], exitFilled: 0 }, join: { kind: 'join', orders: null, ordersAt: 0, pos: null, lastQuote: 0, rets: [], exitFilled: 0 } }
  let minMoves = 0, minN = 0, minRev = 0, minNz = 0, rev5 = 0, nz5 = 0, v5 = 0, n5 = 0, v60 = 0, n60 = 0
  const H = 6, WARM = 120, LEN = 600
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
    band: strats.band, join: strats.join,
  }
}

export function simulatorLines(cal: SimCalibration, helpers: { pct: (x: number, d?: number) => string; pfmt: (p: number) => string; pOf: (t: number) => number; tStat: (xs: number[]) => number; table: (h: string[], rows: (string | number)[][]) => string }): string[] {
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
  L.push('A simulation shows what happens under its assumptions, not what the real market is. Its use: it tells you what the real market would have to be like for offering to pay, and real-time data can then check that before any money goes on it.', '')
  return L
}
