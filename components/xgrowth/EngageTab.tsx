'use client'
import { useState } from 'react'
import { C } from '@/lib/theme'
import { supabase } from '@/lib/supabase'
import { Spinner } from '@/components/Spinner'
import { type XAcct, type XEngage, xRun } from '@/lib/xTypes'

const btn = (on = false, color: string = C.cyan): React.CSSProperties => ({ padding: '0.3rem 0.65rem', borderRadius: '0.5rem', border: '1px solid ' + (on ? color : C.border), background: on ? color + '22' : C.card, color: on ? color : C.text, fontFamily: 'inherit', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer', textDecoration: 'none' })

export function EngageTab({ acct, items, reload }: { acct: XAcct; items: XEngage[]; reload: () => void }) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [topic, setTopic] = useState('')
  const [mode, setMode] = useState<'big' | 'fresh'>('big')
  const [copied, setCopied] = useState<string | null>(null)
  const mine = items.filter(i => i.account_key === acct.key && i.status === 'new')

  async function hunt() {
    setBusy(true); setMsg(null)
    const r = await xRun<{ found: number }>({ action: 'engage', account: acct.key, text: topic, mode })
    setBusy(false)
    if (r.error) setMsg(r.error); else { setMsg(r.found ? 'Found ' + r.found + ' conversations.' : 'Nothing new worth joining right now. Try again later or add a topic.'); reload() }
  }
  async function setStatus(id: string, status: string) { await supabase.from('x_engage').update({ status }).eq('id', id); reload() }
  async function copy(key: string, text: string) { try { await navigator.clipboard.writeText(text); setCopied(key); setTimeout(() => setCopied(null), 1500) } catch { setMsg('Could not copy. Select the text and copy it.') } }

  return (
    <div>
      <p style={{ color: C.sec, fontSize: '0.8rem', margin: '0 0 0.7rem', lineHeight: 1.5 }}>Finds tweets worth replying to and drafts 2 replies each. <b style={{ color: C.text }}>Big accounts</b> shows tweets from large accounts (20k+ followers) that did well in the last 24 hours: a good early reply to these is seen by thousands. <b style={{ color: C.text }}>Fresh &amp; rising</b> shows newer tweets from smaller accounts, where you are more likely to get a reply back. Accounts on your watchlist rank higher. <b style={{ color: C.text }}>You post the replies yourself</b>: copy one, open the tweet, paste it. X bans automated replies, and replies from you are what build an audience. Big accounts costs about 30 cents per search, Fresh & rising about 15.</p>
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.8rem' }}>
        <input value={topic} onChange={e => setTopic(e.target.value)} onKeyDown={e => e.key === 'Enter' && hunt()} placeholder="optional topic (blank = this account's topics)" style={{ flex: '1 1 16rem', background: C.surface, border: '1px solid ' + C.border, borderRadius: '0.5rem', padding: '0.45rem 0.7rem', color: C.text, fontFamily: 'inherit', fontSize: '0.85rem', outline: 'none' }} />
        <select value={mode} onChange={e => setMode(e.target.value as 'big' | 'fresh')} style={{ background: C.surface, color: C.text, border: '1px solid ' + C.border, borderRadius: '0.5rem', padding: '0.4rem', fontFamily: 'inherit' }}>
          <option value="big">Big accounts</option><option value="fresh">Fresh &amp; rising</option>
        </select>
        <button onClick={hunt} disabled={busy || !acct.connected_at} style={{ ...btn(true), opacity: busy || !acct.connected_at ? 0.5 : 1 }}>{busy ? 'Searching…' : 'Find conversations'}</button>
      </div>
      {msg && <div style={{ fontSize: '0.78rem', color: msg.startsWith('Found') ? C.green : msg.startsWith('Nothing') ? C.amber : C.red, marginBottom: '0.6rem', overflowWrap: 'anywhere' }}>{msg}</div>}
      {busy && <Spinner label="Finding conversations and drafting replies…" />}
      {mine.map(i => (
        <div key={i.id} style={{ padding: '0.7rem 0.8rem', background: C.card, border: '1px solid ' + C.border, borderRadius: '0.7rem', marginBottom: '0.55rem' }}>
          <div style={{ fontSize: '0.72rem', color: C.sec, marginBottom: '0.25rem' }}><b style={{ color: C.text }}>@{i.author}</b>{i.author_followers ? ' · ' + (i.author_followers >= 1000 ? Math.round(i.author_followers / 1000) + 'k' : i.author_followers) + ' followers' : ''} · ♥ {i.likes} · 💬 {i.replies}</div>
          <div style={{ fontSize: '0.86rem', lineHeight: 1.45, overflowWrap: 'anywhere', marginBottom: '0.5rem' }}>{i.text}</div>
          {i.reply_options.map((r, n) => (
            <div key={n} style={{ display: 'flex', gap: '0.6rem', alignItems: 'flex-start', padding: '0.45rem 0.6rem', background: C.surface, border: '1px solid ' + C.border, borderRadius: '0.5rem', marginBottom: '0.3rem' }}>
              <span style={{ flex: 1, fontSize: '0.82rem', lineHeight: 1.45, overflowWrap: 'anywhere' }}>{r}</span>
              <button onClick={() => copy(i.id + n, r)} style={btn(copied === i.id + n, C.green)}>{copied === i.id + n ? 'Copied' : 'Copy'}</button>
            </div>
          ))}
          <div style={{ display: 'flex', gap: '0.4rem', marginTop: '0.4rem' }}>
            <a href={`https://x.com/${i.author}/status/${i.tweet_id}`} target="_blank" rel="noopener noreferrer" style={btn(true)}>Open on X</a>
            <button onClick={() => setStatus(i.id, 'done')} style={btn(false, C.green)}>✓ Replied</button>
            <button onClick={() => setStatus(i.id, 'skipped')} style={btn()}>Skip</button>
          </div>
        </div>
      ))}
      {mine.length === 0 && !busy && <p style={{ color: C.muted, fontSize: '0.82rem' }}>No conversations waiting. Press Find conversations.</p>}
    </div>
  )
}
