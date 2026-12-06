import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import { createSupabaseServiceClient, requireUser } from '@/lib/supabaseServer'
import { reminderOccursOn, fetchRemindersRow } from '@/lib/reminders'
import { listEvents } from '@/lib/googleCalendar'
import { layerEvents } from '@/lib/calendarLayers'
import { icloudConfigured, icloudCalendars, icloudEvents, icloudBirthdays } from '@/lib/icloudCalendar'

// Morning summary pushed to your phone, triggered by Vercel Cron (see vercel.json).
// Delivery is via ntfy. Set NTFY_TOPIC on Vercel. For a PRIVATE topic (recommended): reserve it on your ntfy
// account, set it to deny-all for everyone else, create an access token, and set NTFY_TOKEN to that token --
// then only your account can read or publish it. NTFY_SERVER is optional (defaults to https://ntfy.sh). Like the Search Console cron it authenticates itself with CRON_SECRET.
//   GET /api/cron/morning-summary            -> sends the summary
//   GET /api/cron/morning-summary?mode=evening  -> the evening one: summarises TOMORROW
//   GET /api/cron/morning-summary?dry=1      -> returns the text without sending (still needs the bearer token)
export const maxDuration = 30

function authorised(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret) return false
  const a = Buffer.from(req.headers.get('authorization') ?? ''), b = Buffer.from('Bearer ' + secret)
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}
const hhmm = (m: number) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0')

// Remember each run (see 073_notify_log.sql) so a missing notification can be traced; never allowed to break the run.
async function logRun(mode: string, ok: boolean, detail: string) {
  try { await createSupabaseServiceClient().from('notify_log').insert({ mode, ok, detail: detail.slice(0, 400) }) } catch { /* table may not exist yet */ }
}

export async function GET(req: NextRequest) {
  // Vercel Cron sends the bearer secret; you can also test by opening the URL while logged in to FlowState.
  if (!authorised(req)) {
    const user = await requireUser()
    if (!user.ok) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const topic = process.env.NTFY_TOPIC
  const chatHook = process.env.GOOGLE_CHAT_WEBHOOK
  const dry = req.nextUrl.searchParams.get('dry') === '1'
  if (!topic && !chatHook && !dry) { await logRun(req.nextUrl.searchParams.get('mode') ?? 'morning', false, 'NTFY_TOPIC not set'); return NextResponse.json({ error: 'Set NTFY_TOPIC and/or GOOGLE_CHAT_WEBHOOK' }, { status: 500 }) }

  try {
  // morning = this morning (before 12:00) plus anything with no time; afternoon = the rest of today (12:00 onwards);
  // evening = everything tomorrow.
  const mode = req.nextUrl.searchParams.get('mode')
  const evening = mode === 'evening', afternoon = mode === 'afternoon'
  const force = req.nextUrl.searchParams.get('force') === '1'
  const NOON = 12 * 60
  const inPart = (t: number | null) => evening ? true : afternoon ? (t !== null && !Number.isNaN(t) && t >= NOON) : (t === null || Number.isNaN(t) || t < NOON)
  const target = new Date(Date.now() + (evening ? 86400000 : 0))
  const today = target.toLocaleDateString('en-CA', { timeZone: 'Europe/London' })   // the day being summarised
  const db = createSupabaseServiceClient()
  const lines: string[] = []

  const problems: string[] = []   // anything we could not read is listed at the bottom of the notification instead of vanishing
  const { data: tasks, error: taskErr } = await db.from('master_tasks').select('title,start_time,is_frog')
    .eq('due_date', today).neq('status', 'Done').neq('archived', true).order('start_time', { ascending: true, nullsFirst: false }).limit(15)
  if (taskErr) problems.push('tasks: ' + taskErr.message.slice(0, 80))
  const { data: rems, error: remErr } = await db.from('reminders').select('*')
  if (remErr) problems.push('reminders: ' + remErr.message.slice(0, 80))
  const todays = (rems ?? []).map(fetchRemindersRow).filter(r => reminderOccursOn(r, today))
  // Google, Liverpool and iCloud are fetched in parallel, each with a time limit, so one slow service can never
  // stop the push from going out (it just leaves that part out).
  type Ev = { title: string; startMin: number | null }
  const limit = <T,>(name: string, p: Promise<T>, fallback: T, ms = 9000): Promise<T> =>
    Promise.race([
      p.catch((e: unknown) => { problems.push(name + ': ' + (e instanceof Error ? e.message.slice(0, 80) : 'failed')); return fallback }),
      new Promise<T>(r => setTimeout(() => { problems.push(name + ': timed out'); r(fallback) }, ms)),
    ])
  const iclAll = async (): Promise<Ev[]> => {
    if (!icloudConfigured()) return []
    const out: Ev[] = []
    const cals = await icloudCalendars()
    await Promise.all(cals.map(async c => { try { out.push(...await icloudEvents(c.href, today, today)) } catch { /* skip */ } }))
    try { out.push(...await icloudBirthdays(today, today)) } catch { /* skip */ }
    return out
  }
  const [events, games, icl] = await Promise.all([
    limit<Ev[]>('Google calendar', listEvents(today, today), []),
    limit<Ev[]>('Liverpool', layerEvents('liverpool', today, today), []),
    limit<Ev[]>('iCloud', iclAll(), []),
  ])

  // Clients to chase (due today or overdue; tomorrow's in the evening push). Shown in the morning batch.
  const chase: string[] = []
  if (mode !== 'afternoon') {
    const { data: cl } = await db.from('clients').select('business,stage,follow_up').not('follow_up', 'is', null).lte('follow_up', today)
    for (const c of cl ?? []) if (!['Launched', 'Retainer', 'Not interested'].includes(c.stage)) chase.push('• ' + c.business + ' (' + c.stage + (c.follow_up < today ? ', overdue' : '') + ')')
  }

  const timed = [
    ...icl.map(e => ({ t: e.startMin, text: e.title })),
    ...events.map(e => ({ t: e.startMin, text: e.title })),
    ...games.map(e => ({ t: e.startMin, text: e.title })),
    ...todays.map(r => ({ t: r.timeLabel ? Number(r.timeLabel.slice(0, 2)) * 60 + Number(r.timeLabel.slice(3, 5)) || null : null, text: (r.emoji ? r.emoji + ' ' : '') + r.title })),
  ].filter(x => inPart(x.t)).sort((a, b) => (a.t ?? -1) - (b.t ?? -1))
  const partTasks = (tasks ?? []).filter(t => inPart(t.start_time ? Number(t.start_time.slice(0, 2)) * 60 + Number(t.start_time.slice(3, 5)) : null))
  const label = evening ? 'TOMORROW' : afternoon ? 'THIS AFTERNOON' : 'THIS MORNING'
  if (timed.length) { lines.push(label); for (const x of timed) lines.push((x.t !== null && !Number.isNaN(x.t) ? hhmm(x.t) + ' ' : '• ') + x.text) }
  if (chase.length) { lines.push('', '📧 CHASE (' + chase.length + ')', ...chase) }
  if (partTasks.length) { lines.push('', 'TASKS (' + partTasks.length + ')'); for (const t of partTasks) lines.push((t.is_frog ? '🐸 ' : '• ') + (t.start_time ? t.start_time.slice(0, 5) + ' ' : '') + t.title) }
  // The afternoon push only goes out when there is something left to say (a manual test with force=1 always sends).
  if (afternoon && !lines.length && !force && !dry) { await logRun('afternoon', true, 'skipped: nothing left this afternoon'); return NextResponse.json({ ok: true, skipped: 'nothing left this afternoon' }) }
  if (!lines.length) lines.push(evening ? 'Nothing scheduled tomorrow.' : afternoon ? 'Nothing left this afternoon.' : 'Nothing scheduled this morning.')
  if (problems.length) lines.push('', '(Could not read: ' + problems.join('; ') + ')')
  const text = lines.join('\n')
  const checked = `Checked ${today}: tasks ${tasks?.length ?? 0}, reminders ${todays.length} (of ${rems?.length ?? 0}), Google ${events.length}, iCloud ${icl.length}, Liverpool ${games.length}`
  if (dry) return NextResponse.json({ ok: true, text, checked })

  const sent: string[] = [], failed: string[] = []
  const title = 'FlowState - ' + (evening ? 'tomorrow, ' : afternoon ? 'this afternoon, ' : 'this morning, ') + target.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/London' })

  if (topic) {
    const token = process.env.NTFY_TOKEN
    const server = (process.env.NTFY_SERVER || 'https://ntfy.sh').replace(/\/$/, '')
    try {
      const res = await fetch(server + '/' + encodeURIComponent(topic.trim()), {
        method: 'POST', body: text,
        headers: { ...(token ? { Authorization: 'Bearer ' + token.trim() } : {}), Title: title.replace(/[^\x20-\x7e]/g, ''), Priority: 'default', Tags: 'sunny' },
      })
      ;(res.ok ? sent : failed).push('ntfy ' + res.status + (res.ok ? '' : ' ' + (await res.text()).slice(0, 120) + (res.status === 401 || res.status === 403 ? ' -> NTFY_TOKEN is wrong, expired, or has no access to this topic (ntfy.sh > Account > Access tokens)' : '')))
    } catch (e) { failed.push('ntfy error: ' + (e instanceof Error ? e.message : 'unknown')) }
  }
  // Google Chat: a Space's incoming webhook (Space name -> Apps & integrations -> Webhooks). Private to the space's members.
  if (chatHook) {
    const res = await fetch(chatHook, { method: 'POST', headers: { 'Content-Type': 'application/json; charset=UTF-8' }, body: JSON.stringify({ text: '*' + title + '*\n' + text }) })
    ;(res.ok ? sent : failed).push('google-chat ' + res.status)
  }
  console.log('[summary]', mode ?? 'morning', today, 'sent:', sent.join(',') || '-', 'failed:', failed.join(',') || '-')
  if (!dry) await logRun(mode ?? 'morning', sent.length > 0, (sent.length ? 'sent ' + sent.join(',') : 'FAILED ' + failed.join(',')) + (problems.length ? ' | unread: ' + problems.join('; ') : '') + ' | ' + checked)
  if (failed.length && !sent.length) return NextResponse.json({ error: failed.join(', ') }, { status: 502 })
  return NextResponse.json({ ok: true, sent, failed, text, checked })
  } catch (e) {
    await logRun(req.nextUrl.searchParams.get('mode') ?? 'morning', false, 'CRASHED ' + (e instanceof Error ? e.message : 'unknown'))
    return NextResponse.json({ error: 'Summary crashed: ' + (e instanceof Error ? e.message : 'unknown') }, { status: 500 })
  }
}
