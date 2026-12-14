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
  const [topic, setTopic] = useState('')
  const [finding, setFinding] = useState(false)
  async function discover() {
    setFinding(true); setMsg(null)
    const r = await xRun<{ found: number }>({ action: 'discover', account: acct.key, text: topic })
    setFinding(false)
    if (r.error) setMsg(r.error); else { setMsg('Scanned ' + 'X and found ' + r.found + ' popular tweets.'); reload() }
  }
  async function watchAuthor(h: string) {
    const { error } = await supabase.from('x_watch').insert({ account_key: acct.key, handle: h, note: 'from discovery' })
    setMsg(error ? (/duplicate/i.test(error.message) ? '@' + h + ' is already watched' : error.message) : 'Now watching @' + h); reload()
  }
  const [adaptIn, setAdaptIn] = useState('')
  const [adapting, setAdapting] = useState(false)
  async function adapt() {
    const v = adaptIn.trim(); if (!v) return
    setAdapting(true); setMsg(null)
    const isLink = /^https?:\/\//i.test(v) || /^\d{8,25}$/.test(v)
    const r = await xRun<{ created: number }>({ action: 'adapt', account: acct.key, count: 3, ...(isLink ? { url: v } : { text: v }) })
    setAdapting(false)
    if (r.error) setMsg(r.error); else { setMsg('Added ' + r.created + ' drafts for ' + acct.name + '. See the Queue tab.'); setAdaptIn(''); reload() }
  }
  const myWatch = watch.filter(w => w.account_key === acct.key)
  const [view, setView] = useState<'top' | 'saved'>('top')
  const [analysing, setAnalysing] = useState<string | null>(null)
  const all = scouted.filter(s => s.account_key === acct.key)
  const list = (view === 'saved' ? all.filter(s => s.saved) : all).sort((a, b) => b.score - a.score).slice(0, 30)
  async function analyse(id: string) {
    setAnalysing(id); setMsg(null)
    const r = await xRun({ action: 'analyse', id })
    setAnalysing(null)
    if (r.error) setMsg(r.error); else reload()
  }
  async function toggleSave(s: XScouted) { await supabase.from('x_scouted').update({ saved: !s.saved }).eq('tweet_id', s.tweet_id); reload() }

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
  async function writeLike(id: string, format?: string) {
    setWritingFor(id + (format ?? '')); setMsg(null)
    const r = await xRun<{ created: number }>({ action: 'generate', account: acct.key, count: 3, inspired: id, ...(format ? { format } : {}) })
    setWritingFor(null)
    if (r.error) setMsg(r.error); else { setMsg('Added ' + r.created + ' drafts based on that tweet. See the Queue tab.'); reload() }
  }

  return (
    <div>
      <p style={{ color: C.sec, fontSize: '0.8rem', margin: '0 0 0.8rem', lineHeight: 1.5 }}>Add accounts in this niche that post well. The scout reads their latest tweets, ranks the ones that beat their usual engagement, and the AI uses them for ideas (never copying). It scans a few accounts a day to keep X API costs low.</p>
      <div style={{ padding: '0.7rem', background: C.card, border: '1px solid ' + C.border, borderRadius: '0.8rem', marginBottom: '0.8rem' }}>
        <div style={{ fontSize: '0.8rem', fontWeight: 700, marginBottom: '0.2rem' }}>Find popular tweets for me</div>
        <div style={{ fontSize: '0.74rem', color: C.sec, marginBottom: '0.5rem' }}>Searches X for the best-performing tweets from the last 7 days in this account's niche, or in any topic you type (leave blank to use the account's topics). Costs about 25 cents of API credit per search. Also runs every Monday.</div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <input value={topic} onChange={e => setTopic(e.target.value)} onKeyDown={e => e.key === 'Enter' && discover()} placeholder="optional topic, e.g. AI workflows, freelancing, gold" style={{ ...input, flex: '1 1 16rem' }} />
          <button onClick={discover} disabled={finding || !acct.connected_at} style={{ ...btn(true), opacity: finding || !acct.connected_at ? 0.5 : 1 }}>{finding ? 'Searching…' : 'Find popular tweets'}</button>
        </div>
      </div>
      <div style={{ padding: '0.7rem', background: C.card, border: '1px solid ' + C.border, borderRadius: '0.8rem', marginBottom: '1rem' }}>
        <div style={{ fontSize: '0.8rem', fontWeight: 700, marginBottom: '0.2rem' }}>Bring a tweet into {acct.name}</div>
        <div style={{ fontSize: '0.74rem', color: C.sec, marginBottom: '0.5rem' }}>Found a tweet that is doing well anywhere? Paste its link (costs about half a cent to read) or the text itself. It writes 3 versions in this account's niche and voice, with new wording.</div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <input value={adaptIn} onChange={e => setAdaptIn(e.target.value)} onKeyDown={e => e.key === 'Enter' && adapt()} placeholder="https://x.com/name/status/123… or paste text" style={{ ...input, flex: '1 1 16rem' }} />
          <button onClick={adapt} disabled={adapting || !adaptIn.trim()} style={{ ...btn(true), opacity: adapting || !adaptIn.trim() ? 0.5 : 1 }}>{adapting ? 'Writing…' : 'Write versions'}</button>
        </div>
      </div>
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.8rem' }}>
        <input value={handle} onChange={e => setHandle(e.target.value)} onKeyDown={e => e.key === 'Enter' && add()} placeholder="@handle to watch" style={{ ...input, width: '12rem' }} />
        <input value={note} onChange={e => setNote(e.target.value)} onKeyDown={e => e.key === 'Enter' && add()} placeholder="why (optional)" style={{ ...input, flex: '1 1 10rem' }} />
        <button onClick={add} style={btn(true)}>Add</button>
        <button onClick={scan} disabled={scanning || !acct.connected_at || myWatch.length === 0} title={acct.connected_at ? '' : 'Connect the account first (Setup tab)'} style={{ ...btn(), opacity: scanning || !acct.connected_at || !myWatch.length ? 0.5 : 1 }}>{scanning ? 'Scanning…' : 'Scan now'}</button>
      </div>
      {msg && <div style={{ fontSize: '0.78rem', color: /^(Scanned|Added|Now watching)/.test(msg) ? C.green : C.red, marginBottom: '0.7rem', overflowWrap: 'anywhere' }}>{msg}</div>}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', marginBottom: '1rem' }}>
        {myWatch.map(w => (
          <span key={w.id} title={w.note ?? ''} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', padding: '0.25rem 0.55rem', border: '1px solid ' + C.border, borderRadius: '2rem', fontSize: '0.76rem', color: w.active ? C.text : C.muted, background: C.surface }}>
            @{w.handle}{w.followers ? <span style={{ color: C.muted }}>{w.followers >= 1000 ? Math.round(w.followers / 1000) + 'k' : w.followers}</span> : null}
            <button onClick={async () => { await supabase.from('x_watch').delete().eq('id', w.id); reload() }} aria-label="Remove" style={{ background: 'none', border: 'none', color: C.muted, cursor: 'pointer', padding: 0, fontSize: '0.9rem' }}>×</button>
          </span>
        ))}
        {myWatch.length === 0 && <span style={{ color: C.muted, fontSize: '0.8rem' }}>No accounts yet. Add 5 to 15 people whose tweets do well in this niche.</span>}
      </div>

      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', margin: '0 0 0.5rem' }}>
        <span style={{ fontSize: '0.68rem', letterSpacing: '0.12em', fontWeight: 800, color: C.muted }}>TWEETS FOUND ({list.length})</span>
        <button onClick={() => setView('top')} style={{ ...btn(view === 'top'), padding: '0.15rem 0.6rem', fontSize: '0.7rem' }}>Top</button>
        <button onClick={() => setView('saved')} style={{ ...btn(view === 'saved', C.amber), padding: '0.15rem 0.6rem', fontSize: '0.7rem' }}>★ Saved ({all.filter(s => s.saved).length})</button>
      </div>
      {scanning && <Spinner label="Reading tweets…" />}
      {list.map(s => (
        <div key={s.tweet_id} style={{ padding: '0.6rem 0.75rem', background: C.card, border: '1px solid ' + C.border, borderRadius: '0.7rem', marginBottom: '0.45rem' }}>
          <div style={{ fontSize: '0.72rem', color: C.sec, marginBottom: '0.25rem' }}><b style={{ color: C.text }}>@{s.author}</b>{s.used && <span style={{ color: C.muted }}> · used</span>}{s.has_media && <span style={{ color: C.cyan }}> · 📷 had an image</span>}</div>
          <div style={{ fontSize: '0.86rem', lineHeight: 1.45, overflowWrap: 'anywhere' }}>{s.text}</div>
          {s.analysis && <div style={{ marginTop: '0.4rem', fontSize: '0.74rem', color: C.sec, lineHeight: 1.45 }}><b style={{ color: C.purple }}>{s.analysis.hook}</b> · {s.analysis.why}</div>}
          <div style={{ display: 'flex', gap: '0.8rem', alignItems: 'center', marginTop: '0.4rem', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '0.72rem', color: C.sec }}>♥ {s.likes} · ↻ {s.reposts} · 💬 {s.replies}</span>
            <span style={{ fontSize: '0.72rem', color: C.amber }} title="Engagement relative to the author's size">score {s.score}</span>
            {!s.tweet_id.startsWith('manual_') && s.author !== 'unknown' && !myWatch.some(w => w.handle.toLowerCase() === s.author.toLowerCase()) && <button onClick={() => watchAuthor(s.author)} style={{ ...btn(), padding: '0.15rem 0.5rem', fontSize: '0.68rem' }}>+ Watch @{s.author}</button>}
            {!s.tweet_id.startsWith('manual_') && <a href={`https://x.com/${s.author}/status/${s.tweet_id.split('_')[0]}`} target="_blank" rel="noopener noreferrer" style={{ fontSize: '0.72rem', color: C.cyan }}>Open</a>}
            <span style={{ flex: 1 }} />
            <button onClick={() => toggleSave(s)} title={s.saved ? 'Remove from saved' : 'Save for later'} style={{ ...btn(s.saved, C.amber), padding: '0.3rem 0.5rem' }}>{s.saved ? '★' : '☆'}</button>
            {!s.analysis && <button onClick={() => analyse(s.tweet_id)} disabled={analysing !== null} style={{ ...btn(), opacity: analysing !== null ? 0.5 : 1 }}>{analysing === s.tweet_id ? 'Analysing…' : 'Why it works'}</button>}
            {!s.tweet_id.startsWith('manual_') && <button onClick={() => writeLike(s.tweet_id, 'quote')} disabled={writingFor !== null} title="Write commentary to post as a quote-tweet of this" style={{ ...btn(false, C.amber), opacity: writingFor !== null ? 0.5 : 1 }}>{writingFor === s.tweet_id + 'quote' ? 'Writing…' : 'Quote it'}</button>}
            <button onClick={() => writeLike(s.tweet_id)} disabled={writingFor !== null} style={{ ...btn(true), opacity: writingFor !== null ? 0.5 : 1 }}>{writingFor === s.tweet_id ? 'Writing…' : 'Write ones like this'}</button>
          </div>
        </div>
      ))}
    </div>
  )
}
