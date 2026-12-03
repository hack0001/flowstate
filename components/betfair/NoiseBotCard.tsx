'use client'
import { useEffect, useState } from 'react'

// The noise-band paper bot's running results (Strategies tab). The bot runs on the recorder server
// in the last 10 minutes before each race: it rests paper offers at the edges of each runner's noise
// band and exits at the filtered price. Paper only: it never places a bet.

const C = { panel: '#0b1122', panel2: '#0e1630', line: '#1a2547', fg: '#dbe3f7', mut: '#7784a6', dim: '#4b5677', teal: '#2fd6b0', red: '#ff5470' }
const MONO = 'ui-monospace,SFMono-Regular,Menlo,Consolas,monospace'
const gbp = (v: number) => (v < 0 ? '−' : v > 0 ? '+' : '') + '£' + Math.abs(v).toFixed(2)
const tone = (v: number) => v > 0.004 ? C.teal : v < -0.004 ? C.red : C.mut
type Trade = { id: string; horse: string; race: string | null; side: string; entry_at: string; entry_price: number; filter_price: number | null; exit_price: number | null; pnl: number | null; status: string }
type Totals = { trades: number; open: number; won: number; pnl: number; staked: number; roi: number; t: number; first: string | null; byStatus: Record<string, number> }
type Day = { day: string; trades: number; pnl: number }

export default function NoiseBotCard() {
  const [d, setD] = useState<{ trades: Trade[]; totals: Totals; byDay: Day[] } | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [more, setMore] = useState(false)
  useEffect(() => {
    const load = () => fetch('/api/betfair/noisebot', { cache: 'no-store' }).then(r => r.json()).then(j => { if (j.error) setErr(j.error); else { setD(j); setErr(null) } }).catch(e => setErr(String(e)))
    load(); const t = setInterval(load, 60_000); return () => clearInterval(t)
  }, [])
  const th: React.CSSProperties = { textAlign: 'right', color: C.mut, fontWeight: 500, fontSize: 11, padding: '4px 6px', borderBottom: '1px solid ' + C.line, fontFamily: MONO, whiteSpace: 'nowrap' }
  const td: React.CSSProperties = { textAlign: 'right', padding: '4px 6px', borderBottom: '1px solid ' + C.line, fontFamily: MONO, fontSize: 12, whiteSpace: 'nowrap' }
  const t = d?.totals
  const upDays = d ? d.byDay.filter(x => x.pnl > 0).length : 0
  return (
    <section style={{ background: C.panel, border: '1px solid ' + C.line, borderRadius: 12, padding: 16, fontFamily: 'system-ui,sans-serif', fontSize: 14, lineHeight: 1.6, color: C.fg, minWidth: 0, marginBottom: 16 }}>
      <h3 style={{ margin: '0 0 2px', fontSize: 16, fontWeight: 600, color: '#fff' }}>Noise-band paper bot</h3>
      <p style={{ margin: '0 0 6px', color: C.mut, fontSize: 13 }}>
        The engineer&apos;s view of volatility, traded live on paper. In the last 10 minutes before each race, a filter estimates every top-six runner&apos;s true price by smoothing out the short-lived wobble. Offers rest at the edges of that wobble (the noise band); whichever fills, the exit is offered back at the true price. It only ever offers prices, never takes one to get in. Strict fills: the price must stay through the order for about 10 seconds with £10+ on the other side. £2 stakes, 5% commission. Paper only.
      </p>
      <button onClick={() => setMore(!more)} style={{ background: 'none', border: 0, color: '#9b8cff', cursor: 'pointer', padding: 0, fontSize: 13, marginBottom: 10 }}>{more ? 'Hide how it works' : 'How it works'}</button>
      {more && (
        <div style={{ background: C.panel2, border: '1px solid ' + C.line, borderRadius: 8, padding: '10px 14px', marginBottom: 12, fontSize: 13, color: C.fg }}>
          <p style={{ margin: '0 0 8px' }}><b>Signal and noise.</b> A price is a slow-moving true price (the signal) with fast back-and-forth on top (the noise). The noise comes back; the signal doesn&apos;t. Resting orders can earn from the noise without predicting direction.</p>
          <p style={{ margin: '0 0 8px' }}><b>Frequency analysis</b> showed it: over 5 seconds prices move a lot, but over a minute far less than a pure wander would, so most fast moves cancel out.</p>
          <p style={{ margin: '0 0 8px' }}><b>RMS</b> measures how big the noise is, by price band (about 1.4 to 2.9 ticks). That sets how far from the true price the offers sit: 1.5 times the noise.</p>
          <p style={{ margin: '0 0 8px' }}><b>The Kalman filter</b> is the true-price estimate. It weighs each new price by how noisy that price band is, so a flicker barely moves it but a real move does.</p>
          <p style={{ margin: 0 }}><b>The trade (peak-to-peak).</b> Every 30 seconds per runner: offer to back at the top of the band and offer to lay at the bottom, for a minute. If one fills, cancel the other and offer the exit at the true price (always at least a tick in your favour). If the exit hasn&apos;t filled a minute later, or the race goes off, take the price on offer. The scout&apos;s replay of the recordings made about +3.5% per filled trade; this card shows whether that holds live.</p>
        </div>
      )}
      {err ? <p style={{ color: C.mut, fontSize: 13, margin: 0 }}>{err}</p> : !d ? <p style={{ color: C.mut, fontSize: 13, margin: 0 }}>Loading…</p> : (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: 10, marginBottom: 10 }}>
            {[['Trades', `${t!.trades}`, t!.open ? `${t!.open} open now` : 'none open'],
              ['Profit / loss', gbp(t!.pnl), `${(t!.roi * 100).toFixed(1)}% of £${t!.staked.toFixed(0)}`],
              ['Exit filled', t!.trades ? `${Math.round((t!.byStatus['exit filled'] ?? 0) / t!.trades * 100)}%` : '—', 'the rest closed at the price'],
              ['Days up', d.byDay.length ? `${upDays} of ${d.byDay.length}` : '—', 'days in profit'],
              ['t-score', t!.trades > 1 ? t!.t.toFixed(2) : '—', t!.trades < 300 ? 'needs 300+ trades' : t!.t >= 2 ? 'beyond likely luck' : 'could still be luck']].map(([k, v, sub]) => (
              <div key={k} style={{ background: C.panel2, border: '1px solid ' + C.line, borderRadius: 8, padding: '8px 12px' }}>
                <div style={{ color: C.mut, fontSize: 10, textTransform: 'uppercase', letterSpacing: '.08em', fontFamily: MONO }}>{k}</div>
                <div style={{ fontFamily: MONO, fontSize: 18, color: k === 'Profit / loss' ? tone(t!.pnl) : '#fff' }}>{v}</div>
                <div style={{ color: C.dim, fontSize: 11 }}>{sub}</div>
              </div>
            ))}
          </div>
          {d.byDay.length > 0 && (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
              {d.byDay.slice(-14).map(x => (
                <div key={x.day} title={`${x.trades} trades`} style={{ background: C.panel2, border: '1px solid ' + C.line, borderRadius: 6, padding: '3px 8px', fontFamily: MONO, fontSize: 11 }}>
                  <span style={{ color: C.mut }}>{new Date(x.day + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span> <span style={{ color: tone(x.pnl) }}>{gbp(x.pnl)}</span>
                </div>
              ))}
            </div>
          )}
          {d.trades.length === 0 ? <p style={{ color: C.mut, fontSize: 13, margin: 0 }}>No trades yet. The bot trades in the last 10 minutes before each GB and IE race; trades appear here as they happen.</p> : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ borderCollapse: 'collapse', width: '100%', color: C.fg }}>
                <thead><tr><th style={{ ...th, textAlign: 'left' }}>Race</th><th style={{ ...th, textAlign: 'left' }}>Horse</th><th style={th}>Side</th><th style={th}>In at</th><th style={th}>True price</th><th style={th}>Out at</th><th style={th}>P&amp;L</th><th style={{ ...th, textAlign: 'left' }}>Status</th></tr></thead>
                <tbody>{d.trades.slice(0, 50).map(x => (
                  <tr key={x.id}>
                    <td style={{ ...td, textAlign: 'left', fontFamily: 'inherit' }}>{new Date(x.entry_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' })} {x.race}</td>
                    <td style={{ ...td, textAlign: 'left', fontFamily: 'inherit' }}>{x.horse}</td>
                    <td style={td}>{x.side === 'back' ? 'Back' : 'Lay'}</td><td style={td}>{x.entry_price}</td><td style={td}>{x.filter_price ?? '—'}</td><td style={td}>{x.exit_price ?? '—'}</td>
                    <td style={{ ...td, color: x.pnl === null ? C.dim : tone(x.pnl) }}>{x.pnl === null ? '—' : gbp(x.pnl)}</td><td style={{ ...td, textAlign: 'left', fontFamily: 'inherit', color: C.mut }}>{x.status}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  )
}
