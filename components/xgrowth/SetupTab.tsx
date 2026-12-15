'use client'
import { useState } from 'react'
import { C } from '@/lib/theme'
import { supabase } from '@/lib/supabase'
import { type XAcct, xRun } from '@/lib/xTypes'

export type XStatus = { xConfigured: boolean; claude: boolean; cron: boolean; images?: boolean } | null
const area: React.CSSProperties = { width: '100%', boxSizing: 'border-box', background: C.surface, border: '1px solid ' + C.border, borderRadius: '0.5rem', padding: '0.5rem 0.7rem', color: C.text, fontFamily: 'inherit', fontSize: '0.82rem', lineHeight: 1.45, outline: 'none', resize: 'vertical' }
const btn = (on = false, color: string = C.cyan): React.CSSProperties => ({ padding: '0.4rem 0.75rem', borderRadius: '0.5rem', border: '1px solid ' + (on ? color : C.border), background: on ? color + '22' : C.card, color: on ? color : C.text, fontFamily: 'inherit', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer' })
const h = (t: string) => <div style={{ fontSize: '0.68rem', letterSpacing: '0.12em', fontWeight: 800, color: C.muted, margin: '1.1rem 0 0.4rem' }}>{t}</div>
const flag = (ok: boolean | undefined, label: string) => <div style={{ fontSize: '0.8rem', color: ok ? C.green : C.amber }}>{ok ? '✓' : '○'} {label}</div>

export function SetupTab({ acct, taste, status, reload }: { acct: XAcct; taste: { profile: string; based_on: number; updated_at: string } | null; status: XStatus; reload: () => void }) {
  const [voice, setVoice] = useState(acct.voice)
  const [pillars, setPillars] = useState(acct.pillars)
  const [news, setNews] = useState(acct.news_queries ?? '')
  const [times, setTimes] = useState((acct.post_times ?? []).join(', '))
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const site = typeof window !== 'undefined' ? window.location.origin : ''

  async function save(patch: Record<string, unknown>) {
    const { error } = await supabase.from('x_accounts').update(patch).eq('key', acct.key)
    if (error) setMsg(error.message); else { setMsg('Saved.'); reload() }
  }
  async function saveAll() {
    const t = times.split(/[,\s]+/).filter(Boolean)
    if (t.some(x => !/^([01]?\d|2[0-3]):[0-5]\d$/.test(x))) { setMsg('Times must look like 08:00, 12:30'); return }
    await save({ voice, pillars, news_queries: news.trim() || null, post_times: t.map(x => x.padStart(5, '0')) })
  }
  const [diag, setDiag] = useState<string | null>(null)
  async function check() {
    setDiag('Checking…')
    const r = await xRun<{ connected: boolean; scope?: string; expires_at?: string; saved_at?: string; me?: string | null; meError?: string | null }>({ action: 'diagnose', account: acct.key })
    if (r.error) { setDiag(r.error); return }
    if (!r.connected) { setDiag('Not connected. Press Connect.'); return }
    const write = (r.scope ?? '').includes('tweet.write')
    setDiag(`Saved ${r.saved_at ? new Date(r.saved_at).toLocaleString('en-GB') : '?'} · permissions: ${r.scope || 'none recorded'} · ${write ? 'can post' : 'CANNOT post (no tweet.write): Reconnect'} · X says this token is ${r.me ? '@' + r.me : 'rejected: ' + r.meError}`)
  }
  async function learn() { setBusy(true); setMsg(null); const r = await xRun({ action: 'learn', account: acct.key }); setBusy(false); if (r.error) setMsg(r.error); else { setMsg('Learning updated.'); reload() } }

  return (
    <div style={{ maxWidth: 760 }}>
      <div style={{ padding: '0.8rem', background: C.card, border: '1px solid ' + C.border, borderRadius: '0.8rem' }}>
        <div style={{ fontWeight: 700, marginBottom: '0.4rem' }}>{acct.name} {acct.connected_at ? <span style={{ color: C.green, fontSize: '0.8rem' }}>connected{acct.handle ? ' as @' + acct.handle : ''}</span> : <span style={{ color: C.amber, fontSize: '0.8rem' }}>not connected</span>}</div>
        <p style={{ fontSize: '0.78rem', color: C.sec, margin: '0 0 0.6rem', lineHeight: 1.5 }}>Log in to the right X account in this browser first, then press Connect and approve. Do this once per account.</p>
        <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <a href={`/api/x-growth/connect?account=${acct.key}`} style={{ ...btn(true), textDecoration: 'none', opacity: status?.xConfigured === false ? 0.5 : 1, pointerEvents: status?.xConfigured === false ? 'none' : 'auto' }}>{acct.connected_at ? 'Reconnect' : 'Connect'} {acct.name}</a>
          <button onClick={check} style={btn()}>Check connection</button>
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8rem', color: acct.posting_enabled ? C.green : C.sec, cursor: 'pointer' }}>
            <input type="checkbox" checked={acct.posting_enabled} onChange={e => save({ posting_enabled: e.target.checked })} />
            Auto-posting {acct.posting_enabled ? 'ON' : 'OFF'} (approved tweets post at their slot)
          </label>
        </div>
      </div>

      {diag && <div style={{ marginTop: '0.5rem', fontSize: '0.76rem', color: /CANNOT|rejected|Not connected/.test(diag) ? C.red : C.sec, overflowWrap: 'anywhere' }}>{diag}</div>}
      {h('VOICE')}
      <textarea value={voice} onChange={e => setVoice(e.target.value)} rows={4} style={area} />
      {h('CONTENT PILLARS (TOPICS TO POST ABOUT)')}
      <textarea value={pillars} onChange={e => setPillars(e.target.value)} rows={4} style={area} />
      {h('NEWS TOPICS TO WATCH (ONE PER LINE)')}
      <textarea value={news} onChange={e => setNews(e.target.value)} rows={5} style={area} placeholder="What should the news search look for in this niche?" />
      {h('PINNED POST')}
      <div style={{ padding: '0.7rem', background: C.card, border: '1px solid ' + C.border, borderRadius: '0.7rem' }}>
        <div style={{ fontSize: '0.82rem', color: acct.pinned_tweet_id ? C.green : C.amber, marginBottom: '0.4rem' }}>{acct.pinned_tweet_id ? '✓ A post is pinned' + (acct.handle ? ' · ' : '') : '⚠ No pinned post yet. This is what new visitors read before they follow.'}{acct.pinned_tweet_id && acct.handle && <a href={`https://x.com/${acct.handle}/status/${acct.pinned_tweet_id}`} target="_blank" rel="noopener noreferrer" style={{ color: C.cyan }}>View</a>}</div>
        <button onClick={async () => { setMsg(null); const r = await xRun({ action: 'generate', account: acct.key, count: 3, format: 'pinned' }); if (r.error) setMsg(r.error); else { setMsg('Saved 3 pinned-post options to the Queue. Approve one, then pin it on X (tap the three dots, Pin to your profile). X does not let apps pin for you.'); reload() } }} style={btn()}>Write pinned post options</button>
        <div style={{ fontSize: '0.72rem', color: C.muted, marginTop: '0.4rem' }}>Also check your bio, banner and profile link say who the account is for and what they get.</div>
      </div>
      {h('POST TIMES (UK TIME, COMMA SEPARATED)')}
      <input value={times} onChange={e => setTimes(e.target.value)} style={{ ...area, resize: 'none' }} />
      <p style={{ fontSize: '0.72rem', color: C.muted, margin: '0.3rem 0 0' }}>Posting runs at 08:00, 12:00, 17:00 and 20:00 UK. Approved tweets take the next free time you list here, and go out at the nearest of those runs.</p>
      <div style={{ marginTop: '0.6rem', display: 'flex', gap: '0.6rem', alignItems: 'center' }}>
        <button onClick={saveAll} style={btn(true)}>Save</button>
        {msg && <span style={{ fontSize: '0.78rem', color: /^(Saved|Learning)/.test(msg) ? C.green : C.red }}>{msg}</span>}
      </div>

      {h('WHAT IT HAS LEARNED ABOUT YOUR TASTE')}
      <div style={{ padding: '0.7rem', background: C.surface, border: '1px solid ' + C.border, borderRadius: '0.7rem', fontSize: '0.82rem', lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>
        {taste?.profile || <span style={{ color: C.muted }}>Nothing yet. Approve, edit and reject some drafts and it starts learning (updates daily once there are 5+ new decisions).</span>}
      </div>
      <div style={{ marginTop: '0.5rem', display: 'flex', gap: '0.6rem', alignItems: 'center' }}>
        <button onClick={learn} disabled={busy} style={{ ...btn(), opacity: busy ? 0.5 : 1 }}>{busy ? 'Learning…' : 'Update learning now'}</button>
        {taste && <span style={{ fontSize: '0.72rem', color: C.muted }}>based on {taste.based_on} decisions</span>}
      </div>

      {h('SETUP CHECKLIST (ONCE)')}
      {flag(status?.xConfigured, 'X_CLIENT_ID and X_CLIENT_SECRET set in Vercel')}
      {flag(status?.claude, 'ANTHROPIC_API_KEY set in Vercel')}
      {flag(status?.cron, 'CRON_SECRET set in Vercel (needed for scheduled posting)')}
      {flag(status?.images, 'OPENAI_API_KEY set in Vercel (AI image generation, about 5p per image)')}
      <ol style={{ fontSize: '0.78rem', color: C.sec, lineHeight: 1.7, paddingLeft: '1.2rem', margin: '0.6rem 0 0' }}>
        <li>Run <code>075_x_growth.sql</code> in the Supabase SQL editor.</li>
        <li>At console.x.com create an app, turn on OAuth 2.0 user authentication: type Web App, permissions Read and write.</li>
        <li>Callback URL: <code style={{ color: C.text, overflowWrap: 'anywhere' }}>{site}/api/x-growth/callback</code></li>
        <li>Copy the OAuth 2.0 Client ID and Secret into Vercel env as X_CLIENT_ID and X_CLIENT_SECRET, then redeploy.</li>
        <li>Add some API credit in the X console (pay per use, a few pounds a month at this volume).</li>
        <li>Press Connect for each account above.</li>
      </ol>
    </div>
  )
}
