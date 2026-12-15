'use client'
import { useState } from 'react'
import { C } from '@/lib/theme'
import { Spinner } from '@/components/Spinner'
import { ImagePanel } from '@/components/xgrowth/ImagePanel'
import { type XAcct, type XDraft, type XScouted, xRun, ukTime, draftFull } from '@/lib/xTypes'

export const FORMATS: [string, string][] = [['mixed', 'Mixed'], ['hot take', 'Hot takes'], ['stat hook', 'Stat hooks'], ['funny', 'Funny'], ['meme', 'Meme captions'], ['explainer', 'Explainers'], ['news reaction', 'News reactions'], ['pinned', 'Pinned post'], ['thread', 'Threads']]

const REASONS = ['Too generic', 'Off-brand', 'Wrong tone', 'Too salesy', 'Inaccurate', 'Boring', 'Already said']
const btn = (on = false, color: string = C.cyan): React.CSSProperties => ({ padding: '0.4rem 0.75rem', borderRadius: '0.5rem', border: '1px solid ' + (on ? color : C.border), background: on ? color + '22' : C.card, color: on ? color : C.text, fontFamily: 'inherit', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer' })

function DraftCard({ d, acct, scouted, reload, setMsg }: { d: XDraft; acct: XAcct; scouted: XScouted[]; reload: () => void; setMsg: (m: string | null) => void }) {
  const full = draftFull(d)
  const [text, setText] = useState(full)
  const [busy, setBusy] = useState(false)
  const [rejecting, setRejecting] = useState(false)
  const src = d.inspired_by ? scouted.find(s => s.tweet_id === d.inspired_by) : null
  const parts = text.split(/\n\s*---+\s*\n/).map(x => x.trim()).filter(Boolean)
  const longest = Math.max(0, ...parts.map(x => x.length))
  const over = longest > 280 || parts.length === 0
  const act = async (body: Record<string, unknown>, ok?: (r: Record<string, unknown>) => string) => {
    setBusy(true); setMsg(null)
    const r = await xRun(body)
    setBusy(false)
    if (r.error) setMsg(r.error); else { if (ok) setMsg(ok(r)); reload() }
  }
  return (
    <div style={{ background: C.card, border: '1px solid ' + C.border, borderRadius: '0.8rem', padding: '0.8rem', marginBottom: '0.6rem' }}>
      <textarea value={text} onChange={e => setText(e.target.value)} rows={Math.max(2, Math.ceil(text.length / 60) + parts.length)} style={{ width: '100%', boxSizing: 'border-box', background: C.surface, border: '1px solid ' + (over ? C.red : C.border), borderRadius: '0.5rem', padding: '0.55rem 0.7rem', color: C.text, fontFamily: 'inherit', fontSize: '0.92rem', lineHeight: 1.45, resize: 'vertical', outline: 'none' }} />
      <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', flexWrap: 'wrap', margin: '0.4rem 0' }}>
        <span style={{ fontSize: '0.7rem', color: over ? C.red : C.muted }}>{parts.length > 1 ? 'longest tweet ' + longest : text.length}/280</span>
        {parts.length > 1 && <span style={{ fontSize: '0.68rem', padding: '0.05rem 0.45rem', borderRadius: '0.7rem', border: '1px solid ' + C.purple + '88', color: C.purple }}>thread · {parts.length} tweets (separate with a line of ---)</span>}
        {d.format === 'pinned' && <span style={{ fontSize: '0.68rem', padding: '0.05rem 0.45rem', borderRadius: '0.7rem', border: '1px solid ' + C.green + '88', color: C.green }}>📌 pinned-post option</span>}
        {d.news_title && <span title={d.news_title} style={{ fontSize: '0.68rem', padding: '0.05rem 0.45rem', borderRadius: '0.7rem', border: '1px solid ' + C.amber + '88', color: C.amber }}>📰 {d.news_title.slice(0, 50)}</span>}
        {d.quote_tweet_id && <span style={{ fontSize: '0.68rem', padding: '0.05rem 0.45rem', borderRadius: '0.7rem', border: '1px solid ' + C.amber + '88', color: C.amber }}>quote-tweet{src ? ' of @' + src.author : ''}</span>}
        {d.topic && <span style={{ fontSize: '0.68rem', padding: '0.05rem 0.45rem', borderRadius: '0.7rem', border: '1px solid ' + C.border, color: C.sec }}>{d.topic}</span>}
        {d.format && <span style={{ fontSize: '0.68rem', padding: '0.05rem 0.45rem', borderRadius: '0.7rem', border: '1px solid ' + C.border, color: C.sec }}>{d.format}</span>}
        {text !== full && <span style={{ fontSize: '0.68rem', color: C.amber }}>edited</span>}
      </div>
      <ImagePanel d={d} acct={acct} reload={reload} setMsg={setMsg} />
      {src && <div style={{ fontSize: '0.7rem', color: C.muted, margin: '0 0 0.5rem', overflowWrap: 'anywhere' }}>Inspired by @{src.author}: “{src.text.slice(0, 140)}{src.text.length > 140 ? '…' : ''}”</div>}
      {!rejecting ? (
        <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
          <button disabled={busy || over} onClick={() => act({ action: 'approve', id: d.id, text }, r => 'Scheduled for ' + ukTime(String(r.scheduledFor)) + ' (UK)')} style={{ ...btn(true, C.green), opacity: busy || over ? 0.5 : 1 }}>✓ Approve &amp; schedule</button>
          {text !== full && <button disabled={busy} onClick={() => act({ action: 'savetext', id: d.id, text })} style={btn()}>Save edit</button>}
          <button disabled={busy} onClick={() => setRejecting(true)} style={btn(false, C.red)}>✕ Reject</button>
          <button disabled={busy || over || !acct.connected_at} title={acct.connected_at ? 'Posts immediately' : 'Connect the account first (Setup tab)'} onClick={() => { if (window.confirm('Post this to @' + (acct.handle ?? acct.name) + ' right now?')) act({ action: 'postnow', id: d.id, text }) }} style={{ ...btn(), opacity: !acct.connected_at ? 0.4 : 1 }}>Post now</button>
          {busy && <span style={{ fontSize: '0.74rem', color: C.muted, alignSelf: 'center' }}>working…</span>}
        </div>
      ) : (
        <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ fontSize: '0.74rem', color: C.sec }}>Why? (it learns from this)</span>
          {REASONS.map(r => <button key={r} onClick={() => act({ action: 'reject', id: d.id, reason: r })} style={btn(false, C.red)}>{r}</button>)}
          <button onClick={() => act({ action: 'reject', id: d.id })} style={btn()}>No reason</button>
          <button onClick={() => setRejecting(false)} style={btn()}>Cancel</button>
        </div>
      )}
    </div>
  )
}

export function QueueTab({ acct, drafts, scouted, reload }: { acct: XAcct; drafts: XDraft[]; scouted: XScouted[]; reload: () => void }) {
  const [count, setCount] = useState(8)
  const [format, setFormat] = useState('mixed')
  const [gen, setGen] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const mine = drafts.filter(d => d.account_key === acct.key)
  const pending = mine.filter(d => d.status === 'pending')
  const scheduled = mine.filter(d => d.status === 'scheduled').sort((a, b) => (a.scheduled_for ?? '').localeCompare(b.scheduled_for ?? ''))
  const recent = mine.filter(d => d.status === 'posted' || d.status === 'failed').sort((a, b) => (b.posted_at ?? b.created_at).localeCompare(a.posted_at ?? a.created_at)).slice(0, 10)

  async function generate() {
    setGen(true); setMsg(null)
    const r = await xRun<{ created: number }>({ action: 'generate', account: acct.key, count, format })
    setGen(false)
    if (r.error) setMsg(r.error); else { setMsg('Added ' + r.created + ' drafts to the queue.'); reload() }
  }
  const head = (t: string, n: number, color: string = C.muted) => <div style={{ fontSize: '0.68rem', letterSpacing: '0.12em', fontWeight: 800, color, margin: '1.1rem 0 0.5rem' }}>{t} ({n})</div>

  return (
    <div>
      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
        <button onClick={generate} disabled={gen} style={{ padding: '0.55rem 1.1rem', background: C.cyan, border: 'none', borderRadius: '0.6rem', color: '#001', fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.84rem', opacity: gen ? 0.6 : 1 }}>{gen ? 'Writing…' : '✨ Generate ideas'}</button>
        <select value={count} onChange={e => setCount(Number(e.target.value))} style={{ background: C.surface, color: C.text, border: '1px solid ' + C.border, borderRadius: '0.5rem', padding: '0.45rem', fontFamily: 'inherit' }}>
          {(format === 'thread' ? [1, 2, 3, 4] : format === 'pinned' ? [1, 2, 3] : [4, 8, 12]).map(n => <option key={n} value={n}>{n} {format === 'thread' ? 'threads' : format === 'pinned' ? 'options' : 'tweets'}</option>)}
        </select>
        <select value={format} onChange={e => { setFormat(e.target.value); setCount(e.target.value === 'thread' ? 2 : e.target.value === 'pinned' ? 3 : 8) }} style={{ background: C.surface, color: C.text, border: '1px solid ' + C.border, borderRadius: '0.5rem', padding: '0.45rem', fontFamily: 'inherit' }}>
          {FORMATS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <span style={{ fontSize: '0.74rem', color: C.muted }}>Uses your approvals, rejections, edits and scouted tweets.</span>
      </div>
      {!acct.posting_enabled && <div style={{ marginTop: '0.7rem', padding: '0.5rem 0.7rem', border: '1px solid ' + C.amber + '66', background: C.amber + '12', borderRadius: '0.6rem', fontSize: '0.76rem', color: C.amber }}>Automatic posting is OFF for this account{acct.connected_at ? '' : ' and it is not connected'}. Approved tweets are queued but won&apos;t go out until you turn it on in Setup.</div>}
      {msg && <div style={{ marginTop: '0.7rem', fontSize: '0.8rem', color: msg.startsWith('Added') || msg.startsWith('Scheduled') ? C.green : C.red, overflowWrap: 'anywhere' }}>{msg}</div>}
      {gen && <Spinner label="Reading your taste profile and writing tweets…" />}

      {head('TO REVIEW', pending.length, C.cyan)}
      {pending.map(d => <DraftCard key={d.id} d={d} acct={acct} scouted={scouted} reload={reload} setMsg={setMsg} />)}
      {pending.length === 0 && !gen && <p style={{ color: C.muted, fontSize: '0.82rem' }}>Nothing waiting. Press Generate ideas.</p>}

      {head('SCHEDULED', scheduled.length, C.green)}
      {scheduled.map(d => (
        <div key={d.id} style={{ display: 'flex', gap: '0.7rem', alignItems: 'flex-start', padding: '0.55rem 0.7rem', background: C.surface, border: '1px solid ' + C.border, borderRadius: '0.6rem', marginBottom: '0.4rem' }}>
          <span style={{ minWidth: '7.5rem', fontSize: '0.74rem', color: C.green, fontWeight: 700 }}>{d.scheduled_for ? ukTime(d.scheduled_for) : ''}</span>
          <span style={{ flex: 1, fontSize: '0.84rem', overflowWrap: 'anywhere' }}>{d.text}{d.thread?.length ? <span style={{ color: C.purple }}>  + {d.thread.length} more in thread</span> : null}{d.quote_tweet_id ? <span style={{ color: C.amber }}>  (quote-tweet)</span> : null}{d.image_url ? <span style={{ color: C.cyan }}>  📷 image</span> : null}</span>
          <button onClick={async () => { const r = await xRun({ action: 'unschedule', id: d.id }); if (r.error) setMsg(r.error); else reload() }} style={btn()}>Back to queue</button>
        </div>
      ))}
      {scheduled.length === 0 && <p style={{ color: C.muted, fontSize: '0.82rem' }}>Approve tweets above and they are lined up in your posting slots ({acct.post_times.join(', ')} UK time).</p>}

      {recent.length > 0 && head('RECENTLY POSTED / FAILED', recent.length)}
      {recent.map(d => (
        <div key={d.id} style={{ display: 'flex', gap: '0.7rem', alignItems: 'flex-start', padding: '0.5rem 0.7rem', borderBottom: '1px solid ' + C.border + '66', opacity: d.status === 'posted' ? 0.8 : 1 }}>
          <span style={{ minWidth: '4.5rem', fontSize: '0.7rem', fontWeight: 800, color: d.status === 'posted' ? C.green : C.red }}>{d.status === 'posted' ? 'POSTED' : 'FAILED'}</span>
          <span style={{ flex: 1, fontSize: '0.8rem', color: C.sec, overflowWrap: 'anywhere' }}>{d.text}{d.error && <span style={{ display: 'block', color: C.red, fontSize: '0.72rem' }}>{d.error}</span>}</span>
          {d.status === 'posted' && d.format === 'pinned' && <span style={{ fontSize: '0.72rem', color: C.green }}>Now pin it: open it on X, tap ⋯ then Pin to your profile</span>}
          {d.status === 'posted' && d.tweet_id && acct.handle && <a href={`https://x.com/${acct.handle}/status/${d.tweet_id}`} target="_blank" rel="noopener noreferrer" style={{ fontSize: '0.72rem', color: C.cyan }}>View</a>}
          {d.status === 'failed' && <button onClick={async () => { const r = await xRun({ action: 'postnow', id: d.id }); if (r.error) setMsg(r.error); reload() }} style={btn()}>Retry</button>}
        </div>
      ))}
    </div>
  )
}
