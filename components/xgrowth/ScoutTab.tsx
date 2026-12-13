'use client'
import { useState } from 'react'
import { C } from '@/lib/theme'
import { supabase } from '@/lib/supabase'
import { Spinner } from '@/components/Spinner'
import { type XAcct, type XWatch, type XScouted, xRun } from '@/lib/xTypes'

const btn = (on = false, color: string = C.cyan): React.CSSProperties => ({ padding: '0.4rem 0.75rem', borderRadius: '0.5rem', border: '1px solid ' + (on ? color : C.border), background: on ? color + '22' : C.card, color: on ? color : C.text, fontFamily: 'inherit', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer' })
const input: React.CSSProperties = { background: C.surface, border: '1px solid ' + C.border, borderRadius: '0.5rem', padding: '0.45rem 0.7rem', color: C.text, fontFamily: 'inherit', fontSize: '0.85rem', outline: 'none' }

export function ScoutTab({ acct, watch, scouted, reload }: { acct: XAcct; watch: XWatch[]; scouted: XScouted[]; reload: () => void }) {
  const [handle, setHandle] = useState('')
  const [note, setNote] = useState('')
  const [scanning, setScanning] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [writingFor, setWritingFor] = useState<string | null>(null)
  const myWatch = watch.filter(w => w.account_key === acct.key)
  const list = scouted.filter(s => s.account_key === acct.key).sort((a, b) => b.score - a.score).slice(0, 30)

  async function add() {
    const h = handle.trim().replace(/^@/, '').replace(/^https?:\/\/(x|twitter)\.com\//i, '').split(/[/?]/)[0]
    if (!h) return
    const { error } = await supabase.from('x_watch').insert({ account_key: acct.key, handle: h, note: note.trim() || null })
    if (error) setMsg(/duplicate/i.test(error.message) ? '@' + h + ' is already on the list' : error.message); else { setHandle(''); setNote(''); setMsg(null); reload() }
  }
  async function scan() {
    setScanning(true); setMsg(null)
    const r = await xRun<{ scanned: number; tweets: number; errors: string[] }>({ action: 'scout', account: acct.key })
    setScanning(false)
    if (r.error) setMsg(r.error)
    else { setMsg('Scanned ' + r.scanned + ' accounts, found ' + r.tweets + ' tweets.' + (r.errors?.length ? ' Problems: ' + r.errors.join('; ') : '')); reload() }
  }
  async function writeLike(id: string) {
    setWritingFor(id); setMsg(null)
    const r = await xRun<{ created: number }>({ action: 'generate', account: acct.key, count: 3, inspired: id })
    setWritingFor(null)
    if (r.error) setMsg(r.error); else { setMsg('Added ' + r.created + ' drafts based on that tweet. See the Queue tab.'); reload() }
  }

  return (
    <div>
      <p style={{ color: C.sec, fontSize: '0.8rem', margin: '0 0 0.8rem', lineHeight: 1.5 }}>Add accounts in this niche that post well. The scout reads their latest tweets, ranks the ones that beat their usual engagement, and the AI uses them for ideas (never copying). It scans a few accounts a day to keep X API costs low.</p>
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.8rem' }}>
        <input value={handle} onChange={e => setHandle(e.target.value)} onKeyDown={e => e.key === 'Enter' && add()} placeholder="@handle to watch" style={{ ...input, width: '12rem' }} />
        <input value={note} onChange={e => setNote(e.target.value)} onKeyDown={e => e.key === 'Enter' && add()} placeholder="why (optional)" style={{ ...input, flex: '1 1 10rem' }} />
        <button onClick={add} style={btn(true)}>Add</button>
        <button onClick={scan} disabled={scanning || !acct.connected_at || myWatch.length === 0} title={acct.connected_at ? '' : 'Connect the account first (Setup tab)'} style={{ ...btn(), opacity: scanning || !acct.connected_at || !myWatch.length ? 0.5 : 1 }}>{scanning ? 'Scanning…' : 'Scan now'}</button>
      </div>
      {msg && <div style={{ fontSize: '0.78rem', color: msg.startsWith('Scanned') || msg.startsWith('Added') ? C.green : C.red, marginBottom: '0.7rem', overflowWrap: 'anywhere' }}>{msg}</div>}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', marginBottom: '1rem' }}>
        {myWatch.map(w => (
          <span key={w.id} title={w.note ?? ''} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', padding: '0.25rem 0.55rem', border: '1px solid ' + C.border, borderRadius: '2rem', fontSize: '0.76rem', color: w.active ? C.text : C.muted, background: C.surface }}>
            @{w.handle}{w.followers ? <span style={{ color: C.muted }}>{w.followers >= 1000 ? Math.round(w.followers / 1000) + 'k' : w.followers}</span> : null}
            <button onClick={async () => { await supabase.from('x_watch').delete().eq('id', w.id); reload() }} aria-label="Remove" style={{ background: 'none', border: 'none', color: C.muted, cursor: 'pointer', padding: 0, fontSize: '0.9rem' }}>×</button>
          </span>
        ))}
        {myWatch.length === 0 && <span style={{ color: C.muted, fontSize: '0.8rem' }}>No accounts yet. Add 5 to 15 people whose tweets do well in this niche.</span>}
      </div>

      <div style={{ fontSize: '0.68rem', letterSpacing: '0.12em', fontWeight: 800, color: C.muted, margin: '0 0 0.5rem' }}>TOP TWEETS FOUND ({list.length})</div>
      {scanning && <Spinner label="Reading tweets…" />}
      {list.map(s => (
        <div key={s.tweet_id} style={{ padding: '0.6rem 0.75rem', background: C.card, border: '1px solid ' + C.border, borderRadius: '0.7rem', marginBottom: '0.45rem' }}>
          <div style={{ fontSize: '0.72rem', color: C.sec, marginBottom: '0.25rem' }}><b style={{ color: C.text }}>@{s.author}</b>{s.used && <span style={{ color: C.muted }}> · used</span>}</div>
          <div style={{ fontSize: '0.86rem', lineHeight: 1.45, overflowWrap: 'anywhere' }}>{s.text}</div>
          <div style={{ display: 'flex', gap: '0.8rem', alignItems: 'center', marginTop: '0.4rem', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '0.72rem', color: C.sec }}>♥ {s.likes} · ↻ {s.reposts} · 💬 {s.replies}</span>
            <span style={{ fontSize: '0.72rem', color: C.amber }} title="Engagement relative to the author's size">score {s.score}</span>
            <a href={`https://x.com/${s.author}/status/${s.tweet_id}`} target="_blank" rel="noopener noreferrer" style={{ fontSize: '0.72rem', color: C.cyan }}>Open</a>
            <span style={{ flex: 1 }} />
            <button onClick={() => writeLike(s.tweet_id)} disabled={writingFor !== null} style={{ ...btn(true), opacity: writingFor !== null ? 0.5 : 1 }}>{writingFor === s.tweet_id ? 'Writing…' : 'Write ones like this'}</button>
          </div>
        </div>
      ))}
    </div>
  )
}
