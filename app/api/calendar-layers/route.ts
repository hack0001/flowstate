import { NextRequest, NextResponse } from 'next/server'
import { requireUser } from '@/lib/supabaseServer'
import { availableLayers, layerEvents } from '@/lib/calendarLayers'

// GET ?list=1                              -> which layers exist (fixed ones + your other Google calendars)
// GET ?from=..&to=..&layers=a,b,cal:<id>   -> read-only events for those layers, tagged with layer id
export const maxDuration = 30
const DATE = /^\d{4}-\d{2}-\d{2}$/

export async function GET(req: NextRequest) {
  const auth = await requireUser()
  if (!auth.ok) return auth.response
  const q = req.nextUrl.searchParams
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
