// Paper bot for the noise-band strategy (the engineer's view of volatility).
//
// In the last 10 minutes before the off, it keeps a Kalman filter on each top-six runner's real
// midpoint price (the filter estimates the "true" price by smoothing out short-lived noise). Every
// 30 seconds, for a runner with nothing open, it rests two paper offers at the edges of the noise
// band: an offer to back at the filtered price + 1.5 × the noise size, and an offer to lay at the
// filtered price − 1.5 × the noise size (never inside the spread). Whichever fills first, the other
// is cancelled and an exit is offered at the filtered price. If the exit hasn't filled a minute
// later, or the race goes off, it takes the price on offer.
//
// Fills are judged strictly: the price must stay through the order for two price updates in a row
// (about 10 seconds) with at least £10 on the other side, so flickering prices can't fill it.
// Never takes a price to get in. Flat £2 stakes, 5% commission on a winning trade.
// Results go to bf_paper_noise and show on FlowState's Strategies tab. PAPER ONLY: it never places a bet.

import { Store } from './store'
import { priceAtIndex, tickIndex } from '../../lib/betfair/ticks'

const STAKE = 2, COMMISSION = 0.05, MIN_OTHER_SIDE = 10
const WINDOW_MS = 10 * 60_000, QUOTE_EVERY_MS = 30_000, ENTRY_WAIT_MS = 60_000, EXIT_WAIT_MS = 60_000, BAND = 1.5
// Noise and signal size by price band, in ticks (noise RMS, and how far the true price moves in a minute), from
// the scout's signal-and-noise section on the recordings (3 December 2026). Update these from new reports.
const NOISE: { upTo: number; noise: number; signalPerMin: number }[] = [
  { upTo: 3, noise: 2.87, signalPerMin: 3.70 },
  { upTo: 6, noise: 1.74, signalPerMin: 2.34 },
  { upTo: 15, noise: 1.39, signalPerMin: 1.91 },
  { upTo: Infinity, noise: 2.32, signalPerMin: 2.12 },
]

type Px = [number, number | null, number, number | null, number, number | null, unknown?]   // id, back, £, lay, £, last traded
type Order = { side: 'back' | 'lay'; price: number; hits: number }
type Pos = { id: string; side: 'back' | 'lay'; entry: number; entryAt: number; exit: number; exitHits: number; filter: number; noise: number }
type Runner = { m: number; P: number; q: number; r: number; noise: number; lastT: number; lastQuote: number; orders: Order[] | null; ordersAt: number; ordersMid: number; pos: Pos | null }
type RaceState = { name: string; start: number; runners: Map<number, Runner>; top: number[] | null; last: Px[] }

const mid = (b: number, l: number) => { const i = tickIndex(b), j = tickIndex(l); return (i + j) / 2 }      // in ticks (a half tick when the spread is odd)

export class NoiseBot {
  private races = new Map<string, RaceState>()
  constructor(private store: Store) {}

  // Called with every price update for a race before the off (about every 5 seconds in the last 10 minutes).
  onPrices(marketId: string, name: string, start: number, now: number, runners: Px[]) {
    if (start - now > WINDOW_MS + 60_000) return
    let race = this.races.get(marketId)
    if (!race) { race = { name, start, runners: new Map(), top: null, last: [] }; this.races.set(marketId, race) }
    race.last = runners
    // the top six by price when the window opens, fixed for the race
    if (!race.top) race.top = runners.filter(x => x[1] && x[3]).sort((a, b) => a[1]! - b[1]!).slice(0, 6).map(x => x[0])
    for (const x of runners) {
      if (!race.top.includes(x[0]) || !x[1] || !x[3]) continue
      const back = x[1], lay = x[3]
      let st = race.runners.get(x[0])
      const y = mid(back, lay)
      if (!st) {
        const band = NOISE.find(n => back < n.upTo)!
        st = { m: y, P: band.noise ** 2, q: band.signalPerMin ** 2 / 12, r: band.noise ** 2, noise: band.noise, lastT: now, lastQuote: 0, orders: null, ordersAt: 0, ordersMid: 0, pos: null }
        race.runners.set(x[0], st)
      }
      // Kalman filter (local level): the true price wanders by q per 5 seconds; each price carries noise r
      const steps = Math.max(1, (now - st.lastT) / 5000)
      st.P += st.q * steps
      const K = st.P / (st.P + st.r)
      st.m += K * (y - st.m); st.P *= 1 - K; st.lastT = now
      if (start - now > WINDOW_MS) continue                                   // warm the filter up for a minute first

      // an open position: offer the exit at the filter price as set at entry; take the price after a minute
      if (st.pos) {
        const p = st.pos
        const through = p.side === 'back' ? (lay <= p.exit && x[4] >= MIN_OTHER_SIDE) : (back >= p.exit && x[2] >= MIN_OTHER_SIDE)
        p.exitHits = through ? p.exitHits + 1 : 0
        if (p.exitHits >= 2) this.close(marketId, race, x[0], st, p.exit, now, 'exit filled')
        else if (now - p.entryAt >= EXIT_WAIT_MS) this.close(marketId, race, x[0], st, p.side === 'back' ? lay : back, now, 'closed at the price')
        continue
      }
      // resting entry offers: filled when the price stays through them for two updates with £10+ on the other side
      if (st.orders) {
        for (const o of st.orders) {
          const through = o.side === 'back' ? (back >= o.price && x[2] >= MIN_OTHER_SIDE) : (lay <= o.price && x[4] >= MIN_OTHER_SIDE)
          o.hits = through ? o.hits + 1 : 0
          if (o.hits >= 2) {
            // exit at the filtered price as it was when the offers went in, always at least a tick in your favour
            const eI = tickIndex(o.price), fI = st.ordersMid
            const exit = priceAtIndex(o.side === 'back' ? Math.min(fI, eI - 1) : Math.max(fI, eI + 1))
            st.pos = { id: `${marketId}:${x[0]}:${now}`, side: o.side, entry: o.price, entryAt: now, exit, exitHits: 0, filter: exit, noise: st.noise }
            st.orders = null
            this.save(marketId, race, x[0], st.pos, 'open', null, null)
            break
          }
        }
        if (st.pos) continue
        if (now - st.ordersAt >= ENTRY_WAIT_MS) st.orders = null                  // nothing filled: cancel
        else continue
      }
      // place a new pair every 30 seconds
      if (now - st.lastQuote < QUOTE_EVERY_MS || start - now < 60_000) continue
      const bI = tickIndex(back), lI = tickIndex(lay), mI = Math.round(st.m)
      const upI = Math.max(lI, Math.round(st.m + BAND * st.noise)), dnI = Math.min(bI, Math.round(st.m - BAND * st.noise))
      st.lastQuote = now
      if (upI <= mI || dnI >= mI) continue
      st.orders = [{ side: 'back', price: priceAtIndex(upI), hits: 0 }, { side: 'lay', price: priceAtIndex(dnI), hits: 0 }]
      st.ordersAt = now; st.ordersMid = mI
    }
  }

  // The race has gone off (or closed): close any open position at the last price on offer, drop resting offers.
  onOff(marketId: string, now: number) {
    const race = this.races.get(marketId)
    if (!race) return
    for (const [id, st] of race.runners) {
      if (!st.pos) continue
      const x = race.last.find(q => q[0] === id)
      const out = st.pos.side === 'back' ? x?.[3] : x?.[1]
      this.close(marketId, race, id, st, out ?? null, now, out ? 'closed at the off' : 'no exit price')
    }
    this.races.delete(marketId)
  }

  private close(marketId: string, race: RaceState, sel: number, st: Runner, out: number | null, now: number, status: string) {
    const p = st.pos!
    let pnl: number | null = null
    if (out) {
      const g = p.side === 'back' ? STAKE * (p.entry / out - 1) : STAKE * (1 - p.entry / out)
      pnl = Math.round((g > 0 ? g * (1 - COMMISSION) : g) * 100) / 100
    }
    this.save(marketId, race, sel, p, status, out, pnl, now)
    st.pos = null
    st.lastQuote = now                                                       // wait 30 seconds before quoting again
  }

  private save(marketId: string, race: RaceState, sel: number, p: Pos, status: string, exit: number | null, pnl: number | null, exitAt?: number) {
    this.store.add({ kind: 'upsert', table: 'bf_paper_noise', onConflict: 'id', rows: [{
      id: p.id, market_id: marketId, selection_id: sel, race: race.name, start_at: new Date(race.start).toISOString(), side: p.side,
      entry_at: new Date(p.entryAt).toISOString(), entry_price: p.entry, filter_price: p.filter, noise_ticks: p.noise,
      exit_at: exitAt ? new Date(exitAt).toISOString() : null, exit_price: exit, stake: STAKE, pnl, status, updated_at: new Date().toISOString(),
    }] })
  }

  // forget races long past their start (if the off was never seen)
  tidy(now: number) { for (const [id, r] of this.races) if (now - r.start > 2 * 3600_000) this.onOff(id, now) }
}
