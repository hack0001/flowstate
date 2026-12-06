'use client'
import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { planOrganise } from '@/lib/organiseDay'
import { normaliseUrl } from '@/lib/links'
import { LinkRow } from '@/components/calendar/LinkRow'
import { Spinner } from '@/components/Spinner'
import { supabase } from '@/lib/supabase'
import { C } from '@/lib/theme'
import { type Reminder, type ReminderRecurrence, reminderOccursOn } from '@/lib/reminders'
import { type Task, type HabitBlock, type GEvent, DAY_ABBR, MONTHS, addDays, toDateStr, minutesToHHMM, hhmmToMinutes, parseTimeLabel, GCAL_COLOR, TL_DEFAULT_DURATION } from '@/lib/calendarUtils'

// Phone-first agenda: one day at a time, swipe left/right, tap anything to adjust it. Installable (see /cal.webmanifest).
// Same data as the full calendar: FlowState tasks, reminders, habit blocks, Google events and every calendar layer.

type Item = {
  key: string; kind: 'task' | 'reminder' | 'habit' | 'gcal' | 'layer'; title: string; color: string
  start: number | null; end: number | null; allDay: boolean; done?: boolean; sub?: string; block?: boolean; link?: string | null
  task?: Task; gcal?: GEvent
}
type LayerInfo = { id: string; name: string; color: string }

const fmt = (min: number) => { const h = Math.floor(min / 60) % 24, m = min % 60; return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') }
const parseDate = (s: string) => new Date(s + 'T12:00:00')
const taskStart = (t: Task) => (t.start_time ? hhmmToMinutes(t.start_time.slice(0, 5)) : null)
const btn = (active = false): React.CSSProperties => ({ padding: '0.55rem 0.8rem', borderRadius: '0.6rem', border: '1px solid ' + (active ? C.cyan : C.border), background: active ? C.cyan + '22' : C.card, color: C.text, fontSize: '0.82rem', fontWeight: 700, fontFamily: 'inherit', cursor: 'pointer' })
const input: React.CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '0.65rem 0.7rem', background: C.surface, border: '1px solid ' + C.border, borderRadius: '0.6rem', color: C.text, fontSize: '1rem', fontFamily: 'inherit' }

export default function CalPage() {
  const todayStr = toDateStr(new Date())
  // Big screen with a mouse (Mac / PC): this app opens the full calendar instead of the phone agenda.
  const router = useRouter()
  const [desktop, setDesktop] = useState<boolean | null>(null)
  useEffect(() => {
    const big = window.matchMedia('(min-width: 900px) and (pointer: fine)').matches
    setDesktop(big)
    if (big && new URLSearchParams(window.location.search).get('phone') !== '1') router.replace('/calendar')
  }, [router])
  // The installed app can wake up with an expired sign-in (it restores the old page without asking the server): send it to /login.
  useEffect(() => {
    const check = () => { supabase.auth.getUser().then(({ data, error }) => { if (!data.user && !error?.message?.toLowerCase().includes('fetch')) window.location.replace('/login?next=/cal') }) }
    check()
    const onVis = () => { if (document.visibilityState === 'visible') check() }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])
  const [date, setDate] = useState(todayStr)
  const [tasks, setTasks] = useState<Task[]>([])
  const [overdue, setOverdue] = useState<Task[]>([])
  const [reminders, setReminders] = useState<Reminder[]>([])
  const [habits, setHabits] = useState<HabitBlock[]>([])
  const [gcal, setGcal] = useState<GEvent[]>([])
  const [layerEv, setLayerEv] = useState<GEvent[]>([])
  const [layers, setLayers] = useState<LayerInfo[]>([])
  const [layerOff, setLayerOff] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  // Which date each source has finished loading for. Until all three match the selected day we show a spinner,
  // never the previous day's items.
  const [tasksFor, setTasksFor] = useState<string | null>(null)
  const [gcalFor, setGcalFor] = useState<string | null>(null)
  const [layersFor, setLayersFor] = useState<string | null>(null)
  const dateRef = useRef(todayStr)
  const [err, setErr] = useState<string | null>(null)
  const [sheet, setSheet] = useState<Item | 'new' | null>(null)
  const [showLayers, setShowLayers] = useState(false)
  const [showDone, setShowDone] = useState(false)
  const [showOverdue, setShowOverdue] = useState(true)
  // Ticks on non-task items (reminders, routines, calendar events) are remembered on this device, per day.
  const [ticked, setTicked] = useState<string[]>([])
  useEffect(() => { try { setTicked(JSON.parse(localStorage.getItem('flowstate_cal_ticked') || '[]')) } catch { /* ignore */ } }, [])
  const toggleTick = (key: string) => setTicked(prev => {
    const id = date + '|' + key
    const was = prev.includes(id)
    if (was) supabase.from('calendar_ticks').delete().eq('tick_date', date).eq('item_key', key).then(() => { /* table may not exist yet: local copy still works */ })
    else supabase.from('calendar_ticks').upsert({ tick_date: date, item_key: key }, { onConflict: 'tick_date,item_key' }).then(() => { /* same */ })
    const next = was ? prev.filter(x => x !== id) : [...prev, id].slice(-600)
    try { localStorage.setItem('flowstate_cal_ticked', JSON.stringify(next)) } catch { /* ignore */ }
    return next
  })

  // ---- static-ish data: reminders, habits, layer list ----
  const loadRH = useCallback(() => {
    supabase.from('reminders').select('*').then(({ data }) => {
      if (!data) return
      setReminders(data.map(row => ({ id: row.id, title: row.title, emoji: row.emoji, color: row.color, startDate: row.start_date as string, recurrence: row.recurrence as ReminderRecurrence, timeLabel: (row.time_label as string) ?? '', durationMin: (row.duration_min as number | null) ?? 30, alertMin: (row.alert_min as number | null) ?? null, asBlock: !!row.show_block, link: (row.link as string | null) ?? null })))
    })
    supabase.from('habit_blocks').select('*').then(({ data }) => {
      if (!data) return
      setHabits(data.map(r => ({ id: r.id, title: r.title, emoji: r.emoji, color: r.color, days: (r.days as number[]) ?? [], timeLabel: (r.time_label as string) ?? '', durationMin: (r.duration_min as number | null) ?? 30, alertMin: (r.alert_min as number | null) ?? null })))
    })
  }, [])
  useEffect(() => {
    try { setLayerOff(JSON.parse(localStorage.getItem('flowstate_layers_off') || '[]')) } catch { /* ignore */ }
    loadRH()
    fetch('/api/calendar-layers?list=1').then(r => r.json()).then((d: { layers?: LayerInfo[] }) => setLayers(d.layers ?? [])).catch(() => { /* ignore */ })
  }, [loadRH])
  const layersOn = useMemo(() => layers.filter(l => !layerOff.includes(l.id)).map(l => l.id).join(','), [layers, layerOff])
  function toggleLayer(id: string) {
    setLayerOff(prev => {
      const next = prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
      try { localStorage.setItem('flowstate_layers_off', JSON.stringify(next)) } catch { /* ignore */ }
      return next
    })
  }

  // ---- per-day data ----
  const load = useCallback(async () => {
    setLoading(true); setErr(null)
    const { data } = await supabase.from('master_tasks').select('*').eq('due_date', date).neq('archived', true).order('is_frog', { ascending: false }).order('created_at')
    if (dateRef.current !== date) return   // you've already moved to another day: drop this answer
    setTasks((data ?? []) as Task[])
    setTasksFor(date)
    const tk = await supabase.from('calendar_ticks').select('item_key').eq('tick_date', date)
    if (!tk.error) setTicked(prev => [...prev.filter(x => !x.startsWith(date + '|')), ...(tk.data ?? []).map(r => date + '|' + (r.item_key as string))])
    if (date === todayStr) {
      const { data: od } = await supabase.from('master_tasks').select('*').lt('due_date', todayStr).neq('status', 'Done').neq('archived', true).order('due_date', { ascending: false }).limit(30)
      setOverdue((od ?? []) as Task[])
    } else setOverdue([])
    setLoading(false)
  }, [date, todayStr])
  // Changing day: clear everything that belonged to the old day straight away.
  useEffect(() => { dateRef.current = date; setTasks([]); setOverdue([]); setLayerEv([]); setGcal([]) }, [date])
  useEffect(() => { load() }, [load])

  // Keep the day fresh without a manual reload: whenever the app comes back to the front, and every 2 minutes while open.
  const [refreshKey, setRefreshKey] = useState(0)
  useEffect(() => {
    const go = () => { if (document.visibilityState === 'visible') { load(); loadRH(); setRefreshKey(k => k + 1) } }
    document.addEventListener('visibilitychange', go)
    window.addEventListener('focus', go)
    const id = setInterval(go, 120000)
    return () => { document.removeEventListener('visibilitychange', go); window.removeEventListener('focus', go); clearInterval(id) }
  }, [load, loadRH])
  useEffect(() => {
    let cancelled = false
    fetch(`/api/gcal?from=${date}&to=${date}`).then(async r => ({ ok: r.ok, status: r.status, b: await r.json().catch(() => ({})) as { events?: GEvent[]; error?: string } }))
      .then(({ ok, status, b }) => { if (cancelled) return; if (status === 401) { window.location.replace('/login?next=/cal'); return } setGcalFor(date); if (ok) setGcal(b.events ?? []); else setErr('Google Calendar: ' + (b.error ?? 'unavailable')) })
      .catch(() => { if (!cancelled) setGcalFor(date) })   // offline: carry on with FlowState data
    return () => { cancelled = true }
  }, [date, refreshKey])
  useEffect(() => {
    if (!layersOn) { setLayerEv([]); setLayersFor(date); return }
    let cancelled = false
    fetch(`/api/calendar-layers?from=${date}&to=${date}&layers=${encodeURIComponent(layersOn)}`).then(r => r.json())
      .then((d: { events?: GEvent[] }) => { if (!cancelled) { setLayerEv(d.events ?? []); setLayersFor(date) } }).catch(() => { if (!cancelled) setLayersFor(date) })
    return () => { cancelled = true }
  }, [date, layersOn, refreshKey])

  // ---- build the day's list ----
  const ready = tasksFor === date && gcalFor === date && layersFor === date
  const { allDay, timed, anytime, doneItems } = useMemo(() => {
    if (!ready) return { allDay: [] as Item[], timed: [] as Item[], anytime: [] as Item[], doneItems: [] as Item[] }
    const dow = parseDate(date).getDay()
    const items: Item[] = []
    for (const t of tasks) {
      const s = taskStart(t)
      items.push({ key: 't' + t.id, kind: 'task', title: t.title, color: t.is_frog ? C.green : C.cyan, start: s, end: s !== null ? s + (t.duration_min ?? TL_DEFAULT_DURATION) : null, allDay: false, done: t.status === 'Done', task: t, link: t.link ?? null, sub: t.is_frog ? '🐸 Frog' : (t.task_type ?? undefined) })
    }
    for (const r of reminders) if (reminderOccursOn(r, date)) {
      const s = parseTimeLabel(r.timeLabel)
      items.push({ key: 'r' + r.id, kind: 'reminder', title: (r.emoji ? r.emoji + ' ' : '') + r.title, color: r.color || C.amber, start: s, end: s !== null ? s + r.durationMin : null, allDay: false, sub: 'Reminder', block: !!r.asBlock, link: r.link ?? null })
    }
    for (const h of habits) if (h.days.includes(dow)) {
      const s = parseTimeLabel(h.timeLabel)
      items.push({ key: 'h' + h.id, kind: 'habit', title: (h.emoji ? h.emoji + ' ' : '') + h.title, color: h.color || C.purple, start: s, end: s !== null ? s + h.durationMin : null, allDay: false, sub: 'Routine' })
    }
    for (const g of gcal) items.push({ key: 'g' + g.id, kind: 'gcal', title: g.title, color: GCAL_COLOR, start: g.allDay ? null : g.startMin, end: g.allDay ? null : g.endMin, allDay: g.allDay, gcal: g, link: g.joinLink ?? null, sub: 'Google' })
    for (const g of layerEv) items.push({ key: 'l' + g.id, kind: 'layer', title: g.title, color: g.color ?? layers.find(l => l.id === g.layer)?.color ?? C.sec, start: g.allDay ? null : g.startMin, end: g.allDay ? null : g.endMin, allDay: g.allDay, sub: layers.find(l => l.id === g.layer)?.name, link: g.joinLink ?? null })
    for (const i of items) if (i.kind !== 'task' && ticked.includes(date + '|' + i.key)) i.done = true
    const byStart = (a: Item, b: Item) => (a.start ?? 0) - (b.start ?? 0)
    const live = items.filter(i => !i.done)
    return {
      allDay: live.filter(i => i.allDay),
      timed: live.filter(i => !i.allDay && i.start !== null).sort(byStart),
      anytime: live.filter(i => !i.allDay && i.start === null),
      doneItems: items.filter(i => i.done),
    }
  }, [date, tasks, reminders, habits, gcal, layerEv, layers, ticked, ready])

  // ---- now line / next up ----
  const [nowMin, setNowMin] = useState(() => { const n = new Date(); return n.getHours() * 60 + n.getMinutes() })
  useEffect(() => { const id = setInterval(() => { const n = new Date(); setNowMin(n.getHours() * 60 + n.getMinutes()) }, 60000); return () => clearInterval(id) }, [])
  const nextIdx = date === todayStr ? timed.findIndex(i => (i.end ?? i.start ?? 0) > nowMin) : -1

  // ---- task writes (+ Google push so phone alerts follow) ----
  const syncTask = (taskId: string, action: 'push' | 'remove' = 'push') =>
    fetch('/api/gcal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, taskId }) }).catch(() => { /* best effort */ })
  async function patchTask(t: Task, patch: Partial<Task> & Record<string, unknown>, sync: 'push' | 'remove' | null = 'push') {
    setTasks(prev => prev.map(x => x.id === t.id ? { ...x, ...patch } as Task : x))
    const { error } = await supabase.from('master_tasks').update(patch).eq('id', t.id)
    if (error) { setErr('Could not save: ' + error.message); load(); return }
    if (sync) syncTask(t.id, sync)
    load()
  }
  const markDone = (t: Task) => patchTask(t, { status: 'Done' }, 'remove')
  const moveToToday = (t: Task) => patchTask(t, { due_date: todayStr }, 'push')

  // ---- Organise: today = everything not ticked off gets a block from NOW; other days = unscheduled tasks ----
  const [toast, setToast] = useState<{ msg: string; undo?: { id: string; start_time: string | null; duration_min: number | null }[] } | null>(null)
  useEffect(() => { if (!toast) return; const id = setTimeout(() => setToast(null), 12000); return () => clearTimeout(id) }, [toast])
  async function organise() {
    const fixed: [number, number][] = timed.filter(i => i.kind === 'gcal' || i.kind === 'layer' || i.kind === 'habit' || (i.kind === 'reminder' && i.block)).map(i => [i.start as number, i.end ?? (i.start as number) + 30])
    const { plan, unplaced, moved, shrunk } = planOrganise({ date, todayStr, now: new Date(), tasks, fixed })
    if (moved === 0) { setToast({ msg: date === todayStr ? 'Everything left today already fits.' : 'Everything on this day already fits.' }); return }
    if (plan.length === 0) { setToast({ msg: 'No free time left (until 22:00).' }); return }
    const undo = plan.map(p => ({ id: p.task.id, start_time: p.task.start_time, duration_min: p.task.duration_min }))
    setTasks(prev => prev.map(t => { const p = plan.find(x => x.task.id === t.id); return p ? { ...t, start_time: minutesToHHMM(p.start), duration_min: p.dur } : t }))
    await Promise.all(plan.map(p => supabase.from('master_tasks').update({ start_time: minutesToHHMM(p.start), duration_min: p.dur }).eq('id', p.task.id)))
    plan.forEach(p => syncTask(p.task.id))
    setToast({ msg: 'Organised ' + plan.length + ' task' + (plan.length === 1 ? '' : 's') + (shrunk ? ' (' + shrunk + ' shortened to fit)' : '') + (unplaced ? ' (' + unplaced + ' did not fit)' : '') + '. Tap one to adjust.', undo })
  }
  async function undoOrganise() {
    const u = toast?.undo; if (!u) return
    setToast(null)
    setTasks(prev => prev.map(t => { const x = u.find(y => y.id === t.id); return x ? { ...t, start_time: x.start_time, duration_min: x.duration_min } : t }))
    await Promise.all(u.map(x => supabase.from('master_tasks').update({ start_time: x.start_time, duration_min: x.duration_min }).eq('id', x.id)))
    u.forEach(x => syncTask(x.id, x.start_time ? 'push' : 'remove'))
  }

  // ---- Reorder: move a timed task up/down past its neighbour in the day ----
  const [reorder, setReorder] = useState(false)
  async function moveTask(item: Item, dir: -1 | 1) {
    const idx = timed.findIndex(i => i.key === item.key)
    const nb = timed[idx + dir]
    if (!item.task || item.start === null || !nb || nb.start === null) return
    const snap = (m: number) => Math.round(m / 15) * 15
    const dMe = Math.max(15, (item.end ?? item.start + 30) - item.start)
    const updates: { t: Task; start: number }[] = []
    if (nb.kind === 'task' && nb.task) {
      const dNb = Math.max(15, (nb.end ?? nb.start + 30) - nb.start)
      if (dir === -1) { updates.push({ t: item.task, start: nb.start }, { t: nb.task, start: nb.start + dMe }) }       // swap: me first, neighbour straight after
      else { updates.push({ t: nb.task, start: item.start }, { t: item.task, start: item.start + dNb }) }               // swap: neighbour first, me straight after
    } else if (dir === -1) updates.push({ t: item.task, start: Math.max(0, snap(nb.start - dMe)) })                    // fixed item above: sit just before it
    else updates.push({ t: item.task, start: snap(nb.end ?? nb.start + 30) })                                           // fixed item below: sit just after it
    const startMap = new Map(updates.map(u => [u.t.id, u.start]))
    setTasks(prev => prev.map(t => startMap.has(t.id) ? { ...t, start_time: minutesToHHMM(Math.min(1439, startMap.get(t.id) as number)), duration_min: t.duration_min ?? TL_DEFAULT_DURATION } : t))
    await Promise.all(updates.map(u => supabase.from('master_tasks').update({ start_time: minutesToHHMM(Math.min(1439, u.start)), duration_min: u.t.duration_min ?? TL_DEFAULT_DURATION }).eq('id', u.t.id)))
    updates.forEach(u => syncTask(u.t.id))
    load()
  }

  // ---- swipe between days ----
  const touch = useRef<{ x: number; y: number } | null>(null)
  const shift = (n: number) => setDate(toDateStr(addDays(parseDate(date), n)))

  const d = parseDate(date)
  const weekStart = addDays(d, -((d.getDay() + 6) % 7))
  const strip = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))
  const title = date === todayStr ? 'Today' : date === toDateStr(addDays(new Date(), 1)) ? 'Tomorrow' : date === toDateStr(addDays(new Date(), -1)) ? 'Yesterday' : DAY_ABBR[d.getDay()]

  const Row = ({ i, hl }: { i: Item; hl?: boolean }) => (
    <button onClick={() => setSheet(i)} style={{ display: 'flex', gap: '0.7rem', width: '100%', textAlign: 'left', alignItems: 'stretch', padding: '0.65rem 0.75rem', marginBottom: '0.45rem', background: hl ? C.card : C.surface, border: '1px solid ' + (hl ? i.color + '88' : C.border), borderRadius: '0.8rem', color: C.text, fontFamily: 'inherit', cursor: 'pointer' }}>
      <span style={{ width: 4, borderRadius: 4, background: i.color, flexShrink: 0 }} />
      <span style={{ minWidth: '3.1rem', fontSize: '0.8rem', fontWeight: 800, color: C.sec, fontVariantNumeric: 'tabular-nums', paddingTop: 2 }}>
        {i.allDay ? 'All day' : i.start !== null ? fmt(i.start) : '—'}
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: 'block', fontSize: '0.95rem', fontWeight: 650, lineHeight: 1.3, overflowWrap: 'anywhere', textDecoration: i.done ? 'line-through' : 'none', opacity: i.done ? 0.5 : 1 }}>{i.title}</span>
        <span style={{ fontSize: '0.72rem', color: C.muted }}>{[i.sub, i.start !== null && i.end !== null ? fmt(i.start) + '–' + fmt(i.end % 1440) : null].filter(Boolean).join(' · ')}</span>
      </span>
      {reorder && i.kind === 'task' && i.start !== null && !i.done && (
        <span style={{ display: 'flex', flexDirection: 'column', gap: 4, alignSelf: 'center', flexShrink: 0 }}>
          <span role="button" aria-label="Move earlier" onClick={e => { e.stopPropagation(); moveTask(i, -1) }} style={{ width: 34, height: 26, borderRadius: 8, border: '1px solid ' + C.border, display: 'grid', placeItems: 'center', color: C.cyan, fontSize: '0.85rem' }}>▲</span>
          <span role="button" aria-label="Move later" onClick={e => { e.stopPropagation(); moveTask(i, 1) }} style={{ width: 34, height: 26, borderRadius: 8, border: '1px solid ' + C.border, display: 'grid', placeItems: 'center', color: C.cyan, fontSize: '0.85rem' }}>▼</span>
        </span>
      )}
      <span role="button" aria-label={i.done ? 'Undo' : 'Tick off'}
        onClick={e => { e.stopPropagation(); if (i.kind !== 'task' || !i.task) toggleTick(i.key); else if (i.done) patchTask(i.task, { status: 'Not started' }, 'push'); else markDone(i.task) }}
        style={{ alignSelf: 'center', width: 30, height: 30, borderRadius: 15, border: '2px solid ' + C.green + (i.done ? 'ff' : '66'), background: i.done ? C.green + '33' : 'transparent', display: 'grid', placeItems: 'center', color: C.green, flexShrink: 0, fontSize: '0.9rem' }}>{i.done ? '✓' : ''}</span>
    </button>
  )

  if (desktop === null || (desktop && !new URLSearchParams(window.location.search).get('phone'))) return <div style={{ minHeight: '100dvh', background: C.bg }} />

  return (
    <div style={{ minHeight: '100dvh', background: C.bg, color: C.text, fontFamily: 'system-ui,sans-serif', paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'calc(6rem + env(safe-area-inset-bottom))' }}>
      <div style={{ maxWidth: 560, margin: '0 auto', padding: '0 0.9rem' }}>
        {/* header */}
        <div style={{ position: 'sticky', top: 0, zIndex: 10, background: C.bg, paddingTop: '0.7rem', paddingBottom: '0.5rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <button onClick={() => shift(-1)} style={{ ...btn(), padding: '0.4rem 0.7rem' }} aria-label="Previous day">‹</button>
            <div style={{ flex: 1, textAlign: 'center' }}>
              <div style={{ fontSize: '1.25rem', fontWeight: 800 }}>{title}</div>
              <div style={{ fontSize: '0.75rem', color: C.sec }}>{DAY_ABBR[d.getDay()]} {d.getDate()} {MONTHS[d.getMonth()]} {d.getFullYear()}</div>
            </div>
            <button onClick={() => shift(1)} style={{ ...btn(), padding: '0.4rem 0.7rem' }} aria-label="Next day">›</button>
          </div>
          <div style={{ display: 'flex', gap: 4, marginTop: '0.55rem' }}>
            {strip.map(s => {
              const ds = toDateStr(s), sel = ds === date, isToday = ds === todayStr
              return (
                <button key={ds} onClick={() => setDate(ds)} style={{ flex: 1, padding: '0.35rem 0', borderRadius: '0.6rem', border: '1px solid ' + (sel ? C.cyan : 'transparent'), background: sel ? C.cyan + '22' : 'transparent', color: isToday ? C.cyan : C.text, fontFamily: 'inherit', cursor: 'pointer' }}>
                  <div style={{ fontSize: '0.62rem', color: C.sec }}>{DAY_ABBR[s.getDay()].slice(0, 1)}</div>
                  <div style={{ fontSize: '0.95rem', fontWeight: 800 }}>{s.getDate()}</div>
                </button>
              )
            })}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', marginTop: '0.5rem' }}>
            {date !== todayStr && <button onClick={() => setDate(todayStr)} style={btn()}>Today</button>}
            <button onClick={organise} style={btn()}>✨ Organise</button>
            <button onClick={() => setReorder(v => !v)} style={btn(reorder)}>↕ Reorder</button>
            <button onClick={() => setShowLayers(v => !v)} style={btn(showLayers)}>Calendars</button>
            <a href="/calendar" style={{ ...btn(), textDecoration: 'none', marginLeft: 'auto' }}>Full calendar</a>
          </div>
          {showLayers && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', marginTop: '0.5rem' }}>
              {layers.length === 0 && <span style={{ fontSize: '0.78rem', color: C.muted }}>Loading calendars…</span>}
              {layers.map(l => {
                const on = !layerOff.includes(l.id)
                return <button key={l.id} onClick={() => toggleLayer(l.id)} style={{ ...btn(on), borderColor: on ? l.color : C.border, background: on ? l.color + '22' : C.card, opacity: on ? 1 : 0.55, fontSize: '0.74rem', padding: '0.4rem 0.6rem' }}><span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 4, background: l.color, marginRight: 6 }} />{l.name}</button>
              })}
            </div>
          )}
        </div>

        {err && <div style={{ margin: '0.4rem 0', padding: '0.5rem 0.7rem', background: C.red + '18', border: '1px solid ' + C.red + '55', borderRadius: '0.6rem', fontSize: '0.78rem', color: C.red }}>{err}</div>}

        {/* swipeable body */}
        <div
          onTouchStart={e => { touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY } }}
          onTouchEnd={e => {
            const s = touch.current; touch.current = null; if (!s) return
            const dx = e.changedTouches[0].clientX - s.x, dy = e.changedTouches[0].clientY - s.y
            if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.8) shift(dx < 0 ? 1 : -1)
          }}
          style={{ minHeight: '60vh' }}
        >
          {ready && overdue.length > 0 && date === todayStr && (
            <div style={{ marginBottom: '0.8rem', border: '1px solid ' + C.red + '55', borderRadius: '0.8rem', background: C.red + '0d' }}>
              <button onClick={() => setShowOverdue(v => !v)} style={{ width: '100%', display: 'flex', justifyContent: 'space-between', padding: '0.6rem 0.75rem', background: 'transparent', border: 'none', color: C.red, fontWeight: 800, fontSize: '0.82rem', fontFamily: 'inherit', cursor: 'pointer' }}>
                <span>Overdue ({overdue.length})</span><span>{showOverdue ? '▾' : '▸'}</span>
              </button>
              {showOverdue && (
                <div style={{ padding: '0 0.75rem 0.7rem' }}>
                  {overdue.map(t => (
                    <div key={t.id} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', padding: '0.35rem 0', borderTop: '1px solid ' + C.border }}>
                      <span style={{ flex: 1, fontSize: '0.88rem', overflowWrap: 'anywhere' }}>{t.title}<span style={{ color: C.muted, fontSize: '0.7rem' }}> · {t.due_date}</span></span>
                      <button onClick={() => moveToToday(t)} style={{ ...btn(), padding: '0.35rem 0.6rem', fontSize: '0.74rem' }}>Today</button>
                      <button onClick={() => markDone(t)} style={{ ...btn(), padding: '0.35rem 0.6rem', fontSize: '0.74rem', color: C.green }}>Done</button>
                    </div>
                  ))}
                  <button onClick={async () => { await Promise.all(overdue.map(t => supabase.from('master_tasks').update({ due_date: todayStr }).eq('id', t.id))); overdue.forEach(t => syncTask(t.id)); load() }} style={{ ...btn(), marginTop: '0.5rem', width: '100%', fontSize: '0.78rem' }}>Move all to today</button>
                </div>
              )}
            </div>
          )}

          {!ready && <Spinner label="Loading this day…" />}
          {allDay.map(i => <Row key={i.key} i={i} />)}
          {timed.map((i, idx) => (
            <div key={i.key}>
              {date === todayStr && idx === nextIdx && nextIdx > 0 && <div style={{ height: 2, background: C.red, margin: '0.2rem 0 0.5rem', borderRadius: 2, opacity: 0.7 }} />}
              <Row i={i} hl={idx === nextIdx} />
            </div>
          ))}
          {anytime.length > 0 && <div style={{ fontSize: '0.7rem', letterSpacing: '0.08em', color: C.muted, fontWeight: 800, margin: '0.9rem 0 0.4rem' }}>ANYTIME</div>}
          {anytime.map(i => <Row key={i.key} i={i} />)}
          {ready && allDay.length + timed.length + anytime.length === 0 && <p style={{ color: C.muted, textAlign: 'center', marginTop: '3rem' }}>Nothing planned. Tap + to add something.</p>}
          {doneItems.length > 0 && (
            <>
              <button onClick={() => setShowDone(v => !v)} style={{ ...btn(), marginTop: '0.8rem', fontSize: '0.74rem', color: C.sec }}>{showDone ? 'Hide' : 'Show'} done ({doneItems.length})</button>
              {showDone && <div style={{ marginTop: '0.5rem' }}>{doneItems.map(i => <Row key={i.key} i={i} />)}</div>}
            </>
          )}
        </div>
      </div>

      {/* add button */}
      <button onClick={() => setSheet('new')} aria-label="Add" style={{ position: 'fixed', right: '1.1rem', bottom: 'calc(1.2rem + env(safe-area-inset-bottom))', width: 58, height: 58, borderRadius: 29, background: C.cyan, color: '#001018', border: 'none', fontSize: '2rem', fontWeight: 400, boxShadow: '0 6px 20px #00000088', cursor: 'pointer', zIndex: 20 }}>+</button>

      {toast && (
        <div style={{ position: 'fixed', left: '0.8rem', right: '5.5rem', bottom: 'calc(1.2rem + env(safe-area-inset-bottom))', zIndex: 30, display: 'flex', alignItems: 'center', gap: '0.6rem', padding: '0.6rem 0.8rem', background: C.card, border: '1px solid ' + C.border, borderRadius: '0.8rem', boxShadow: '0 6px 20px #000a', fontSize: '0.8rem' }}>
          <span style={{ flex: 1 }}>{toast.msg}</span>
          {toast.undo && <button onClick={undoOrganise} style={{ ...btn(), color: C.cyan, padding: '0.3rem 0.6rem', fontSize: '0.76rem' }}>Undo</button>}
        </div>
      )}
      {sheet && <Sheet item={sheet} date={date} todayStr={todayStr} onClose={() => setSheet(null)} onSaved={() => { setSheet(null); load() }} patchTask={patchTask} syncTask={syncTask} reloadGcal={() => { setGcal([]); fetch(`/api/gcal?from=${date}&to=${date}`).then(r => r.json()).then((b: { events?: GEvent[] }) => setGcal(b.events ?? [])).catch(() => { /* ignore */ }) }} setErr={setErr} />}
    </div>
  )
}

// ---- bottom sheet: add / edit ----
type SheetProps = {
  item: Item | 'new'; date: string; todayStr: string; onClose: () => void; onSaved: () => void
  patchTask: (t: Task, patch: Partial<Task> & Record<string, unknown>, sync?: 'push' | 'remove' | null) => Promise<void>
  syncTask: (id: string, action?: 'push' | 'remove') => Promise<unknown>
  reloadGcal: () => void; setErr: (e: string | null) => void
}
function Sheet({ item, date, todayStr, onClose, onSaved, patchTask, syncTask, reloadGcal, setErr }: SheetProps) {
  const isNew = item === 'new'
  const task = !isNew && item.kind === 'task' ? item.task! : null
  const g = !isNew && item.kind === 'gcal' ? item.gcal! : null
  const editable = isNew || !!task || (!!g && !g.readOnly)
  const initStart = isNew ? null : item.start
  const [title, setTitle] = useState(isNew ? '' : item.title)
  const [day, setDay] = useState(isNew ? date : task?.due_date ?? g?.date ?? date)
  const [time, setTime] = useState(initStart !== null && initStart !== undefined ? fmt(initStart) : '')
  const [dur, setDur] = useState(() => {
    if (task?.duration_min) return task.duration_min
    if (!isNew && item.start !== null && item.end !== null) return Math.max(15, item.end - item.start)
    return TL_DEFAULT_DURATION
  })
  const [link, setLink] = useState(!isNew ? (item.link ?? '') : '')
  const [busy, setBusy] = useState(false)

  const shiftTime = (deltaMin: number) => { const cur = hhmmToMinutes(time) ?? (() => { const n = new Date(); return Math.ceil((n.getHours() * 60 + n.getMinutes()) / 15) * 15 })(); setTime(fmt(Math.min(1439, Math.max(0, cur + deltaMin)))) ; if (day < todayStr) setDay(todayStr) }
  const setDayOffset = (n: number) => setDay(toDateStr(addDays(parseDate(todayStr), n)))

  async function save() {
    if (!title.trim() || busy) return
    setBusy(true)
    const startMin = hhmmToMinutes(time)
    if (isNew) {
      const { data, error } = await supabase.from('master_tasks').insert({ title: title.trim(), due_date: day, task_type: 'Quick Task', status: 'Not started', start_time: startMin !== null ? time : null, duration_min: startMin !== null ? dur : null, ...(link.trim() ? { link: normaliseUrl(link) } : {}) }).select().single()
      if (error || !data) { setErr('Could not add: ' + (error?.message ?? 'unknown')); setBusy(false); return }
      if (startMin !== null) syncTask((data as Task).id)
      onSaved(); return
    }
    if (task) {
      await patchTask(task, { title: title.trim(), due_date: day, start_time: startMin !== null ? time : null, duration_min: startMin !== null ? dur : null, ...(normaliseUrl(link) !== (task.link ?? '') ? { link: normaliseUrl(link) || null } : {}) }, startMin !== null ? 'push' : 'remove')
      onSaved(); return
    }
    if (g) {
      const r = await fetch('/api/gcal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'event-update', eventId: g.id, title: title.trim(), date: day, allDay: g.allDay, ...(g.allDay || startMin === null ? {} : { startMin, endMin: startMin + dur }) }) })
      if (!r.ok) setErr(((await r.json().catch(() => ({}))) as { error?: string }).error ?? 'Google update failed')
      reloadGcal(); onSaved(); return
    }
  }
  async function remove() {
    if (busy || isNew) return
    setBusy(true)
    if (task) { await patchTask(task, { archived: true }, 'remove'); onSaved(); return }
    if (g) {
      const r = await fetch('/api/gcal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'event-delete', eventId: g.id }) })
      if (!r.ok) setErr('Google delete failed')
      reloadGcal(); onSaved()
    }
  }

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: '#000000aa', zIndex: 50, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
      <div onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 560, maxHeight: '88dvh', overflowY: 'auto', background: C.surface, borderTop: '1px solid ' + C.border, borderRadius: '1.1rem 1.1rem 0 0', padding: '1rem 1rem calc(1.2rem + env(safe-area-inset-bottom))' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.7rem' }}>
          <strong style={{ fontSize: '1rem' }}>{isNew ? 'New task' : editable ? 'Edit' : item.sub ?? 'Details'}</strong>
          <button onClick={onClose} style={{ ...btn(), padding: '0.3rem 0.7rem' }}>✕</button>
        </div>

        {!editable ? (
          <div>
            <p style={{ fontSize: '1.05rem', fontWeight: 650, overflowWrap: 'anywhere', margin: '0 0 0.4rem' }}>{!isNew && item.title}</p>
            <p style={{ color: C.sec, fontSize: '0.82rem', margin: 0 }}>{!isNew && (item.allDay ? 'All day' : item.start !== null && item.end !== null ? fmt(item.start) + '–' + fmt(item.end % 1440) : '')}{!isNew && item.sub ? ' · ' + item.sub : ''}</p>
            {link && <LinkRow big value={link} label="Meeting link" />}
            <p style={{ color: C.muted, fontSize: '0.78rem', marginTop: '0.8rem' }}>{!isNew && item.kind === 'layer' ? 'Read-only calendar. Change it in its own app.' : 'Edit repeating items in the full calendar.'}</p>
            {!isNew && (item.kind === 'reminder' || item.kind === 'habit') && <a href="/calendar" style={{ ...btn(), display: 'inline-block', textDecoration: 'none', marginTop: '0.5rem' }}>Open full calendar</a>}
          </div>
        ) : (
          <>
            <input autoFocus={isNew} value={title} onChange={e => setTitle(e.target.value)} placeholder="What needs doing?" style={input} />
            {(isNew || task) ? <LinkRow big value={link} onChange={setLink} /> : link ? <LinkRow big value={link} label="Meeting link" /> : null}
            <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.6rem' }}>
              <input type="date" value={day} onChange={e => setDay(e.target.value)} style={{ ...input, flex: 1.3 }} />
              {!(g?.allDay) && <input type="time" value={time} onChange={e => setTime(e.target.value)} style={{ ...input, flex: 1 }} />}
            </div>
            {!(g?.allDay) && (
              <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginTop: '0.6rem' }}>
                {[15, 30, 45, 60, 90, 120].map(m => <button key={m} onClick={() => setDur(m)} style={{ ...btn(dur === m), padding: '0.4rem 0.6rem', fontSize: '0.76rem' }}>{m < 60 ? m + 'm' : m / 60 + 'h'}</button>)}
              </div>
            )}
            <div style={{ fontSize: '0.7rem', color: C.muted, fontWeight: 800, letterSpacing: '0.08em', margin: '0.9rem 0 0.4rem' }}>MOVE</div>
            <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
              {!(g?.allDay) && <>
                <button onClick={() => shiftTime(-30)} style={btn()}>−30m</button>
                <button onClick={() => shiftTime(30)} style={btn()}>+30m</button>
                <button onClick={() => shiftTime(60)} style={btn()}>+1h</button>
                <button onClick={() => { setTime('18:00'); if (day < todayStr) setDay(todayStr) }} style={btn()}>6pm</button>
                <button onClick={() => { setTime('20:00'); if (day < todayStr) setDay(todayStr) }} style={btn()}>8pm</button>
              </>}
              <button onClick={() => setDayOffset(0)} style={btn(day === todayStr)}>Today</button>
              <button onClick={() => setDayOffset(1)} style={btn(day === toDateStr(addDays(parseDate(todayStr), 1)))}>Tomorrow</button>
              <button onClick={() => { const n = parseDate(todayStr); setDay(toDateStr(addDays(n, ((8 - n.getDay()) % 7) || 7))) }} style={btn()}>Next Mon</button>
              {!(g?.allDay) && time && <button onClick={() => setTime('')} style={btn()}>No time</button>}
            </div>
            <div style={{ display: 'flex', gap: '0.5rem', marginTop: '1.1rem' }}>
              {!isNew && <button onClick={remove} disabled={busy} style={{ ...btn(), color: C.red }}>Delete</button>}
              {task && task.status !== 'Done' && <button onClick={async () => { setBusy(true); await patchTask(task, { status: 'Done' }, 'remove'); onSaved() }} disabled={busy} style={{ ...btn(), color: C.green }}>Done</button>}
              <button onClick={save} disabled={busy || !title.trim()} style={{ ...btn(true), flex: 1, background: C.cyan, color: '#001018', border: 'none', opacity: busy || !title.trim() ? 0.5 : 1 }}>{busy ? 'Saving…' : isNew ? 'Add' : 'Save'}</button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
