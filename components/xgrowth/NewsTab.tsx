'use client'
import { useState } from 'react'
import { C } from '@/lib/theme'
import { Spinner } from '@/components/Spinner'
import { type XAcct, type XNews, xRun } from '@/lib/xTypes'

const btn = (on = false, color: string = C.cyan): React.CSSProperties => ({ padding: '0.3rem 0.65rem', borderRadius: '0.5rem', border: '1px solid ' + (on ? color : C.border), background: on ? color + '22' : C.card, color: on ? color : C.text, fontFamily: 'inherit', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer', textDecoration: 'none' })

export function NewsTab({ acct, news, reload }: { acct: XAcct; news: XNews[]; reload: () => void }) {
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const mine = news.filter(n => n.account_key === acct.key).slice(0, 30)
  async function refresh() {
    setBusy('refresh'); setMsg(null)
    const r = await xRun<{ found: number }>({ action: 'news', account: acct.key })
    setBusy(null)
    if (r.error) setMsg(r.error); else { setMsg('Found ' + r.found + ' current stories.'); reload() }
  }
  async function take(n: XNews) {
    setBusy(n.id); setMsg(null)
    const r = await xRun<{ created: number }>({ action: 'idea', account: acct.key, format: 'news reaction', count: 3, idea: `React to this current story with a sharp, opinionated take for ${acct.name}'s audience: "${n.title}"${n.source ? ' (' + n.source + ')' : ''}${n.summary ? '. ' + n.summary : ''}. Do not add facts beyond what is stated here.` })
    setBusy(null)
    if (r.error) setMsg(r.error); else { setMsg('Added ' + r.created + ' takes to the Queue.'); reload() }
  }
  return (
    <div>
      <p style={{ color: C.sec, fontSize: '0.8rem', margin: '0 0 0.7rem', lineHeight: 1.5 }}>What is happening right now in {acct.name}'s niche. The writer leans on this so most tweets are about current events, not generic evergreen posts. It refreshes before each Mon, Wed and Fri batch of drafts. Edit the topics it watches in Setup. Costs about 10p per refresh.</p>
      <button onClick={refresh} disabled={busy !== null} style={{ ...btn(true), opacity: busy ? 0.5 : 1 }}>{busy === 'refresh' ? 'Searching the news…' : 'Refresh news now'}</button>
      {msg && <span style={{ marginLeft: '0.7rem', fontSize: '0.78rem', color: /^(Found|Added)/.test(msg) ? C.green : C.red, overflowWrap: 'anywhere' }}>{msg}</span>}
      {busy === 'refresh' && <Spinner label="Searching the web for what is happening now…" />}
      <div style={{ marginTop: '0.9rem' }}>
        {mine.map(n => (
          <div key={n.id} style={{ padding: '0.6rem 0.8rem', background: C.card, border: '1px solid ' + C.border, borderLeft: '3px solid ' + C.amber, borderRadius: '0.6rem', marginBottom: '0.45rem', opacity: n.used ? 0.55 : 1 }}>
            <div style={{ fontSize: '0.86rem', fontWeight: 700, lineHeight: 1.4 }}>{n.title}</div>
            <div style={{ fontSize: '0.72rem', color: C.muted, margin: '0.15rem 0' }}>{[n.source, n.age].filter(Boolean).join(' · ')}{n.used ? ' · used' : ''}</div>
            {n.summary && <div style={{ fontSize: '0.78rem', color: C.sec, lineHeight: 1.45 }}>{n.summary}</div>}
            <div style={{ display: 'flex', gap: '0.4rem', marginTop: '0.45rem' }}>
              <button onClick={() => take(n)} disabled={busy !== null} style={{ ...btn(true), opacity: busy ? 0.5 : 1 }}>{busy === n.id ? 'Writing…' : 'Write takes on this'}</button>
              <a href={n.url} target="_blank" rel="noopener noreferrer" style={btn()}>Read story</a>
            </div>
          </div>
        ))}
        {mine.length === 0 && !busy && <p style={{ color: C.muted, fontSize: '0.82rem' }}>No news yet. Press Refresh news now.</p>}
      </div>
    </div>
  )
}
