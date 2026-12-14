'use client'
import { useState } from 'react'
import { C } from '@/lib/theme'
import { supabase } from '@/lib/supabase'
import { Spinner } from '@/components/Spinner'
import { type XAcct, type XNote, xRun } from '@/lib/xTypes'

const btn = (on = false, color: string = C.cyan): React.CSSProperties => ({ padding: '0.3rem 0.65rem', borderRadius: '0.5rem', border: '1px solid ' + (on ? color : C.border), background: on ? color + '22' : C.card, color: on ? color : C.text, fontFamily: 'inherit', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer' })

export function IdeasTab({ acct, notes, reload }: { acct: XAcct; notes: XNote[]; reload: () => void }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const mine = notes.filter(n => n.account_key === acct.key)
  const todo = mine.filter(n => !n.done), done = mine.filter(n => n.done)

  async function add() {
    const t = text.trim(); if (!t) return
    const { error } = await supabase.from('x_notes').insert({ account_key: acct.key, text: t })
    if (error) setMsg(/does not exist|schema cache/i.test(error.message) ? 'Run migration 076_x_growth_extras.sql in Supabase first.' : error.message); else { setText(''); setMsg(null); reload() }
  }
  async function tweets(n: XNote) {
    setBusy('t' + n.id); setMsg(null)
    const r = await xRun<{ created: number }>({ action: 'idea', account: acct.key, idea: n.text, noteId: n.id, count: 3 })
    setBusy(null)
    if (r.error) setMsg(r.error); else { setMsg('Added ' + r.created + ' drafts from that idea. See the Queue tab.'); reload() }
  }
  async function script(n: XNote) {
    setBusy('s' + n.id); setMsg(null)
    const r = await xRun({ action: 'script', noteId: n.id })
    setBusy(null)
    if (r.error) setMsg(r.error); else { setOpen(n.id); reload() }
  }
  const row = (n: XNote) => (
    <div key={n.id} style={{ padding: '0.55rem 0.75rem', background: C.card, border: '1px solid ' + C.border, borderRadius: '0.6rem', marginBottom: '0.4rem', opacity: n.done ? 0.6 : 1 }}>
      <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'flex-start' }}>
        <input type="checkbox" checked={n.done} onChange={async e => { await supabase.from('x_notes').update({ done: e.target.checked }).eq('id', n.id); reload() }} style={{ marginTop: '0.25rem' }} />
        <span style={{ flex: 1, fontSize: '0.86rem', lineHeight: 1.45, overflowWrap: 'anywhere', textDecoration: n.done ? 'line-through' : 'none' }}>{n.text}</span>
        <button onClick={async () => { await supabase.from('x_notes').delete().eq('id', n.id); reload() }} aria-label="Delete" style={{ background: 'none', border: 'none', color: C.muted, cursor: 'pointer', fontSize: '1rem' }}>×</button>
      </div>
      {!n.done && (
        <div style={{ display: 'flex', gap: '0.4rem', marginTop: '0.45rem', flexWrap: 'wrap' }}>
          <button onClick={() => tweets(n)} disabled={busy !== null} style={{ ...btn(true), opacity: busy ? 0.5 : 1 }}>{busy === 't' + n.id ? 'Writing…' : 'Turn into tweets'}</button>
          <button onClick={() => n.script ? setOpen(open === n.id ? null : n.id) : script(n)} disabled={busy !== null} style={{ ...btn(false, C.purple), opacity: busy ? 0.5 : 1 }}>{busy === 's' + n.id ? 'Writing…' : n.script ? (open === n.id ? 'Hide script' : 'Show video script') : 'Write video script'}</button>
        </div>
      )}
      {open === n.id && n.script && <pre style={{ whiteSpace: 'pre-wrap', fontFamily: 'inherit', fontSize: '0.8rem', lineHeight: 1.5, color: C.sec, background: C.surface, border: '1px solid ' + C.border, borderRadius: '0.5rem', padding: '0.6rem', margin: '0.5rem 0 0' }}>{n.script}</pre>}
    </div>
  )
  return (
    <div>
      <p style={{ color: C.sec, fontSize: '0.8rem', margin: '0 0 0.7rem', lineHeight: 1.5 }}>Jot down tweet ideas for {acct.name} as they come to you. The generator also reads your open ideas when it writes. Turn any idea into tweets, or into a 30–60 second video script.</p>
      <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.8rem' }}>
        <input value={text} onChange={e => setText(e.target.value)} onKeyDown={e => e.key === 'Enter' && add()} placeholder="An idea, angle or story to tweet about…" style={{ flex: 1, background: C.surface, border: '1px solid ' + C.border, borderRadius: '0.5rem', padding: '0.5rem 0.7rem', color: C.text, fontFamily: 'inherit', fontSize: '0.85rem', outline: 'none' }} />
        <button onClick={add} style={btn(true)}>Add</button>
      </div>
      {msg && <div style={{ fontSize: '0.78rem', color: msg.startsWith('Added') ? C.green : C.red, marginBottom: '0.6rem' }}>{msg}</div>}
      {busy && <Spinner label="Writing…" />}
      {todo.map(row)}
      {todo.length === 0 && <p style={{ color: C.muted, fontSize: '0.82rem' }}>No open ideas.</p>}
      {done.length > 0 && <div style={{ fontSize: '0.68rem', letterSpacing: '0.12em', fontWeight: 800, color: C.muted, margin: '1rem 0 0.4rem' }}>DONE ({done.length})</div>}
      {done.map(row)}
    </div>
  )
}
