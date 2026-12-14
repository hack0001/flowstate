'use client'
import { useMemo, useState } from 'react'
import { C } from '@/lib/theme'
import { type XAcct, type XPost, type XFollow, xRun, eng } from '@/lib/xTypes'

const avg = (a: number[]) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0
const card = (label: string, big: string, sub: string, color: string) => (
  <div key={label} style={{ flex: '1 1 8rem', padding: '0.6rem 0.8rem', background: C.surface, border: '1px solid ' + C.border, borderLeft: '3px solid ' + color, borderRadius: '0.7rem' }}>
    <div style={{ fontSize: '0.6rem', letterSpacing: '0.12em', textTransform: 'uppercase', color: C.muted, fontWeight: 700 }}>{label}</div>
    <div style={{ fontSize: '1.35rem', fontWeight: 800, color }}>{big}</div>
    <div style={{ fontSize: '0.7rem', color: C.sec }}>{sub}</div>
  </div>
)

function Bars({ rows, color }: { rows: { label: string; value: number; n: number }[]; color: string }) {
  const max = Math.max(1, ...rows.map(r => r.value))
  return (
    <div>
      {rows.map(r => (
        <div key={r.label} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.3rem', fontSize: '0.74rem' }}>
          <span style={{ width: '8rem', color: C.sec, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.label}</span>
          <span style={{ flex: 1, height: 8, background: C.surface, borderRadius: 4 }}><span style={{ display: 'block', height: 8, width: (r.value / max * 100) + '%', background: color, borderRadius: 4 }} /></span>
          <span style={{ width: '4.5rem', textAlign: 'right', color: C.muted }}>{r.value.toFixed(1)} <span style={{ opacity: 0.6 }}>({r.n})</span></span>
        </div>
      ))}
      {rows.length === 0 && <span style={{ color: C.muted, fontSize: '0.78rem' }}>Not enough data yet.</span>}
    </div>
  )
}

export function AnalyticsTab({ acct, posts, follows, reload }: { acct: XAcct; posts: XPost[]; follows: XFollow[]; reload: () => void }) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [review, setReview] = useState<string | null>(null)
  const [reviewing, setReviewing] = useState(false)
  async function runReview() { setReviewing(true); setMsg(null); const r = await xRun<{ review: string }>({ action: 'review', account: acct.key }); setReviewing(false); if (r.error) setMsg(r.error); else setReview(r.review) }
  const mine = useMemo(() => posts.filter(p => p.account_key === acct.key), [posts, acct.key])
  const measured = mine.filter(p => p.checks > 0)
  const f = useMemo(() => follows.filter(x => x.account_key === acct.key).sort((a, b) => a.day.localeCompare(b.day)), [follows, acct.key])
  const latest = f[f.length - 1]?.followers ?? acct.followers ?? 0
  const ago = (d: number) => { const t = new Date(Date.now() - d * 86400000).toLocaleDateString('en-CA'); const row = [...f].reverse().find(x => x.day <= t); return row ? latest - row.followers : null }
  const d7 = ago(7), d30 = ago(30)

  const byKey = (key: 'topic' | 'format') => {
    const m = new Map<string, number[]>()
    for (const p of measured) { const k = p[key]; if (k) (m.get(k) ?? m.set(k, []).get(k)!).push(eng(p)) }
    return [...m.entries()].map(([label, v]) => ({ label, value: avg(v), n: v.length })).sort((a, b) => b.value - a.value).slice(0, 8)
  }
  const byHour = useMemo(() => {
    const m = new Map<number, number[]>()
    for (const p of measured) { const h = Number(new Date(p.posted_at).toLocaleString('en-GB', { timeZone: 'Europe/London', hour: '2-digit', hour12: false })); (m.get(h) ?? m.set(h, []).get(h)!).push(eng(p)) }
    return [...m.entries()].map(([h, v]) => ({ label: String(h).padStart(2, '0') + ':00', value: avg(v), n: v.length })).sort((a, b) => b.value - a.value).slice(0, 6)
  }, [measured])
  const top = [...measured].sort((a, b) => eng(b) - eng(a)).slice(0, 10)

  // follower sparkline
  const W = 560, H = 90
  const pts = f.slice(-60)
  const lo = Math.min(...pts.map(p => p.followers)), hi = Math.max(...pts.map(p => p.followers))
  const path = pts.map((p, i) => `${(i / Math.max(1, pts.length - 1)) * W},${H - 8 - ((p.followers - lo) / Math.max(1, hi - lo)) * (H - 16)}`).join(' ')

  async function refresh() { setBusy(true); setMsg(null); const r = await xRun({ action: 'refresh', account: acct.key }); setBusy(false); if (r.error) setMsg(r.error); else { setMsg('Updated.'); reload() } }

  return (
    <div>
      <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
        {card('Followers', latest ? latest.toLocaleString('en-GB') : '-', acct.handle ? '@' + acct.handle : 'not connected', C.cyan)}
        {card('Last 7 days', d7 === null ? '-' : (d7 >= 0 ? '+' : '') + d7, 'follower change', d7 !== null && d7 < 0 ? C.red : C.green)}
        {card('Last 30 days', d30 === null ? '-' : (d30 >= 0 ? '+' : '') + d30, 'follower change', d30 !== null && d30 < 0 ? C.red : C.green)}
        {card('Posts tracked', String(mine.length), measured.length + ' with results', C.purple)}
        {card('Avg engagement', measured.length ? avg(measured.map(eng)).toFixed(1) : '-', 'per post', C.amber)}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '1rem' }}>
        <button onClick={refresh} disabled={busy || !acct.connected_at} style={{ padding: '0.4rem 0.8rem', background: C.card, border: '1px solid ' + C.border, borderRadius: '0.5rem', color: C.text, fontFamily: 'inherit', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer', opacity: busy || !acct.connected_at ? 0.5 : 1 }}>{busy ? 'Updating…' : 'Refresh numbers now'}</button>
        <span style={{ fontSize: '0.72rem', color: C.muted }}>Updated automatically every morning. Each post is re-measured at about 1, 3 and 7 days.</span>
        {msg && <span style={{ fontSize: '0.76rem', color: msg === 'Updated.' ? C.green : C.red }}>{msg}</span>}
      </div>

      <div style={{ background: C.surface, border: '1px solid ' + C.border, borderRadius: '0.8rem', padding: '0.8rem', marginBottom: '1rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.7rem', marginBottom: review ? '0.5rem' : 0 }}>
          <span style={{ fontSize: '0.68rem', letterSpacing: '0.12em', fontWeight: 800, color: C.muted }}>AI GROWTH REVIEW</span>
          <button onClick={runReview} disabled={reviewing} style={{ padding: '0.3rem 0.7rem', background: C.card, border: '1px solid ' + C.border, borderRadius: '0.5rem', color: C.cyan, fontFamily: 'inherit', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer', opacity: reviewing ? 0.5 : 1 }}>{reviewing ? 'Analysing…' : 'What is working, and what next?'}</button>
        </div>
        {review && <div style={{ whiteSpace: 'pre-wrap', fontSize: '0.82rem', lineHeight: 1.55 }}>{review}</div>}
      </div>
      <div style={{ background: C.surface, border: '1px solid ' + C.border, borderRadius: '0.8rem', padding: '0.8rem', marginBottom: '1rem' }}>
        <div style={{ fontSize: '0.68rem', letterSpacing: '0.12em', fontWeight: 800, color: C.muted, marginBottom: '0.4rem' }}>FOLLOWERS (LAST 60 DAYS)</div>
        {pts.length > 1 ? <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 90 }} preserveAspectRatio="none"><polyline points={path} fill="none" stroke={C.cyan} strokeWidth="2" /></svg>
          : <div style={{ color: C.muted, fontSize: '0.78rem' }}>The graph fills in from tomorrow, one point per day.</div>}
      </div>

      <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
        <div style={{ flex: '1 1 16rem' }}><div style={{ fontSize: '0.68rem', letterSpacing: '0.12em', fontWeight: 800, color: C.muted, marginBottom: '0.5rem' }}>BEST TOPICS (AVG ENGAGEMENT)</div><Bars rows={byKey('topic')} color={C.green} /></div>
        <div style={{ flex: '1 1 16rem' }}><div style={{ fontSize: '0.68rem', letterSpacing: '0.12em', fontWeight: 800, color: C.muted, marginBottom: '0.5rem' }}>BEST FORMATS</div><Bars rows={byKey('format')} color={C.purple} /></div>
        <div style={{ flex: '1 1 16rem' }}><div style={{ fontSize: '0.68rem', letterSpacing: '0.12em', fontWeight: 800, color: C.muted, marginBottom: '0.5rem' }}>BEST TIMES (UK)</div><Bars rows={byHour} color={C.amber} /></div>
      </div>

      <div style={{ fontSize: '0.68rem', letterSpacing: '0.12em', fontWeight: 800, color: C.muted, marginBottom: '0.5rem' }}>TOP POSTS</div>
      {top.map(p => (
        <div key={p.tweet_id} style={{ display: 'flex', gap: '0.8rem', padding: '0.5rem 0.7rem', borderBottom: '1px solid ' + C.border + '66', alignItems: 'flex-start' }}>
          <span style={{ flex: 1, fontSize: '0.82rem', overflowWrap: 'anywhere' }}>{p.text}</span>
          <span style={{ fontSize: '0.72rem', color: C.sec, whiteSpace: 'nowrap' }}>♥ {p.likes} ↻ {p.reposts} 💬 {p.replies}{p.impressions ? ' 👁 ' + p.impressions : ''}</span>
        </div>
      ))}
      {top.length === 0 && <p style={{ color: C.muted, fontSize: '0.82rem' }}>No results yet. Numbers appear about a day after each post goes out.</p>}
    </div>
  )
}
