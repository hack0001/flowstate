import { type Task, hhmmToMinutes, minutesToHHMM, TL_DEFAULT_DURATION } from '@/lib/calendarUtils'

// "Organise" one day: lay every task that is not ticked off out as clear, non-overlapping blocks. Nothing leaves its day.
//   fixed      calendar events, Liverpool games, timed routines... they never move.
//   kept       tasks that already have a time still to come and don't clash with anything: left exactly where they are.
//   movable    everything else not Done: no time yet, a time already passed (today), or clashing with something.
// Today starts from NOW (rounded up to 15 min); other days from 08:00. The day ends at 22:00.
// Movable tasks are placed in priority order (frogs, Flow, Quick Task, Admin, Personal). If the day is too full they
// are squeezed to fit by chipping 15 minutes at a time off the BIGGEST block until everything fits (minimum 15 min).
const WIN_END = 22 * 60
const SNAP = 15

type Busy = [number, number][]
export type OrganiseResult = { plan: { task: Task; start: number; dur: number }[]; unplaced: number; moved: number; shrunk: number }

export function planOrganise(opts: { date: string; todayStr: string; now: Date; tasks: Task[]; fixed: Busy }): OrganiseResult {
  const { date, todayStr, now, tasks, fixed } = opts
  const isToday = date === todayStr
  const nowRaw = now.getHours() * 60 + now.getMinutes()
  const winStart = isToday ? Math.ceil((nowRaw + 5) / SNAP) * SNAP : 8 * 60
  const dur = (t: Task) => t.duration_min ?? (t.task_type === 'Flow' ? 60 : TL_DEFAULT_DURATION)
  const startOf = (t: Task) => (t.start_time ? hhmmToMinutes(t.start_time.slice(0, 5)) : null)
  const clash = (busy: Busy, s: number, e: number) => busy.some(([bs, be]) => s < be && e > bs)

  // Who stays, who moves.
  const live = tasks.filter(t => t.status !== 'Done')
  const kept: Busy = []
  const movable: Task[] = []
  const timed = live.filter(t => startOf(t) !== null).sort((a, b) => (startOf(a) as number) - (startOf(b) as number))
  const keptIds = new Set<string>()
  for (const t of timed) {
    const s = startOf(t) as number, e = s + dur(t)
    const passed = isToday && e <= nowRaw
    if (!passed && !clash(fixed, s, e) && !clash(kept, s, e)) { kept.push([s, e]); keptIds.add(t.id) }
  }
  for (const t of live) if (!keptIds.has(t.id)) movable.push(t)

  const rank = (t: Task) => (t.is_frog ? 0 : t.task_type === 'Flow' ? 1 : t.task_type === 'Quick Task' ? 2 : t.task_type === 'Admin' ? 3 : t.task_type === 'Personal' ? 4 : 5)
  const prefer = (t: Task) => (t.task_type === 'Flow' || t.is_frog ? 9 * 60 : t.task_type === 'Personal' || t.task_type === 'Admin' ? 17 * 60 : 12 * 60)
  const order = [...movable].sort((a, b) => rank(a) - rank(b))
  const original = order.map(dur)

  const findSlot = (busy: Busy, from: number, d: number): number | null => {
    let cur = Math.ceil(Math.max(from, winStart) / SNAP) * SNAP
    for (const [s, e] of [...busy].sort((a, b) => a[0] - b[0])) {
      if (e <= cur) continue
      if (cur + d <= s) break
      cur = Math.ceil(e / SNAP) * SNAP
    }
    return cur + d <= WIN_END ? cur : null
  }
  const attempt = (durs: number[], usePrefer: boolean) => {
    const busy: Busy = [...fixed, ...kept]
    const starts: (number | null)[] = []
    order.forEach((t, i) => {
      const s = (usePrefer ? findSlot(busy, prefer(t), durs[i]) : null) ?? findSlot(busy, 0, durs[i])
      starts.push(s)
      if (s !== null) busy.push([s, s + durs[i]])
    })
    return { starts, ok: starts.every(s => s !== null) }
  }

  const durs = [...original]
  let res = attempt(durs, true)
  if (!res.ok) res = attempt(durs, false)
  while (!res.ok) {
    let big = -1
    for (let i = 0; i < durs.length; i++) if (durs[i] > SNAP && (big < 0 || durs[i] > durs[big])) big = i
    if (big < 0) break   // everything is already at the minimum
    durs[big] -= SNAP
    res = attempt(durs, false)
  }

  const plan: OrganiseResult['plan'] = []
  let unplaced = 0, shrunk = 0
  order.forEach((t, i) => {
    const s = res.starts[i]
    if (s === null) { unplaced++; return }
    if (durs[i] < original[i]) shrunk++
    plan.push({ task: t, start: s, dur: durs[i] })
  })
  return { plan, unplaced, moved: movable.length, shrunk }
}

export const toHHMM = minutesToHHMM
