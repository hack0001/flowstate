import type { GcalEvent } from '@/lib/googleCalendar'
import { findMeetingUrl } from '@/lib/links'

// Read-only iCloud sync over CalDAV (events) and CardDAV (contact birthdays).
// Needs two env vars:  ICLOUD_APPLE_ID  and  ICLOUD_APP_PASSWORD  (an app-specific password from
// appleid.apple.com > Sign-In and Security > App-Specific Passwords, NOT your normal Apple password).
// Calendars shared with you (e.g. Family) appear in the same account, so changes others make show up here.

const TZ = 'Europe/London'
export const icloudConfigured = () => !!(process.env.ICLOUD_APPLE_ID && process.env.ICLOUD_APP_PASSWORD)
export type ICloudCal = { href: string; name: string; color: string }

const auth = () => 'Basic ' + Buffer.from(`${process.env.ICLOUD_APPLE_ID}:${process.env.ICLOUD_APP_PASSWORD}`).toString('base64')

async function dav(url: string, method: string, body: string, depth = '0'): Promise<string> {
  const res = await fetch(url, { method, headers: { Authorization: auth(), Depth: depth, 'Content-Type': 'application/xml; charset=utf-8' }, body, cache: 'no-store' })
  if (res.status === 401) throw new Error('iCloud rejected the Apple ID / app-specific password (401)')
  if (res.status >= 400) throw new Error('iCloud ' + method + ' ' + res.status)
  return res.text()
}

// --- tiny XML helpers (prefix-agnostic) ---
const tag = (xml: string, name: string) => xml.match(new RegExp(`<(?:\\w+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${name}>`, 'i'))?.[1]
const all = (xml: string, name: string) => Array.from(xml.matchAll(new RegExp(`<(?:\\w+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${name}>`, 'gi'))).map(m => m[1])
const unxml = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#13;/g, '').replace(/&amp;/g, '&')
const hrefIn = (xml: string) => tag(xml, 'href')?.trim()

type Home = { calHome: string; cards?: string }
let homeCache: { at: number; v: Home } | null = null

async function principalOf(root: string): Promise<string> {
  const xml = await dav(root, 'PROPFIND', '<d:propfind xmlns:d="DAV:"><d:prop><d:current-user-principal/></d:prop></d:propfind>')
  const p = hrefIn(tag(xml, 'current-user-principal') ?? '')
  if (!p) throw new Error('iCloud: no principal found')
  return new URL(p, root).toString()
}

async function discover(): Promise<Home> {
  if (homeCache && Date.now() - homeCache.at < 3600_000) return homeCache.v
  const principal = await principalOf('https://caldav.icloud.com/')
  const xml = await dav(principal, 'PROPFIND', '<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><c:calendar-home-set/></d:prop></d:propfind>')
  const h = hrefIn(tag(xml, 'calendar-home-set') ?? '')
  if (!h) throw new Error('iCloud: no calendar home found')
  const v: Home = { calHome: new URL(h, principal).toString() }
  homeCache = { at: Date.now(), v }
  return v
}

let calCache: { at: number; v: ICloudCal[] } | null = null
export async function icloudCalendars(): Promise<ICloudCal[]> {
  if (calCache && Date.now() - calCache.at < 600_000) return calCache.v
  const { calHome } = await discover()
  const xml = await dav(calHome, 'PROPFIND',
    '<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:a="http://apple.com/ns/ical/"><d:prop><d:displayname/><d:resourcetype/><a:calendar-color/><c:supported-calendar-component-set/></d:prop></d:propfind>', '1')
  const out: ICloudCal[] = []
  for (const r of all(xml, 'response')) {
    const rt = tag(r, 'resourcetype') ?? ''
    if (!/<(?:\w+:)?calendar(?:\s[^>]*)?\/?>/i.test(rt)) continue
    const comps = tag(r, 'supported-calendar-component-set')
    if (comps && !/VEVENT/i.test(comps)) continue   // reminders lists etc.
    const href = hrefIn(r); if (!href) continue
    const name = unxml((tag(r, 'displayname') ?? '').trim()) || 'Calendar'
    const col = (tag(r, 'calendar-color') ?? '').trim()
    out.push({ href: new URL(href, calHome).toString(), name, color: /^#[0-9a-f]{6}/i.test(col) ? col.slice(0, 7) : '#4d9fff' })
  }
  calCache = { at: Date.now(), v: out }
  return out
}

// --- time helpers ---
const pad = (n: number) => String(n).padStart(2, '0')
const ymd = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
const addD = (s: string, n: number) => ymd(new Date(new Date(s + 'T00:00:00Z').getTime() + n * 86400000))
const tzOffset = (ts: number, tz: string) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ts)).map(x => [x.type, x.value]))
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - ts
}
function wallToInstant(date: string, min: number, tz: string): number {
  const guess = new Date(date + 'T00:00:00Z').getTime() + min * 60000
  let t = guess - tzOffset(guess, tz)
  t = guess - tzOffset(t, tz)
  return t
}
function toLondon(date: string, min: number, tz: string | null): { date: string; min: number } {
  if (!tz || tz === TZ) return { date, min }
  let t: number
  try { t = tz === 'UTC' ? new Date(date + 'T00:00:00Z').getTime() + min * 60000 : wallToInstant(date, min, tz) } catch { return { date, min } }
  const d = new Date(t + tzOffset(t, TZ))
  return { date: ymd(d), min: d.getUTCHours() * 60 + d.getUTCMinutes() }
}

// --- iCalendar parsing ---
type Prop = { v: string; p: Record<string, string> }
type VEvent = Record<string, Prop[]>
const unesc = (s: string) => s.replace(/\\n/gi, ' ').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\')

function parseEvents(ics: string): VEvent[] {
  const lines = ics.replace(/\r?\n[ \t]/g, '').split(/\r?\n/)
  const evs: VEvent[] = []
  let cur: VEvent | null = null, depth = 0
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { cur = {}; depth = 0; continue }
    if (!cur) continue
    if (line.startsWith('BEGIN:')) { depth++; continue }   // VALARM etc.
    if (line === 'END:VEVENT') { evs.push(cur); cur = null; continue }
    if (line.startsWith('END:')) { depth--; continue }
    if (depth > 0) continue
    const i = line.indexOf(':'); if (i < 0) continue
    const [name, ...params] = line.slice(0, i).split(';')
    const p: Record<string, string> = {}
    for (const x of params) { const [k, v] = x.split('='); if (k && v) p[k.toUpperCase()] = v.replace(/"/g, '') }
    ;(cur[name.toUpperCase()] ??= []).push({ v: line.slice(i + 1), p })
  }
  return evs
}

type When = { date: string; min: number | null; tz: string | null }
function parseWhen(pr: Prop | undefined): When | null {
  if (!pr) return null
  const m = pr.v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/)
  if (!m) return null
  const date = `${m[1]}-${m[2]}-${m[3]}`
  if (m[4] === undefined) return { date, min: null, tz: null }
  return { date, min: +m[4] * 60 + +m[5], tz: m[7] ? 'UTC' : (pr.p.TZID ?? null) }
}

const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']

function expand(evs: VEvent[], from: string, to: string): GcalEvent[] {
  const out: GcalEvent[] = []
  const overrides = new Map<string, VEvent>()
  for (const e of evs) { const rid = parseWhen(e['RECURRENCE-ID']?.[0]); if (rid) overrides.set((e.UID?.[0].v ?? '') + '|' + rid.date, e) }

  const emit = (e: VEvent, uid: string, date: string, start: When, durMin: number, allDayDays: number) => {
    if (/CANCELLED/i.test(e.STATUS?.[0]?.v ?? '')) return
    const title = unesc(e.SUMMARY?.[0]?.v ?? '').trim() || '(no title)'
    const joinLink = findMeetingUrl(e.URL?.[0]?.v, unesc(e.LOCATION?.[0]?.v ?? ''), unesc((e.DESCRIPTION?.[0]?.v ?? '').replace(/\\n/gi, ' ')))
    if (start.min === null) {
      for (let i = 0; i < allDayDays; i++) { const d = addD(date, i); if (d >= from && d <= to) out.push({ id: `${uid}:${d}`, title, date: d, startMin: null, endMin: null, allDay: true, link: null, joinLink }) }
      return
    }
    const s = toLondon(date, start.min, start.tz)
    if (s.date < from || s.date > to) return
    const end = Math.min(s.min + Math.max(durMin, 15), 24 * 60 - 1)
    out.push({ id: `${uid}:${s.date}:${s.min}`, title, date: s.date, startMin: s.min, endMin: end, allDay: false, link: null, joinLink })
  }

  for (const e of evs) {
    if (e['RECURRENCE-ID']) continue   // handled via overrides
    const uid = e.UID?.[0].v ?? Math.random().toString(36)
    const start = parseWhen(e.DTSTART?.[0]); if (!start) continue
    const endW = parseWhen(e.DTEND?.[0])
    let durMin = 60, days = 1
    if (start.min === null) {
      if (endW) days = Math.max(1, Math.round((new Date(endW.date).getTime() - new Date(start.date).getTime()) / 86400000))
    } else if (endW && endW.min !== null) {
      const a = wallToInstantSafe(start), b = wallToInstantSafe(endW)
      durMin = Math.max(15, Math.round((b - a) / 60000))
    }
    const exdates = new Set<string>((e.EXDATE ?? []).flatMap(x => x.v.split(',')).map(v => parseWhen({ v, p: {} })?.date).filter(Boolean) as string[])
    const rrule = e.RRULE?.[0]?.v
    if (!rrule) { emit(e, uid, start.date, start, durMin, days); continue }

    const r = Object.fromEntries(rrule.split(';').map(x => x.split('='))) as Record<string, string>
    const interval = Math.max(1, +(r.INTERVAL ?? 1)), count = r.COUNT ? +r.COUNT : Infinity
    const until = r.UNTIL ? parseWhen({ v: r.UNTIL.slice(0, 15).replace(/Z$/, ''), p: {} })?.date ?? '9999-12-31' : '9999-12-31'
    const limit = to < until ? addD(to, 1) : until   // stop generating past the window
    const startDow = new Date(start.date + 'T00:00:00Z').getUTCDay()
    const byday = (r.BYDAY ?? '').split(',').filter(Boolean).map(x => DAYS.indexOf(x.slice(-2))).filter(i => i >= 0)
    const sd = new Date(start.date + 'T00:00:00Z')
    let n = 0
    const consider = (d: string) => {
      if (d < start.date || n >= count) return false
      n++
      if (exdates.has(d)) return true
      const ov = overrides.get(uid + '|' + d)
      if (ov) {
        const os = parseWhen(ov.DTSTART?.[0]), oe = parseWhen(ov.DTEND?.[0])
        if (os) {
          let dm = durMin, dd = days
          if (os.min === null && oe) dd = Math.max(1, Math.round((new Date(oe.date).getTime() - new Date(os.date).getTime()) / 86400000))
          if (os.min !== null && oe && oe.min !== null) dm = Math.max(15, Math.round((wallToInstantSafe(oe) - wallToInstantSafe(os)) / 60000))
          emit(ov, uid, os.date, os, dm, dd)
        }
        return true
      }
      emit(e, uid, d, start, durMin, days)
      return true
    }
    let guard = 0
    switch (r.FREQ) {
      case 'DAILY':
        for (let d = start.date; d <= limit && guard++ < 5000; d = addD(d, interval)) consider(d)
        break
      case 'WEEKLY': {
        const dows = byday.length ? byday : [startDow]
        const weekStart = addD(start.date, -startDow)
        for (let w = weekStart; w <= limit && guard++ < 2000; w = addD(w, 7 * interval))
          for (const dow of [...dows].sort((a, b) => a - b)) { const d = addD(w, dow); if (d <= limit) consider(d) }
        break
      }
      case 'MONTHLY': {
        for (let k = 0; guard++ < 1200; k += interval) {
          const base = new Date(Date.UTC(sd.getUTCFullYear(), sd.getUTCMonth() + k, 1))
          if (ymd(base) > limit) break
          const dim = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0)).getUTCDate()
          const bmd = r.BYMONTHDAY ? +r.BYMONTHDAY.split(',')[0] : sd.getUTCDate()
          const ordinal = (r.BYDAY ?? '').match(/^(-?\d)([A-Z]{2})$/)
          let day = bmd
          if (ordinal) {
            const dow = DAYS.indexOf(ordinal[2]), nth = +ordinal[1]
            const cands: number[] = []
            for (let dd = 1; dd <= dim; dd++) if (new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), dd)).getUTCDay() === dow) cands.push(dd)
            day = nth > 0 ? cands[nth - 1] : cands[cands.length + nth]
            if (!day) continue
          } else if (day > dim) continue
          const d = ymd(new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), day)))
          if (d <= limit) consider(d)
        }
        break
      }
      case 'YEARLY': {
        for (let k = 0; guard++ < 200; k += interval) {
          const d = ymd(new Date(Date.UTC(sd.getUTCFullYear() + k, sd.getUTCMonth(), sd.getUTCDate())))
          if (d > limit) break
          consider(d)
        }
        break
      }
      default: emit(e, uid, start.date, start, durMin, days)
    }
  }
  // Modified instances moved into the window from a series that was generated outside it.
  return out
}
const wallToInstantSafe = (w: When) => {
  const t = w.tz && w.tz !== 'UTC' ? w.tz : null
  return t ? wallToInstant(w.date, w.min ?? 0, t) : new Date(w.date + 'T00:00:00Z').getTime() + (w.min ?? 0) * 60000
}

const stamp = (d: string, end = false) => d.replace(/-/g, '') + (end ? 'T235959Z' : 'T000000Z')

// iCloud can refuse very long ranges, so ask in ~4-month windows and merge.
export async function icloudEvents(calHref: string, from: string, to: string): Promise<GcalEvent[]> {
  const windows: [string, string][] = []
  for (let s = from; s <= to; s = addD(s, 121)) windows.push([s, addD(s, 120) < to ? addD(s, 120) : to])
  const seen = new Set<string>(), out: GcalEvent[] = []
  for (const part of await Promise.all(windows.map(([a, b]) => icloudEventsRange(calHref, a, b))))
    for (const e of part) if (!seen.has(e.id)) { seen.add(e.id); out.push(e) }
  return out.sort((a, b) => a.date.localeCompare(b.date) || (a.startMin ?? -1) - (b.startMin ?? -1))
}

async function icloudEventsRange(calHref: string, from: string, to: string): Promise<GcalEvent[]> {
  const cals = await icloudCalendars()
  if (!cals.some(c => c.href === calHref)) throw new Error('iCloud calendar not found (it may have been removed or unshared)')
  // Ask a day either side so timezone shifts and multi-day events are not missed; expand() trims precisely.
  const xml = await dav(calHref, 'REPORT',
    `<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><c:calendar-data/></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:time-range start="${stamp(addD(from, -2))}" end="${stamp(addD(to, 2), true)}"/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>`, '1')
  const evs: VEvent[] = []
  for (const r of all(xml, 'response')) { const ics = tag(r, 'calendar-data'); if (ics) evs.push(...parseEvents(unxml(ics))) }
  return expand(evs, from, to).sort((a, b) => a.date.localeCompare(b.date) || (a.startMin ?? -1) - (b.startMin ?? -1))
}

// --- Contact birthdays over CardDAV ---
let cardCache: { at: number; v: { name: string; month: number; day: number; year: number | null }[] } | null = null
async function contactBirthdays() {
  if (cardCache && Date.now() - cardCache.at < 3600_000) return cardCache.v
  const principal = await principalOf('https://contacts.icloud.com/')
  const px = await dav(principal, 'PROPFIND', '<d:propfind xmlns:d="DAV:" xmlns:card="urn:ietf:params:xml:ns:carddav"><d:prop><card:addressbook-home-set/></d:prop></d:propfind>')
  const h = hrefIn(tag(px, 'addressbook-home-set') ?? '')
  if (!h) throw new Error('iCloud: no address book found')
  const home = new URL(h, principal).toString()
  const lx = await dav(home, 'PROPFIND', '<d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/></d:prop></d:propfind>', '1')
  const books = all(lx, 'response').filter(r => /addressbook/i.test(tag(r, 'resourcetype') ?? '')).map(r => hrefIn(r)).filter(Boolean) as string[]
  const out: { name: string; month: number; day: number; year: number | null }[] = []
  for (const b of books) {
    const rx = await dav(new URL(b, home).toString(), 'REPORT', '<card:addressbook-query xmlns:d="DAV:" xmlns:card="urn:ietf:params:xml:ns:carddav"><d:prop><card:address-data/></d:prop></card:addressbook-query>', '1')
    for (const r of all(rx, 'response')) {
      const v = unxml(tag(r, 'address-data') ?? '').replace(/\r?\n[ \t]/g, '')
      const bday = v.match(/^BDAY[^:\r\n]*:(.+)$/m)?.[1]?.trim()
      if (!bday) continue
      const m = bday.match(/^(?:(\d{4})-?|--)(\d{2})-?(\d{2})/); if (!m) continue
      const name = (v.match(/^FN[^:\r\n]*:(.+)$/m)?.[1] ?? '').trim().replace(/\\,/g, ',') || 'Birthday'
      out.push({ name, month: +m[2], day: +m[3], year: m[1] && m[1] !== '1604' ? +m[1] : null })
    }
  }
  cardCache = { at: Date.now(), v: out }
  return out
}

export async function icloudBirthdays(from: string, to: string): Promise<GcalEvent[]> {
  const people = await contactBirthdays()
  const out: GcalEvent[] = []
  for (let y = +from.slice(0, 4); y <= +to.slice(0, 4); y++) {
    for (const p of people) {
      const date = `${y}-${pad(p.month)}-${pad(p.day)}`
      if (date < from || date > to) continue
      const age = p.year ? ` (${y - p.year})` : ''
      out.push({ id: `bday-${p.name}-${date}`, title: `🎂 ${p.name}${age}`, date, startMin: null, endMin: null, allDay: true, link: null })
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date))
}

export async function icloudSearch(q: string, from: string, to: string): Promise<(GcalEvent & { cal: string })[]> {
  const lo = q.toLowerCase(), out: (GcalEvent & { cal: string })[] = []
  let cals: ICloudCal[] = []
  try { cals = await icloudCalendars() } catch { return out }
  await Promise.all(cals.map(async c => {
    try { for (const e of await icloudEvents(c.href, from, to)) if (e.title.toLowerCase().includes(lo)) out.push({ ...e, cal: c.name + ' (iCloud)' }) } catch { /* skip */ }
  }))
  try { for (const e of await icloudBirthdays(from, to)) if (e.title.toLowerCase().includes(lo)) out.push({ ...e, cal: 'Contact birthdays' }) } catch { /* skip */ }
  return out
}
