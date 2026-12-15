import { NextRequest, NextResponse } from 'next/server'
import { requireUser, createSupabaseServiceClient } from '@/lib/supabaseServer'
import { ACCOUNT_KEYS, londonToUtc } from '@/lib/xGrowth'
import { xConfigured, getCredits, diagnose } from '@/lib/xApi'
import { createDraftImage, imagesConfigured, IMAGE_STYLES, type ImageStyle } from '@/lib/xImages'
import { approveDraft, adaptTweet, analyseTweet, refreshNews, generatePlan, huntEngagement, reviewGrowth, writeScript, splitThread, discoverTweets, generateDrafts, learnTaste, postDraft, postDue, refreshFollowers, refreshMetrics, runScout } from '@/lib/xJobs'

// One endpoint for every button on the X Growth page.
export const maxDuration = 60
type Body = { action?: string; account?: string; id?: string; text?: string; reason?: string; count?: number; inspired?: string; url?: string; date?: string; time?: string; format?: string; idea?: string; noteId?: string; style?: string; mode?: string }

export async function POST(req: NextRequest) {
  const auth = await requireUser()
  if (!auth.ok) return auth.response
  const b = await req.json().catch(() => ({})) as Body
  const acct = b.account && (ACCOUNT_KEYS as readonly string[]).includes(b.account) ? b.account : null
  const db = createSupabaseServiceClient()
  try {
    switch (b.action) {
      case 'status': return NextResponse.json({ ok: true, xConfigured: xConfigured(), claude: !!process.env.ANTHROPIC_API_KEY, cron: !!process.env.CRON_SECRET, images: imagesConfigured() })
      case 'credits': {
        if (!acct) throw new Error('Pick an account')
        try { return NextResponse.json({ ok: true, ...(await getCredits(acct)).data }) }
        catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not read credits' }, { status: 502 }) }
      }
      case 'diagnose': if (!acct) throw new Error('Pick an account'); return NextResponse.json({ ok: true, ...(await diagnose(acct)) })
      case 'adapt': if (!acct) throw new Error('Pick an account'); return NextResponse.json({ ok: true, ...(await adaptTweet(acct, { url: b.url, text: b.text }, b.count ?? 3)) })
      case 'reschedule': {
        if (!b.id || !b.date || !b.time) throw new Error('Pick a date and time')
        if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date) || !/^\d{2}:\d{2}$/.test(b.time)) throw new Error('Bad date or time')
        const iso = londonToUtc(b.date, b.time)
        if (new Date(iso).getTime() < Date.now() - 60_000) throw new Error('That time is in the past')
        await db.from('x_drafts').update({ status: 'scheduled', scheduled_for: iso }).eq('id', b.id)
        return NextResponse.json({ ok: true, scheduledFor: iso })
      }
      case 'discover': if (!acct) throw new Error('Pick an account'); return NextResponse.json({ ok: true, ...(await discoverTweets(acct, b.text)) })
      case 'analyse': if (!b.id) throw new Error('Missing id'); return NextResponse.json({ ok: true, ...(await analyseTweet(b.id)) })
      case 'script': if (!b.noteId) throw new Error('Missing idea'); return NextResponse.json({ ok: true, ...(await writeScript(b.noteId)) })
      case 'idea': {
        if (!acct || !b.idea?.trim()) throw new Error('Pick an account and an idea')
        const r = await generateDrafts(acct, b.count ?? 3, null, { idea: b.idea, format: b.format })
        if (b.noteId) await db.from('x_notes').update({ done: true }).eq('id', b.noteId)
        return NextResponse.json({ ok: true, ...r })
      }
      case 'plan': if (!acct) throw new Error('Pick an account'); return NextResponse.json({ ok: true, ...(await generatePlan(acct)) })
      case 'engage': if (!acct) throw new Error('Pick an account'); return NextResponse.json({ ok: true, ...(await huntEngagement(acct, b.text, b.mode === 'fresh' ? 'fresh' : 'big')) })
      case 'review': if (!acct) throw new Error('Pick an account'); return NextResponse.json({ ok: true, ...(await reviewGrowth(acct)) })
      case 'image': {
        if (!b.id) throw new Error('Missing draft')
        const style = (IMAGE_STYLES as string[]).includes(b.style ?? '') ? b.style as ImageStyle : 'photo'
        return NextResponse.json({ ok: true, ...(await createDraftImage(b.id, style, b.text)) })
      }
      case 'news': if (!acct) throw new Error('Pick an account'); return NextResponse.json({ ok: true, ...(await refreshNews(acct)) })
      case 'generate': if (!acct) throw new Error('Pick an account'); return NextResponse.json({ ok: true, ...(await generateDrafts(acct, b.count ?? 8, b.inspired ?? null, { format: b.format, idea: b.idea })) })
      case 'scout': return NextResponse.json({ ok: true, ...(await runScout({ account: acct, handles: 20, perHandle: 5, force: true })) })
      case 'learn': if (!acct) throw new Error('Pick an account'); return NextResponse.json({ ok: true, ...(await learnTaste(acct, true)) })
      case 'refresh': return NextResponse.json({ ok: true, followers: await refreshFollowers(acct), metrics: await refreshMetrics(acct) })
      case 'postdue': return NextResponse.json({ ok: true, ...(await postDue()) })
      case 'approve': if (!b.id) throw new Error('Missing id'); return NextResponse.json({ ok: true, ...(await approveDraft(b.id, b.text)) })
      case 'savetext': {
        if (!b.id || !b.text?.trim()) throw new Error('Missing text')
        const p = splitThread(b.text)
        const { data: dr } = await db.from('x_drafts').select('text,original_text').eq('id', b.id).maybeSingle()
        await db.from('x_drafts').update({ text: p.text, thread: p.thread, original_text: dr?.original_text ?? (dr && dr.text !== p.text ? dr.text : null) }).eq('id', b.id)
        return NextResponse.json({ ok: true })
      }
      case 'reject': if (!b.id) throw new Error('Missing id'); await db.from('x_drafts').update({ status: 'rejected', reject_reason: b.reason ?? null, scheduled_for: null }).eq('id', b.id); return NextResponse.json({ ok: true })
      case 'unschedule': if (!b.id) throw new Error('Missing id'); await db.from('x_drafts').update({ status: 'pending', scheduled_for: null }).eq('id', b.id); return NextResponse.json({ ok: true })
      case 'postnow': {
        if (!b.id) throw new Error('Missing id')
        if (b.text?.trim()) {   // post exactly what is on screen, keeping the AI original for learning
          const p = splitThread(b.text)
          const { data: dr } = await db.from('x_drafts').select('text,original_text').eq('id', b.id).maybeSingle()
          await db.from('x_drafts').update({ text: p.text, thread: p.thread, original_text: dr?.original_text ?? (dr && dr.text !== p.text ? dr.text : null) }).eq('id', b.id)
        }
        return NextResponse.json({ ok: true, ...(await postDraft(b.id)) })
      }
      default: return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
    }
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Failed' }, { status: 500 })
  }
}
