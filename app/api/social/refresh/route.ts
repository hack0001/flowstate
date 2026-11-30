import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/supabaseServer'

// Pulls live follower counts into social_stats. Each platform only runs if its
// env vars are set (Vercel -> Settings -> Environment Variables); the rest are
// reported as "skipped" and stay manual on Home.
//   YouTube   YOUTUBE_API_KEY (+ optional SOCIAL_YOUTUBE_HANDLE, default @soundmoneyhq)   (free)
//   X         X_BEARER_TOKEN + SOCIAL_X_HANDLE                        (X API is paid)
//   Instagram IG_ACCESS_TOKEN + IG_USER_ID                            (Meta Graph API, Business/Creator account)
// TikTok needs a full OAuth app, so it isn't automated.
export const maxDuration = 30

type Result = { followers: number } | { skip: string }
const j = async (r: Response) => { if (!r.ok) throw new Error(r.status + ' ' + (await r.text()).slice(0, 160)); return r.json() }

async function youtube(): Promise<Result> {
  const key = process.env.YOUTUBE_API_KEY, h = process.env.SOCIAL_YOUTUBE_HANDLE || '@soundmoneyhq'
  if (!key || !h) return { skip: 'set YOUTUBE_API_KEY' }
  const d = await j(await fetch(`https://www.googleapis.com/youtube/v3/channels?part=statistics&forHandle=${encodeURIComponent(h.startsWith('@') ? h : '@' + h)}&key=${key}`))
  const c = d.items?.[0]?.statistics
  if (!c) return { skip: 'channel handle not found' }
  return { followers: parseInt(c.subscriberCount, 10) || 0 }
}
async function xTwitter(): Promise<Result> {
  const t = process.env.X_BEARER_TOKEN, h = process.env.SOCIAL_X_HANDLE
  if (!t || !h) return { skip: 'set X_BEARER_TOKEN and SOCIAL_X_HANDLE' }
  const d = await j(await fetch(`https://api.twitter.com/2/users/by/username/${encodeURIComponent(h.replace(/^@/, ''))}?user.fields=public_metrics`, { headers: { Authorization: 'Bearer ' + t } }))
  const n = d.data?.public_metrics?.followers_count
  return typeof n === 'number' ? { followers: n } : { skip: 'no data returned' }
}
async function instagram(): Promise<Result> {
  const t = process.env.IG_ACCESS_TOKEN, id = process.env.IG_USER_ID
  if (!t || !id) return { skip: 'set IG_ACCESS_TOKEN and IG_USER_ID' }
  const d = await j(await fetch(`https://graph.facebook.com/v21.0/${id}?fields=followers_count&access_token=${t}`))
  return typeof d.followers_count === 'number' ? { followers: d.followers_count } : { skip: 'no data returned' }
}

export async function POST() {
  const auth = await requireUser()
  if (!auth.ok) return auth.response
  const db = auth.supabase
  const providers: Record<string, () => Promise<Result>> = { YouTube: youtube, X: xTwitter, Instagram: instagram }
  const updated: string[] = [], skipped: Record<string, string> = {}
  const { data: existing } = await db.from('social_stats').select('platform,followers')
  const old = new Map((existing ?? []).map((r: { platform: string; followers: number }) => [r.platform, r.followers]))
  await Promise.all(Object.entries(providers).map(async ([platform, run]) => {
    try {
      const r = await run()
      if ('skip' in r) { skipped[platform] = r.skip; return }
      const prev = old.get(platform)
      const patch: Record<string, unknown> = { platform, followers: r.followers, updated_at: new Date().toISOString() }
      if (prev !== undefined && prev !== r.followers) patch.prev_followers = prev
      const { error } = await db.from('social_stats').upsert(patch, { onConflict: 'platform' })
      if (error) throw new Error(error.message)
      updated.push(platform)
    } catch (e) { skipped[platform] = e instanceof Error ? e.message : 'failed' }
  }))
  return NextResponse.json({ updated, skipped })
}
