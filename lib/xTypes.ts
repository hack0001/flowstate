// Client-safe types + helpers for the X Growth page (no server imports here).
export type XAcct = {
  key: string; name: string; handle: string | null; voice: string; pillars: string; posting_enabled: boolean
  post_times: string[]; followers: number | null; following: number | null; connected_at: string | null
  news_queries: string | null; pinned_tweet_id: string | null
}
export type XDraft = {
  id: string; account_key: string; text: string; original_text: string | null; topic: string | null; format: string | null; inspired_by: string | null
  source: string; status: 'pending' | 'scheduled' | 'posted' | 'rejected' | 'failed'; reject_reason: string | null
  scheduled_for: string | null; posted_at: string | null; tweet_id: string | null; error: string | null; created_at: string
  thread: string[] | null; quote_tweet_id: string | null; image_url: string | null; image_text: string | null; news_title: string | null
}
export type XWatch = { id: string; account_key: string; handle: string; note: string | null; active: boolean; last_scanned: string | null; followers: number | null }
export type XScouted = { tweet_id: string; account_key: string; author: string; text: string; likes: number; reposts: number; replies: number; quotes: number; score: number; used: boolean; posted_at: string | null; analysis: { hook: string; why: string } | null; saved: boolean; has_media: boolean }
export type XNote = { id: string; account_key: string; text: string; script: string | null; done: boolean; created_at: string }
export const THREAD_SEP = '\n---\n'
export const draftFull = (d: { text: string; thread: string[] | null }) => [d.text, ...(d.thread ?? [])].join(THREAD_SEP)
export type XPost = { tweet_id: string; account_key: string; text: string; topic: string | null; format: string | null; posted_at: string; likes: number; reposts: number; replies: number; quotes: number; impressions: number; checks: number }
export type XFollow = { account_key: string; day: string; followers: number }

export async function xRun<T = Record<string, unknown>>(body: Record<string, unknown>): Promise<T & { error?: string }> {
  try {
    const r = await fetch('/api/x-growth/run', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const j = await r.json().catch(() => ({ error: 'Server error ' + r.status })) as T & { error?: string }
    return r.ok ? j : { ...j, error: j.error ?? 'Server error ' + r.status }
  } catch { return { error: 'Could not reach the server' } as T & { error?: string } }
}
export const eng = (p: { likes: number; reposts: number; replies: number; quotes: number }) => p.likes + 2 * p.reposts + 2 * p.replies + 2 * p.quotes
export const ukTime = (iso: string) => new Date(iso).toLocaleString('en-GB', { timeZone: 'Europe/London', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
export type PlanItem = { day: string; topic: string; format: string; angle: string; hook: string }
export type XPlan = { id: string; account_key: string; items: PlanItem[]; created_at: string }
export type XEngage = { id: string; account_key: string; tweet_id: string; author: string; author_followers: number | null; text: string; likes: number; replies: number; posted_at: string | null; reply_options: string[]; status: 'new' | 'done' | 'skipped'; created_at: string }
export type XNews = { id: string; account_key: string; title: string; source: string | null; url: string; summary: string | null; age: string | null; used: boolean; fetched_at: string }
