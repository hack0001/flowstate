import { NextRequest, NextResponse } from 'next/server'
import { requireUser } from '@/lib/supabaseServer'
import { listEvents, upsertTaskEvent, upsertReminderEvent, upsertHabitEvent, updateEvent, deleteEvent } from '@/lib/googleCalendar'

// Google Calendar sync endpoints for the Calendar page.
//   GET  ?from=YYYY-MM-DD&to=YYYY-MM-DD       -> Google events in range (read-only blocks)
//   POST { action:'push',   taskId }          -> create/update the Google event for a timed task
//   POST { action:'remove', taskId }          -> delete that task's Google event (task done/deleted/untimed)
export const maxDuration = 30
const DATE = /^\d{4}-\d{2}-\d{2}$/

export async function GET(req: NextRequest) {
  const auth = await requireUser()
  if (!auth.ok) return auth.response
  const from = req.nextUrl.searchParams.get('from') ?? '', to = req.nextUrl.searchParams.get('to') ?? ''
  if (!DATE.test(from) || !DATE.test(to)) return NextResponse.json({ error: 'Bad date range.' }, { status: 400 })
  try {
    return NextResponse.json({ events: await listEvents(from, to) })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Google Calendar error' }, { status: 502 })
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireUser()
  if (!auth.ok) return auth.response
  const body = await req.json().catch(() => ({})) as {
    action?: string; taskId?: string; reminderId?: string; habitId?: string
    eventId?: string; title?: string; date?: string; startMin?: number; endMin?: number; allDay?: boolean
  }

  // Edits to Google's OWN events (the blue blocks): { action:'event-update' | 'event-delete', eventId, ... }
  if (body.action === 'event-update' || body.action === 'event-delete') {
    if (!body.eventId) return NextResponse.json({ error: 'Missing eventId.' }, { status: 400 })
    if (body.date && !DATE.test(body.date)) return NextResponse.json({ error: 'Bad date.' }, { status: 400 })
    try {
      if (body.action === 'event-delete') await deleteEvent(body.eventId)
      else await updateEvent(body.eventId, { title: body.title, date: body.date, startMin: body.startMin, endMin: body.endMin, allDay: body.allDay })
      return NextResponse.json({ ok: true })
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : 'Google Calendar error' }, { status: 502 })
    }
  }

  // Habit blocks: { action:'push-habit' | 'remove-habit', habitId }
  if (body.action === 'push-habit' || body.action === 'remove-habit') {
    if (!body.habitId) return NextResponse.json({ error: 'Missing habitId.' }, { status: 400 })
    try {
      const { data: hab } = await auth.supabase.from('habit_blocks').select('*').eq('id', body.habitId).maybeSingle()
      if (!hab) return NextResponse.json({ ok: true, skipped: 'habit not found' })
      if (body.action === 'push-habit' && hab.alert_min !== null && hab.alert_min !== undefined) {
        const id = await upsertHabitEvent(hab)
        if (id && id !== hab.google_event_id) await auth.supabase.from('habit_blocks').update({ google_event_id: id }).eq('id', hab.id)
        return NextResponse.json({ ok: true, eventId: id })
      }
      if (hab.google_event_id) {
        await deleteEvent(hab.google_event_id)
        await auth.supabase.from('habit_blocks').update({ google_event_id: null }).eq('id', hab.id)
      }
      return NextResponse.json({ ok: true })
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : 'Google Calendar error' }, { status: 502 })
    }
  }

  // Reminders: { action:'push-reminder' | 'remove-reminder', reminderId }
  if (body.action === 'push-reminder' || body.action === 'remove-reminder') {
    if (!body.reminderId) return NextResponse.json({ error: 'Missing reminderId.' }, { status: 400 })
    try {
      const { data: rem } = await auth.supabase.from('reminders').select('*').eq('id', body.reminderId).maybeSingle()
      if (!rem) return NextResponse.json({ ok: true, skipped: 'reminder not found' })
      if (body.action === 'push-reminder' && rem.alert_min !== null && rem.alert_min !== undefined) {
        const id = await upsertReminderEvent(rem)
        if (id && id !== rem.google_event_id) await auth.supabase.from('reminders').update({ google_event_id: id }).eq('id', rem.id)
        return NextResponse.json({ ok: true, eventId: id })
      }
      if (rem.google_event_id) {
        await deleteEvent(rem.google_event_id)
        await auth.supabase.from('reminders').update({ google_event_id: null }).eq('id', rem.id)
      }
      return NextResponse.json({ ok: true })
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : 'Google Calendar error' }, { status: 502 })
    }
  }

  if (!body.taskId) return NextResponse.json({ error: 'Missing taskId.' }, { status: 400 })
  const db = auth.supabase
  try {
    const { data: task } = await db.from('master_tasks')
      .select('*').eq('id', body.taskId).maybeSingle()
    if (!task) return NextResponse.json({ ok: true, skipped: 'task not found' })

    // no_google_sync = brought in from Google ("Move to FlowState only"): never push it back.
    const shouldExist = body.action === 'push' && task.status !== 'Done' && !task.no_google_sync && !!task.start_time && !!task.due_date
    if (shouldExist) {
      const id = await upsertTaskEvent(task)
      if (id && id !== task.google_event_id) await db.from('master_tasks').update({ google_event_id: id }).eq('id', task.id)
      return NextResponse.json({ ok: true, eventId: id })
    }
    if (task.google_event_id) {
      await deleteEvent(task.google_event_id)
      await db.from('master_tasks').update({ google_event_id: null }).eq('id', task.id)
    }
    return NextResponse.json({ ok: true })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Google Calendar error' }, { status: 502 })
  }
}
