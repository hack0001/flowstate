import { unstable_cache } from 'next/cache'
import { createSupabaseServiceClient } from '@/lib/supabaseServer'
import { listCalendars, listCalendarEvents, type GcalEvent } from '@/lib/googleCalendar'
import { icloudConfigured, icloudCalendars, icloudEvents, icloudBirthdays } from '@/lib/icloudCalendar'

// Optional read-only "layers" shown on the FlowState calendar, each switchable on/off.
//   liverpool   every fixture (league, Europe, both cups) from the public Google "Liverpool" calendar, with a league+UCL feed as backup
//   uk          UK bank holidays (gov.uk, England & Wales)
//   christian   Google's public "Christian Holidays" calendar
//   birthdays   Google's Birthdays calendar (from your contacts)
//   cal:<id>    any other calendar on the Google account (family, work, home, ...)

export type LayerInfo = { id: string; name: string; color: string }

const FIXED: LayerInfo[] = [
  { id: 'liverpool', name: 'Liverpool FC', color: '#e4002b' },
  { id: 'uk', name: 'UK holidays', color: '#14b8a6' },
  { id: 'christian', name: 'Christian holidays', color: '#c9a227' },
  { id: 'birthdays', name: 'Birthdays', color: '#ec4899' },
  { id: 'clients', name: 'Client follow-ups', color: '#f97316' },
]
const CHRISTIAN_ID = 'en.christian#holiday@group.v.calendar.google.com'
const BIRTHDAYS_ID = 'addressbook#contacts@group.v.calendar.google.com'

export async function availableLayers(): Promise<{ layers: LayerInfo[]; error?: string }> {
  try {
    const cals = await listCalendars()
    const extra = cals
      .filter(c => !c.primary && c.id !== CHRISTIAN_ID && c.id !== BIRTHDAYS_ID && !/#holiday@|^addressbook#/.test(c.id))
      .map(c => ({ id: 'cal:' + c.id, name: c.name, color: c.color }))
    return { layers: [...FIXED, ...extra, ...(await icloudLayers())] }
  } catch (e) {
    return { layers: [...FIXED, ...(await icloudLayers())], error: e instanceof Error ? e.message : 'Google Calendar unavailable' }
  }
}

// iCloud calendars (Family, Work, Home ...) + contact birthdays, when ICLOUD_APPLE_ID / ICLOUD_APP_PASSWORD are set.
async function icloudLayers(): Promise<LayerInfo[]> {
  if (!icloudConfigured()) return []
  try {
    const cals = await icloudCalendars()
    return [...cals.map(c => ({ id: 'ic:' + c.href, name: c.name + ' (iCloud)', color: c.color })), { id: 'icbday', name: 'Contact birthdays (iCloud)', color: '#ec4899' }]
  } catch { return [] }
}

const dateIn = (d: Date, tz: string) => d.toLocaleDateString('en-CA', { timeZone: tz })
const minIn = (d: Date, tz: string) => {
  const [h, m] = d.toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).split(':').map(Number)
  return (h % 24) * 60 + m
}

// Public Google calendar of ALL Liverpool fixtures (Premier League, Champions League, FA Cup, League Cup ...).
// It is the same one subscribed in Google Calendar; public calendars can be read by id. If Google can't
// serve it we fall back to fixturedownload.com's league + Champions League feed (no domestic cups).
const LFC_CALENDAR_ID = 'dpqj0f4137m5brcrar1jn1vs64@group.calendar.google.com'
// Fixtures rarely change, so the whole window is fetched ONCE a day and kept in Next's shared data cache (it survives
// between requests and servers); every layer / search / summary then just filters it. The cache key includes today's
// date, so a fresh copy is pulled every day (revalidate is a second safety net).
const dayShift = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10)
const todayKey = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' })
async function liverpoolWide(): Promise<GcalEvent[]> {
  const ev = await listCalendarEvents(LFC_CALENDAR_ID, dayShift(-400), dayShift(800))
  if (ev.length === 0) throw new Error('no fixtures')      // thrown = not cached, so an empty answer never sticks for a day
  return ev.map(e => ({ ...e, title: '⚽ ' + e.title.replace(/^⚽\s*/, '') }))
}
const liverpoolCached = (day: string) => unstable_cache(liverpoolWide, ['liverpool-fixtures-v1', day], { revalidate: 86400 })()
async function liverpoolAll(from: string, to: string): Promise<GcalEvent[]> {
  try {
    const all = await liverpoolCached(todayKey())
    return all.filter(e => e.date >= from && e.date <= to)
  } catch { /* fall through to the feed */ }
  return liverpool(from, to)
}

async function liverpool(from: string, to: string): Promise<GcalEvent[]> {
  // A season runs Aug -> May; the feed slug uses the starting year.
  const seasons = new Set<number>()
  for (const d of [from, to]) { const y = +d.slice(0, 4), m = +d.slice(5, 7); seasons.add(m >= 7 ? y : y - 1) }
  const out: GcalEvent[] = []
  for (const y of Array.from(seasons)) {
    for (const [comp, label] of [['epl', 'PL'], ['champions-league', 'UCL']] as const) {
      const res = await fetch(`https://fixturedownload.com/feed/json/${comp}-${y}/liverpool`, { next: { revalidate: 6 * 3600 } })
      if (!res.ok) continue
      const games = await res.json() as { MatchNumber: number; DateUtc: string; Location: string; HomeTeam: string; AwayTeam: string; HomeTeamScore: number | null; AwayTeamScore: number | null }[]
      for (const g of games) {
        const kick = new Date(g.DateUtc.replace(' ', 'T'))
        const date = dateIn(kick, 'Europe/London')
        if (date < from || date > to) continue
        const start = minIn(kick, 'Europe/London')
        const score = g.HomeTeamScore !== null && g.AwayTeamScore !== null ? ` (${g.HomeTeamScore}-${g.AwayTeamScore})` : ''
        out.push({ id: `lfc-${comp}-${g.MatchNumber}`, title: `⚽ ${g.HomeTeam} v ${g.AwayTeam}${score} · ${label}`, date, startMin: start, endMin: start + 105, allDay: false, link: null })
      }
    }
  }
  return out
}

// Christian holidays: same idea, one fetch a day.
const christianWide = () => listCalendarEvents(CHRISTIAN_ID, dayShift(-400), dayShift(800))
async function christianAll(from: string, to: string): Promise<GcalEvent[]> {
  try {
    const all = await unstable_cache(christianWide, ['christian-holidays-v1', todayKey()], { revalidate: 86400 })()
    return all.filter(e => e.date >= from && e.date <= to)
  } catch { return listCalendarEvents(CHRISTIAN_ID, from, to) }
}

// Chase dates from the Clients pipeline (072_clients.sql), shown as all-day items. Overdue ones land on today.
async function clientFollowUps(from: string, to: string): Promise<GcalEvent[]> {
  const db = createSupabaseServiceClient()
  const { data, error } = await db.from('clients').select('id,business,stage,follow_up').not('follow_up', 'is', null).lte('follow_up', to)
  if (error) return []   // table not created yet: just show nothing
  const today = todayKey()
  const out: GcalEvent[] = []
  for (const c of data ?? []) {
    if (['Launched', 'Retainer', 'Not interested'].includes(c.stage)) continue
    const overdue = c.follow_up < today
    const date = overdue ? today : c.follow_up as string
    if (date < from || date > to) continue
    out.push({ id: 'client-' + c.id, title: '📧 Chase ' + c.business + ' (' + c.stage + ')' + (overdue ? ' - overdue' : ''), date, startMin: null, endMin: null, allDay: true, link: null })
  }
  return out
}

async function ukHolidays(from: string, to: string): Promise<GcalEvent[]> {
  const res = await fetch('https://www.gov.uk/bank-holidays.json', { next: { revalidate: 24 * 3600 } })
  if (!res.ok) throw new Error('gov.uk bank holidays ' + res.status)
  const data = await res.json() as { 'england-and-wales': { events: { title: string; date: string }[] } }
  return data['england-and-wales'].events
    .filter(e => e.date >= from && e.date <= to)
    .map(e => ({ id: 'ukhol-' + e.date, title: '🇬🇧 ' + e.title, date: e.date, startMin: null, endMin: null, allDay: true, link: null }))
}

// Google's Birthdays calendar (contacts + "birthday" fields). Its id is normally fixed, but if Google
// refuses it we look for a birthdays-style calendar in the account's own list before giving up.
async function birthdays(from: string, to: string): Promise<GcalEvent[]> {
  try { return await listCalendarEvents(BIRTHDAYS_ID, from, to) }
  catch (first) {
    const alt = (await listCalendars()).find(c => /^addressbook#/.test(c.id) || /birthday/i.test(c.name))
    if (!alt) throw new Error('Google\'s Birthdays calendar is not visible to FlowState (' + (first instanceof Error ? first.message.slice(0, 120) : 'unknown') + '). Check Google Calendar > Settings > Birthdays is switched on for this account.')
    return listCalendarEvents(alt.id, from, to)
  }
}

export async function layerEvents(layer: string, from: string, to: string): Promise<GcalEvent[]> {
  if (layer === 'liverpool') return liverpoolAll(from, to)
  if (layer === 'uk') return ukHolidays(from, to)
  if (layer === 'christian') return christianAll(from, to)
  if (layer === 'birthdays') return birthdays(from, to)
  if (layer === 'clients') return clientFollowUps(from, to)
  if (layer === 'icbday') return icloudBirthdays(from, to)
  if (layer.startsWith('ic:')) return icloudEvents(layer.slice(3), from, to)
  if (layer.startsWith('cal:')) return listCalendarEvents(layer.slice(4), from, to)
  return []
}
