'use client'
import { useState } from 'react'
import { C } from '@/lib/theme'
import { Spinner } from '@/components/Spinner'
import { type XAcct, type XPlan, xRun } from '@/lib/xTypes'

const btn = (on = false, color: string = C.cyan): React.CSSProperties => ({ padding: '0.35rem 0.75rem', borderRadius: '0.5rem', border: '1px solid ' + (on ? color : C.border), background: on ? color + '22' : C.card, color: on ? color : C.text, fontFamily: 'inherit', fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer' })

export function PlanTab({ acct, plan, reload }: { acct: XAcct; plan: XPlan | null; reload: () => void }) {
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  async function build() { setBusy('plan'); setMsg(null); const r = await xRun({ action: 'plan', account: acct.key }); setBusy(null); if (r.error) setMsg(r.error); else reload() }
  async function write(i: number) {
    const it = plan!.items[i]
    setBusy('w' + i); setMsg(null)
    const r = await xRun<{ created: number }>({ action: 'idea', account: acct.key, idea: it.angle + (it.hook ? '\n(opening idea: ' + it.hook + ')' : ''), format: it.format, count: it.format === 'thread' ? 1 : 2 })
    setBusy(null)
    if (r.error) setMsg(r.error); else setMsg('Added ' + r.created + ' drafts for ' + it.day + '. See the Queue tab.')
  }
  return (
    <div>
      <p style={{ color: C.sec, fontSize: '0.8rem', margin: '0 0 0.7rem', lineHeight: 1.5 }}>The strategist reads what works for {acct.name}, what the niche is posting and your saved ideas, then plans 7 days of angles. Press "Write it" on a day to get drafts for the Queue. Built automatically every Monday too.</p>
      <button onClick={build} disabled={busy !== null} style={{ ...btn(true), opacity: busy ? 0.5 : 1 }}>{busy === 'plan' ? 'Planning…' : plan ? 'Rebuild the plan' : "Build this week's plan"}</button>
      {msg && <span style={{ marginLeft: '0.7rem', fontSize: '0.78rem', color: msg.startsWith('Added') ? C.green : C.red }}>{msg}</span>}
      {busy === 'plan' && <Spinner label="Reading your results and the niche…" />}
      {plan && <div style={{ fontSize: '0.7rem', color: C.muted, margin: '0.8rem 0 0.5rem' }}>Plan made {new Date(plan.created_at).toLocaleString('en-GB', { timeZone: 'Europe/London', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</div>}
      {plan?.items.map((it, i) => (
        <div key={i} style={{ display: 'flex', gap: '0.8rem', padding: '0.65rem 0.8rem', background: C.card, border: '1px solid ' + C.border, borderLeft: '3px solid ' + C.purple, borderRadius: '0.6rem', marginBottom: '0.45rem' }}>
          <div style={{ minWidth: '3.2rem', fontWeight: 800, color: C.purple }}>{it.day}</div>
          <div style={{ flex: 1 }}>
            <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginBottom: '0.25rem' }}>
              <span style={{ fontSize: '0.68rem', padding: '0.05rem 0.45rem', borderRadius: '0.7rem', border: '1px solid ' + C.border, color: C.sec }}>{it.topic}</span>
              <span style={{ fontSize: '0.68rem', padding: '0.05rem 0.45rem', borderRadius: '0.7rem', border: '1px solid ' + C.border, color: C.sec }}>{it.format}</span>
            </div>
            <div style={{ fontSize: '0.86rem', lineHeight: 1.45 }}>{it.angle}</div>
            {it.hook && <div style={{ fontSize: '0.78rem', color: C.sec, marginTop: '0.2rem', fontStyle: 'italic' }}>“{it.hook}”</div>}
          </div>
          <button onClick={() => write(i)} disabled={busy !== null} style={{ ...btn(), alignSelf: 'flex-start', opacity: busy ? 0.5 : 1 }}>{busy === 'w' + i ? 'Writing…' : 'Write it'}</button>
        </div>
      ))}
    </div>
  )
}
