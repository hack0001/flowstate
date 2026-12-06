'use client'
import { useState, useEffect, useCallback, useRef, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { ArrowLeft, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Plus, Trash2, Zap, Sun, X, RefreshCw, Bell, Settings2, Sparkles, ZoomIn, ZoomOut } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { generateDailyPlan, getDailyPlanSettings, saveDailyPlanSettings, getDailyPlanCandidates, commitDailyPlan, SECTION_LABEL, type DailyPlanSettings, type PlanCandidate } from '@/lib/dailyPlan'
import { type Reminder, type ReminderRecurrence, reminderOccursOn, describeRecurrence } from '@/lib/reminders'

import { C } from '@/lib/theme'
import { GEvent, MONTHS, DAY_ABBR, Task, HoverTip, OrgMove, OverdueMove, HabitBlock, TYPE_LIMITS, getMondayOfWeek, centeredStart, addDays, toDateStr, rescheduleOptions, fmtWeekRange, GCAL_COLOR, TL_START_MIN, TL_FOCUS_MIN, TL_END_MIN, TL_SNAP_MIN, TL_ZOOM_LEVELS, TL_DEFAULT_ZOOM_IDX, TL_DEFAULT_DURATION, minutesToHHMM, hhmmToMinutes, parseTimeLabel, TLBlock, autoPlaceTasks, buildOrganisePlan } from '@/lib/calendarUtils'
import { planOrganise } from '@/lib/organiseDay'
import { normaliseUrl } from '@/lib/links'
import { TaskCard } from '@/components/calendar/TaskCard'
import { TimelineBlock } from '@/components/calendar/TimelineBlock'
import { TimelineDay } from '@/components/calendar/TimelineDay'
import { Modal } from '@/components/ui'
import { GcalEventModal } from '@/components/calendar/GcalEventModal'
import { QuickAdd } from '@/components/calendar/QuickAdd'
import { OrganiseModal } from '@/components/calendar/OrganiseModal'
import { OverdueModal } from '@/components/calendar/OverdueModal'
import { PlanModal } from '@/components/calendar/PlanModal'
import { RecommendModal } from '@/components/calendar/RecommendModal'
import { EditTaskModal } from '@/components/calendar/EditTaskModal'
import { HabitModal } from '@/components/calendar/HabitModal'
import { ReminderModal } from '@/components/calendar/ReminderModal'


















function CalendarPageInner() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const today = new Date()
  const todayStr = toDateStr(today)
  // Centered on today (not Monday-aligned) so today lands mid-row instead of
  // wherever a calendar week happens to put it — e.g. on a Sunday, a
  // Monday-start week would bury today in the last column.
  const [weekStart, setWeekStart] = useState(() => addDays(today, -1))   // today is the SECOND column: yesterday first
  // How many day columns to show at once (1-7). Nav buttons step by this
  // amount so "next" always lands on the day right after the visible range.
  const [viewDays, setViewDays] = useState(7)
  // 'list' = existing section-grouped cards. 'timeline' = hourly grid where
  // items are placed by time-of-day and can be dragged to reschedule.
  const [dayViewMode, setDayViewMode] = useState<'list' | 'timeline'>('timeline')
  // Timeline zoom — index into TL_ZOOM_LEVELS. Zoom out to see the whole
  // day's tasks at a glance, zoom in to space out the next hour or so.
  const [tlZoomIdx, setTlZoomIdx] = useState(TL_DEFAULT_ZOOM_IDX)
  const tlPxPerMin = TL_ZOOM_LEVELS[tlZoomIdx]
  const [weekTasks, setWeekTasks] = useState<Record<string, Task[]>>({})
  const [loading, setLoading] = useState(false)
  const [orgPlan, setOrgPlan] = useState<OrgMove[] | null>(null)
  const [applying, setApplying] = useState(false)
  const [addingFor, setAddingFor] = useState<string | null>(null)
  const [calDate, setCalDate] = useState(new Date(today.getFullYear(), today.getMonth(), 1))
  const [dragOverDate, setDragOverDate] = useState<string | null>(null)
  const [overduePlan, setOverduePlan] = useState<OverdueMove[] | null>(null)
  const [overdueLoading, setOverdueLoading] = useState(false)
  // Weighted daily plan (YouTube/Etsy/Tasks/X/Vault -> master_tasks)
  const [showPlanModal, setShowPlanModal] = useState(false)
  const [planDate, setPlanDate] = useState(() => toDateStr(addDays(today, 1)))
  const [planSettings, setPlanSettings] = useState<DailyPlanSettings | null>(null)
  const [planGenerating, setPlanGenerating] = useState(false)
  const [planResult, setPlanResult] = useState<string | null>(null)
  // Recommend & Organise — same weighted-plan engine, but gathered as a
  // checkable review list first (nothing is written until Confirm), and on
  // confirm the day also gets auto time-blocked (organised), not just filled.
  // Works for Today or Tomorrow — Today is the default since that's what
  // drives the Home page's Today column; a deep link from Home
  // ("?openRecommend=today") opens straight into this modal.
  const [showRecModal, setShowRecModal] = useState(false)
  const [recDateChoice, setRecDateChoice] = useState<'today' | 'tomorrow'>('today')
  const [recCandidates, setRecCandidates] = useState<(PlanCandidate & { checked: boolean })[] | null>(null)
  const [recLoading, setRecLoading] = useState(false)
  const [recCommitting, setRecCommitting] = useState(false)
  const [recResult, setRecResult] = useState<string | null>(null)
  const recDate = toDateStr(recDateChoice === 'today' ? today : addDays(today, 1))
  const recDateLabel = recDateChoice === 'today' ? 'today' : 'tomorrow'
  // Task editing
  const [editingTask, setEditingTask] = useState<Task | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [editType, setEditType] = useState('Flow')
  const [editDueDate, setEditDueDate] = useState('')
  const [editUrgency, setEditUrgency] = useState('')
  const [editIsFrog, setEditIsFrog] = useState(false)
  const [editStatus, setEditStatus] = useState('Not started')
  const [editStartTime, setEditStartTime] = useState('')
  const [editDurationMin, setEditDurationMin] = useState(TL_DEFAULT_DURATION)
  const [editAlertMin, setEditAlertMin] = useState<number | null>(null)
  const [editLink, setEditLink] = useState('')
  const [savingEdit, setSavingEdit] = useState(false)
  // true when the modal is being used to create a brand-new task (opened by
  // double-clicking empty Timeline space) rather than edit an existing one —
  // same modal, Save inserts instead of updates.
  const [isCreatingTask, setIsCreatingTask] = useState(false)
  // Habits
  const [habits, setHabits] = useState<HabitBlock[]>([])
  const [showHabitModal, setShowHabitModal] = useState(false)
  const [editingHabit, setEditingHabit] = useState<HabitBlock | null>(null)
  const [habitDraft, setHabitDraft] = useState<{ title:string; emoji:string; color:string; days:number[]; timeLabel:string; durationMin:number; alertMin:number|null }>({ title:'', emoji:'', color:C.cyan, days:[], timeLabel:'', durationMin:30, alertMin:null })
  // Reminders
  const [calTab, setCalTab] = useState<'calendar' | 'reminders'>('calendar')
  const [reminders, setReminders] = useState<Reminder[]>([])
  const [showReminderModal, setShowReminderModal] = useState(false)
  const [editingReminder, setEditingReminder] = useState<Reminder | null>(null)
  const [reminderDraft, setReminderDraft] = useState<{ title:string; emoji:string; color:string; startDate:string; recurrence:ReminderRecurrence; timeLabel:string; durationMin:number; alertMin:number|null; asBlock:boolean; link:string }>({ title:'', emoji:'', color:C.green, startDate:todayStr, recurrence:{ type:'daily' }, timeLabel:'', durationMin:30, alertMin:null, asBlock:false, link:'' })

  // Hover tooltip — schedule items (task cards, reminder chips, habit chips)
  // truncate their title in the compact day column, so hovering shows the
  // full thing in a small floating chip. Fixed-position so it isn't clipped
  // by the day column's own scroll/overflow.
  const [hoverTip, setHoverTip] = useState<HoverTip | null>(null)
  function showTip(e: React.MouseEvent, color: string, title: string, lines: string[]) {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const x = Math.min(rect.left, window.innerWidth - 240)
    setHoverTip({ x: Math.max(8, x), y: rect.top - 8, color, title, lines })
  }
  function hideTip() { setHoverTip(null) }
  function handleTaskHover(e: React.MouseEvent, task: Task) {
    const color = task.task_type === 'Flow' ? C.cyan : task.task_type === 'Personal' ? C.purple : task.task_type === 'Admin' ? C.teal : C.amber
    const lines: string[] = []
    if (task.is_frog) lines.push('Frog -- top priority today')
    if (task.task_type) lines.push('Type: ' + task.task_type)
    if (task.urgency) lines.push('Urgency: ' + task.urgency)
    if (task.importance) lines.push('Importance: ' + task.importance)
    if (task.time_commitment) lines.push('Time: ' + task.time_commitment)
    if (task.why_note) lines.push('Why: ' + task.why_note)
    showTip(e, color, task.title, lines)
  }

  const calYear = calDate.getFullYear()
  const calMonth = calDate.getMonth()
  const firstDay = new Date(calYear, calMonth, 1).getDay()
  const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate()
  const daysInPrev = new Date(calYear, calMonth, 0).getDate()
  const calCells: { day: number; cur: boolean }[] = []
  for (let i = firstDay - 1; i >= 0; i--) calCells.push({ day: daysInPrev - i, cur: false })
  for (let i = 1; i <= daysInMonth; i++) calCells.push({ day: i, cur: true })
  let nextMonthDay = 1
  while (calCells.length < 42) calCells.push({ day: nextMonthDay++, cur: false })
  const weekDates = Array.from({ length: viewDays }, (_, i) => toDateStr(addDays(weekStart, i)))

  const fetchWeek = useCallback(async () => {
    setLoading(true)
    try {
      const allDates = Array.from({ length: 14 }, (_, i) => toDateStr(addDays(weekStart, i)))
      const startDate = allDates[0]
      const endDate = allDates[allDates.length - 1]
      const { data } = await supabase
        .from('master_tasks')
        .select('*')
        .gte('due_date', startDate)
        .lte('due_date', endDate)
        .neq('archived', true)
        .neq('status', 'Done')
        .order('is_frog', { ascending: false })
        .order('created_at')
      const map: Record<string, Task[]> = {}
      for (const date of allDates) map[date] = []
      for (const t of (data ?? [])) {
        if (t.due_date && map[t.due_date]) map[t.due_date].push(t as Task)
      }
      setWeekTasks(map)
    } catch {}
    setLoading(false)
  }, [weekStart])

  useEffect(() => { fetchWeek() }, [fetchWeek])

  // Google Calendar (read-only blocks for the visible days). Failures -- most
  // often "scope not authorised yet" -- show as a small banner, never break the page.
  const [gcalByDate, setGcalByDate] = useState<Record<string, GEvent[]>>({})
  const [gcalErr, setGcalErr] = useState<string | null>(null)
  const gcalRange = weekDates[0] + '|' + weekDates[weekDates.length - 1]
  // Tick box: turn Google Calendar off entirely (nothing fetched, nothing pushed). Remembered per browser.
  const [gcalOn, setGcalOn] = useState(true)
  const [gcalKey, setGcalKey] = useState(0)            // bump to force a re-fetch
  const [editingGcal, setEditingGcal] = useState<GEvent | null>(null)
  useEffect(() => { try { if (localStorage.getItem('flowstate_gcal_enabled') === '0') setGcalOn(false) } catch {} }, [])
  function toggleGcal(on: boolean) {
    setGcalOn(on)
    try { localStorage.setItem('flowstate_gcal_enabled', on ? '1' : '0') } catch {}
    if (!on) { setGcalByDate({}); setGcalErr(null) }
  }
  useEffect(() => {
    if (!gcalOn) return
    const [from, to] = gcalRange.split('|')
    let cancelled = false
    fetch(`/api/gcal?from=${from}&to=${to}`)
      .then(async r => ({ ok: r.ok, body: await r.json().catch(() => ({})) as { events?: GEvent[]; error?: string } }))
      .then(({ ok, body }) => {
        if (cancelled) return
        if (!ok) { setGcalErr(body.error ?? 'Google Calendar unavailable'); return }
        setGcalErr(null)
        const map: Record<string, GEvent[]> = {}
        for (const e of body.events ?? []) (map[e.date] ??= []).push(e)
        setGcalByDate(map)
      })
      .catch(() => { if (!cancelled) setGcalErr('Google Calendar unavailable') })
    return () => { cancelled = true }
  }, [gcalRange, gcalOn, gcalKey])

  // Open the timeline scrolled to 06:00 (the grid itself starts at 01:00 so early events are reachable by scrolling up).
  const tlScrollRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const el = tlScrollRef.current
    if (el) el.scrollTop = (TL_FOCUS_MIN - TL_START_MIN) * tlPxPerMin
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weekStart, viewDays, calTab, loading])

  // ---- Calendar layers (read-only, each switchable): Liverpool, UK + Christian holidays, birthdays, other Google calendars ----
  type LayerInfo = { id: string; name: string; color: string }
  const [layerList, setLayerList] = useState<LayerInfo[]>([])
  const [layerOff, setLayerOff] = useState<string[]>([])
  const [layerByDate, setLayerByDate] = useState<Record<string, GEvent[]>>({})
  const [layerErrs, setLayerErrs] = useState<Record<string, string>>({})
  useEffect(() => {
    try { setLayerOff(JSON.parse(localStorage.getItem('flowstate_layers_off') || '[]')) } catch {}
    fetch('/api/calendar-layers?list=1').then(r => r.json()).then((d: { layers?: LayerInfo[] }) => setLayerList(d.layers ?? [])).catch(() => {})
  }, [])
  function toggleLayer(id: string) {
    setLayerOff(prev => {
      const next = prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
      try { localStorage.setItem('flowstate_layers_off', JSON.stringify(next)) } catch {}
      return next
    })
  }
  // "Check" button: shows which Google account FlowState reads, every calendar it can see, and missing DB columns.
  const [diag, setDiag] = useState<string | null>(null)
  async function runDiag() {
    setDiag('Checking…')
    try {
      const d = await fetch('/api/calendar-layers?diagnose=1').then(r => r.json()) as { account: string | null; calendars: { name: string; id: string; role?: string; hidden?: boolean; next90?: string }[]; calendarError?: string; writeTest?: string; missingColumns: string[]; icloud?: { configured: boolean; calendars: { name: string; next90?: string }[]; error?: string }; notify?: Record<string, boolean | string | string[] | null> }
      setDiag([
        d.notify ? 'Recent notification runs (newest first):\n' + (Array.isArray(d.notify.runs) && d.notify.runs.length ? d.notify.runs.map(r => ' • ' + r).join('\n') : ' none logged yet (run migration 073_notify_log.sql, then wait for the next batch or press a test button)') : '',
        d.notify ? 'Phone notifications — server sees (' + (d.notify.vercelEnv ?? 'local') + '): ' + ['NTFY_TOPIC', 'NTFY_TOKEN', 'CRON_SECRET'].map(k => k + ' ' + (d.notify![k] ? '✓' : '✗ MISSING')).join(', ') : '',
        !d.icloud?.configured ? 'iCloud: NOT CONNECTED — the server has no ICLOUD_APPLE_ID / ICLOUD_APP_PASSWORD (add both in Vercel for Production, then redeploy).'
          : d.icloud.error ? 'iCloud: FAILED — ' + d.icloud.error
          : 'iCloud calendars (' + d.icloud.calendars.length + '):\n' + d.icloud.calendars.map(c => ' • ' + c.name + (c.next90 ? ' — ' + c.next90 : '')).join('\n'),
        'Google account FlowState reads: ' + (d.account ?? 'not set'),
        d.calendarError ? 'Calendar access FAILED: ' + d.calendarError : 'Calendars it can see (' + d.calendars.length + '):\n' + d.calendars.map(c => ' • ' + c.name + (c.role ? ' [' + c.role + ']' : '') + (c.hidden ? ' (hidden)' : '') + (c.next90 ? ' — ' + c.next90 : '')).join('\n'),
        'Write test: ' + (d.writeTest ?? 'not run'),
        d.missingColumns.length ? 'MISSING database columns (run migrations 064 / 065): ' + d.missingColumns.join(', ') : 'Database columns for alerts: all present',
      ].filter(Boolean).join('\n\n'))
    } catch { setDiag('Check failed — is the app deployed?') }
  }
  const [testMsg, setTestMsg] = useState<string | null>(null)
  async function sendTestNotification(part: 'morning' | 'afternoon' | 'evening' = 'morning') {
    setTestMsg('Sending…')
    try {
      const r = await fetch(part === 'evening' ? '/api/cron/evening-summary' : part === 'afternoon' ? '/api/cron/afternoon-summary?force=1' : '/api/cron/morning-summary')
      const d = await r.json().catch(() => ({ error: 'server error ' + r.status + ' (not JSON)' })) as { ok?: boolean; sent?: string[]; failed?: string[]; error?: string; text?: string; checked?: string }
      setTestMsg(r.ok && d.ok ? 'Sent (' + (d.sent ?? []).join(', ') + ')' + (d.failed?.length ? ' — failed: ' + d.failed.join(', ') : '') + '. Check your phone.\n\n' + (d.checked ?? '') + '\n\nWhat it sent:\n' + (d.text ?? '') : 'Failed: ' + (d.error ?? r.status))
    } catch { setTestMsg('Failed: could not reach the server') }
  }

  // ---- Search: tasks, reminders, habit blocks, every Google calendar, Liverpool fixtures, UK holidays ----
  type SearchHit = { key: string; kind: string; title: string; date: string | null; sub: string; color: string }
  const [searchQ, setSearchQ] = useState('')
  const [searchHits, setSearchHits] = useState<SearchHit[] | null>(null)
  useEffect(() => {
    const q = searchQ.trim()
    if (q.length < 2) { setSearchHits(null); return }
    let cancelled = false
    const t = setTimeout(async () => {
      const lo = q.toLowerCase()
      const hits: SearchHit[] = []
      const { data: taskRows } = await supabase.from('master_tasks').select('id,title,due_date,status,start_time').ilike('title', '%' + q.replace(/[%_]/g, '') + '%').neq('archived', true).order('due_date', { ascending: false, nullsFirst: false }).limit(40)
      for (const r of (taskRows ?? []) as { id: string; title: string; due_date: string | null; status: string; start_time: string | null }[])
        hits.push({ key: 't' + r.id, kind: 'Task', title: r.title, date: r.due_date, sub: (r.status === 'Done' ? 'Done · ' : '') + (r.due_date ?? 'no date') + (r.start_time ? ' ' + r.start_time.slice(0, 5) : ''), color: C.green })
      for (const r of reminders) if (r.title.toLowerCase().includes(lo)) {
        // next time it happens from today (looks up to ~13 months ahead), else its start date
        let next: string | null = null
        for (let i = 0; i < 400 && !next; i++) { const d = toDateStr(new Date(Date.now() + i * 86400000)); if (reminderOccursOn(r, d)) next = d }
        hits.push({ key: 'r' + r.id, kind: 'Reminder', title: (r.emoji ? r.emoji + ' ' : '') + r.title, date: next ?? r.startDate, sub: describeRecurrence(r.recurrence) + (next ? ' · next ' + next : ''), color: r.color })
      }
      for (const h of habits) if (h.title.toLowerCase().includes(lo))
        hits.push({ key: 'h' + h.id, kind: 'Habit', title: (h.emoji ? h.emoji + ' ' : '') + h.title, date: null, sub: h.days.map(d => DAY_ABBR[d]).join(' '), color: h.color })
      try {
        const d = await fetch('/api/calendar-layers?search=' + encodeURIComponent(q)).then(r => r.json()) as { events?: { id: string; title: string; date: string; startMin: number | null; allDay: boolean; cal: string }[] }
        for (const e of d.events ?? []) hits.push({ key: 'g' + e.id, kind: 'Calendar', title: e.title, date: e.date, sub: e.cal + ' · ' + e.date + (!e.allDay && e.startMin !== null ? ' ' + minutesToHHMM(e.startMin) : ''), color: GCAL_COLOR })
      } catch {}
      if (!cancelled) setSearchHits(hits)
    }, 350)
    return () => { cancelled = true; clearTimeout(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQ])

  const [syncingAll, setSyncingAll] = useState(false)
  const [syncMsgAll, setSyncMsgAll] = useState<string | null>(null)
  async function pushAllToGoogle() {
    setSyncingAll(true); setSyncMsgAll(null)
    try {
      const d = await fetch('/api/gcal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'sync-all' }) }).then(r => r.json()) as { ok?: boolean; error?: string; reminders?: number; habits?: number; tasks?: number; errors?: string[] }
      setSyncMsgAll(d.ok ? `Pushed ${d.reminders} reminder(s), ${d.habits} habit block(s), ${d.tasks} timed task(s) to Google Calendar.` + (d.errors?.length ? '\nErrors:\n' + d.errors.join('\n') : (d.reminders ?? 0) + (d.habits ?? 0) + (d.tasks ?? 0) === 0 ? '\nNothing to push: no reminder or habit block has a phone alert set yet, and no future task has a start time.' : '') : 'Failed: ' + (d.error ?? 'unknown'))
    } catch { setSyncMsgAll('Failed: could not reach the server.') }
    setSyncingAll(false)
  }

  // Manual birthdays: saved as a yearly reminder (🎂), so they repeat every year and show on the calendar + Home.
  const [showBday, setShowBday] = useState(false)
  const [bdayName, setBdayName] = useState('')
  const [bdayDate, setBdayDate] = useState('')
  function addBirthday() {
    const name = bdayName.trim()
    if (!name || !bdayDate) return
    const r: Reminder = { id: Date.now().toString(), title: name + "'s birthday", emoji: '🎂', color: '#ec4899', startDate: bdayDate, recurrence: { type: 'yearly', every: 1 }, timeLabel: '', durationMin: 30, alertMin: 0 }
    setReminders(prev => {
      const next = [...prev, r]
      try { localStorage.setItem('flowstate_reminders', JSON.stringify(next)) } catch {}
      return next
    })
    supabase.from('reminders')
      .upsert({ id: r.id, title: r.title, emoji: r.emoji, color: r.color, start_date: r.startDate, recurrence: r.recurrence, time_label: r.timeLabel, duration_min: r.durationMin, alert_min: r.alertMin ?? null }, { onConflict: 'id' })
      .then(({ error }) => { if (error) console.error('[birthday] save failed:', error.message); else pushReminder(r.id) })
    setBdayName(''); setBdayDate(''); setShowBday(false)
  }

  // Click a layer's name to open a scrollable list of its upcoming events (next 2 years).
  const [openLayer, setOpenLayer] = useState<string | null>(null)
  const [openLayerEvents, setOpenLayerEvents] = useState<GEvent[] | null>(null)
  useEffect(() => {
    if (!openLayer) { setOpenLayerEvents(null); return }
    setOpenLayerEvents(null)
    let cancelled = false
    const to = toDateStr(new Date(Date.now() + 730 * 86400000))
    fetch(`/api/calendar-layers?from=${todayStr}&to=${to}&layers=${encodeURIComponent(openLayer)}`)
      .then(r => r.json()).then((d: { events?: GEvent[]; errors?: Record<string, string> }) => {
        if (cancelled) return
        if (d.errors?.[openLayer]) setLayerErrs(p => ({ ...p, [openLayer]: d.errors![openLayer] }))
        setOpenLayerEvents([...(d.events ?? [])].sort((a, b) => a.date.localeCompare(b.date) || (a.startMin ?? -1) - (b.startMin ?? -1)))
      }).catch(() => { if (!cancelled) setOpenLayerEvents([]) })
    return () => { cancelled = true }
  }, [openLayer, todayStr])

  const layersOnKey = layerList.filter(l => !layerOff.includes(l.id)).map(l => l.id).join(',')
  useEffect(() => {
    if (!layersOnKey) { setLayerByDate({}); setLayerErrs({}); return }
    const [from, to] = gcalRange.split('|')
    let cancelled = false
    fetch(`/api/calendar-layers?from=${from}&to=${to}&layers=${encodeURIComponent(layersOnKey)}`)
      .then(r => r.json()).then((d: { events?: GEvent[]; errors?: Record<string, string> }) => {
        if (cancelled) return
        const colorOf = new Map(layerList.map(l => [l.id, l.color]))
        const map: Record<string, GEvent[]> = {}
        for (const e of d.events ?? []) (map[e.date] ??= []).push({ ...e, color: colorOf.get(e.layer ?? '') ?? undefined })
        setLayerByDate(map); setLayerErrs(d.errors ?? {})
      }).catch(() => {})
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gcalRange, layersOnKey])

  // ---- Editing Google's own events (blue blocks) ----
  // Optimistic: the local copy updates at once, Google is written in the
  // background, and a failure re-fetches so what you see is always Google's truth.
  function gcalWrite(body: Record<string, unknown>) {
    fetch('/api/gcal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(async r => { if (!r.ok) { setGcalErr(((await r.json().catch(() => ({}))) as { error?: string }).error ?? 'Google Calendar edit failed'); setGcalKey(k => k + 1) } })
      .catch(() => setGcalKey(k => k + 1))
  }
  function patchGcalLocal(g: GEvent, patch: Partial<GEvent>) {
    setGcalByDate(prev => {
      const next: Record<string, GEvent[]> = { ...prev }
      next[g.date] = (next[g.date] ?? []).filter(e => e.id !== g.id)
      const moved = { ...g, ...patch }
      next[moved.date] = [...(next[moved.date] ?? []), moved]
      return next
    })
  }
  function commitGcalTime(g: GEvent, startMin: number, durationMin: number) {
    patchGcalLocal(g, { startMin, endMin: startMin + durationMin })
    gcalWrite({ action: 'event-update', eventId: g.id, date: g.date, startMin, endMin: startMin + durationMin })
  }
  function saveGcal(g: GEvent, p: { title: string; date: string; startMin?: number; endMin?: number }) {
    patchGcalLocal(g, { title: p.title, date: p.date, ...(g.allDay ? {} : { startMin: p.startMin ?? g.startMin, endMin: p.endMin ?? g.endMin }) })
    gcalWrite({ action: 'event-update', eventId: g.id, title: p.title, date: p.date, allDay: g.allDay, startMin: p.startMin, endMin: p.endMin })
    setEditingGcal(null)
  }
  // Bring a Google event into FlowState only: create the task first, and only
  // once that has saved delete the Google event (so a failure can't lose it).
  async function importGcal(g: GEvent) {
    const start = g.startMin
    const { data, error } = await supabase.from('master_tasks').insert({
      title: g.title, due_date: g.date, task_type: 'Quick Task', status: 'Not started',
      start_time: start !== null ? minutesToHHMM(start) : null,
      duration_min: start !== null && g.endMin !== null ? g.endMin - start : null,
      no_google_sync: true,
    }).select().single()
    if (error || !data) { setGcalErr('Could not move it into FlowState: ' + (error?.message ?? 'unknown error') + ' (have you run migration 062?)'); return }
    setWeekTasks(prev => ({ ...prev, [g.date]: [...(prev[g.date] ?? []), data as Task] }))
    deleteGcal(g)
  }
  function deleteGcal(g: GEvent) {
    setGcalByDate(prev => ({ ...prev, [g.date]: (prev[g.date] ?? []).filter(e => e.id !== g.id) }))
    gcalWrite({ action: 'event-delete', eventId: g.id })
    setEditingGcal(null)
  }

  // Push (or remove) a task's Google event. Fire-and-forget: the task itself is
  // already saved, a failed sync just surfaces in the banner.
  function pushHabit(habitId: string) {
    if (!gcalOn) return
    fetch('/api/gcal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'push-habit', habitId }) })
      .then(async r => { if (!r.ok) setGcalErr(((await r.json().catch(() => ({}))) as { error?: string }).error ?? 'Google Calendar sync failed') })
      .catch(() => {})
  }

  // Push (or, with no alert set, remove) a reminder's Google Calendar copy so the phone alerts.
  function pushReminder(reminderId: string) {
    if (!gcalOn) return
    fetch('/api/gcal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'push-reminder', reminderId }) })
      .then(async r => { if (!r.ok) setGcalErr(((await r.json().catch(() => ({}))) as { error?: string }).error ?? 'Google Calendar sync failed') })
      .catch(() => {})
  }

  function syncTask(taskId: string, action: 'push' | 'remove' = 'push') {
    if (!gcalOn) return
    fetch('/api/gcal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, taskId }) })
      .then(async r => { if (!r.ok) setGcalErr(((await r.json().catch(() => ({}))) as { error?: string }).error ?? 'Google Calendar sync failed') })
      .catch(() => {})
  }

  // ---- Ticks on reminders / routines / calendar events (tasks use their Done status). Shared with the phone calendar via
  // calendar_ticks (migration 066); a local copy keeps working if the table isn't there yet. ----
  const [ticks, setTicks] = useState<string[]>([])
  useEffect(() => { try { setTicks(JSON.parse(localStorage.getItem('flowstate_cal_ticked') || '[]')) } catch { /* ignore */ } }, [])
  const tickRange = weekDates[0] + '|' + weekDates[weekDates.length - 1]
  useEffect(() => {
    const [a, b] = tickRange.split('|')
    supabase.from('calendar_ticks').select('tick_date,item_key').gte('tick_date', a).lte('tick_date', b).then(({ data, error }) => {
      if (error || !data) return
      setTicks(prev => [...prev.filter(x => { const d = x.split('|')[0]; return d < a || d > b }), ...data.map(r => (r.tick_date as string) + '|' + (r.item_key as string))])
    })
  }, [tickRange])
  function toggleTick(date: string, key: string) {
    setTicks(prev => {
      const id = date + '|' + key, was = prev.includes(id)
      if (was) supabase.from('calendar_ticks').delete().eq('tick_date', date).eq('item_key', key).then(() => { /* table may be missing: local copy still works */ })
      else supabase.from('calendar_ticks').upsert({ tick_date: date, item_key: key }, { onConflict: 'tick_date,item_key' }).then(() => { /* same */ })
      const next = was ? prev.filter(x => x !== id) : [...prev, id].slice(-600)
      try { localStorage.setItem('flowstate_cal_ticked', JSON.stringify(next)) } catch { /* ignore */ }
      return next
    })
  }

  // ---- "Organise" a day: every unscheduled task on that day gets a clear time block (stays on the same day) ----
  const [orgToast, setOrgToast] = useState<{ msg: string; undo?: { id: string; date: string; start_time: string | null; duration_min: number | null }[] } | null>(null)
  async function organiseDay(date: string) {
    const dow = new Date(date + 'T12:00:00').getDay()
    const fixed: [number, number][] = []
    for (const g of [...(gcalByDate[date] ?? []), ...(layerByDate[date] ?? [])]) {
      if (g.allDay || g.startMin === null || (g.startMin <= 30 && (g.endMin ?? 0) >= 23 * 60)) continue
      if (ticks.includes(date + '|' + ((g.layer ? 'l' : 'g') + g.id))) continue
      fixed.push([g.startMin, g.endMin ?? g.startMin + 30])
    }
    for (const h of habits) if (h.days.includes(dow)) { const m = parseTimeLabel(h.timeLabel); if (m !== null) fixed.push([m, m + (h.durationMin ?? 30)]) }
    for (const r of reminders) if (r.asBlock && reminderOccursOn(r, date)) { const m = parseTimeLabel(r.timeLabel); if (m !== null) fixed.push([m, m + (r.durationMin ?? 30)]) }
    const { plan, unplaced, moved, shrunk } = planOrganise({ date, todayStr, now: new Date(), tasks: weekTasks[date] ?? [], fixed })
    if (moved === 0) { setOrgToast({ msg: date === todayStr ? 'Everything left today already fits.' : 'Everything on this day already fits.' }); return }
    if (plan.length === 0) { setOrgToast({ msg: 'No free time left (until 22:00).' }); return }
    const undo = plan.map(p => ({ id: p.task.id, date, start_time: p.task.start_time, duration_min: p.task.duration_min }))
    setWeekTasks(prev => ({ ...prev, [date]: (prev[date] ?? []).map(t => { const p = plan.find(x => x.task.id === t.id); return p ? { ...t, start_time: minutesToHHMM(p.start), duration_min: p.dur } : t }) }))
    await Promise.all(plan.map(p => supabase.from('master_tasks').update({ start_time: minutesToHHMM(p.start), duration_min: p.dur }).eq('id', p.task.id)))
    plan.forEach(p => syncTask(p.task.id))
    setOrgToast({ msg: 'Organised ' + plan.length + ' task' + (plan.length === 1 ? '' : 's') + (shrunk ? ' (' + shrunk + ' shortened to fit)' : '') + (unplaced ? ' (' + unplaced + ' did not fit)' : '') + '. Drag to refine.', undo })
  }
  async function undoOrganise() {
    const u = orgToast?.undo; if (!u) return
    setOrgToast(null)
    setWeekTasks(prev => { const next = { ...prev }; for (const x of u) next[x.date] = (next[x.date] ?? []).map(t => t.id === x.id ? { ...t, start_time: x.start_time, duration_min: x.duration_min } : t); return next })
    await Promise.all(u.map(x => supabase.from('master_tasks').update({ start_time: x.start_time, duration_min: x.duration_min }).eq('id', x.id)))
    u.forEach(x => syncTask(x.id, 'remove'))
  }
  useEffect(() => { if (!orgToast) return; const id = setTimeout(() => setOrgToast(null), 12000); return () => clearTimeout(id) }, [orgToast])

  useEffect(() => {
    // Show local cache instantly, then fetch Supabase (authoritative)
    try {
      const raw = localStorage.getItem('flowstate_cal_habits')
      if (raw) setHabits(JSON.parse(raw) as HabitBlock[])
    } catch {}
    supabase.from('habit_blocks').select('*').then(({ data }) => {
      if (!data || data.length === 0) return
      const h = data.map(r => ({ id: r.id, title: r.title, emoji: r.emoji, color: r.color, days: r.days as number[], timeLabel: r.time_label as string, durationMin: (r.duration_min as number | null) ?? 30, alertMin: (r.alert_min as number | null) ?? null }))
      setHabits(h)
      try { localStorage.setItem('flowstate_cal_habits', JSON.stringify(h)) } catch {}
    })
  }, [])

  useEffect(() => {
    try {
      const raw = localStorage.getItem('flowstate_reminders')
      if (raw) setReminders(JSON.parse(raw) as Reminder[])
    } catch {}
    supabase.from('reminders').select('*').order('start_date').then(({ data }) => {
      if (!data || data.length === 0) return
      const r = data.map(row => ({ id: row.id, title: row.title, emoji: row.emoji, color: row.color, startDate: row.start_date as string, recurrence: row.recurrence as ReminderRecurrence, timeLabel: row.time_label as string, durationMin: (row.duration_min as number | null) ?? 30, alertMin: (row.alert_min as number | null) ?? null, asBlock: !!row.show_block, link: (row.link as string | null) ?? null }))
      setReminders(r)
      try { localStorage.setItem('flowstate_reminders', JSON.stringify(r)) } catch {}
    })
  }, [])

  function handleOrganise() { setOrgPlan(buildOrganisePlan(weekTasks, weekStart)) }

  async function openPlanModal() {
    setPlanDate(toDateStr(addDays(today, 1)))
    setPlanResult(null)
    const s = await getDailyPlanSettings()
    setPlanSettings(s)
    setShowPlanModal(true)
  }

  async function savePlanSettings() {
    if (!planSettings) return
    await saveDailyPlanSettings(planSettings)
  }

  async function runGeneratePlan() {
    setPlanGenerating(true)
    setPlanResult(null)
    try {
      if (planSettings) await saveDailyPlanSettings(planSettings)
      const { created, scheduled } = await generateDailyPlan(planDate)
      setPlanResult(
        created + scheduled === 0
          ? 'Nothing to add — add priority items in Vault/Tasks/Etsy/X, or pin YouTube videos in the Content Pipeline, then try again.'
          : `Added ${created} new task${created !== 1 ? 's' : ''} and scheduled ${scheduled} from your backlog for ${planDate}.`
      )
      await fetchWeek()
    } catch (e) {
      setPlanResult('Failed: ' + String(e))
    }
    setPlanGenerating(false)
  }

  // Auto-organise: give every task on `date` that has no explicit start_time
  // a real, persisted slot (Flow -> morning, Personal/Admin -> evening,
  // everything else -> midday, stacked in is_frog-first order) so the day
  // shows up already time-blocked on the Timeline view, not just a list.
  async function organiseDayTimeBlocks(date: string): Promise<number> {
    const { data } = await supabase.from('master_tasks').select('*').eq('due_date', date).neq('archived', true).neq('status', 'Done')
    const dayTasks = (data ?? []) as Task[]
    const placements = autoPlaceTasks(dayTasks)
    const toUpdate = dayTasks.filter(t => !t.start_time && placements.has(t.id))
    await Promise.all(toUpdate.map(t =>
      supabase.from('master_tasks').update({
        start_time: minutesToHHMM(placements.get(t.id)!),
        duration_min: t.duration_min ?? TL_DEFAULT_DURATION,
      }).eq('id', t.id)
    ))
    return toUpdate.length
  }

  async function openRecommendModal(choice: 'today' | 'tomorrow' = recDateChoice) {
    setRecDateChoice(choice)
    setShowRecModal(true)
    setRecResult(null)
    setRecLoading(true)
    try {
      const date = toDateStr(choice === 'today' ? today : addDays(today, 1))
      const candidates = await getDailyPlanCandidates(date)
      setRecCandidates(candidates.map(c => ({ ...c, checked: true })))
    } catch (e) {
      setRecResult('Failed to load recommendations: ' + String(e))
      setRecCandidates([])
    }
    setRecLoading(false)
  }

  // Deep link from Home's "Organise Today" button — ?openRecommend=today|tomorrow
  useEffect(() => {
    const v = searchParams.get('openRecommend')
    if (v === 'today' || v === 'tomorrow') openRecommendModal(v)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams])

  function toggleRecCandidate(key: string) {
    setRecCandidates(prev => prev ? prev.map(c => c.key === key ? { ...c, checked: !c.checked } : c) : prev)
  }
  function selectAllRec(val: boolean) {
    setRecCandidates(prev => prev ? prev.map(c => ({ ...c, checked: val })) : prev)
  }

  async function confirmRecommend() {
    if (!recCandidates) return
    const selected = recCandidates.filter(c => c.checked)
    setRecCommitting(true)
    try {
      const { created, scheduled } = await commitDailyPlan(recDate, selected)
      const organised = await organiseDayTimeBlocks(recDate)
      setRecResult(
        created + scheduled === 0
          ? 'Nothing selected — check at least one recommendation, or add priority items in Vault/Tasks/Etsy/X first.'
          : `Added ${created} new task${created !== 1 ? 's' : ''} and scheduled ${scheduled} from your backlog for ${recDateLabel}, and time-blocked ${organised} of them on the Timeline.`
      )
      await fetchWeek()
    } catch (e) {
      setRecResult('Failed: ' + String(e))
    }
    setRecCommitting(false)
  }

  async function handleApply() {
    if (!orgPlan || orgPlan.length === 0) { setOrgPlan(null); return }
    setApplying(true)
    try {
      await Promise.all(orgPlan.map(m => supabase.from('master_tasks').update({ due_date: m.to }).eq('id', m.id)))
      setOrgPlan(null)
      await fetchWeek()
    } catch {}
    setApplying(false)
  }

  async function handleAddTask(date: string, title: string, type: string) {
    setAddingFor(null)
    try {
      const { data, error } = await supabase
        .from('master_tasks')
        .insert({ title, due_date: date, task_type: type, status: 'Not started' })
        .select()
        .single()
      if (!error && data) setWeekTasks(prev => ({ ...prev, [date]: [...(prev[date] ?? []), data as Task] }))
    } catch {}
  }

  async function handleComplete(id: string, date: string) {
    try {
      await supabase.from('master_tasks').update({ status: 'Done' }).eq('id', id)
      syncTask(id, 'remove')
      setWeekTasks(prev => ({ ...prev, [date]: (prev[date] ?? []).filter(t => t.id !== id) }))
    } catch {}
  }

  async function handleDelete(id: string, date: string) {
    try {
      await supabase.from('master_tasks').update({ archived: true }).eq('id', id)
      syncTask(id, 'remove')
      setWeekTasks(prev => ({ ...prev, [date]: (prev[date] ?? []).filter(t => t.id !== id) }))
    } catch {}
  }

  // Drag-and-drop handlers
  function handleDragStart(e: React.DragEvent, task: Task) {
    e.dataTransfer.setData('application/json', JSON.stringify({ id: task.id, fromDate: task.due_date }))
    e.dataTransfer.effectAllowed = 'move'
  }

  function handleDragOver(e: React.DragEvent, toDate: string) {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    setDragOverDate(toDate)
  }

  async function handleDrop(e: React.DragEvent, toDate: string) {
    e.preventDefault()
    setDragOverDate(null)
    try {
      const { id, fromDate } = JSON.parse(e.dataTransfer.getData('application/json')) as { id: string; fromDate: string | null }
      if (!fromDate || fromDate === toDate) return
      await supabase.from('master_tasks').update({ due_date: toDate }).eq('id', id)
      setWeekTasks(prev => {
        const task = (prev[fromDate] ?? []).find(t => t.id === id)
        if (!task) return prev
        return {
          ...prev,
          [fromDate]: (prev[fromDate] ?? []).filter(t => t.id !== id),
          [toDate]: [...(prev[toDate] ?? []), { ...task, due_date: toDate }],
        }
      })
    } catch {}
  }

  // Timeline view — drag-move / drag-resize commits here.
  async function commitTaskTime(task: Task, startMin: number, durationMin: number) {
    const start_time = minutesToHHMM(startMin)
    const date = task.due_date ?? todayStr
    setWeekTasks(prev => ({
      ...prev,
      [date]: (prev[date] ?? []).map(t => t.id === task.id ? { ...t, start_time, duration_min: durationMin } : t),
    }))
    try { await supabase.from('master_tasks').update({ start_time, duration_min: durationMin }).eq('id', task.id); syncTask(task.id) } catch {}
  }

  // Same drag-move / drag-resize commit for reminders and habit blocks —
  // these are recurring (one row covers every occurrence), so dragging any
  // one occurrence on the Timeline changes the time for all of them, same as
  // editing it in the Reminder/Habit modal. duration_min added in
  // 041_reminder_habit_duration.sql; falls back to 30 for older rows.
  async function commitReminderTime(r: Reminder, startMin: number, durationMin: number) {
    const timeLabel = minutesToHHMM(startMin)
    setReminders(prev => {
      const next = prev.map(x => x.id === r.id ? { ...x, timeLabel, durationMin } : x)
      try { localStorage.setItem('flowstate_reminders', JSON.stringify(next)) } catch {}
      return next
    })
    try { await supabase.from('reminders').update({ time_label: timeLabel, duration_min: durationMin }).eq('id', r.id) } catch {}
  }

  async function commitHabitTime(h: HabitBlock, startMin: number, durationMin: number) {
    const timeLabel = minutesToHHMM(startMin)
    setHabits(prev => {
      const next = prev.map(x => x.id === h.id ? { ...x, timeLabel, durationMin } : x)
      try { localStorage.setItem('flowstate_cal_habits', JSON.stringify(next)) } catch {}
      return next
    })
    try { await supabase.from('habit_blocks').update({ time_label: timeLabel, duration_min: durationMin }).eq('id', h.id) } catch {}
  }

  // Cross-day drag on the Timeline -- dropping a block on a different day's
  // column (TimelineBlock's onMoveDay, resolved via elementFromPoint against
  // each day's data-tl-day). Tasks reassign due_date, same as the List
  // view's own day-to-day drag-drop. Habits swap which day-of-week they're
  // pinned to (drop the day dragged from, add the day dropped on) -- a
  // natural read of "drag this habit block to another day". Reminders shift
  // their whole recurrence anchor (start_date) by the same number of days --
  // like the time-drag above, this changes every occurrence, so it confirms
  // first rather than silently rewriting the recurrence.
  async function onMoveItemDay(block: TLBlock, fromDate: string, newDate: string) {
    if (fromDate === newDate) return
    if (block.kind === 'gcal' && block.gcal) {
      if (block.gcal.readOnly) return
      const g = block.gcal
      patchGcalLocal(g, { date: newDate })
      gcalWrite({ action: 'event-update', eventId: g.id, date: newDate, allDay: g.allDay, startMin: g.startMin ?? undefined, endMin: g.endMin ?? undefined })
      return
    }
    if (block.kind === 'task' && block.task) {
      const task = block.task
      setWeekTasks(prev => {
        const next = { ...prev }
        next[fromDate] = (next[fromDate] ?? []).filter(t => t.id !== task.id)
        next[newDate] = [...(next[newDate] ?? []), { ...task, due_date: newDate }]
        return next
      })
      await supabase.from('master_tasks').update({ due_date: newDate }).eq('id', task.id)
    } else if (block.kind === 'reminder' && block.reminder) {
      const r = block.reminder
      const ok = window.confirm(`Move "${r.title}" to ${newDate}? This changes every occurrence of this reminder.`)
      if (!ok) return
      const diffDays = Math.round((new Date(newDate + 'T12:00:00').getTime() - new Date(fromDate + 'T12:00:00').getTime()) / 86400000)
      const newStartDate = toDateStr(addDays(new Date(r.startDate + 'T12:00:00'), diffDays))
      setReminders(prev => {
        const next = prev.map(x => x.id === r.id ? { ...x, startDate: newStartDate } : x)
        try { localStorage.setItem('flowstate_reminders', JSON.stringify(next)) } catch {}
        return next
      })
      await supabase.from('reminders').update({ start_date: newStartDate }).eq('id', r.id)
    } else if (block.kind === 'habit' && block.habit) {
      const h = block.habit
      const fromDow = new Date(fromDate + 'T12:00:00').getDay()
      const toDow = new Date(newDate + 'T12:00:00').getDay()
      const newDays = Array.from(new Set([...h.days.filter(d => d !== fromDow), toDow]))
      setHabits(prev => {
        const next = prev.map(x => x.id === h.id ? { ...x, days: newDays } : x)
        try { localStorage.setItem('flowstate_cal_habits', JSON.stringify(next)) } catch {}
        return next
      })
      await supabase.from('habit_blocks').update({ days: newDays }).eq('id', h.id)
    }
  }

  function jumpToWeek(day: number) {
    const clicked = new Date(calYear, calMonth, day)
    setWeekStart(viewDays <= 1 ? clicked : addDays(clicked, -1))
  }
  function isInCurrentWeek(day: number): boolean { return weekDates.includes(toDateStr(new Date(calYear, calMonth, day))) }

  async function handleOrganiseOverdue() {
    setOverdueLoading(true)
    try {
      const { data: overdueTasks } = await supabase
        .from('master_tasks').select('*')
        .lt('due_date', todayStr).neq('archived', true).neq('status', 'Done')
        .order('due_date', { ascending: true })

      // Today's overflow per type
      const todayTasks = weekTasks[todayStr] ?? []
      const todayOverflow: Task[] = []
      for (const type of Object.keys(TYPE_LIMITS)) {
        const limit = TYPE_LIMITS[type]
        const typed = todayTasks.filter(t => t.task_type === type)
        if (typed.length > limit) todayOverflow.push(...typed.slice(limit))
      }

      const futureEnd = toDateStr(addDays(today, 28))
      const { data: futureTasks } = await supabase
        .from('master_tasks').select('id,due_date,task_type')
        .gte('due_date', todayStr).lte('due_date', futureEnd)
        .neq('archived', true).neq('status', 'Done')

      // Per-type slot counters
      const typeSlots: Record<string, Record<string, number>> = {}
      for (const type of Object.keys(TYPE_LIMITS)) typeSlots[type] = {}
      for (const t of (futureTasks ?? [])) {
        if (t.task_type && t.due_date && typeSlots[t.task_type])
          typeSlots[t.task_type][t.due_date] = (typeSlots[t.task_type][t.due_date] ?? 0) + 1
      }

      const allToMove: Task[] = [...((overdueTasks ?? []) as Task[]), ...todayOverflow]
      const moves: OverdueMove[] = []

      for (const task of allToMove) {
        const type = task.task_type ?? 'Flow'
        const limit = TYPE_LIMITS[type] ?? 2
        const slots = typeSlots[type] ?? {}
        let placed = false
        for (let i = 0; i < 28; i++) {
          const d = toDateStr(addDays(today, i))
          if ((slots[d] ?? 0) < limit) {
            slots[d] = (slots[d] ?? 0) + 1
            moves.push({ id: task.id, title: task.title, task_type: task.task_type, fromDate: task.due_date ?? todayStr, toDate: d, selected: true })
            placed = true; break
          }
        }
        if (!placed) {
          const fallback = toDateStr(addDays(today, 28))
          moves.push({ id: task.id, title: task.title, task_type: task.task_type, fromDate: task.due_date ?? todayStr, toDate: fallback, selected: true })
        }
      }
      setOverduePlan(moves)
    } catch {}
    setOverdueLoading(false)
  }

  async function handleApplyOverdue() {
    if (!overduePlan) return
    const selected = overduePlan.filter(m => m.selected)
    setApplying(true)
    try {
      await Promise.all(selected.map(m => supabase.from('master_tasks').update({ due_date: m.toDate }).eq('id', m.id)))
      setOverduePlan(null)
      await fetchWeek()
    } catch {}
    setApplying(false)
  }

  function toggleOverdueMove(id: string) {
    setOverduePlan(prev => prev ? prev.map(m => m.id === id ? { ...m, selected: !m.selected } : m) : prev)
  }
  function selectAllOverdue(val: boolean) {
    setOverduePlan(prev => prev ? prev.map(m => ({ ...m, selected: val })) : prev)
  }

  function openEdit(task: Task) {
    setIsCreatingTask(false)
    setEditingTask(task)
    setEditTitle(task.title)
    setEditType(task.task_type ?? 'Flow')
    setEditDueDate(task.due_date ?? todayStr)
    setEditUrgency(task.urgency ?? '')
    setEditIsFrog(task.is_frog)
    setEditStatus(task.status ?? 'Not started')
    setEditStartTime(task.start_time ?? '')
    setEditDurationMin(task.duration_min ?? TL_DEFAULT_DURATION)
    setEditAlertMin(task.alert_min ?? null)
    setEditLink(task.link ?? '')
  }

  // Opens the same edit modal in "create" mode, pre-filled with the date and
  // time the user double-clicked in the Timeline grid — Notion-style "click
  // empty space, fill in the details" instead of a separate add-task form.
  function openCreateAt(date: string, startMin: number) {
    const snapped = Math.max(TL_START_MIN, Math.min(TL_END_MIN - TL_SNAP_MIN, Math.round(startMin / TL_SNAP_MIN) * TL_SNAP_MIN))
    const startTime = minutesToHHMM(snapped)
    setIsCreatingTask(true)
    setEditingTask({
      id: '', title: '', due_date: date, status: 'Not started',
      urgency: null, importance: null, time_commitment: null,
      task_type: 'Flow', is_frog: false, why_note: null,
      notion_id: null, notion_url: null, priority: null,
      start_time: startTime, duration_min: TL_DEFAULT_DURATION,
    })
    setEditTitle('')
    setEditType('Flow')
    setEditDueDate(date)
    setEditUrgency('')
    setEditIsFrog(false)
    setEditStatus('Not started')
    setEditStartTime(startTime)
    setEditDurationMin(TL_DEFAULT_DURATION)
    setEditAlertMin(null)
    setEditLink('')
  }

  function closeEditModal() {
    setEditingTask(null)
    setIsCreatingTask(false)
  }

  async function handleSaveEdit() {
    if (!editingTask || !editTitle.trim()) return
    setSavingEdit(true)
    try {
      // The link column only exists once migration 068 has run, so only send it when it was actually changed.
      const linkChanged = normaliseUrl(editLink) !== (editingTask.link ?? '')
      const timeFields = { start_time: editStartTime || null, duration_min: editStartTime ? editDurationMin : null, alert_min: editAlertMin, ...(linkChanged ? { link: normaliseUrl(editLink) || null } : {}) }
      if (isCreatingTask) {
        const { data, error } = await supabase
          .from('master_tasks')
          .insert({
            title: editTitle, task_type: editType, due_date: editDueDate,
            urgency: editUrgency || null, is_frog: editIsFrog, status: 'Not started',
            ...timeFields,
          })
          .select()
          .single()
        if (!error && data) {
          setWeekTasks(prev => ({ ...prev, [editDueDate]: [...(prev[editDueDate] ?? []), data as Task] }))
          syncTask((data as Task).id)
        }
      } else {
        await supabase.from('master_tasks').update({
          title: editTitle, task_type: editType, due_date: editDueDate,
          urgency: editUrgency || null, is_frog: editIsFrog, status: editStatus,
          ...timeFields,
        }).eq('id', editingTask.id)
        syncTask(editingTask.id)
        const oldDate = editingTask.due_date ?? todayStr
        if (editStatus === 'Done') {
          // Same fetch (.neq('status','Done')) that keeps completed tasks out
          // of the calendar on load also means this one won't come back on
          // refresh -- drop it from local state now so it disappears
          // immediately instead of waiting for a reload.
          setWeekTasks(prev => {
            const next = { ...prev }
            if (next[oldDate]) next[oldDate] = next[oldDate].filter(t => t.id !== editingTask.id)
            return next
          })
        } else {
          const updated = { ...editingTask, title: editTitle, task_type: editType, due_date: editDueDate, urgency: editUrgency || null, is_frog: editIsFrog, status: editStatus, ...timeFields }
          setWeekTasks(prev => {
            const next = { ...prev }
            if (next[oldDate]) next[oldDate] = next[oldDate].filter(t => t.id !== editingTask.id)
            if (next[editDueDate] !== undefined) next[editDueDate] = [...(next[editDueDate] ?? []), updated]
            return next
          })
        }
      }
      closeEditModal()
    } catch {}
    setSavingEdit(false)
  }

  async function handleDeleteFromEdit() {
    if (!editingTask) return
    if (!isCreatingTask) await handleDelete(editingTask.id, editingTask.due_date ?? todayStr)
    closeEditModal()
  }

  function openHabitForm(h: HabitBlock | null) {
    setEditingHabit(h)
    setHabitDraft(h ? { title:h.title, emoji:h.emoji, color:h.color, days:[...h.days], timeLabel:h.timeLabel, durationMin:h.durationMin ?? 30, alertMin:h.alertMin ?? null } : { title:'', emoji:'', color:C.cyan, days:[], timeLabel:'', durationMin:30, alertMin:30 })
    setShowHabitModal(true)
  }

  function saveHabit() {
    if (!habitDraft.title.trim() || habitDraft.days.length === 0) return
    const h: HabitBlock = {
      id: editingHabit?.id ?? Date.now().toString(),
      title: habitDraft.title.trim(), emoji: habitDraft.emoji,
      color: habitDraft.color, days: habitDraft.days, timeLabel: habitDraft.timeLabel,
      durationMin: habitDraft.durationMin, alertMin: habitDraft.alertMin,
    }
    setHabits(prev => {
      const next = editingHabit ? prev.map(x => x.id === h.id ? h : x) : [...prev, h]
      try { localStorage.setItem('flowstate_cal_habits', JSON.stringify(next)) } catch {}
      return next
    })
    supabase.from('habit_blocks').upsert({ id: h.id, title: h.title, emoji: h.emoji, color: h.color, days: h.days, time_label: h.timeLabel, duration_min: h.durationMin, alert_min: h.alertMin ?? null }, { onConflict: 'id' }).then(({ error }) => { if (!error) pushHabit(h.id) })
    setShowHabitModal(false)
    setEditingHabit(null)
  }

  function deleteHabit(id: string) {
    setHabits(prev => {
      const next = prev.filter(h => h.id !== id)
      try { localStorage.setItem('flowstate_cal_habits', JSON.stringify(next)) } catch {}
      return next
    })
    const removeRow = () => supabase.from('habit_blocks').delete().eq('id', id).then()
    if (gcalOn) fetch('/api/gcal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'remove-habit', habitId: id }) }).catch(() => {}).finally(removeRow)
    else removeRow()
  }

  function openReminderForm(r: Reminder | null) {
    setEditingReminder(r)
    setReminderDraft(r
      ? { title:r.title, emoji:r.emoji, color:r.color, startDate:r.startDate, recurrence:{ ...r.recurrence } as ReminderRecurrence, timeLabel:r.timeLabel, durationMin:r.durationMin ?? 30, alertMin:r.alertMin ?? null, asBlock:!!r.asBlock, link:r.link ?? '' }
      : { title:'', emoji:'', color:C.green, startDate:todayStr, recurrence:{ type:'daily' }, timeLabel:'', durationMin:30, alertMin:30, asBlock:false, link:'' }
    )
    setShowReminderModal(true)
  }

  function saveReminder() {
    if (!reminderDraft.title.trim()) return
    const r: Reminder = {
      id: editingReminder?.id ?? Date.now().toString(),
      title: reminderDraft.title.trim(), emoji: reminderDraft.emoji,
      color: reminderDraft.color, startDate: reminderDraft.startDate,
      recurrence: reminderDraft.recurrence, timeLabel: reminderDraft.timeLabel,
      durationMin: reminderDraft.durationMin, alertMin: reminderDraft.alertMin, asBlock: reminderDraft.asBlock, link: normaliseUrl(reminderDraft.link) || null,
    }
    setReminders(prev => {
      const next = editingReminder ? prev.map(x => x.id === r.id ? r : x) : [...prev, r]
      try { localStorage.setItem('flowstate_reminders', JSON.stringify(next)) } catch {}
      return next
    })
    // New columns (show_block 067, link 069) are dropped on retry if their migration hasn't run yet.
    const payload: Record<string, unknown> = { id: r.id, title: r.title, emoji: r.emoji, color: r.color, start_date: r.startDate, recurrence: r.recurrence, time_label: r.timeLabel, duration_min: r.durationMin, alert_min: r.alertMin ?? null, show_block: !!r.asBlock }
    if ((r.link ?? '') !== (editingReminder?.link ?? '')) payload.link = r.link ?? null
    ;(async () => {
      let res = await supabase.from('reminders').upsert(payload, { onConflict: 'id' })
      for (let i = 0; res.error && i < 2; i++) {
        const col = /show_block/.test(res.error.message) ? 'show_block' : /link/.test(res.error.message) ? 'link' : null
        if (!col) break
        setGcalErr(col === 'link' ? 'Saved, but links on reminders need migration 069_reminder_link.sql in Supabase.' : 'Saved, but "take up its time" needs migration 067_reminder_block.sql in Supabase.')
        delete payload[col]
        res = await supabase.from('reminders').upsert(payload, { onConflict: 'id' })
      }
      if (res.error) console.error('[reminders] upsert failed:', res.error.message)
      else pushReminder(r.id)
    })()
    setShowReminderModal(false)
    setEditingReminder(null)
  }

  function deleteReminder(id: string) {
    setReminders(prev => {
      const next = prev.filter(r => r.id !== id)
      try { localStorage.setItem('flowstate_reminders', JSON.stringify(next)) } catch {}
      return next
    })
    // Remove its Google Calendar copy first (the server needs the row to find the event), then the row itself.
    const removeRow = () => supabase.from('reminders').delete().eq('id', id)
      .then(({ error }) => { if (error) console.error('[reminders] delete failed:', error.message, error) })
    if (gcalOn) fetch('/api/gcal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'remove-reminder', reminderId: id }) }).catch(() => {}).finally(removeRow)
    else removeRow()
    setShowReminderModal(false)
    setEditingReminder(null)
  }

  async function handleReschedule(task: Task, currentDate: string) {
    const type = task.task_type ?? 'Flow'
    const limit = TYPE_LIMITS[type] ?? 2
    const futureEnd = toDateStr(addDays(today, 21))
    try {
      const { data } = await supabase
        .from('master_tasks').select('due_date,task_type')
        .gte('due_date', currentDate).lte('due_date', futureEnd)
        .neq('archived', true).neq('status', 'Done')
      const slots: Record<string, number> = {}
      for (const t of (data ?? [])) {
        if (t.task_type === type && t.due_date)
          slots[t.due_date] = (slots[t.due_date] ?? 0) + 1
      }
      // Find first date AFTER currentDate with capacity
      for (let i = 1; i <= 21; i++) {
        const d = toDateStr(addDays(today, i))
        if (d <= currentDate) continue
        if ((slots[d] ?? 0) < limit) {
          await supabase.from('master_tasks').update({ due_date: d }).eq('id', task.id)
          setWeekTasks(prev => {
            const next = { ...prev }
            if (next[currentDate]) next[currentDate] = next[currentDate].filter(t => t.id !== task.id)
            if (next[d] !== undefined) next[d] = [...(next[d] ?? []), { ...task, due_date: d }]
            return next
          })
          return
        }
      }
      // Fallback — 21 days out
      const fallback = toDateStr(addDays(today, 21))
      await supabase.from('master_tasks').update({ due_date: fallback }).eq('id', task.id)
      setWeekTasks(prev => {
        const next = { ...prev }
        if (next[currentDate]) next[currentDate] = next[currentDate].filter(t => t.id !== task.id)
        if (next[fallback] !== undefined) next[fallback] = [...(next[fallback] ?? []), { ...task, due_date: fallback }]
        return next
      })
    } catch {}
  }

  return (
    <main style={{ minHeight:'100vh', maxHeight:'100vh', background:C.bg, display:'flex', flexDirection:'column', overflow:'hidden' }}>
      <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'0.875rem 1.5rem', borderBottom:'1px solid '+C.border, flexShrink:0, flexWrap:'wrap', gap:'0.5rem' }}>
        <div style={{ display:'flex', alignItems:'center', gap:'0.75rem' }}>
          <button onClick={() => router.push('/')} style={{ display:'flex', alignItems:'center', gap:'0.375rem', background:'none', border:'none', color:C.sec, cursor:'pointer', fontFamily:'inherit', fontSize:'0.85rem' }}>
            <ArrowLeft size={14} />Home
          </button>
          <span style={{ color:C.border }}>|</span>
          <span style={{ fontWeight:800, color:C.text }}>Calendar</span>
          {loading && <div style={{ width:'12px', height:'12px', borderRadius:'50%', border:'2px solid '+C.cyan, borderTopColor:'transparent', animation:'spin 1s linear infinite' }} />}
        </div>
        <div style={{ display:'flex', gap:'0.5rem', flexWrap:'wrap' }}>
          <button onClick={() => router.push('/morning')} style={{ display:'flex', alignItems:'center', gap:'0.35rem', padding:'0.45rem 0.875rem', background:'rgba(255,184,0,0.1)', border:'1px solid rgba(255,184,0,0.3)', borderRadius:'0.75rem', color:C.amber, cursor:'pointer', fontFamily:'inherit', fontSize:'0.8rem', fontWeight:700 }}>
            <Sun size={12} />Morning
          </button>
          <button onClick={handleOrganiseOverdue} disabled={overdueLoading} style={{ display:'flex', alignItems:'center', gap:'0.35rem', padding:'0.45rem 0.875rem', background:'rgba(255,68,68,0.08)', border:'1px solid rgba(255,68,68,0.25)', borderRadius:'0.75rem', color:C.red, cursor:overdueLoading?'wait':'pointer', fontFamily:'inherit', fontSize:'0.8rem', fontWeight:700, opacity:overdueLoading?0.6:1 }}>
            &#128467; {overdueLoading ? 'Loading...' : 'Organise'}
          </button>
          <button onClick={handleOrganise} style={{ display:'flex', alignItems:'center', gap:'0.35rem', padding:'0.45rem 0.875rem', background:'linear-gradient(135deg,rgba(139,92,246,0.2),rgba(0,212,255,0.15))', border:'1px solid rgba(139,92,246,0.4)', borderRadius:'0.75rem', color:C.purple, cursor:'pointer', fontFamily:'inherit', fontSize:'0.8rem', fontWeight:700 }}>
            <Zap size={12} />Organise Week
          </button>
          <button onClick={openPlanModal} style={{ display:'flex', alignItems:'center', gap:'0.35rem', padding:'0.45rem 0.875rem', background:'rgba(0,255,136,0.08)', border:'1px solid rgba(0,255,136,0.25)', borderRadius:'0.75rem', color:C.green, cursor:'pointer', fontFamily:'inherit', fontSize:'0.8rem', fontWeight:700 }}>
            <Sparkles size={12} />Weighted Plan
          </button>
          <button onClick={() => openRecommendModal('today')} style={{ display:'flex', alignItems:'center', gap:'0.35rem', padding:'0.45rem 0.875rem', background:'linear-gradient(135deg,rgba(0,212,255,0.15),rgba(0,255,136,0.12))', border:'1px solid rgba(0,212,255,0.35)', borderRadius:'0.75rem', color:C.cyan, cursor:'pointer', fontFamily:'inherit', fontSize:'0.8rem', fontWeight:700 }}>
            <Sparkles size={12} />Recommend &amp; Organise
          </button>
        </div>
      </div>

      <label style={{ display:'flex', alignItems:'center', gap:'0.4rem', justifyContent:'flex-end', margin:'0 1.25rem 0.4rem', fontSize:'0.72rem', color:C.sec, cursor:'pointer' }}>
        <input type="checkbox" checked={gcalOn} onChange={e => toggleGcal(e.target.checked)} style={{ accentColor:'#4d9fff', cursor:'pointer' }} />
        Google Calendar sync
      </label>
      {layerList.length > 0 && (
        <div style={{ display:'flex', gap:'0.35rem', flexWrap:'wrap', alignItems:'center', margin:'0 1.25rem 0.5rem' }}>
          <span style={{ fontSize:'0.6rem', fontWeight:700, letterSpacing:'0.1em', textTransform:'uppercase', color:C.muted }}>Layers</span>
          {layerList.map(l => {
            const on = !layerOff.includes(l.id)
            return (
              <div key={l.id} style={{ display:'flex', alignItems:'center', borderRadius:'9999px', overflow:'hidden', fontSize:'0.68rem', fontWeight:600,
                background: on ? l.color+'22' : 'transparent', border:'1px solid '+(layerErrs[l.id] && on ? C.red : on ? l.color+'88' : C.border), outline: openLayer === l.id ? '2px solid '+l.color : 'none' }}>
                <button type="button" onClick={() => toggleLayer(l.id)} title={on ? 'Hide on calendar' : 'Show on calendar'}
                  style={{ display:'flex', alignItems:'center', padding:'0.25rem 0.35rem 0.25rem 0.55rem', background:'none', border:'none', cursor:'pointer' }}>
                  <span style={{ width:9, height:9, borderRadius:'50%', background: on ? l.color : 'transparent', border:'1px solid '+(on ? l.color : C.muted) }} />
                </button>
                <button type="button" onClick={() => setOpenLayer(openLayer === l.id ? null : l.id)} title={layerErrs[l.id] ?? 'Show its events'}
                  style={{ padding:'0.25rem 0.65rem 0.25rem 0.1rem', background:'none', border:'none', cursor:'pointer', fontFamily:'inherit', fontSize:'inherit', fontWeight:'inherit', color: on ? l.color : C.muted }}>
                  {l.name}{layerErrs[l.id] && on ? ' ⚠' : ''}
                </button>
              </div>
            )
          })}
          <button type="button" onClick={() => setShowBday(true)} style={{ padding:'0.25rem 0.7rem', borderRadius:'9999px', cursor:'pointer', fontFamily:'inherit', fontSize:'0.68rem', fontWeight:700, background:'rgba(236,72,153,0.12)', border:'1px solid rgba(236,72,153,0.5)', color:'#ec4899' }}>🎂 Add birthday</button>
          <button type="button" onClick={runDiag} title="Which Google calendars can FlowState see?" style={{ padding:'0.25rem 0.7rem', borderRadius:'9999px', cursor:'pointer', fontFamily:'inherit', fontSize:'0.68rem', fontWeight:600, background:'transparent', border:'1px solid '+C.border, color:C.sec }}>Check connection</button>
        </div>
      )}
      {gcalOn && gcalErr && (
        <div style={{ margin:'0 1.25rem 0.5rem', padding:'0.5rem 0.75rem', background:'rgba(255,184,0,0.08)', border:'1px solid rgba(255,184,0,0.25)', borderRadius:'0.6rem', color:C.amber, fontSize:'0.72rem', lineHeight:1.5 }}>
          <b>Google Calendar not syncing:</b> {gcalErr}
        </div>
      )}

      {/* Tab bar */}
      <div style={{ display:'flex', gap:'0', borderBottom:'1px solid '+C.border, flexShrink:0 }}>
        {(['calendar','reminders'] as const).map(tab => (
          <button key={tab} onClick={() => setCalTab(tab)} style={{ padding:'0.55rem 1.25rem', background:'none', border:'none', borderBottom: calTab===tab ? '2px solid '+C.cyan : '2px solid transparent', color: calTab===tab ? C.cyan : C.muted, fontFamily:'inherit', fontSize:'0.78rem', fontWeight:700, cursor:'pointer', textTransform:'capitalize', letterSpacing:'0.04em', transition:'all 0.15s', marginBottom:'-1px' }}>
            {tab === 'reminders' ? <span style={{ display:'flex', alignItems:'center', gap:'0.3rem' }}><Bell size={12} />Reminders{reminders.length > 0 && <span style={{ background:C.green+'33', color:C.green, fontSize:'0.6rem', fontWeight:900, borderRadius:'9999px', padding:'0 0.35rem', lineHeight:1.6 }}>{reminders.length}</span>}</span> : tab.charAt(0).toUpperCase()+tab.slice(1)}
          </button>
        ))}
      </div>

      <div style={{ flex:1, display:'flex', overflow:'hidden' }}>
        {/* Sidebar */}
        <div style={{ width:'240px', flexShrink:0, padding:'1rem', borderRight:'1px solid '+C.border, overflowY:'auto' }}>
          <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:'0.75rem' }}>
            <button onClick={() => setCalDate(new Date(calYear, calMonth - 1, 1))} style={{ width:'28px', height:'28px', display:'flex', alignItems:'center', justifyContent:'center', background:C.card, border:'1px solid '+C.border, borderRadius:'0.5rem', color:C.sec, cursor:'pointer' }}><ChevronLeft size={14} /></button>
            <div style={{ textAlign:'center' }}>
              <p style={{ fontWeight:700, fontSize:'0.875rem', color:C.text, margin:0 }}>{MONTHS[calMonth]}</p>
              <p style={{ fontSize:'0.7rem', color:C.muted, margin:0 }}>{calYear}</p>
            </div>
            <button onClick={() => setCalDate(new Date(calYear, calMonth + 1, 1))} style={{ width:'28px', height:'28px', display:'flex', alignItems:'center', justifyContent:'center', background:C.card, border:'1px solid '+C.border, borderRadius:'0.5rem', color:C.sec, cursor:'pointer' }}><ChevronRight size={14} /></button>
          </div>
          <div style={{ display:'grid', gridTemplateColumns:'repeat(7,1fr)', gap:'2px', marginBottom:'3px' }}>
            {DAY_ABBR.map(d => <div key={d} style={{ textAlign:'center', fontSize:'0.55rem', fontWeight:700, color:C.muted }}>{d}</div>)}
          </div>
          <div style={{ display:'grid', gridTemplateColumns:'repeat(7,1fr)', gap:'2px' }}>
            {calCells.map((cell, i) => {
              const cellStr = toDateStr(new Date(calYear, calMonth, cell.day))
              const isT = cell.cur && cellStr === todayStr
              const inWeek = cell.cur && isInCurrentWeek(cell.day)
              return (
                <button key={i} onClick={() => cell.cur && jumpToWeek(cell.day)} style={{ aspectRatio:'1', display:'flex', alignItems:'center', justifyContent:'center', borderRadius:'0.375rem', border:'1px solid '+(isT?C.cyan:inWeek?'rgba(0,212,255,0.2)':'transparent'), background:isT?'rgba(0,212,255,0.12)':inWeek?'rgba(0,212,255,0.05)':'transparent', cursor:cell.cur?'pointer':'default', fontFamily:'inherit', padding:0 }}>
                  <span style={{ fontSize:'0.7rem', fontWeight:isT||inWeek?700:400, color:!cell.cur?C.muted:isT?C.cyan:inWeek?'rgba(0,212,255,0.8)':C.text }}>{cell.day}</span>
                </button>
              )
            })}
          </div>
          <button onClick={() => { setCalDate(new Date(today.getFullYear(), today.getMonth(), 1)); setWeekStart(viewDays <= 1 ? today : addDays(today, -1)) }}
            style={{ marginTop:'0.75rem', width:'100%', padding:'0.4rem', background:'transparent', border:'1px solid '+C.border, borderRadius:'0.5rem', color:C.sec, cursor:'pointer', fontFamily:'inherit', fontSize:'0.75rem' }}>Today</button>

          <div style={{ marginTop:'1.25rem', display:'flex', flexDirection:'column', gap:'0.4rem' }}>
            <p style={{ fontSize:'0.6rem', fontWeight:700, letterSpacing:'0.08em', textTransform:'uppercase', color:C.muted, margin:0 }}>Task Types</p>
            {([['Flow',C.cyan],['Personal',C.purple],['Admin',C.teal],['Quick Task',C.amber]] as [string,string][]).map(([label,color]) => (
              <div key={label} style={{ display:'flex', alignItems:'center', gap:'0.4rem' }}>
                <div style={{ width:'8px', height:'8px', borderRadius:'2px', background:color, flexShrink:0 }} />
                <span style={{ fontSize:'0.7rem', color:C.sec }}>{label}</span>
              </div>
            ))}
            <div style={{ marginTop:'0.5rem', padding:'0.6rem', background:C.card, border:'1px solid '+C.border, borderRadius:'0.5rem' }}>
              <p style={{ fontSize:'0.65rem', color:C.muted, margin:0, lineHeight:1.5 }}>Max <strong style={{ color:C.cyan }}>2 Flow</strong> per day. Drag tasks between columns to reschedule.</p>
            </div>
          </div>

          <div style={{ marginTop:'1.25rem' }}>
            <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:'0.5rem' }}>
              <p style={{ fontSize:'0.6rem', fontWeight:700, letterSpacing:'0.08em', textTransform:'uppercase', color:C.muted, margin:0 }}>Habits &amp; Blocks</p>
              <button onClick={() => openHabitForm(null)} style={{ fontSize:'0.65rem', color:C.green, background:'none', border:'none', cursor:'pointer', fontFamily:'inherit', fontWeight:700 }}>+ Add</button>
            </div>
            {habits.length === 0 ? (
              <p style={{ fontSize:'0.68rem', color:C.muted, lineHeight:1.5, margin:0 }}>No habits yet. Add recurring blocks like Gym, Walk, or Reading.</p>
            ) : (
              <div style={{ display:'flex', flexDirection:'column', gap:'0.25rem' }}>
                {habits.map(h => (
                  <button key={h.id} onClick={() => openHabitForm(h)} style={{ display:'flex', alignItems:'center', gap:'0.4rem', padding:'0.3rem 0.4rem', background:'transparent', border:'1px solid '+C.border, borderRadius:'0.375rem', cursor:'pointer', fontFamily:'inherit', textAlign:'left' }}>
                    <div style={{ width:'8px', height:'8px', borderRadius:'2px', background:h.color, flexShrink:0 }} />
                    {h.emoji && <span style={{ fontSize:'0.8rem', lineHeight:1 }}>{h.emoji}</span>}
                    <span style={{ fontSize:'0.7rem', color:C.sec, flex:1, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{h.title}</span>
                    <span style={{ fontSize:'0.58rem', color:C.muted }}>{h.days.length}d/wk</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div style={{ marginTop:'1.25rem' }}>
            <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:'0.5rem' }}>
              <p style={{ fontSize:'0.6rem', fontWeight:700, letterSpacing:'0.08em', textTransform:'uppercase', color:C.muted, margin:0 }}>Reminders</p>
              <button onClick={() => openReminderForm(null)} style={{ fontSize:'0.65rem', color:C.green, background:'none', border:'none', cursor:'pointer', fontFamily:'inherit', fontWeight:700 }}>+ Add</button>
            </div>
            {reminders.length === 0 ? (
              <p style={{ fontSize:'0.68rem', color:C.muted, lineHeight:1.5, margin:0 }}>No reminders. Add recurring reminders like Bills, Reviews, or Calls.</p>
            ) : (
              <div style={{ display:'flex', flexDirection:'column', gap:'0.25rem' }}>
                {reminders.map(r => (
                  <button key={r.id} onClick={() => openReminderForm(r)} style={{ display:'flex', alignItems:'center', gap:'0.4rem', padding:'0.3rem 0.4rem', background:'transparent', border:'1px solid '+C.border, borderRadius:'0.375rem', cursor:'pointer', fontFamily:'inherit', textAlign:'left' }}>
                    <Bell size={8} color={r.color} />
                    {r.emoji && <span style={{ fontSize:'0.8rem', lineHeight:1 }}>{r.emoji}</span>}
                    <span style={{ fontSize:'0.7rem', color:C.sec, flex:1, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{r.title}</span>
                    <span style={{ fontSize:'0.55rem', color:C.muted, flexShrink:0 }}>{describeRecurrence(r.recurrence).split(' ').slice(0,2).join(' ')}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

        </div>

        {/* Reminders table */}
        {calTab === 'reminders' && (
          <div style={{ flex:1, display:'flex', flexDirection:'column', overflow:'auto', padding:'1.5rem' }}>
            <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:'1.25rem' }}>
              <div>
                <h2 style={{ margin:0, fontSize:'1.1rem', fontWeight:800, color:C.text }}>All Reminders</h2>
                <p style={{ margin:'0.2rem 0 0', fontSize:'0.75rem', color:C.muted }}>{reminders.length} reminder{reminders.length !== 1 ? 's' : ''} active</p>
              </div>
              <button onClick={() => openReminderForm(null)} style={{ display:'flex', alignItems:'center', gap:'0.4rem', padding:'0.5rem 1rem', background:'rgba(0,255,136,0.08)', border:'1px solid rgba(0,255,136,0.25)', borderRadius:'0.75rem', color:C.green, cursor:'pointer', fontFamily:'inherit', fontSize:'0.8rem', fontWeight:700 }}>
                <Bell size={13} />New Reminder
              </button>
            </div>
            {reminders.length === 0 ? (
              <div style={{ flex:1, display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', gap:'0.75rem', opacity:0.5 }}>
                <Bell size={40} color={C.muted} />
                <p style={{ color:C.muted, fontSize:'0.9rem', margin:0 }}>No reminders yet</p>
                <button onClick={() => openReminderForm(null)} style={{ padding:'0.5rem 1.25rem', background:C.surface, border:'1px solid '+C.border, borderRadius:'0.625rem', color:C.sec, cursor:'pointer', fontFamily:'inherit', fontSize:'0.8rem' }}>Create your first reminder</button>
              </div>
            ) : (
              <div style={{ overflowX:'auto' }}>
                <table style={{ width:'100%', borderCollapse:'collapse', fontSize:'0.8rem' }}>
                  <thead>
                    <tr style={{ borderBottom:'1px solid '+C.border }}>
                      {['','Title','Recurrence','Start Date','Time','Next occurrence',''].map((h,i) => (
                        <th key={i} style={{ textAlign:'left', padding:'0.5rem 0.75rem', fontSize:'0.6rem', fontWeight:700, letterSpacing:'0.08em', textTransform:'uppercase', color:C.muted, whiteSpace:'nowrap' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {reminders.map(r => {
                      // Find next occurrence in next 365 days
                      let nextDate = ''
                      for (let i = 0; i <= 365; i++) {
                        const d = toDateStr(addDays(today, i))
                        if (reminderOccursOn(r, d)) { nextDate = d; break }
                      }
                      const fmtD = (s: string) => s ? new Date(s+'T12:00:00').toLocaleDateString('en-GB', { weekday:'short', day:'numeric', month:'short', year:'numeric' }) : '—'
                      const nextDiff = nextDate ? Math.round((new Date(nextDate+'T12:00:00').getTime() - today.getTime()) / 86400000) : null
                      const nextLabel = nextDiff === 0 ? 'Today' : nextDiff === 1 ? 'Tomorrow' : nextDiff !== null ? 'in ' + nextDiff + 'd' : '—'
                      return (
                        <tr key={r.id} style={{ borderBottom:'1px solid '+C.border+'66', cursor:'pointer', transition:'background 0.1s' }}
                          onClick={() => openReminderForm(r)}
                          onMouseEnter={e => (e.currentTarget as HTMLElement).style.background = C.card}
                          onMouseLeave={e => (e.currentTarget as HTMLElement).style.background = 'transparent'}>
                          <td style={{ padding:'0.625rem 0.75rem', width:'32px' }}>
                            <div style={{ width:'10px', height:'10px', borderRadius:'50%', background:r.color }} />
                          </td>
                          <td style={{ padding:'0.625rem 0.75rem' }}>
                            <div style={{ display:'flex', alignItems:'center', gap:'0.4rem' }}>
                              {r.emoji && <span style={{ fontSize:'1rem' }}>{r.emoji}</span>}
                              <span style={{ fontWeight:700, color:C.text }}>{r.title}</span>
                            </div>
                          </td>
                          <td style={{ padding:'0.625rem 0.75rem', color:r.color, fontWeight:600 }}>{describeRecurrence(r.recurrence)}</td>
                          <td style={{ padding:'0.625rem 0.75rem', color:C.sec }}>{fmtD(r.startDate)}</td>
                          <td style={{ padding:'0.625rem 0.75rem', color:C.muted }}>{r.timeLabel || '—'}</td>
                          <td style={{ padding:'0.625rem 0.75rem' }}>
                            <span style={{ color: nextDiff === 0 ? C.green : nextDiff === 1 ? C.cyan : C.sec, fontWeight:600 }}>{nextLabel}</span>
                            {nextDate && nextDate !== toDateStr(today) && <span style={{ fontSize:'0.7rem', color:C.muted, marginLeft:'0.4rem' }}>{fmtD(nextDate)}</span>}
                          </td>
                          <td style={{ padding:'0.625rem 0.5rem' }}>
                            <button onClick={e => { e.stopPropagation(); deleteReminder(r.id) }} style={{ background:'none', border:'none', color:C.muted, cursor:'pointer', padding:'2px', display:'flex', alignItems:'center' }}><Trash2 size={13} /></button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Week grid */}
        {calTab === 'calendar' && <div style={{ flex:1, display:'flex', flexDirection:'column', overflow:'hidden' }}>
          <div style={{ display:'flex', alignItems:'center', gap:'0.75rem', padding:'0.75rem 1rem', borderBottom:'1px solid '+C.border, flexShrink:0, flexWrap:'wrap' }}>
            <button onClick={() => setWeekStart(w => addDays(w, -viewDays))} title={`Back ${viewDays} day${viewDays===1?'':'s'}`} style={{ flexShrink:0, width:'32px', height:'32px', display:'flex', alignItems:'center', justifyContent:'center', background:C.card, border:'1px solid '+C.border, borderRadius:'0.5rem', color:C.sec, cursor:'pointer' }}><ChevronsLeft size={16} /></button>
            <button onClick={() => setWeekStart(w => addDays(w, -1))} title="Back 1 day" style={{ flexShrink:0, width:'26px', height:'32px', display:'flex', alignItems:'center', justifyContent:'center', background:'transparent', border:'none', color:C.muted, cursor:'pointer' }}><ChevronLeft size={14} /></button>
            <button onClick={() => setWeekStart(viewDays <= 1 ? today : addDays(today, -1))} title="Jump back to today (shown as the second column)"
              style={{ flexShrink:0, height:'32px', padding:'0 0.8rem', borderRadius:'0.5rem', cursor:'pointer', fontFamily:'inherit', fontSize:'0.75rem', fontWeight:700,
                background: weekDates.includes(todayStr) ? C.card : C.cyan, border:'1px solid '+(weekDates.includes(todayStr) ? C.border : C.cyan), color: weekDates.includes(todayStr) ? C.sec : '#000' }}>Today</button>
            <span style={{ fontWeight:700, fontSize:'0.9rem', color:C.text, flex:'1 1 auto', minWidth:'8rem', textAlign:'center', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{fmtWeekRange(weekStart, viewDays)}</span>
            <button onClick={() => setWeekStart(w => addDays(w, 1))} title="Forward 1 day" style={{ flexShrink:0, width:'26px', height:'32px', display:'flex', alignItems:'center', justifyContent:'center', background:'transparent', border:'none', color:C.muted, cursor:'pointer' }}><ChevronRight size={14} /></button>
            <button onClick={() => setWeekStart(w => addDays(w, viewDays))} title={`Forward ${viewDays} day${viewDays===1?'':'s'}`} style={{ flexShrink:0, width:'32px', height:'32px', display:'flex', alignItems:'center', justifyContent:'center', background:C.card, border:'1px solid '+C.border, borderRadius:'0.5rem', color:C.sec, cursor:'pointer' }}><ChevronsRight size={16} /></button>
            <div style={{ flexShrink:0, display:'flex', gap:'2px', background:C.card, border:'1px solid '+C.border, borderRadius:'0.5rem', padding:'2px' }}>
              {[1,2,3,4,5,6,7].map(n => (
                <button key={n} onClick={() => { setViewDays(n); setWeekStart(ws => { const span = Math.max(viewDays, n), t = today.getTime(); return t >= ws.getTime() - 43200000 && t <= addDays(ws, span).getTime() ? (n <= 1 ? today : addDays(today, -1)) : ws }) }} title={n + ' day' + (n===1?'':'s')} style={{ width:'22px', height:'24px', display:'flex', alignItems:'center', justifyContent:'center', background:viewDays===n?C.cyan:'transparent', border:'none', borderRadius:'0.35rem', color:viewDays===n?'#000':C.sec, cursor:'pointer', fontFamily:'inherit', fontSize:'0.68rem', fontWeight:700 }}>{n}</button>
              ))}
            </div>
            <div style={{ flexShrink:0, display:'flex', gap:'2px', background:C.card, border:'1px solid '+C.border, borderRadius:'0.5rem', padding:'2px' }}>
              {(['list','timeline'] as const).map(m => (
                <button key={m} onClick={() => setDayViewMode(m)} style={{ padding:'0.3rem 0.6rem', background:dayViewMode===m?C.cyan:'transparent', border:'none', borderRadius:'0.35rem', color:dayViewMode===m?'#000':C.sec, cursor:'pointer', fontFamily:'inherit', fontSize:'0.68rem', fontWeight:700, textTransform:'capitalize' }}>{m}</button>
              ))}
            </div>
            <div style={{ position:'relative', flex:'0 1 15rem', minWidth:'9rem', marginLeft:'auto' }}>
              <input value={searchQ} onChange={e => setSearchQ(e.target.value)} placeholder="Search calendar…" aria-label="Search calendar"
                onKeyDown={e => { if (e.key === 'Escape') setSearchQ('') }}
                style={{ width:'100%', boxSizing:'border-box', height:'32px', background:C.card, border:'1px solid '+C.border, borderRadius:'0.5rem', color:C.text, fontFamily:'inherit', fontSize:'0.78rem', padding:'0 1.6rem 0 0.7rem', outline:'none' }} />
              {searchQ && <button onClick={() => setSearchQ('')} aria-label="Clear search" style={{ position:'absolute', right:'0.4rem', top:'50%', transform:'translateY(-50%)', background:'none', border:'none', color:C.muted, cursor:'pointer', fontSize:'1rem', lineHeight:1 }}>&times;</button>}
              {searchHits !== null && (
                <div style={{ position:'absolute', top:'36px', right:0, width:'min(26rem, 92vw)', maxHeight:'60vh', overflowY:'auto', zIndex:60, background:C.card, border:'1px solid '+C.border, borderRadius:'0.6rem', boxShadow:'0 10px 30px rgba(0,0,0,0.5)', padding:'0.3rem' }}>
                  {searchHits.length === 0 && <p style={{ margin:'0.6rem', fontSize:'0.76rem', color:C.muted }}>Nothing found for &ldquo;{searchQ.trim()}&rdquo;.</p>}
                  {searchHits.map(h => (
                    <button key={h.key} disabled={!h.date}
                      onClick={() => { if (h.date) { setWeekStart(addDays(new Date(h.date + 'T12:00:00'), -1)); setSearchQ('') } }}
                      title={h.date ? 'Jump to ' + h.date : 'Repeats on certain days (no single date)'}
                      style={{ display:'flex', alignItems:'flex-start', gap:'0.55rem', width:'100%', textAlign:'left', padding:'0.4rem 0.5rem', background:'transparent', border:'none', borderRadius:'0.4rem', cursor:h.date?'pointer':'default', fontFamily:'inherit' }}>
                      <span style={{ flexShrink:0, marginTop:'2px', fontSize:'0.55rem', fontWeight:800, letterSpacing:'0.06em', textTransform:'uppercase', color:h.color, width:'3.6rem' }}>{h.kind}</span>
                      <span style={{ flex:1, minWidth:0 }}>
                        <span style={{ display:'block', fontSize:'0.78rem', color:C.text, overflowWrap:'anywhere', lineHeight:1.3 }}>{h.title}</span>
                        <span style={{ display:'block', fontSize:'0.64rem', color:C.muted }}>{h.sub}</span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            {dayViewMode === 'timeline' && (
              <div style={{ display:'flex', alignItems:'center', gap:'2px', background:C.card, border:'1px solid '+C.border, borderRadius:'0.5rem', padding:'2px' }}>
                <button onClick={() => setTlZoomIdx(i => Math.max(0, i - 1))} disabled={tlZoomIdx === 0} title="Zoom out — see more of the day at once" style={{ width:'24px', height:'24px', display:'flex', alignItems:'center', justifyContent:'center', background:'transparent', border:'none', borderRadius:'0.35rem', color:tlZoomIdx===0?C.muted:C.sec, cursor:tlZoomIdx===0?'not-allowed':'pointer', opacity:tlZoomIdx===0?0.4:1 }}><ZoomOut size={13} /></button>
                <span style={{ fontSize:'0.62rem', color:C.muted, width:'2.2rem', textAlign:'center' }}>{Math.round(tlPxPerMin * 60)}px/hr</span>
                <button onClick={() => setTlZoomIdx(i => Math.min(TL_ZOOM_LEVELS.length - 1, i + 1))} disabled={tlZoomIdx === TL_ZOOM_LEVELS.length - 1} title="Zoom in — space out the next hour" style={{ width:'24px', height:'24px', display:'flex', alignItems:'center', justifyContent:'center', background:'transparent', border:'none', borderRadius:'0.35rem', color:tlZoomIdx===TL_ZOOM_LEVELS.length-1?C.muted:C.sec, cursor:tlZoomIdx===TL_ZOOM_LEVELS.length-1?'not-allowed':'pointer', opacity:tlZoomIdx===TL_ZOOM_LEVELS.length-1?0.4:1 }}><ZoomIn size={13} /></button>
              </div>
            )}
          </div>

          {dayViewMode === 'list' ? (
          <div style={{ flex:1, display:'flex', overflow:'auto', padding:'0.75rem', gap:'0.5rem' }}>
            {weekDates.map(date => {
              const tasks = weekTasks[date] ?? []
              const flowTasks = tasks.filter(t => t.task_type === 'Flow')
              const personalTasks = tasks.filter(t => t.task_type === 'Personal')
              const otherTasks = tasks.filter(t => t.task_type !== 'Flow' && t.task_type !== 'Personal')
              const dow = new Date(date+'T12:00:00').getDay()
              const dayName = DAY_ABBR[dow]
              const dayNum = parseInt(date.split('-')[2])
              const isToday = date === todayStr
              const isPast = date < todayStr
              const isWeekend = dow === 0 || dow === 6
              const hasOverflow = flowTasks.length > 2
              const isDragOver = dragOverDate === date
              return (
                <div key={date}
                  onDragOver={e => handleDragOver(e, date)}
                  onDragLeave={() => setDragOverDate(null)}
                  onDrop={e => handleDrop(e, date)}
                  style={{ flex:'1 1 140px', minWidth:'140px', display:'flex', flexDirection:'column', borderRadius:'0.75rem', border:'1px solid '+(isDragOver?C.cyan:isToday?'rgba(0,212,255,0.25)':C.border), padding:'0.625rem', background:isDragOver?'rgba(0,212,255,0.04)':isWeekend?'rgba(255,255,255,0.01)':'transparent', opacity:isPast && !isDragOver?0.6:1, transition:'border-color 0.15s, background 0.15s, opacity 0.15s' }}>
                  <div
                    style={{ position:'sticky', top:'-0.625rem', zIndex:5, background:C.bg, margin:'-0.625rem -0.625rem 0.5rem', padding:'0.625rem 0.625rem 0.5rem', textAlign:'center', borderBottom:'1px solid '+C.border, borderRadius:'0.75rem 0.75rem 0 0', transition:'border-color 0.2s' }}>
                    <p style={{ fontSize:'0.6rem', fontWeight:700, letterSpacing:'0.1em', textTransform:'uppercase', margin:'0 0 0.1rem', color:isToday?C.cyan:isWeekend?C.muted:C.sec }}>{dayName}</p>
                    <div style={{ display:'flex', alignItems:'center', justifyContent:'center', gap:'0.25rem' }}>
                      <p style={{ fontSize:'1.25rem', fontWeight:900, margin:0, color:isToday?C.cyan:isWeekend?C.sec:C.text }}>{dayNum}</p>
                      <button onClick={e => { e.stopPropagation(); setAddingFor(date) }} style={{ background:'none', border:'none', color:C.muted, cursor:'pointer', padding:'2px', display:'flex', alignItems:'center', lineHeight:1, marginTop:'2px' }}>
                        <Plus size={11} />
                      </button>
                    </div>
                    {isToday && <div style={{ width:'6px', height:'6px', borderRadius:'50%', background:C.cyan, margin:'0.15rem auto 0' }} />}
                  </div>

                  {reminders.filter(r => reminderOccursOn(r, date)).length > 0 && (
                    <div style={{ marginBottom:'0.4rem', display:'flex', flexDirection:'column', gap:'0.18rem' }}>
                      {reminders.filter(r => reminderOccursOn(r, date)).map(r => (
                        <div key={r.id} onClick={() => openReminderForm(r)}
                          onMouseEnter={e => showTip(e, r.color, (r.emoji ? r.emoji + ' ' : '') + r.title, [describeRecurrence(r.recurrence) + (r.timeLabel ? ' - ' + r.timeLabel : '')])}
                          onMouseLeave={hideTip}
                          style={{ display:'flex', alignItems:'center', gap:'0.3rem', padding:'0.18rem 0.35rem', borderRadius:'0.3rem', background:r.color+'18', border:'1px solid '+r.color+'45', cursor:'pointer' }}>
                          <Bell size={8} color={r.color} style={{ flexShrink:0 }} />
                          {r.emoji && <span style={{ fontSize:'0.72rem', lineHeight:1, flexShrink:0 }}>{r.emoji}</span>}
                          <span style={{ fontSize:'0.6rem', fontWeight:600, color:r.color, flex:1, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{r.title}</span>
                          {r.timeLabel && <span style={{ fontSize:'0.52rem', color:r.color, opacity:0.7, flexShrink:0 }}>{r.timeLabel}</span>}
                        </div>
                      ))}
                    </div>
                  )}

                  {habits.filter(h => h.days.includes(dow)).length > 0 && (
                    <div style={{ marginBottom:'0.5rem', display:'flex', flexDirection:'column', gap:'0.2rem' }}>
                      {habits.filter(h => h.days.includes(dow)).map(h => (
                        <div key={h.id}
                          onMouseEnter={e => showTip(e, h.color, (h.emoji ? h.emoji + ' ' : '') + h.title, [h.days.map(d => DAY_ABBR[d]).join(', ') + (h.timeLabel ? ' - ' + h.timeLabel : '')])}
                          onMouseLeave={hideTip}
                          style={{ display:'flex', alignItems:'center', gap:'0.3rem', padding:'0.2rem 0.4rem', borderRadius:'0.375rem', background:h.color+'20', border:'1px solid '+h.color+'50' }}>
                          {h.emoji && <span style={{ fontSize:'0.8rem', lineHeight:1, flexShrink:0 }}>{h.emoji}</span>}
                          <span style={{ fontSize:'0.63rem', fontWeight:600, color:h.color, flex:1, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{h.title}</span>
                          {h.timeLabel && <span style={{ fontSize:'0.55rem', color:h.color, opacity:0.7, flexShrink:0 }}>{h.timeLabel}</span>}
                        </div>
                      ))}
                    </div>
                  )}

                  <div style={{ marginBottom:'0.625rem' }}>
                    <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:'0.3rem' }}>
                      <p style={{ fontSize:'0.58rem', fontWeight:700, letterSpacing:'0.08em', textTransform:'uppercase', color:C.cyan, margin:0 }}>Flow</p>
                      <span style={{ fontSize:'0.58rem', fontWeight:700, color:hasOverflow?C.red:flowTasks.length===2?C.amber:C.muted }}>{Math.min(flowTasks.length,2)}/2{hasOverflow?' !':''}</span>
                    </div>
                    {flowTasks.slice(0,2).map(t => (
                      <TaskCard key={t.id} task={t} onComplete={id => handleComplete(id,date)} onDelete={id => handleDelete(id,date)} onDragStart={handleDragStart} onEdit={openEdit} onReschedule={t => handleReschedule(t, date)} onHover={handleTaskHover} onHoverEnd={hideTip} />
                    ))}
                    {flowTasks.length === 0 && (
                      <div style={{ height:'36px', border:'1px dashed rgba(0,212,255,0.2)', borderRadius:'0.5rem', display:'flex', alignItems:'center', justifyContent:'center' }}>
                        <span style={{ fontSize:'0.6rem', color:C.muted }}>empty</span>
                      </div>
                    )}
                    {hasOverflow && <p style={{ fontSize:'0.6rem', color:C.red, margin:'0.2rem 0 0', textAlign:'center' }}>+{flowTasks.length-2} overflow</p>}
                  </div>

                  {otherTasks.length > 0 && (
                    <div style={{ marginBottom:'0.625rem' }}>
                      <p style={{ fontSize:'0.58rem', fontWeight:700, letterSpacing:'0.08em', textTransform:'uppercase', color:C.amber, margin:'0 0 0.3rem' }}>Tasks</p>
                      {otherTasks.map(t => (<TaskCard key={t.id} task={t} onComplete={id => handleComplete(id,date)} onDelete={id => handleDelete(id,date)} onDragStart={handleDragStart} onEdit={openEdit} onReschedule={t => handleReschedule(t, date)} onHover={handleTaskHover} onHoverEnd={hideTip} />))}
                    </div>
                  )}

                  <div style={{ borderTop:'1px solid rgba(139,92,246,0.2)', paddingTop:'0.5rem', marginTop:'auto' }}>
                    <p style={{ fontSize:'0.58rem', fontWeight:700, letterSpacing:'0.08em', textTransform:'uppercase', color:C.purple, margin:'0 0 0.3rem' }}>Evening</p>
                    {personalTasks.map(t => (<TaskCard key={t.id} task={t} onComplete={id => handleComplete(id,date)} onDelete={id => handleDelete(id,date)} onDragStart={handleDragStart} onEdit={openEdit} onReschedule={t => handleReschedule(t, date)} onHover={handleTaskHover} onHoverEnd={hideTip} />))}
                    {personalTasks.length === 0 && (
                      <div style={{ height:'32px', border:'1px dashed rgba(139,92,246,0.2)', borderRadius:'0.5rem', display:'flex', alignItems:'center', justifyContent:'center' }}>
                        <span style={{ fontSize:'0.6rem', color:C.muted }}>personal tasks</span>
                      </div>
                    )}
                  </div>

                  {addingFor === date ? (
                    <QuickAdd date={date} onSave={(title,type) => handleAddTask(date,title,type)} onClose={() => setAddingFor(null)} />
                  ) : (
                    <button onClick={() => setAddingFor(date)} style={{ display:'flex', alignItems:'center', justifyContent:'center', gap:'0.2rem', marginTop:'0.5rem', padding:'0.3rem', width:'100%', background:'transparent', border:'1px dashed '+C.border, borderRadius:'0.5rem', color:C.muted, cursor:'pointer', fontFamily:'inherit', fontSize:'0.65rem' }}>
                      <Plus size={10} />Add task
                    </button>
                  )}
                </div>
              )
            })}
          </div>
          ) : (
          <div ref={tlScrollRef} style={{ flex:1, display:'flex', overflow:'auto', padding:'0.75rem', gap:'0.5rem', alignItems:'flex-start' }}>
            {weekDates.map(date => {
              const tasks = weekTasks[date] ?? []
              const dow = new Date(date+'T12:00:00').getDay()
              const dateReminders = reminders.filter(r => reminderOccursOn(r, date))
              const dateHabits = habits.filter(h => h.days.includes(dow))
              return (
                <TimelineDay
                  key={date}
                  date={date}
                  tasks={tasks}
                  reminders={dateReminders}
                  habits={dateHabits}
                  gcal={[...(gcalByDate[date] ?? []), ...(layerByDate[date] ?? [])]}
                  onCommitGcal={commitGcalTime}
                  onOpenGcal={setEditingGcal}
                  isToday={date === todayStr}
                  isPast={date < todayStr}
                  pxPerMin={tlPxPerMin}
                  onCommitTask={commitTaskTime}
                  onCommitReminder={commitReminderTime}
                  onCommitHabit={commitHabitTime}
                  onMoveItemDay={onMoveItemDay}
                  onOpenTask={openEdit}
                  onOpenReminder={openReminderForm}
                  onOpenHabit={openHabitForm}
                  onHoverTask={handleTaskHover}
                  onHoverGeneric={showTip}
                  onHoverEnd={hideTip}
                  onCreateAt={openCreateAt}
                  tickedKeys={ticks.filter(x => x.startsWith(date + '|')).map(x => x.slice(11))}
                  onTick={key => toggleTick(date, key)}
                  onTickTask={t => handleComplete(t.id, date)}
                  onOrganise={organiseDay}
                />
              )
            })}
          </div>
          )}
        </div>}
      </div>

      {/* Organise modal */}
      {<OrganiseModal orgPlan={orgPlan} setOrgPlan={setOrgPlan} handleApply={handleApply} applying={applying} />}

      {<OverdueModal overduePlan={overduePlan} setOverduePlan={setOverduePlan} selectAllOverdue={selectAllOverdue} todayStr={todayStr} toggleOverdueMove={toggleOverdueMove} handleApplyOverdue={handleApplyOverdue} applying={applying} />}

      {/* Weighted daily plan modal */}
      {<PlanModal showPlanModal={showPlanModal} setShowPlanModal={setShowPlanModal} planDate={planDate} setPlanDate={setPlanDate} planSettings={planSettings} setPlanSettings={setPlanSettings} savePlanSettings={savePlanSettings} planResult={planResult} runGeneratePlan={runGeneratePlan} planGenerating={planGenerating} />}

      {/* Recommend for Tomorrow — review then commit + auto time-block */}
      {<RecommendModal showRecModal={showRecModal} setShowRecModal={setShowRecModal} setRecCandidates={setRecCandidates} openRecommendModal={openRecommendModal} recDateChoice={recDateChoice} recDate={recDate} recLoading={recLoading} recCandidates={recCandidates} selectAllRec={selectAllRec} toggleRecCandidate={toggleRecCandidate} recResult={recResult} confirmRecommend={confirmRecommend} recCommitting={recCommitting} />}

      {/* Edit task modal */}
      {<EditTaskModal editingTask={editingTask} closeEditModal={closeEditModal} isCreatingTask={isCreatingTask} editTitle={editTitle} setEditTitle={setEditTitle} handleSaveEdit={handleSaveEdit} setEditType={setEditType} editType={editType} editDueDate={editDueDate} setEditDueDate={setEditDueDate} editStartTime={editStartTime} setEditStartTime={setEditStartTime} editDurationMin={editDurationMin} setEditDurationMin={setEditDurationMin} editStatus={editStatus} setEditStatus={setEditStatus} setEditUrgency={setEditUrgency} editUrgency={editUrgency} setEditIsFrog={setEditIsFrog} editIsFrog={editIsFrog} handleDeleteFromEdit={handleDeleteFromEdit} savingEdit={savingEdit} editAlertMin={editAlertMin} setEditAlertMin={setEditAlertMin} editLink={editLink} setEditLink={setEditLink} />}

      {/* Habit form modal */}
      {<HabitModal showHabitModal={showHabitModal} setShowHabitModal={setShowHabitModal} setEditingHabit={setEditingHabit} editingHabit={editingHabit} habitDraft={habitDraft} setHabitDraft={setHabitDraft} deleteHabit={deleteHabit} saveHabit={saveHabit} />}

      {/* Reminder form modal */}
      {<ReminderModal showReminderModal={showReminderModal} setShowReminderModal={setShowReminderModal} setEditingReminder={setEditingReminder} reminderDraft={reminderDraft} editingReminder={editingReminder} setReminderDraft={setReminderDraft} saveReminder={saveReminder} deleteReminder={deleteReminder} />}

      {openLayer && (() => {
        const info = layerList.find(l => l.id === openLayer)
        const evs = openLayerEvents
        const groups: Record<string, GEvent[]> = {}
        for (const e of evs ?? []) (groups[e.date.slice(0, 7)] ??= []).push(e)
        return (
          <aside style={{ position:'fixed', top:0, right:0, bottom:0, width:'320px', maxWidth:'92vw', zIndex:45, background:C.card, borderLeft:'1px solid '+C.border, display:'flex', flexDirection:'column', boxShadow:'-8px 0 24px rgba(0,0,0,0.4)' }}>
            <div style={{ display:'flex', alignItems:'center', gap:'0.5rem', padding:'0.85rem 1rem', borderBottom:'1px solid '+C.border }}>
              <span style={{ width:10, height:10, borderRadius:'50%', background:info?.color ?? C.cyan }} />
              <span style={{ flex:1, fontWeight:800, fontSize:'0.9rem', color:C.text }}>{info?.name ?? 'Layer'}</span>
              <span style={{ fontSize:'0.65rem', color:C.muted }}>{evs ? evs.length + ' coming up' : ''}</span>
              <button onClick={() => setOpenLayer(null)} aria-label="Close" style={{ background:'none', border:'none', color:C.sec, cursor:'pointer', fontSize:'1.2rem', lineHeight:1 }}>&times;</button>
            </div>
            <div style={{ flex:1, overflowY:'auto', padding:'0.5rem 0.75rem 1rem' }}>
              {evs === null && <p style={{ color:C.muted, fontSize:'0.78rem' }}>Loading…</p>}
              {evs && evs.length === 0 && <p style={{ color:C.muted, fontSize:'0.78rem' }}>{layerErrs[openLayer] ?? 'Nothing coming up in the next 2 years.'}</p>}
              {Object.entries(groups).map(([ym, list]) => (
                <div key={ym}>
                  <p style={{ margin:'0.8rem 0 0.3rem', fontSize:'0.6rem', fontWeight:800, letterSpacing:'0.1em', textTransform:'uppercase', color:C.muted }}>
                    {new Date(ym + '-01T12:00:00').toLocaleDateString('en-GB', { month:'long', year:'numeric' })}
                  </p>
                  {list.map(e => (
                    <button key={e.id} onClick={() => setWeekStart(viewDays <= 1 ? new Date(e.date + 'T12:00:00') : addDays(new Date(e.date + 'T12:00:00'), -1))} title="Jump to this day"
                      style={{ display:'flex', gap:'0.6rem', width:'100%', textAlign:'left', padding:'0.4rem 0.45rem', marginBottom:'0.15rem', background:'transparent', border:'1px solid transparent', borderRadius:'0.5rem', cursor:'pointer', fontFamily:'inherit' }}>
                      <span style={{ flexShrink:0, width:'3.4rem', fontSize:'0.68rem', fontWeight:700, color:info?.color ?? C.cyan }}>
                        {new Date(e.date + 'T12:00:00').toLocaleDateString('en-GB', { weekday:'short', day:'numeric' })}
                        {!e.allDay && e.startMin !== null && <span style={{ display:'block', fontWeight:500, color:C.muted }}>{minutesToHHMM(e.startMin)}</span>}
                      </span>
                      <span style={{ flex:1, minWidth:0, fontSize:'0.76rem', color:C.text, lineHeight:1.3, overflowWrap:'anywhere' }}>{e.title}</span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          </aside>
        )
      })()}
      {orgToast && (
        <div style={{ position:'fixed', left:'50%', bottom:'1.2rem', transform:'translateX(-50%)', zIndex:80, display:'flex', alignItems:'center', gap:'0.8rem', padding:'0.6rem 0.9rem', background:C.card, border:'1px solid '+C.border, borderRadius:'0.7rem', boxShadow:'0 6px 24px #000a', fontSize:'0.82rem', color:C.text }}>
          <span>{orgToast.msg}</span>
          {orgToast.undo && <button onClick={undoOrganise} style={{ background:'transparent', border:'1px solid '+C.border, borderRadius:'0.4rem', color:C.cyan, fontWeight:700, cursor:'pointer', fontFamily:'inherit', padding:'0.2rem 0.6rem' }}>Undo</button>}
          <button onClick={() => setOrgToast(null)} style={{ background:'transparent', border:'none', color:C.muted, cursor:'pointer', fontSize:'1rem' }}>✕</button>
        </div>
      )}
      {diag && (
        <Modal onClose={() => setDiag(null)} maxWidth="34rem">
          <h2 style={{ margin:'0 0 0.8rem', fontSize:'1rem', fontWeight:800, color:C.text }}>Google connection check</h2>
          <pre style={{ margin:0, whiteSpace:'pre-wrap', overflowWrap:'anywhere', fontFamily:'inherit', fontSize:'0.78rem', color:C.sec, lineHeight:1.5 }}>{diag}</pre>
          <button onClick={pushAllToGoogle} disabled={syncingAll} style={{ marginTop:'1rem', padding:'0.5rem 1rem', background:GCAL_COLOR, border:'none', borderRadius:'0.5rem', color:'#001', fontWeight:800, cursor:'pointer', fontFamily:'inherit', fontSize:'0.78rem', opacity:syncingAll?0.6:1 }}>{syncingAll ? 'Pushing…' : 'Push all alerts to Google now'}</button>
          <button onClick={() => sendTestNotification()} style={{ marginTop:'1rem', marginLeft:'0.5rem', padding:'0.5rem 1rem', background:'transparent', border:'1px solid '+C.border, borderRadius:'0.5rem', color:C.text, fontWeight:800, cursor:'pointer', fontFamily:'inherit', fontSize:'0.78rem' }}>Send test notification</button>
          <button onClick={() => sendTestNotification('evening')} style={{ marginTop:'1rem', marginLeft:'0.5rem', padding:'0.5rem 1rem', background:'transparent', border:'1px solid '+C.border, borderRadius:'0.5rem', color:C.text, fontWeight:800, cursor:'pointer', fontFamily:'inherit', fontSize:'0.78rem' }}>Send tomorrow's summary</button>
          <button onClick={() => sendTestNotification('afternoon')} style={{ marginTop:'1rem', marginLeft:'0.5rem', padding:'0.5rem 1rem', background:'transparent', border:'1px solid '+C.border, borderRadius:'0.5rem', color:C.text, fontWeight:800, cursor:'pointer', fontFamily:'inherit', fontSize:'0.78rem' }}>Send afternoon summary</button>
          {testMsg && <p style={{ margin:'0.6rem 0 0', fontSize:'0.78rem', color:C.sec, overflowWrap:'anywhere', whiteSpace:'pre-wrap' }}>{testMsg}</p>}
          {syncMsgAll && <pre style={{ margin:'0.8rem 0 0', whiteSpace:'pre-wrap', overflowWrap:'anywhere', fontFamily:'inherit', fontSize:'0.76rem', color:C.green, lineHeight:1.5 }}>{syncMsgAll}</pre>}
        </Modal>
      )}
      {showBday && (
        <Modal onClose={() => setShowBday(false)} maxWidth="22rem">
          <h2 style={{ margin:'0 0 0.8rem', fontSize:'1rem', fontWeight:800, color:C.text }}>🎂 Add birthday</h2>
          <input autoFocus placeholder="Name" value={bdayName} onChange={e => setBdayName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') addBirthday() }}
            style={{ width:'100%', boxSizing:'border-box', background:C.surface, border:'1px solid '+C.border, borderRadius:'0.5rem', padding:'0.5rem 0.7rem', color:C.text, fontFamily:'inherit', fontSize:'0.85rem', outline:'none', marginBottom:'0.6rem' }} />
          <input type="date" value={bdayDate} onChange={e => setBdayDate(e.target.value)}
            style={{ width:'100%', boxSizing:'border-box', background:C.surface, border:'1px solid '+C.border, borderRadius:'0.5rem', padding:'0.5rem 0.7rem', color:C.text, fontFamily:'inherit', fontSize:'0.85rem', outline:'none', colorScheme:'dark' }} />
          <p style={{ margin:'0.4rem 0 0.9rem', fontSize:'0.68rem', color:C.muted }}>Pick any year (their birth year if you know it) &mdash; it repeats every year on that day.</p>
          <div style={{ display:'flex', justifyContent:'flex-end', gap:'0.5rem' }}>
            <button onClick={() => setShowBday(false)} style={{ padding:'0.5rem 0.9rem', background:'transparent', border:'1px solid '+C.border, borderRadius:'0.5rem', color:C.sec, cursor:'pointer', fontFamily:'inherit', fontSize:'0.8rem' }}>Cancel</button>
            <button onClick={addBirthday} disabled={!bdayName.trim() || !bdayDate} style={{ padding:'0.5rem 1.2rem', background:'#ec4899', border:'none', borderRadius:'0.5rem', color:'#fff', fontWeight:800, cursor:'pointer', fontFamily:'inherit', fontSize:'0.8rem', opacity:(!bdayName.trim() || !bdayDate)?0.5:1 }}>Save</button>
          </div>
        </Modal>
      )}
      {editingGcal && <GcalEventModal key={editingGcal.id} event={editingGcal} onSave={p => saveGcal(editingGcal, p)} onDelete={() => deleteGcal(editingGcal)} onImport={() => importGcal(editingGcal)} onClose={() => setEditingGcal(null)} />}

      {/* Hover tooltip — full schedule item, fixed-position so the day column's own overflow can't clip it */}
      {hoverTip && (
        <div style={{
          position:'fixed', left:hoverTip.x, top:hoverTip.y, transform:'translateY(-100%)',
          zIndex:80, maxWidth:'230px', padding:'0.5rem 0.65rem', borderRadius:'0.5rem',
          background:C.card, border:'1px solid '+hoverTip.color+'55', boxShadow:'0 8px 20px rgba(0,0,0,0.5)',
          pointerEvents:'none',
        }}>
          <p style={{ margin:'0 0 0.2rem', fontSize:'0.76rem', fontWeight:700, color:hoverTip.color, lineHeight:1.35, wordBreak:'break-word' }}>{hoverTip.title}</p>
          {hoverTip.lines.map((line, i) => (
            <p key={i} style={{ margin:'0.1rem 0 0', fontSize:'0.66rem', color:C.sec, lineHeight:1.4, wordBreak:'break-word' }}>{line}</p>
          ))}
        </div>
      )}

      <style>{`
        @keyframes spin{to{transform:rotate(360deg)}}
        ::-webkit-scrollbar{width:5px;height:5px}
        ::-webkit-scrollbar-track{background:transparent}
        ::-webkit-scrollbar-thumb{background:#2a2a3a;border-radius:10px}
        ::-webkit-scrollbar-thumb:hover{background:rgba(0,212,255,0.35)}
        *{scrollbar-width:thin;scrollbar-color:#2a2a3a transparent}
      `}</style>
    </main>
  )
}

export default function CalendarPage() {
  return <Suspense><CalendarPageInner/></Suspense>
}
