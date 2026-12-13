import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import { requireUser, createSupabaseServiceClient } from '@/lib/supabaseServer'
import { postDue } from '@/lib/xJobs'

// Vercel Cron: posts every approved tweet whose scheduled time has arrived. Several slots a day (see vercel.json);
// the [slot] part of the path only exists so each cron entry has its own address.
export const maxDuration = 60
function authorised(req: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret) return false
  const a = Buffer.from(req.headers.get('authorization') ?? ''), b = Buffer.from('Bearer ' + secret)
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}
export async function GET(req: NextRequest) {
  if (!authorised(req) && !(await requireUser()).ok) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    const r = await postDue()
    await createSupabaseServiceClient().from('notify_log').insert({ mode: 'x-post', ok: r.errors.length === 0, detail: `posted ${r.posted}` + (r.errors.length ? ' | ' + r.errors.join('; ').slice(0, 300) : '') })
    return NextResponse.json({ ok: true, ...r })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'failed' }, { status: 500 })
  }
}
