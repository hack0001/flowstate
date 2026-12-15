import { createSupabaseServiceClient } from '@/lib/supabaseServer'

// Server-only helpers for the X Growth system: Claude calls, prompt building, posting-slot scheduling.
export type XAccount = {
  key: string; name: string; handle: string | null; x_user_id: string | null; voice: string; pillars: string
  posting_enabled: boolean; post_times: string[]; followers: number | null; following: number | null; connected_at: string | null
  news_queries?: string | null; pinned_tweet_id?: string | null
}
export const ACCOUNT_KEYS = ['soundmoney', 'wealthmack', 'derivativemedia'] as const
export const X_MODEL = () => process.env.X_MODEL?.trim() || 'claude-sonnet-5-5'

/** One Claude call (server side; the Anthropic key never reaches the browser). Returns the text. */
/** Claude with Anthropic's built-in web search, for current news. Needs web search enabled for the API key's organisation. */
export async function claudeSearch(system: string, user: string, maxTokens = 3000, maxSearches = 4, model = X_MODEL()): Promise<string> {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY ?? '', 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model, max_tokens: maxTokens, system, messages: [{ role: 'user', content: user }], tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: maxSearches }] }),
  })
  const j = await res.json() as { content?: { type: string; text?: string }[]; error?: { message?: string } }
  if (!res.ok) throw new Error('Claude web search: ' + (j.error?.message ?? res.status) + (res.status === 400 || res.status === 403 ? ' (turn on web search for your API key at console.anthropic.com, Settings)' : ''))
  return (j.content ?? []).filter(b => b.type === 'text').map(b => b.text).join('')
}
export async function claudeText(system: string, user: string, maxTokens = 3000, model = X_MODEL()): Promise<string> {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY ?? '', 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model, max_tokens: maxTokens, system, messages: [{ role: 'user', content: user }] }),
  })
  const j = await res.json() as { content?: { type: string; text?: string }[]; error?: { message?: string } }
  if (!res.ok) throw new Error('Claude: ' + (j.error?.message ?? res.status))
  return (j.content ?? []).filter(b => b.type === 'text').map(b => b.text).join('')
}

export function parseJson<T>(text: string): T {
  const t = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim()
  const start = Math.min(...['[', '{'].map(c => t.indexOf(c)).filter(i => i >= 0))
  const end = Math.max(t.lastIndexOf(']'), t.lastIndexOf('}'))
  return JSON.parse(t.slice(start, end + 1)) as T
}

// ---- UK-time slots ----
const offsetMs = (ts: number) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ts)).map(x => [x.type, x.value]))
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - ts
}
/** 'YYYY-MM-DD' + 'HH:MM' in UK time -> UTC ISO string. */
export function londonToUtc(date: string, hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number)
  const guess = Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), h, m)
  let t = guess - offsetMs(guess)
  t = guess - offsetMs(t)
  return new Date(t).toISOString()
}
export const ukDate = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Europe/London' })

/** Earliest of the account's daily slots that is in the future and not already taken. */
export function nextFreeSlot(times: string[], takenIso: string[], from = new Date()): string {
  const taken = new Set(takenIso.map(t => new Date(t).getTime()))
  const slots = [...times].filter(t => /^\d{2}:\d{2}$/.test(t)).sort()
  if (!slots.length) slots.push('12:00')
  for (let d = 0; d < 60; d++) {
    const date = ukDate(new Date(from.getTime() + d * 86400000))
    for (const s of slots) {
      const iso = londonToUtc(date, s)
      if (new Date(iso).getTime() > from.getTime() + 10 * 60000 && !taken.has(new Date(iso).getTime())) return iso
    }
  }
  return new Date(from.getTime() + 86400000).toISOString()
}

export const engagement = (m: { likes: number; reposts: number; replies: number; quotes: number }) => m.likes + 2 * m.reposts + 2 * m.replies + 2 * m.quotes

// ---- Prompts ----
export const RULES = `Hard rules for every tweet:
- Maximum 270 characters. Plain text. No links (a link makes each post cost 13x more). No hashtags unless essential (never more than one).
- Sound like a real person with a point of view, not a brand or an AI. No "Here's the thing", no "Let's dive in", no em dashes, no triplet lists for the sake of it, no emoji spam (zero or one).
- Never copy or closely paraphrase an inspiration tweet. Take the idea or hook structure and make it genuinely your own take.
- No financial advice, trade tips, price predictions or guaranteed outcomes. No invented statistics, quotes or studies: only state facts you are sure of.
- Vary the formats: short hot take, surprising question, stat or comparison, mini story, simple list, myth vs reality, "what I wish I knew" style, quick how-to.
- Each tweet must stand alone and be worth reading even if the reader knows nothing about the account.`

export async function loadAccount(key: string): Promise<XAccount> {
  const { data, error } = await createSupabaseServiceClient().from('x_accounts').select('*').eq('key', key).maybeSingle()
  if (error || !data) throw new Error('Unknown X account: ' + key)
  return { ...data, post_times: Array.isArray(data.post_times) ? data.post_times : [] } as XAccount
}
