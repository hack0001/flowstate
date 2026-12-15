import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import { requireUser, createSupabaseServiceClient } from '@/lib/supabaseServer'
import { ACCOUNT_KEYS } from '@/lib/xGrowth'
import { discoverTweets, generatePlan, weeklyDrafts, learnTaste, refreshFollowers, refreshMetrics, runScout, connectedAccounts } from '@/lib/xJobs'

// Vercel Cron, once a day: follower counts, post metrics, a gentle scout of the watchlist (5 accounts x 5 tweets,
// each account at most every 2 days, to keep API reads cheap), and a taste-profile update when there is new feedback.
export const maxDuration = 120
function authorised(req: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret) return false
  const a = Buffer.from(req.headers.get('authorization') ?? ''), b = Buffer.from('Bearer ' + secret)
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}
export async function GET(req: NextRequest) {
  if (!authorised(req) && !(await requireUser()).ok) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const out: Record<string, unknown> = {}
  const step = async (name: string, fn: () => Promise<unknown>) => { try { out[name] = await fn() } catch (e) { out[name] = { error: e instanceof Error ? e.message : 'failed' } } }
  await step('followers', () => refreshFollowers())
  await step('metrics', () => refreshMetrics())
  await step('scout', () => runScout({ handles: 5, perHandle: 5 }))
  if (new Date().getUTCDay() === 1) await step('discover', async () => { const r: Record<string, unknown> = {}; for (const k of ACCOUNT_KEYS) if ((await connectedAccounts(k)).length) r[k] = await discoverTweets(k).catch(e => ({ error: String(e) })); return r })   // Mondays only
  if (new Date().getUTCDay() === 1) await step('plan', async () => { const r: Record<string, unknown> = {}; for (const k of ACCOUNT_KEYS) r[k] = await generatePlan(k).catch(e => ({ error: String(e) })); return r })
  if ([1, 3, 5].includes(new Date().getUTCDay())) await step('drafts', () => weeklyDrafts(6))   // fresh, news-led drafts to review: Mon, Wed, Fri
  await step('learn', async () => { const r: Record<string, unknown> = {}; for (const k of ACCOUNT_KEYS) if ((await connectedAccounts(k)).length) r[k] = await learnTaste(k).catch(e => ({ error: String(e) })); return r })
  const bad = Object.values(out).some(v => v && typeof v === 'object' && 'error' in (v as object))
  await createSupabaseServiceClient().from('notify_log').insert({ mode: 'x-daily', ok: !bad, detail: JSON.stringify(out).slice(0, 380) })
  return NextResponse.json({ ok: true, ...out })
}
