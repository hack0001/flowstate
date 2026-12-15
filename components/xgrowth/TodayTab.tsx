'use client'
import { useEffect, useState } from 'react'
import { C } from '@/lib/theme'
import { getDailyChecklistState, setDailyChecklistItem } from '@/lib/supabase'
import { type XAcct, type XDraft, type XWatch } from '@/lib/xTypes'

type Task = { id: string; must: boolean; label: string; detail: string; go?: [string, string]; links?: { label: string; url: string }[] }
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' })

export function TodayTab({ acct, drafts, watch, go }: { acct: XAcct; drafts: XDraft[]; watch: XWatch[]; go: (tab: string) => void }) {
  const [done, setDone] = useState<Record<string, boolean>>({})
  const [err, setErr] = useState<string | null>(null)
  const key = 'xgrowth-' + acct.key
  const date = today()
  useEffect(() => { getDailyChecklistState(key, date).then(r => { setDone(r.state); setErr(r.error) }) }, [key, date])

  const pending = drafts.filter(d => d.account_key === acct.key && d.status === 'pending').length
  const sched = drafts.filter(d => d.account_key === acct.key && d.status === 'scheduled').length
  const handles = watch.filter(w => w.account_key === acct.key && w.active).slice(0, 6)
  const isMonday = new Date().toLocaleDateString('en-GB', { timeZone: 'Europe/London', weekday: 'long' }) === 'Monday'

  const periods: { name: string; time: string; color: string; tasks: Task[] }[] = [
    { name: 'Morning', time: '15 min', color: C.amber, tasks: [
      ...(acct.connected_at && !acct.pinned_tweet_id ? [{ id: 'pin', must: true, label: 'Get a pinned post live', detail: 'New visitors read your pinned post before deciding to follow. Write options in Setup, approve one, then pin it on X.', go: ['setup', 'Open Setup'] as [string, string] }] : []),
      { id: 'm1', must: true, label: 'Reply to 10 posts in the niche', detail: 'Add a sharp, genuine insight, not "great post". Your reply is shown to their audience, and this is the fastest way to grow. (Replies and likes have to be done by you: X bans automating them.)', go: ['engage', 'Open Engage (replies drafted)'], links: handles.map(h => ({ label: '@' + h.handle, url: 'https://x.com/' + h.handle })) },
      { id: 'm2', must: true, label: `Review the queue (${pending} waiting)`, detail: 'Approve, edit or reject the drafts. Every decision teaches it your taste.', go: ['queue', 'Open Queue'] },
      { id: 'm3', must: false, label: 'Quote-tweet one strong post with your take', detail: 'Pick a scouted tweet and press Quote it. The best reach format.', go: ['scout', 'Open Scout'] },
    ] },
    { name: 'Midday', time: '5 min', color: C.cyan, tasks: [
      { id: 'd1', must: true, label: `Check the next 2 days are lined up (${sched} scheduled)`, detail: 'Aim for 2–4 scheduled tweets so nothing runs dry.', go: ['schedule', 'Open Schedule'] },
    ] },
    { name: 'Evening', time: '5 min', color: C.purple, tasks: [
      { id: 'e1', must: true, label: "Reply to every comment on today's posts", detail: 'Within the first few hours if you can. A follow-up question turns one post into a conversation.', links: acct.handle ? [{ label: 'Open @' + acct.handle, url: 'https://x.com/' + acct.handle }] : [] },
      { id: 'e2', must: false, label: 'Note what got traction', detail: 'Check which topics and formats are working and do more of them.', go: ['analytics', 'Open Analytics'] },
    ] },
    { name: 'Weekly', time: '20 min', color: C.green, tasks: [
      { id: 'w1', must: isMonday, label: 'Review the week plan and write the drafts', detail: 'The Plan tab maps out 7 days (built automatically every Monday). Press Write it on each day, then approve the drafts in the Queue.', go: ['plan', 'Open Plan'] },
      { id: 'w2', must: false, label: 'Post one honest "what did not work" tweet', detail: 'Accounts that only post wins get unfollowed. One real flop or lesson builds trust. Write this one yourself so it is true.', go: ['ideas', 'Open Ideas'] },
      { id: 'w3', must: false, label: 'Record one raw 30–60 second video', detail: 'X pushes short video hard. Write a script from an idea, then record it in one take.', go: ['ideas', 'Open Ideas'] },
    ] },
  ]
  const must = periods.flatMap(p => p.tasks.filter(t => t.must))
  const doneCount = must.filter(t => done[t.id]).length

  async function toggle(id: string) {
    const v = !done[id]
    setDone(d => ({ ...d, [id]: v }))
    const r = await setDailyChecklistItem(key, id, date, v)
    if (r.error) { setErr(r.error); setDone(d => ({ ...d, [id]: !v })) }
  }

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.8rem', marginBottom: '0.9rem', flexWrap: 'wrap' }}>
        <div style={{ fontWeight: 800 }}>{doneCount}/{must.length} must-dos done today</div>
        <div style={{ flex: '1 1 8rem', height: 6, background: C.surface, borderRadius: 3, maxWidth: 240 }}><div style={{ width: (must.length ? doneCount / must.length * 100 : 0) + '%', height: 6, background: doneCount === must.length ? C.green : C.cyan, borderRadius: 3 }} /></div>
        <span style={{ fontSize: '0.74rem', color: C.muted }}>{acct.name}</span>
      </div>
      {err && <div style={{ color: C.red, fontSize: '0.78rem', marginBottom: '0.6rem' }}>{err}</div>}
      {periods.map(p => (
        <div key={p.name} style={{ marginBottom: '1.1rem' }}>
          <div style={{ fontSize: '0.7rem', letterSpacing: '0.12em', fontWeight: 800, color: p.color, marginBottom: '0.4rem' }}>{p.name.toUpperCase()} · {p.time}</div>
          {p.tasks.map(t => (
            <div key={t.id} style={{ display: 'flex', gap: '0.65rem', padding: '0.6rem 0.75rem', background: C.card, border: '1px solid ' + C.border, borderLeft: '3px solid ' + p.color, borderRadius: '0.6rem', marginBottom: '0.4rem', opacity: done[t.id] ? 0.55 : 1 }}>
              <input type="checkbox" checked={!!done[t.id]} onChange={() => toggle(t.id)} style={{ marginTop: '0.25rem' }} />
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: '0.88rem', fontWeight: 700, textDecoration: done[t.id] ? 'line-through' : 'none' }}>{t.label}{!t.must && <span style={{ fontWeight: 500, color: C.muted, fontSize: '0.7rem' }}>  optional</span>}</div>
                <div style={{ fontSize: '0.76rem', color: C.sec, lineHeight: 1.5, marginTop: '0.15rem' }}>{t.detail}</div>
                <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginTop: '0.4rem' }}>
                  {t.go && <button onClick={() => go(t.go![0])} style={{ padding: '0.25rem 0.6rem', borderRadius: '0.5rem', border: '1px solid ' + C.cyan, background: C.cyan + '22', color: C.cyan, fontFamily: 'inherit', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}>{t.go[1]}</button>}
                  {(t.links ?? []).map(l => <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer" style={{ padding: '0.25rem 0.6rem', borderRadius: '0.5rem', border: '1px solid ' + C.border, color: C.sec, fontSize: '0.72rem', fontWeight: 700, textDecoration: 'none' }}>{l.label}</a>)}
                </div>
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}
