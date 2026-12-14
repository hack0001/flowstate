'use client'
import { useState } from 'react'
import { C } from '@/lib/theme'
import { type XAcct, type XDraft, xRun } from '@/lib/xTypes'

const btn = (color: string = C.cyan): React.CSSProperties => ({ padding: '0.3rem 0.65rem', borderRadius: '0.5rem', border: '1px solid ' + C.border, background: C.card, color, fontFamily: 'inherit', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer' })
const COL: Record<string, string> = { soundmoney: C.amber, wealthmack: C.green, derivativemedia: C.cyan }
const dayKey = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Europe/London' })
const dayLabel = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Europe/London', weekday: 'long', day: 'numeric', month: 'short' })
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' })

export function ScheduleTab({ accts, drafts, reload }: { accts: XAcct[]; drafts: XDraft[]; reload: () => void }) {
  const [editing, setEditing] = useState<string | null>(null)
  const [date, setDate] = useState('')
  const [time, setTime] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const items = drafts.filter(d => d.status === 'scheduled' && d.scheduled_for).sort((a, b) => a.scheduled_for!.localeCompare(b.scheduled_for!))
  const byDay = new Map<string, XDraft[]>()
  for (const d of items) { const k = dayKey(d.scheduled_for!); (byDay.get(k) ?? byDay.set(k, []).get(k)!).push(d) }
  const name = (k: string) => accts.find(a => a.key === k)?.name ?? k
  const off = accts.filter(a => !a.posting_enabled)

  async function run(body: Record<string, unknown>) { setMsg(null); const r = await xRun(body); if (r.error) setMsg(r.error); else { setEditing(null); reload() } }

  return (
    <div>
      <p style={{ color: C.sec, fontSize: '0.8rem', margin: '0 0 0.7rem' }}>{items.length} scheduled across all accounts. They go out at the nearest posting run (08:00, 12:00, 17:00, 20:00 UK).</p>
      {off.length > 0 && <div style={{ fontSize: '0.78rem', color: C.amber, marginBottom: '0.7rem' }}>Auto-posting is OFF for {off.map(a => a.name).join(', ')}. Those tweets will not post until you turn it on in Setup.</div>}
      {msg && <div style={{ fontSize: '0.78rem', color: C.red, marginBottom: '0.6rem' }}>{msg}</div>}
      {[...byDay.entries()].map(([k, list]) => (
        <div key={k} style={{ marginBottom: '1rem' }}>
          <div style={{ fontSize: '0.7rem', letterSpacing: '0.1em', fontWeight: 800, color: C.muted, marginBottom: '0.4rem', textTransform: 'uppercase' }}>{dayLabel(list[0].scheduled_for!)}</div>
          {list.map(d => (
            <div key={d.id} style={{ padding: '0.55rem 0.75rem', background: C.card, border: '1px solid ' + C.border, borderLeft: '3px solid ' + (COL[d.account_key] ?? C.cyan), borderRadius: '0.6rem', marginBottom: '0.4rem' }}>
              <div style={{ display: 'flex', gap: '0.7rem', alignItems: 'flex-start' }}>
                <div style={{ minWidth: '5.5rem' }}>
                  <div style={{ fontSize: '0.86rem', fontWeight: 800, color: C.text }}>{hhmm(d.scheduled_for!)}</div>
                  <div style={{ fontSize: '0.68rem', color: COL[d.account_key] ?? C.cyan, fontWeight: 700 }}>{name(d.account_key)}</div>
                </div>
                <span style={{ flex: 1, fontSize: '0.84rem', lineHeight: 1.45, overflowWrap: 'anywhere' }}>{d.text}{d.thread?.length ? <span style={{ color: C.purple }}>  + {d.thread.length} more in thread</span> : null}{d.quote_tweet_id ? <span style={{ color: C.amber }}>  (quote-tweet)</span> : null}{d.image_url ? <span style={{ color: C.cyan }}>  📷 image</span> : null}</span>
              </div>
              {editing === d.id ? (
                <div style={{ display: 'flex', gap: '0.4rem', marginTop: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                  <input type="date" value={date} onChange={e => setDate(e.target.value)} style={{ background: C.surface, border: '1px solid ' + C.border, borderRadius: '0.4rem', color: C.text, padding: '0.25rem 0.4rem', fontFamily: 'inherit' }} />
                  <input type="time" value={time} onChange={e => setTime(e.target.value)} style={{ background: C.surface, border: '1px solid ' + C.border, borderRadius: '0.4rem', color: C.text, padding: '0.25rem 0.4rem', fontFamily: 'inherit' }} />
                  <button onClick={() => run({ action: 'reschedule', id: d.id, date, time })} style={btn(C.green)}>Save time</button>
                  <button onClick={() => setEditing(null)} style={btn(C.sec)}>Cancel</button>
                </div>
              ) : (
                <div style={{ display: 'flex', gap: '0.4rem', marginTop: '0.5rem', flexWrap: 'wrap' }}>
                  <button onClick={() => { setEditing(d.id); setDate(dayKey(d.scheduled_for!)); setTime(hhmm(d.scheduled_for!)) }} style={btn()}>Change time</button>
                  <button onClick={() => run({ action: 'unschedule', id: d.id })} style={btn(C.sec)}>Back to queue</button>
                  <button onClick={() => { if (window.confirm('Post this to ' + name(d.account_key) + ' right now?')) run({ action: 'postnow', id: d.id }) }} style={btn(C.amber)}>Post now</button>
                </div>
              )}
            </div>
          ))}
        </div>
      ))}
      {items.length === 0 && <p style={{ color: C.muted, fontSize: '0.84rem' }}>Nothing scheduled. Approve tweets in the Queue tab and they appear here.</p>}
    </div>
  )
}
