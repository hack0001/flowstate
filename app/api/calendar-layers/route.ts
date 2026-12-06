import { NextRequest, NextResponse } from 'next/server'
import { requireUser } from '@/lib/supabaseServer'
import { availableLayers, layerEvents } from '@/lib/calendarLayers'
import { icloudConfigured, icloudCalendars, icloudEvents, icloudSearch } from '@/lib/icloudCalendar'
import { listCalendars, listCalendarEvents, searchEvents, testWriteAccess } from '@/lib/googleCalendar'

// GET ?list=1                              -> which layers exist (fixed ones + your other Google calendars)
// GET ?from=..&to=..&layers=a,b,cal:<id>   -> read-only events for those layers, tagged with layer id
export const maxDuration = 30
const DATE = /^\d{4}-\d{2}-\d{2}$/

export async function GET(req: NextRequest) {
  const auth = await requireUser()
  if (!auth.ok) return auth.response
  const q = req.nextUrl.searchParams
  if (q.get('diagnose')) {
    // Which Google account FlowState reads, which calendars it can see, and whether the alert columns exist.
    const out: { account: string | null; calendars: { name: string; id: string; role?: string; hidden?: boolean; next90?: string }[]; calendarError?: string; writeTest?: string; missingColumns: string[] } =
      { account: process.env.GOOGLE_WORKSPACE_IMPERSONATE_EMAIL ?? null, calendars: [], missingColumns: [] }
    try {
      out.calendars = (await listCalendars()).map(c => ({ name: c.name, id: c.id, role: c.role, hidden: c.hidden }))
      // Can we actually READ each calendar's events? Count the next 90 days.
      const from = new Date().toISOString().slice(0, 10), to = new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10)
      await Promise.all(out.calendars.map(async c => {
        try { c.next90 = (await listCalendarEvents(c.id, from, to)).length + ' events in the next 90 days' }
        catch (e) { c.next90 = 'CANNOT READ: ' + (e instanceof Error ? e.message.slice(0, 140) : 'error') }
      }))
    }
    catch (e) { out.calendarError = e instanceof Error ? e.message : 'failed' }
    try { await testWriteAccess(); out.writeTest = 'OK - FlowState can create events with phone alerts (a test event was created and removed)' }
    catch (e) { out.writeTest = 'FAILED: ' + (e instanceof Error ? e.message : 'unknown error') }
    for (const [table, col] of [['reminders', 'alert_min'], ['reminders', 'google_event_id'], ['master_tasks', 'alert_min'], ['habit_blocks', 'alert_min'], ['habit_blocks', 'google_event_id']]) {
      const { error } = await auth.supabase.from(table).select(col).limit(1)
      if (error) out.missingColumns.push(table + '.' + col)
    }
    const icloud: { configured: boolean; calendars: { name: string; next90?: string }[]; error?: string } = { configured: icloudConfigured(), calendars: [] }
    if (icloud.configured) {
      try {
        const from = new Date().toISOString().slice(0, 10), to = new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10)
        for (const c of await icloudCalendars()) {
          const row: { name: string; next90?: string } = { name: c.name }
          try { row.next90 = (await icloudEvents(c.href, from, to)).length + ' events in the next 90 days' } catch (e) { row.next90 = 'CANNOT READ: ' + (e instanceof Error ? e.message : 'error') }
          icloud.calendars.push(row)
        }
      } catch (e) { icloud.error = e instanceof Error ? e.message : 'failed' }
    }
    const e = process.env
    const { data: runRows } = await auth.supabase.from('notify_log').select('at,mode,ok,detail').order('at', { ascending: false }).limit(8)
    const notify = { runs: (runRows ?? []).map(r => (r.ok ? 'OK  ' : 'FAIL') + ' ' + new Date(r.at as string).toLocaleString('en-GB', { timeZone: 'Europe/London', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + ' ' + r.mode + ': ' + (r.detail ?? '')), NTFY_TOPIC: !!e.NTFY_TOPIC, NTFY_TOKEN: !!e.NTFY_TOKEN, CRON_SECRET: !!e.CRON_SECRET, GOOGLE_CHAT_WEBHOOK: !!e.GOOGLE_CHAT_WEBHOOK, vercelEnv: e.VERCEL_ENV ?? null }
    return NextResponse.json({ ...out, icloud, notify })
  }
  const search = q.get('search')?.trim()
  if (search) {
    // Search every Google calendar plus the Liverpool fixtures and UK holidays.
    const events: { id: string; title: string; date: string; startMin: number | null; allDay: boolean; cal: string }[] = []
    try { events.push(...await searchEvents(search)) } catch { /* Google not reachable: still search the rest */ }
    const lo = search.toLowerCase(), from = new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10), to = new Date(Date.now() + 730 * 86400000).toISOString().slice(0, 10)
    if (icloudConfigured()) {
      const f = new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10), t = new Date(Date.now() + 730 * 86400000).toISOString().slice(0, 10)
      for (const e of await icloudSearch(search, f, t)) events.push({ id: 'ic' + e.id, title: e.title, date: e.date, startMin: e.startMin, allDay: e.allDay, cal: e.cal })
    }
    for (const [layer, cal] of [['liverpool', 'Liverpool FC'], ['uk', 'UK holidays']] as const) {
      try { for (const e of await layerEvents(layer, from, to)) if (e.title.toLowerCase().includes(lo)) events.push({ id: layer + e.id, title: e.title, date: e.date, startMin: e.startMin, allDay: e.allDay, cal }) } catch { /* ignore */ }
    }
    return NextResponse.json({ events: events.sort((a, b) => a.date.localeCompare(b.date)).slice(0, 80) })
  }
  if (q.get('list')) return NextResponse.json(await availableLayers())
  const from = q.get('from') ?? '', to = q.get('to') ?? ''
  if (!DATE.test(from) || !DATE.test(to)) return NextResponse.json({ error: 'Bad date range.' }, { status: 400 })
  const layers = (q.get('layers') ?? '').split(',').filter(Boolean).slice(0, 30)
  const events: unknown[] = [], errors: Record<string, string> = {}
  await Promise.all(layers.map(async l => {
    try { for (const e of await layerEvents(l, from, to)) events.push({ ...e, id: l + ':' + e.id, layer: l, readOnly: true }) }
    catch (e) { errors[l] = e instanceof Error ? e.message : 'failed' }
  }))
  return NextResponse.json({ events, errors })
}
