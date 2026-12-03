import { findMeetingUrl } from '@/lib/links'
import { getImpersonatedAccessToken } from '@/lib/googleDrive'

// Google Calendar sync (server only). Uses the SAME service account +
// domain-wide delegation as the Script Editor / Search Console, impersonating
// GOOGLE_WORKSPACE_IMPERSONATE_EMAIL, so "primary" is Tom's own calendar.
//
// ONE-TIME SETUP: Google Admin console -> Security -> API controls ->
// Domain-wide delegation -> edit the existing client and ADD this scope:
//   https://www.googleapis.com/auth/calendar
// (and make sure the Google Calendar API is enabled in the Cloud project).

const SCOPE = 'https://www.googleapis.com/auth/calendar'
const BASE = 'https://www.googleapis.com/calendar/v3'
const API = BASE + '/calendars/primary'
export const CAL_TZ = 'Europe/London'

export type GcalEvent = {
  id: string; title: string; date: string
  startMin: number | null; endMin: number | null   // null for all-day
  allDay: boolean; link: string | null
  joinLink?: string | null   // meeting link (Meet / Zoom / Skype ...) found on the event
}

async function gfetch(path: string, init: RequestInit = {}, retry = true, base = API): Promise<Response> {
  const token = await getImpersonatedAccessToken(!retry, SCOPE)
  const res = await fetch(base + path, {
    ...init,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  })
  // A token minted just before the scope was authorised can be stale: refresh once.
  if ((res.status === 401 || res.status === 403) && retry) return gfetch(path, init, false, base)
  return res
}

async function fail(res: Response, what: string): Promise<never> {
  const text = await res.text()
  if (res.status === 403 || res.status === 401 || /unauthorized_client|invalid_grant/.test(text)) {
    throw new Error(`Google Calendar isn't authorised yet (${what}). Add the scope ${SCOPE} to the domain-wide delegation entry in Google Admin and enable the Google Calendar API. Details: ${text.slice(0, 200)}`)
  }
  throw new Error(`Google Calendar ${what} failed (${res.status}): ${text.slice(0, 200)}`)
}

const mins = (hhmm: string) => parseInt(hhmm.slice(0, 2), 10) * 60 + parseInt(hhmm.slice(3, 5), 10)

/** Events between two YYYY-MM-DD dates (inclusive) on the primary calendar, excluding ones FlowState itself pushed. */
export async function listEvents(from: string, to: string): Promise<GcalEvent[]> {
  return fetchEvents('primary', from, to, { skipFlowstate: true })
}

type PushTask = { id: string; title: string; due_date: string | null; start_time: string | null; duration_min: number | null; google_event_id: string | null; alert_min?: number | null; link?: string | null }

/** Create or update the Google event for a timed task. Returns the event id, or null if the task has no time. */
export async function upsertTaskEvent(t: PushTask): Promise<string | null> {
  if (!t.due_date || !t.start_time) return null
  const startMin = mins(t.start_time)
  const endMin = Math.min(startMin + (t.duration_min ?? 30), 24 * 60 - 1)
  const hhmm = (m: number) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0') + ':00'
  const body = {
    summary: t.title,
    start: { dateTime: `${t.due_date}T${hhmm(startMin)}`, timeZone: CAL_TZ },
    end: { dateTime: `${t.due_date}T${hhmm(endMin)}`, timeZone: CAL_TZ },
    description: t.link ? 'Scheduled from FlowState\n' + t.link : 'Scheduled from FlowState',
    extendedProperties: { private: { flowstate: '1', taskId: t.id } },
    // Phone alert: per-task setting (null = 10 min before, -1 = none).
    reminders: { useDefault: false, overrides: t.alert_min === -1 ? [] : [{ method: 'popup', minutes: t.alert_min ?? 10 }] },
  }
  if (t.google_event_id) {
    const res = await gfetch('/events/' + encodeURIComponent(t.google_event_id), { method: 'PATCH', body: JSON.stringify(body) })
    if (res.ok) return t.google_event_id
    if (res.status !== 404 && res.status !== 410) await fail(res, 'update')
  }
  const res = await gfetch('/events', { method: 'POST', body: JSON.stringify(body) })
  if (!res.ok) await fail(res, 'create')
  return (await res.json()).id as string
}

/** Edit a Google event the user owns (title and/or timing). Dates are YYYY-MM-DD, times minutes-from-midnight. */
export async function updateEvent(eventId: string, p: { title?: string; date?: string; startMin?: number; endMin?: number; allDay?: boolean }): Promise<void> {
  const body: Record<string, unknown> = {}
  if (p.title !== undefined) body.summary = p.title
  if (p.date && p.allDay) {
    const next = new Date(new Date(p.date + 'T00:00:00Z').getTime() + 86400000).toISOString().slice(0, 10)
    body.start = { date: p.date }; body.end = { date: next }
  } else if (p.date && p.startMin !== undefined && p.endMin !== undefined) {
    const hhmm = (m: number) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0') + ':00'
    const end = Math.min(Math.max(p.endMin, p.startMin + 5), 24 * 60 - 1)
    body.start = { dateTime: `${p.date}T${hhmm(p.startMin)}`, timeZone: CAL_TZ }
    body.end = { dateTime: `${p.date}T${hhmm(end)}`, timeZone: CAL_TZ }
  }
  const res = await gfetch('/events/' + encodeURIComponent(eventId), { method: 'PATCH', body: JSON.stringify(body) })
  if (!res.ok) await fail(res, 'edit')
}

export async function deleteEvent(eventId: string): Promise<void> {
  const res = await gfetch('/events/' + encodeURIComponent(eventId), { method: 'DELETE' })
  if (!res.ok && res.status !== 404 && res.status !== 410) await fail(res, 'delete')
}

export type CalendarInfo = { id: string; name: string; color: string; primary: boolean; role?: string; hidden?: boolean }

/** Every calendar on the account (own, subscribed, shared) -- family, work, home, birthdays, holidays... */
export async function listCalendars(): Promise<CalendarInfo[]> {
  const res = await gfetch('/users/me/calendarList?minAccessRole=reader&showHidden=true&maxResults=100', {}, true, BASE)
  if (!res.ok) await fail(res, 'calendar list')
  const data = await res.json() as { items?: any[] }
  return (data.items ?? []).map(c => ({ id: c.id as string, name: (c.summaryOverride ?? c.summary ?? c.id) as string, color: (c.backgroundColor ?? '#4d9fff') as string, primary: !!c.primary, role: c.accessRole as string, hidden: !!c.hidden }))
}

/** Read-only events from ANY calendar id (also works for Google's public holiday / birthday calendars). */
export async function listCalendarEvents(calendarId: string, from: string, to: string): Promise<GcalEvent[]> {
  return fetchEvents(calendarId, from, to, { splitIds: true })
}

const nextDay = (d: string) => new Date(new Date(d + 'T00:00:00Z').getTime() + 86400000).toISOString().slice(0, 10)

// Shared reader. Follows Google's paging (a busy range is more than one page), puts a multi-day all-day
// event on EVERY day it covers, keeps events that started the day before the range and run into it, and
// skips cancelled / declined ones (Google's own calendar hides those too).
async function fetchEvents(calendarId: string, from: string, to: string, opt: { skipFlowstate?: boolean; splitIds?: boolean; q?: string }): Promise<GcalEvent[]> {
  const base = {
    singleEvents: 'true', orderBy: 'startTime', maxResults: '250', timeZone: CAL_TZ,
    timeMin: new Date(new Date(from + 'T00:00:00Z').getTime() - 86400000).toISOString(),
    timeMax: new Date(new Date(to + 'T00:00:00Z').getTime() + 2 * 86400000).toISOString(),
  }
  const items: any[] = []
  let pageToken = ''
  for (let page = 0; page < 8; page++) {
    const qs = new URLSearchParams(base)
    if (opt.q) qs.set('q', opt.q)
    if (pageToken) qs.set('pageToken', pageToken)
    const res = await gfetch('/calendars/' + encodeURIComponent(calendarId) + '/events?' + qs.toString(), {}, true, BASE)
    if (!res.ok) await fail(res, 'read ' + calendarId)
    const data = await res.json() as { items?: any[]; nextPageToken?: string }
    items.push(...(data.items ?? []))
    if (!data.nextPageToken) break
    pageToken = data.nextPageToken
  }
  const out: GcalEvent[] = []
  for (const e of items) {
    if (e.status === 'cancelled') continue
    if (opt.skipFlowstate && e.extendedProperties?.private?.flowstate === '1') continue
    if ((e.attendees ?? []).some((a: any) => a.self && a.responseStatus === 'declined')) continue
    const title = e.summary ?? '(no title)'
    const joinLink = e.hangoutLink ?? (e.conferenceData?.entryPoints ?? []).find((p: any) => p.entryPointType === 'video')?.uri ?? findMeetingUrl(e.location, e.description)
    if (e.start?.date) {
      const end: string = e.end?.date ?? nextDay(e.start.date)
      for (let d = e.start.date as string; d < end; d = nextDay(d)) {
        if (d >= from && d <= to) out.push({ id: opt.splitIds ? e.id + '@' + d : e.id, title, date: d, startMin: null, endMin: null, allDay: true, link: e.htmlLink ?? null, joinLink })
      }
    } else if (e.start?.dateTime) {
      const sd: string = e.start.dateTime, ed: string = e.end?.dateTime ?? sd
      const date = sd.slice(0, 10)
      if (date < from || date > to) continue
      const startMin = mins(sd.slice(11, 16))
      const endMin = ed.slice(0, 10) !== date ? 24 * 60 : Math.max(startMin + 15, mins(ed.slice(11, 16)))
      out.push({ id: e.id, title, date, startMin, endMin, allDay: false, link: e.htmlLink ?? null, joinLink })
    }
  }
  return out
}

export type PushReminder = {
  id: string; title: string; emoji: string; start_date: string; time_label: string | null; duration_min: number | null
  recurrence: { type: string; every?: number; unit?: string } | null; alert_min: number | null; google_event_id: string | null; link?: string | null
}

function parseLabel(label: string | null): number | null {
  if (!label) return null
  const m = label.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i)
  if (!m) return null
  let h = parseInt(m[1], 10); const min = m[2] ? parseInt(m[2], 10) : 0; const ap = m[3]?.toLowerCase()
  if (ap === 'pm' && h < 12) h += 12
  if (ap === 'am' && h === 12) h = 0
  return h > 23 || min > 59 ? null : h * 60 + min
}

function rruleFor(rec: PushReminder['recurrence']): string[] {
  if (!rec) return []
  const n = Math.max(1, rec.every ?? 1)
  switch (rec.type) {
    case 'daily': return ['RRULE:FREQ=DAILY']
    case 'weekday': return ['RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR']
    case 'weekly': return ['RRULE:FREQ=WEEKLY;INTERVAL=' + n]
    case 'monthly': return ['RRULE:FREQ=MONTHLY;INTERVAL=' + n]
    case 'yearly': return ['RRULE:FREQ=YEARLY;INTERVAL=' + n]
    case 'custom': {
      const f = rec.unit === 'days' ? 'DAILY' : rec.unit === 'weeks' ? 'WEEKLY' : rec.unit === 'months' ? 'MONTHLY' : 'YEARLY'
      return ['RRULE:FREQ=' + f + ';INTERVAL=' + n]
    }
    default: return []
  }
}

/** Create/update the repeating Google event for a reminder that has a phone alert. Untimed reminders sit at 09:00. */
export async function upsertReminderEvent(r: PushReminder): Promise<string | null> {
  if (r.alert_min === null || r.alert_min === undefined) return null
  const startMin = parseLabel(r.time_label) ?? 9 * 60
  const endMin = Math.min(startMin + (r.duration_min ?? 30), 24 * 60 - 1)
  const hhmm = (m: number) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0') + ':00'
  const body = {
    summary: (r.emoji ? r.emoji + ' ' : '') + r.title,
    start: { dateTime: `${r.start_date}T${hhmm(startMin)}`, timeZone: CAL_TZ },
    end: { dateTime: `${r.start_date}T${hhmm(endMin)}`, timeZone: CAL_TZ },
    recurrence: rruleFor(r.recurrence),
    description: r.link ? 'Reminder from FlowState\n' + r.link : 'Reminder from FlowState',
    extendedProperties: { private: { flowstate: '1', reminderId: r.id } },
    reminders: { useDefault: false, overrides: r.alert_min === -1 ? [] : [{ method: 'popup', minutes: r.alert_min }] },
  }
  if (r.google_event_id) {
    const res = await gfetch('/events/' + encodeURIComponent(r.google_event_id), { method: 'PATCH', body: JSON.stringify(body) })
    if (res.ok) return r.google_event_id
    if (res.status !== 404 && res.status !== 410) await fail(res, 'update reminder')
  }
  const res = await gfetch('/events', { method: 'POST', body: JSON.stringify(body) })
  if (!res.ok) await fail(res, 'create reminder')
  return (await res.json()).id as string
}

export type PushHabit = { id: string; title: string; emoji: string; days: number[]; time_label: string | null; duration_min: number | null; alert_min: number | null; google_event_id: string | null }

/** Repeating weekly Google event for a habit block that has a phone alert. Untimed blocks sit at 09:00. */
export async function upsertHabitEvent(h: PushHabit): Promise<string | null> {
  if (h.alert_min === null || h.alert_min === undefined || !h.days?.length) return null
  const startMin = parseLabel(h.time_label) ?? 9 * 60
  const endMin = Math.min(startMin + (h.duration_min ?? 30), 24 * 60 - 1)
  const hhmm = (m: number) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0') + ':00'
  // First occurrence = the next chosen weekday from today (London date).
  const today = new Date().toLocaleDateString('en-CA', { timeZone: CAL_TZ })
  let first = today
  for (let i = 0; i < 7; i++) {
    const d = new Date(new Date(today + 'T12:00:00Z').getTime() + i * 86400000)
    if (h.days.includes(d.getUTCDay())) { first = d.toISOString().slice(0, 10); break }
  }
  const BYDAY = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']
  const body = {
    summary: (h.emoji ? h.emoji + ' ' : '') + h.title,
    start: { dateTime: `${first}T${hhmm(startMin)}`, timeZone: CAL_TZ },
    end: { dateTime: `${first}T${hhmm(endMin)}`, timeZone: CAL_TZ },
    recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=' + h.days.map(d => BYDAY[d]).join(',')],
    description: 'Recurring block from FlowState',
    extendedProperties: { private: { flowstate: '1', habitId: h.id } },
    reminders: { useDefault: false, overrides: h.alert_min === -1 ? [] : [{ method: 'popup', minutes: h.alert_min }] },
  }
  if (h.google_event_id) {
    const res = await gfetch('/events/' + encodeURIComponent(h.google_event_id), { method: 'PATCH', body: JSON.stringify(body) })
    if (res.ok) return h.google_event_id
    if (res.status !== 404 && res.status !== 410) await fail(res, 'update habit')
  }
  const res = await gfetch('/events', { method: 'POST', body: JSON.stringify(body) })
  if (!res.ok) await fail(res, 'create habit')
  return (await res.json()).id as string
}

/** Free-text search across every calendar on the account, from a year back to two years ahead. */
export async function searchEvents(q: string): Promise<(GcalEvent & { cal: string })[]> {
  const day = (offset: number) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10)
  const cals = (await listCalendars()).slice(0, 15)
  const out: (GcalEvent & { cal: string })[] = []
  await Promise.all(cals.map(async c => {
    try { for (const e of await fetchEvents(c.id, day(-365), day(730), { q, splitIds: true, skipFlowstate: true })) out.push({ ...e, cal: c.name }) }
    catch { /* a calendar we can't read just contributes nothing */ }
  }))
  return out.sort((a, b) => a.date.localeCompare(b.date)).slice(0, 60)
}

/** Diagnostic: create a throw-away event with a popup alert on the primary calendar, then delete it. Throws Google's own error if writing is refused. */
export async function testWriteAccess(): Promise<void> {
  const start = new Date(Date.now() + 3600_000)
  const fmt = (d: Date) => d.toISOString().slice(0, 19) + 'Z'
  const res = await gfetch('/events', { method: 'POST', body: JSON.stringify({
    summary: 'FlowState connection test (auto-deleted)',
    start: { dateTime: fmt(start) }, end: { dateTime: fmt(new Date(start.getTime() + 900_000)) },
    reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 0 }] },
    extendedProperties: { private: { flowstate: '1' } },
  }) })
  if (!res.ok) await fail(res, 'write test')
  const id = (await res.json()).id as string
  await deleteEvent(id)
}
