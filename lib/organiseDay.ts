import { type Task, hhmmToMinutes, minutesToHHMM, TL_DEFAULT_DURATION } from '@/lib/calendarUtils'

// "Organise" one day: give clear time blocks to the tasks that still need one. The tasks stay on that day.
//   Which tasks move:  not Done, and either no time yet, or (today only) a time that has already passed.
//   Which stay put:    tasks with a time still to come or in progress, plus `fixed` (calendar events, routines ...).
//   Today starts from NOW (rounded up to 15 min); other days from 08:00. Everything ends by 22:00.
//   Order: frogs, Flow, Quick Task, Admin, Personal. Flow/frogs aim for 09:00, Admin/Personal for 17:00, the rest midday.
const WIN_END = 22 * 60
const SNAP = 15

export type OrganiseResult = { plan: { task: Task; start: number; dur: number }[]; unplaced: number; moved: number }

export function planOrganise(opts: { date: string; todayStr: string; now: Date; tasks: Task[]; fixed: [number, number][] }): OrganiseResult {
  const { date, todayStr, now, tasks, fixed } = opts
  const isToday = date === todayStr
  const nowRaw = now.getHours() * 60 + now.getMinutes()
  const nowSnap = Math.ceil((nowRaw + 5) / SNAP) * SNAP
  const winStart = isToday ? nowSnap : 8 * 60
  const dur = (t: Task) => t.duration_min ?? (t.task_type === 'Flow' ? 60 : TL_DEFAULT_DURATION)

  const live = tasks.filter(t => t.status !== 'Done')
  const startOf = (t: Task) => (t.start_time ? hhmmToMinutes(t.start_time.slice(0, 5)) : null)
  const needs = (t: Task) => {
    const s = startOf(t)
    if (s === null) return true
    return isToday && s + dur(t) <= nowRaw   // timed earlier today and not ticked off: re-flow from now
  }
  const todo = live.filter(needs)
  const busy: [number, number][] = [...fixed]
  for (const t of live) if (!needs(t)) { const s = startOf(t); if (s !== null) busy.push([s, s + dur(t)]) }

  const rank = (t: Task) => (t.is_frog ? 0 : t.task_type === 'Flow' ? 1 : t.task_type === 'Quick Task' ? 2 : t.task_type === 'Admin' ? 3 : t.task_type === 'Personal' ? 4 : 5)
  const prefer = (t: Task) => (t.task_type === 'Flow' || t.is_frog ? 9 * 60 : t.task_type === 'Personal' || t.task_type === 'Admin' ? 17 * 60 : 12 * 60)
  const findSlot = (from: number, d: number): number | null => {
    let cur = Math.ceil(Math.max(from, winStart) / SNAP) * SNAP
    for (const [s, e] of [...busy].sort((a, b) => a[0] - b[0])) {
      if (e <= cur) continue
      if (cur + d <= s) break
      cur = Math.ceil((e + 5) / SNAP) * SNAP
    }
    return cur + d <= WIN_END ? cur : null
  }

  const plan: OrganiseResult['plan'] = []
  let unplaced = 0
  for (const t of [...todo].sort((a, b) => rank(a) - rank(b))) {
    const d = dur(t)
    const start = findSlot(prefer(t), d) ?? findSlot(0, d)
    if (start === null) { unplaced++; continue }
    busy.push([start, start + d])
    plan.push({ task: t, start, dur: d })
  }
  return { plan, unplaced, moved: todo.length }
}

export const toHHMM = minutesToHHMM
