import { createSupabaseServiceClient } from '@/lib/supabaseServer'
import { getMe, getUserByHandle, getUserTweets, getTweets, getTweetWithAuthor, searchRecent, postTweet, hasToken, xConfigured } from '@/lib/xApi'
import { ACCOUNT_KEYS, RULES, claudeText, parseJson, engagement, loadAccount, nextFreeSlot } from '@/lib/xGrowth'

// Server-only jobs behind the X Growth page and its crons. Each returns a small summary object.
const db = () => createSupabaseServiceClient()
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e))

export async function connectedAccounts(only?: string | null): Promise<string[]> {
  if (!xConfigured()) return []
  const out: string[] = []
  for (const k of ACCOUNT_KEYS) if ((!only || only === k) && await hasToken(k)) out.push(k)
  return out
}

// ---------- followers ----------
export async function refreshFollowers(only?: string | null) {
  const res: { account: string; followers?: number; error?: string }[] = []
  for (const k of await connectedAccounts(only)) {
    try {
      const { data: u } = await getMe(k)
      const pm = u.public_metrics
      await db().from('x_accounts').update({ handle: u.username, x_user_id: u.id, followers: pm?.followers_count ?? null, following: pm?.following_count ?? null }).eq('key', k)
      if (pm) await db().from('x_follower_log').upsert({ account_key: k, day: new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' }), followers: pm.followers_count, following: pm.following_count }, { onConflict: 'account_key,day' })
      res.push({ account: k, followers: pm?.followers_count })
    } catch (e) { res.push({ account: k, error: msg(e) }) }
  }
  return res
}

// ---------- metrics: refresh each post at about 1 day, 3 days and 7 days old (keeps API reads cheap) ----------
export async function refreshMetrics(only?: string | null) {
  let updated = 0; const errors: string[] = []
  for (const k of await connectedAccounts(only)) {
    const { data: posts } = await db().from('x_posts').select('tweet_id,checks,posted_at').eq('account_key', k).lt('checks', 3).gte('posted_at', new Date(Date.now() - 12 * 86400000).toISOString())
    const need = (posts ?? []).filter(p => {
      const ageH = (Date.now() - new Date(p.posted_at as string).getTime()) / 3600000
      return ageH >= [20, 72, 168][p.checks as number]
    })
    for (let i = 0; i < need.length; i += 100) {
      const batch = need.slice(i, i + 100)
      try {
        const { data } = await getTweets(k, batch.map(p => p.tweet_id as string))
        const byId = new Map((data ?? []).map(t => [t.id, t]))
        for (const p of batch) {
          const m = byId.get(p.tweet_id as string)?.public_metrics
          await db().from('x_posts').update({
            ...(m ? { likes: m.like_count, reposts: m.retweet_count, replies: m.reply_count, quotes: m.quote_count, impressions: m.impression_count ?? 0 } : {}),
            checks: (p.checks as number) + 1, last_metrics_at: new Date().toISOString(),
          }).eq('tweet_id', p.tweet_id)
          updated++
        }
      } catch (e) { errors.push(k + ': ' + msg(e)) }
    }
  }
  return { updated, errors }
}

// ---------- scout ----------
export async function runScout(opts: { account?: string | null; handles?: number; perHandle?: number; force?: boolean } = {}) {
  let scanned = 0, tweets = 0; const errors: string[] = []
  const { handles = 5, perHandle = 5, force = false } = opts
  for (const k of await connectedAccounts(opts.account)) {
    let q = db().from('x_watch').select('*').eq('account_key', k).eq('active', true).order('last_scanned', { ascending: true, nullsFirst: true }).limit(handles)
    if (!force) q = q.or('last_scanned.is.null,last_scanned.lt.' + new Date(Date.now() - 2 * 86400000).toISOString())
    const { data: watch } = await q
    for (const w of watch ?? []) {
      try {
        let uid = w.x_user_id as string | null, followers = w.followers as number | null
        if (!uid) {
          const { data: u } = await getUserByHandle(k, w.handle as string)
          if (!u) throw new Error('@' + w.handle + ' not found')
          uid = u.id; followers = u.public_metrics?.followers_count ?? null
          await db().from('x_watch').update({ x_user_id: uid, followers }).eq('id', w.id)
        }
        const { data } = await getUserTweets(k, uid, perHandle)
        const rows = (data ?? []).map(t => {
          const m = t.public_metrics
          const likes = m?.like_count ?? 0, reposts = m?.retweet_count ?? 0, replies = m?.reply_count ?? 0, quotes = m?.quote_count ?? 0
          const eng = engagement({ likes, reposts, replies, quotes })
          return { tweet_id: t.id, account_key: k, author: w.handle, text: t.text, posted_at: t.created_at ?? null, likes, reposts, replies, quotes, author_followers: followers, score: Math.round((eng / Math.max(followers ?? 0, 500)) * 1000 * 100) / 100, scanned_at: new Date().toISOString() }
        })
        if (rows.length) await db().from('x_scouted').upsert(rows, { onConflict: 'tweet_id' })
        await db().from('x_watch').update({ last_scanned: new Date().toISOString() }).eq('id', w.id)
        scanned++; tweets += rows.length
      } catch (e) { errors.push('@' + w.handle + ': ' + msg(e)) }
    }
  }
  return { scanned, tweets, errors }
}

// ---------- generate drafts ----------
type Gen = { text: string; topic?: string; format?: string; inspired_by?: string | null }
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

export async function generateDrafts(accountKey: string, count = 8, inspiredId?: string | null) {
  const acct = await loadAccount(accountKey)
  const n = Math.max(1, Math.min(15, count))
  const d = db()
  const [{ data: taste }, { data: approved }, { data: rejected }, { data: edited }, { data: top }, { data: recent }] = await Promise.all([
    d.from('x_taste').select('profile').eq('account_key', accountKey).maybeSingle(),
    d.from('x_drafts').select('text').eq('account_key', accountKey).in('status', ['scheduled', 'posted']).order('created_at', { ascending: false }).limit(8),
    d.from('x_drafts').select('text,reject_reason').eq('account_key', accountKey).eq('status', 'rejected').order('created_at', { ascending: false }).limit(6),
    d.from('x_drafts').select('original_text,text').eq('account_key', accountKey).not('original_text', 'is', null).order('created_at', { ascending: false }).limit(4),
    d.from('x_posts').select('text,likes,reposts,replies,impressions').eq('account_key', accountKey).order('likes', { ascending: false }).limit(5),
    d.from('x_drafts').select('text').eq('account_key', accountKey).order('created_at', { ascending: false }).limit(40),
  ])
  let inspo: { tweet_id: string; author: string; text: string; likes: number; reposts: number; score: number }[] = []
  if (inspiredId) {
    const { data } = await d.from('x_scouted').select('tweet_id,author,text,likes,reposts,score').eq('tweet_id', inspiredId)
    inspo = (data ?? []) as typeof inspo
  } else {
    const { data } = await d.from('x_scouted').select('tweet_id,author,text,likes,reposts,score').eq('account_key', accountKey).eq('used', false).order('score', { ascending: false }).limit(8)
    inspo = (data ?? []) as typeof inspo
  }

  const system = `You write tweets for the X account "${acct.name}"${acct.handle ? ' (@' + acct.handle + ')' : ''}.

WHO THEY ARE AND HOW THEY SOUND:
${acct.voice}

CONTENT PILLARS:
${acct.pillars}

${RULES}`
  const sec = (title: string, body: string | null) => (body && body.trim() ? `\n## ${title}\n${body}\n` : '')
  const user = `Write ${n} new tweets for this account.
${sec('WHAT THE OWNER HAS LEARNED TO LIKE (follow this closely)', taste?.profile ?? null)}
${sec('Tweets the owner APPROVED (match this quality and feel)', (approved ?? []).map(x => '- ' + x.text).join('\n'))}
${sec('Tweets the owner REJECTED (avoid this)', (rejected ?? []).map(x => '- ' + x.text + (x.reject_reason ? '   [reason: ' + x.reject_reason + ']' : '')).join('\n'))}
${sec('How the owner EDITED AI drafts (learn the preferred wording)', (edited ?? []).filter(x => x.original_text !== x.text).map(x => 'AI wrote: ' + x.original_text + '\nOwner changed to: ' + x.text).join('\n\n'))}
${sec('This account\'s best performing posts', (top ?? []).map(x => `- ${x.text}   (${x.likes} likes, ${x.reposts} reposts, ${x.impressions} views)`).join('\n'))}
${inspiredId ? '\n## THE OWNER PICKED THIS TWEET TO ADAPT\nIt worked well elsewhere. Keep the underlying insight and hook structure, but translate it into THIS account\'s niche, pillars and voice. Entirely new wording and examples, nothing that could pass as a copy. Give each of the ' + n + ' tweets a different angle.\n' : ''}${sec('Popular tweets from other accounts, for INSPIRATION ONLY (hook structure and angle, never wording)', inspo.map(x => `- [id ${x.tweet_id}] @${x.author}: ${x.text}   (${x.likes} likes, ${x.reposts} reposts)`).join('\n'))}
${sec('Already written recently (do NOT repeat these ideas)', (recent ?? []).slice(0, 25).map(x => '- ' + x.text).join('\n'))}

Return ONLY a JSON array of exactly ${n} objects, no markdown:
[{"text":"the tweet","topic":"which pillar it belongs to","format":"hot take | question | stat | story | list | myth vs reality | how-to","inspired_by":"the id of the inspiration tweet it drew on, or null"}]`

  const raw = await claudeText(system, user, 4000)
  const list = parseJson<Gen[]>(raw)
  const seen = new Set((recent ?? []).map(x => norm(x.text as string)))
  const rows = list
    .filter(g => g && typeof g.text === 'string')
    .map(g => ({ ...g, text: g.text.trim() }))
    .filter(g => g.text.length > 10 && g.text.length <= 280 && !seen.has(norm(g.text)))
    .map(g => ({ account_key: accountKey, text: g.text, topic: g.topic ?? null, format: g.format ?? null, inspired_by: g.inspired_by && inspo.some(i => i.tweet_id === g.inspired_by) ? g.inspired_by : null, source: 'ai', status: 'pending' }))
  if (!rows.length) throw new Error('The AI returned no usable tweets. Try again.')
  const { error } = await d.from('x_drafts').insert(rows)
  if (error) throw new Error(error.message)
  const usedIds = rows.map(r => r.inspired_by).filter(Boolean) as string[]
  if (usedIds.length) await d.from('x_scouted').update({ used: true }).in('tweet_id', usedIds)
  return { created: rows.length }
}

// ---------- learn what the owner likes ----------
export async function learnTaste(accountKey: string, force = false) {
  const d = db()
  const { data: fresh } = await d.from('x_drafts').select('id,text,original_text,status,reject_reason,topic,format').eq('account_key', accountKey).eq('feedback_used', false).in('status', ['scheduled', 'posted', 'rejected', 'failed']).limit(80)
  if (!fresh || fresh.length < (force ? 1 : 5)) return { learned: 0, skipped: 'not enough new approvals or rejections yet (need 5)' }
  const [{ data: cur }, { data: best }, { data: worst }] = await Promise.all([
    d.from('x_taste').select('profile,based_on').eq('account_key', accountKey).maybeSingle(),
    d.from('x_posts').select('text,likes,reposts,impressions,topic,format').eq('account_key', accountKey).gt('checks', 0).order('likes', { ascending: false }).limit(8),
    d.from('x_posts').select('text,likes,reposts,impressions,topic,format').eq('account_key', accountKey).gt('checks', 0).order('likes', { ascending: true }).limit(5),
  ])
  const acct = await loadAccount(accountKey)
  const approved = fresh.filter(x => x.status !== 'rejected')
  const rejected = fresh.filter(x => x.status === 'rejected')
  const user = `Account: ${acct.name}\n\nCURRENT PROFILE OF WHAT THE OWNER LIKES:\n${cur?.profile || '(none yet)'}\n\nNEW APPROVED tweets (some were edited by the owner; the final text is what they accepted):\n${approved.map(x => '- ' + x.text + (x.original_text && x.original_text !== x.text ? '\n   (AI first wrote: ' + x.original_text + ')' : '') + (x.topic ? '  [' + x.topic + ' / ' + (x.format ?? '') + ']' : '')).join('\n') || '(none)'}\n\nNEW REJECTED tweets:\n${rejected.map(x => '- ' + x.text + (x.reject_reason ? '   [reason: ' + x.reject_reason + ']' : '')).join('\n') || '(none)'}\n\nBEST PERFORMING POSTS so far:\n${(best ?? []).map(x => `- ${x.text} (${x.likes} likes, ${x.reposts} reposts, ${x.impressions} views)`).join('\n') || '(no data yet)'}\n\nWORST PERFORMING POSTS:\n${(worst ?? []).map(x => `- ${x.text} (${x.likes} likes)`).join('\n') || '(no data yet)'}`
  const system = 'You maintain a concise "taste profile" that tells a tweet-writing AI exactly what this owner likes and dislikes. Update the current profile using the new evidence: keep what still holds, drop what is contradicted, add new patterns. Be specific and concrete (wording, length, tone, topics, formats, openings, what to avoid), and note what actually performs well when there is data. Maximum 250 words. Plain text with short headings: LIKES, DISLIKES, STYLE, WHAT PERFORMS. No preamble.'
  const profile = (await claudeText(system, user, 1200)).trim()
  await d.from('x_taste').upsert({ account_key: accountKey, profile, based_on: (cur?.based_on ?? 0) + fresh.length, updated_at: new Date().toISOString() }, { onConflict: 'account_key' })
  await d.from('x_drafts').update({ feedback_used: true }).in('id', fresh.map(x => x.id))
  return { learned: fresh.length }
}

// ---------- posting ----------
export async function postDraft(draftId: string) {
  const d = db()
  const { data: dr } = await d.from('x_drafts').select('*').eq('id', draftId).maybeSingle()
  if (!dr) throw new Error('Draft not found')
  try {
    const { data } = await postTweet(dr.account_key as string, dr.text as string)
    const now = new Date().toISOString()
    await d.from('x_drafts').update({ status: 'posted', posted_at: now, tweet_id: data.id, error: null }).eq('id', draftId)
    await d.from('x_posts').upsert({ tweet_id: data.id, account_key: dr.account_key, text: dr.text, topic: dr.topic, format: dr.format, posted_at: now, draft_id: dr.id }, { onConflict: 'tweet_id' })
    return { tweetId: data.id }
  } catch (e) {
    await d.from('x_drafts').update({ status: 'failed', error: msg(e).slice(0, 300) }).eq('id', draftId)
    throw e
  }
}

/** Post every scheduled draft whose time has come (max 2 per account per run, 15 min apart at least). */
export async function postDue() {
  const d = db(); const posted: string[] = []; const errors: string[] = []
  for (const k of await connectedAccounts()) {
    const acct = await loadAccount(k)
    if (!acct.posting_enabled) continue
    const { data: last } = await d.from('x_posts').select('posted_at').eq('account_key', k).order('posted_at', { ascending: false }).limit(1)
    if (last?.[0] && Date.now() - new Date(last[0].posted_at as string).getTime() < 15 * 60000) continue
    const { data: due } = await d.from('x_drafts').select('id').eq('account_key', k).eq('status', 'scheduled').lte('scheduled_for', new Date().toISOString()).order('scheduled_for').limit(2)
    for (const dr of due ?? []) {
      try { await postDraft(dr.id as string); posted.push(k) } catch (e) { errors.push(k + ': ' + msg(e)) }
    }
  }
  return { posted: posted.length, errors }
}

export async function approveDraft(id: string, text?: string) {
  const d = db()
  const { data: dr } = await d.from('x_drafts').select('*').eq('id', id).maybeSingle()
  if (!dr) throw new Error('Draft not found')
  const finalText = (text ?? dr.text as string).trim()
  if (!finalText) throw new Error('Tweet is empty')
  if (finalText.length > 280) throw new Error('Over 280 characters (' + finalText.length + ')')
  const acct = await loadAccount(dr.account_key as string)
  const { data: taken } = await d.from('x_drafts').select('scheduled_for').eq('account_key', dr.account_key).eq('status', 'scheduled').not('scheduled_for', 'is', null)
  const slot = nextFreeSlot(acct.post_times, (taken ?? []).map(t => t.scheduled_for as string))
  await d.from('x_drafts').update({
    text: finalText, original_text: dr.original_text ?? (finalText !== dr.text ? dr.text : null),
    status: 'scheduled', scheduled_for: slot, error: null, reject_reason: null,
  }).eq('id', id)
  return { scheduledFor: slot }
}

// ---------- adapt a specific tweet (link or pasted text) ----------
export async function adaptTweet(accountKey: string, input: { url?: string; text?: string }, count = 3) {
  const d = db()
  let id: string, row: Record<string, unknown>
  const url = (input.url ?? '').trim()
  if (url) {
    const m = url.match(/status(?:es)?\/(\d+)/) ?? url.match(/^(\d{8,25})$/)
    if (!m) throw new Error('Paste a tweet link like https://x.com/name/status/123...')
    if (!(await hasToken(accountKey))) throw new Error('Connect this account first (Setup tab)')
    const r = await getTweetWithAuthor(accountKey, m[1])
    const t = r.data
    if (!t) throw new Error('Could not read that tweet (deleted or private?)')
    const u = r.includes?.users?.find(x => x.id === t.author_id)
    const pm = t.public_metrics
    const likes = pm?.like_count ?? 0, reposts = pm?.retweet_count ?? 0, replies = pm?.reply_count ?? 0, quotes = pm?.quote_count ?? 0
    const followers = u?.public_metrics?.followers_count ?? null
    id = t.id
    const { data: ex } = await d.from('x_scouted').select('account_key').eq('tweet_id', id).maybeSingle()
    if (ex && ex.account_key !== accountKey) id = id + '_' + accountKey
    row = { tweet_id: id, account_key: accountKey, author: u?.username ?? 'unknown', text: t.text, posted_at: t.created_at ?? null, likes, reposts, replies, quotes, author_followers: followers, score: Math.round(((likes + 2 * reposts + 2 * replies + 2 * quotes) / Math.max(followers ?? 0, 500)) * 1000 * 100) / 100, scanned_at: new Date().toISOString() }
  } else if ((input.text ?? '').trim()) {
    id = 'manual_' + Date.now()
    row = { tweet_id: id, account_key: accountKey, author: 'pasted', text: input.text!.trim().slice(0, 1000), likes: 0, reposts: 0, replies: 0, quotes: 0, score: 0, scanned_at: new Date().toISOString() }
  } else throw new Error('Paste a tweet link or the tweet text')
  const { error } = await d.from('x_scouted').upsert(row, { onConflict: 'tweet_id' })
  if (error) throw new Error(error.message)
  return { ...(await generateDrafts(accountKey, count, id)), source: row.text as string, author: row.author as string }
}

// ---------- discover popular tweets by searching X (no watchlist needed) ----------
// Claude turns the account's topics (or the owner's keywords) into 2 X search queries; we search the last 7 days,
// keep tweets that clearly beat the author's usual engagement, and store them as inspiration. ~50 post reads (~$0.25).
export async function discoverTweets(accountKey: string, topic?: string | null) {
  const acct = await loadAccount(accountKey)
  const focus = (topic ?? '').trim()
  const raw = await claudeText(
    'You write search queries for the X (Twitter) API v2 recent-search endpoint. Return ONLY a JSON array of 2 strings.',
    `Find tweets that are popular and relevant to this account's niche so the owner can learn from what works.
Account: ${acct.name}
Topics: ${focus || acct.pillars}
Rules: each query uses plain keywords or short phrases (use OR between alternatives, wrap phrases in quotes, at most 4 alternatives), must end with " -is:retweet -is:reply lang:en", must be under 200 characters, no operators other than those and no min_faves. Make the 2 queries cover different angles of the niche.
Example: ["(\\"options trading\\" OR \\"trading psychology\\" OR overtrading) -is:retweet -is:reply lang:en", "..."]`, 600)
  const queries = parseJson<string[]>(raw).filter(q => typeof q === 'string' && q.length < 300).slice(0, 2)
  if (!queries.length) throw new Error('Could not build a search. Try again.')
  const rows = new Map<string, Record<string, unknown>>()
  const errors: string[] = []
  for (const q of queries) {
    try {
      const r = await searchRecent(accountKey, q, 25)
      for (const t of r.data ?? []) {
        const u = r.includes?.users?.find(x => x.id === t.author_id)
        const pm = t.public_metrics
        const likes = pm?.like_count ?? 0, reposts = pm?.retweet_count ?? 0, replies = pm?.reply_count ?? 0, quotes = pm?.quote_count ?? 0
        if (likes < 10) continue
        const followers = u?.public_metrics?.followers_count ?? null
        rows.set(t.id, { tweet_id: t.id, account_key: accountKey, author: u?.username ?? 'unknown', text: t.text, posted_at: t.created_at ?? null, likes, reposts, replies, quotes, author_followers: followers, score: Math.round(((likes + 2 * reposts + 2 * replies + 2 * quotes) / Math.max(followers ?? 0, 500)) * 1000 * 100) / 100, scanned_at: new Date().toISOString() })
      }
    } catch (e) { errors.push(msg(e)) }
  }
  const list = [...rows.values()].sort((a, b) => (b.score as number) - (a.score as number)).slice(0, 25)
  if (list.length) {
    const ids = list.map(r => r.tweet_id as string)
    const { data: ex } = await db().from('x_scouted').select('tweet_id,account_key').in('tweet_id', ids)
    const taken = new Set((ex ?? []).filter(x => x.account_key !== accountKey).map(x => x.tweet_id))
    const ok = list.filter(r => !taken.has(r.tweet_id as string))
    if (ok.length) { const { error } = await db().from('x_scouted').upsert(ok, { onConflict: 'tweet_id' }); if (error) throw new Error(error.message) }
  }
  if (!list.length && errors.length) throw new Error(errors[0])
  return { found: list.length, queries, errors }
}
