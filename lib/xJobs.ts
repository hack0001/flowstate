import { createSupabaseServiceClient } from '@/lib/supabaseServer'
import { getMe, getUserByHandle, getUserTweets, getTweets, getTweetWithAuthor, searchRecent, uploadImage, postTweet, hasToken, xConfigured } from '@/lib/xApi'
import { ACCOUNT_KEYS, RULES, claudeText, claudeSearch, parseJson, engagement, loadAccount, nextFreeSlot } from '@/lib/xGrowth'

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
      await db().from('x_accounts').update({ handle: u.username, x_user_id: u.id, followers: pm?.followers_count ?? null, following: pm?.following_count ?? null, pinned_tweet_id: u.pinned_tweet_id ?? null }).eq('key', k)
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
          return { tweet_id: t.id, account_key: k, author: w.handle, text: t.text, posted_at: t.created_at ?? null, likes, reposts, replies, quotes, author_followers: followers, score: Math.round((eng / Math.max(followers ?? 0, 500)) * 1000 * 100) / 100, scanned_at: new Date().toISOString(), has_media: !!t.attachments?.media_keys?.length }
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
type Gen = { text: string; topic?: string; format?: string; inspired_by?: string | null; thread?: string[]; image_text?: string | null; news_id?: string | null }
export const FORMAT_GUIDE: Record<string, string> = {
  'hot take': 'Every tweet is a punchy standalone hot take: a bold, counterintuitive opener, specific details where you are certain of them. The reader should think "wait, really?".',
  'stat hook': 'Open with a striking fact or number, then one practical insight. Only use facts you are certain are true; never invent statistics.',
  'funny': 'Every tweet is genuinely funny: dry, observational, self-aware humour that fits this niche (a setup then a punchline, relatable everyday pain, wry understatement, a sharp comparison). Specific beats generic. Never forced puns, never mocking people or groups, nothing offensive, no financial advice. Reads like something a witty person would actually post.',
  'meme': 'Every tweet is the caption or setup for a meme-style image: short, funny and visual, built to be paired with a reaction or meme image. Put the image caption text in "image_text" (max 14 words).',
  'pinned': 'Each item is a PINNED PROFILE POST: the first thing a new visitor reads before deciding to follow. "text" is a strong hook that says who this account is for and the promise of following it. "thread" is an optional array of 1 to 3 short follow-up tweets covering what they will get (the topics and the angle), why this account is worth trusting (only real, general credibility from the account description, never invented results or numbers), and a clear reason to follow. No links (the bio carries the link). Confident, specific, human. Each tweet under 270 characters. Give the 3 items clearly different angles.',
  'explainer': 'Explain one concept in language anyone understands. Everyday analogy, zero jargon, never boring.',
  'news reaction': 'React to a current trend in this niche with a clear, opinionated point of view. Never invent news, quotes or specifics.',
  'thread': 'Each item is a THREAD: "text" is the hook tweet (a clear promise plus curiosity), and "thread" is an array of 3 to 5 follow-up tweets that build the argument, the last one a punchy takeaway. Every tweet under 270 characters, written to be read in order.',
  'quote': 'Each tweet is COMMENTARY that will be posted as a quote-tweet of the picked tweet (it appears underneath yours). Add your own sharp insight or angle in 1 to 3 short lines under 250 characters. Do not repeat or paraphrase the quoted tweet.',
}
export const splitThread = (raw: string) => {
  const parts = raw.split(/\n\s*---+\s*\n/).map(x => x.trim()).filter(Boolean)
  if (!parts.length) throw new Error('Tweet is empty')
  const bad = parts.findIndex(x => x.length > 280)
  if (bad >= 0) throw new Error((parts.length > 1 ? 'Tweet ' + (bad + 1) + ' of the thread' : 'Tweet') + ' is over 280 characters (' + parts[bad].length + ')')
  if (parts.length > 10) throw new Error('A thread can have at most 10 tweets')
  return { text: parts[0], thread: parts.length > 1 ? parts.slice(1) : null }
}
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

export async function generateDrafts(accountKey: string, count = 8, inspiredId?: string | null, opts: { format?: string; idea?: string } = {}) {
  const acct = await loadAccount(accountKey)
  const fmt = opts.format && FORMAT_GUIDE[opts.format] ? opts.format : ''
  const n = Math.max(1, Math.min(fmt === 'thread' ? 4 : fmt === 'pinned' ? 3 : 15, count))
  const d = db()
  if (fmt === 'quote' && !inspiredId) throw new Error('Quote-tweets need a tweet to quote: use the Quote button on a scouted tweet')
  const [{ data: taste }, { data: approved }, { data: rejected }, { data: edited }, { data: top }, { data: recent }] = await Promise.all([
    d.from('x_taste').select('profile').eq('account_key', accountKey).maybeSingle(),
    d.from('x_drafts').select('text').eq('account_key', accountKey).in('status', ['scheduled', 'posted']).order('created_at', { ascending: false }).limit(8),
    d.from('x_drafts').select('text,reject_reason').eq('account_key', accountKey).eq('status', 'rejected').order('created_at', { ascending: false }).limit(6),
    d.from('x_drafts').select('original_text,text').eq('account_key', accountKey).not('original_text', 'is', null).order('created_at', { ascending: false }).limit(4),
    d.from('x_posts').select('text,likes,reposts,replies,impressions').eq('account_key', accountKey).order('likes', { ascending: false }).limit(5),
    d.from('x_drafts').select('text').eq('account_key', accountKey).order('created_at', { ascending: false }).limit(40),
  ])
  let inspo: { tweet_id: string; author: string; text: string; likes: number; reposts: number; score: number; analysis?: { hook?: string; why?: string } | null; has_media?: boolean }[] = []
  if (inspiredId) {
    const { data } = await d.from('x_scouted').select('tweet_id,author,text,likes,reposts,score,analysis,has_media').eq('tweet_id', inspiredId)
    inspo = (data ?? []) as typeof inspo
  } else {
    const { data } = await d.from('x_scouted').select('tweet_id,author,text,likes,reposts,score,analysis,has_media').eq('account_key', accountKey).eq('used', false).order('score', { ascending: false }).limit(8)
    inspo = (data ?? []) as typeof inspo
  }

  const { data: notes } = opts.idea || inspiredId ? { data: [] as { text: string }[] } : await d.from('x_notes').select('text').eq('account_key', accountKey).eq('done', false).order('created_at', { ascending: false }).limit(6)
  const mixed = !fmt && !opts.idea && !inspiredId
  const { data: newsRows } = await d.from('x_news').select('id,title,source,summary,age').eq('account_key', accountKey).eq('used', false).gte('fetched_at', new Date(Date.now() - 4 * 86400000).toISOString()).order('fetched_at', { ascending: false }).limit(10)
  if (fmt === 'quote') {
    const real = (inspiredId ?? '').split('_')[0]
    if (!/^\d+$/.test(real)) throw new Error('Quote-tweets need a real tweet (use a link or a scouted tweet, not pasted text)')
  }

  const system = `You write tweets for the X account "${acct.name}"${acct.handle ? ' (@' + acct.handle + ')' : ''}.

WHO THEY ARE AND HOW THEY SOUND:
${acct.voice}

CONTENT PILLARS:
${acct.pillars}

${RULES}`
  const sec = (title: string, body: string | null) => (body && body.trim() ? `\n## ${title}\n${body}\n` : '')
  const user = `Write ${n} new tweets for this account.
${sec('CURRENT NEWS AND DEVELOPMENTS (last 48 hours)', (newsRows ?? []).map(x => `- [news ${x.id}] ${x.title}${x.source ? ' (' + x.source + (x.age ? ', ' + x.age : '') + ')' : ''}${x.summary ? ': ' + x.summary : ''}`).join('\n'))}
${mixed ? sec('TIMELINESS (important)', 'At least 6 of every 10 tweets must react to something CURRENT from the news list above or the popular-tweets list below: a clear, opinionated take or genuinely useful angle on it, in the account\'s voice. Only state facts that appear in those lists, never invent details, quotes or numbers about an event. The rest can be evergreen or modelled on successful tweets. Generic evergreen tweets that nobody cares about are the failure to avoid. Set the format of news tweets to "news reaction" and set news_id.') : ''}
${fmt ? sec('REQUIRED FORMAT', FORMAT_GUIDE[fmt]) : sec('MIX OF TWEETS', 'Roughly one in five tweets should be genuinely funny: dry, observational, self-aware humour that fits the niche (setup then punchline, relatable pain, wry understatement). It is Twitter, so it should not all be serious. Never forced puns, never mocking people, nothing offensive. Set the format of those tweets to "funny".')}
${opts.idea ? sec('THE OWNER\'S IDEA TO TURN INTO TWEETS (stay on this idea, give each tweet a different angle)', opts.idea) : ''}
${sec('The owner\'s saved ideas (use or build on them where they fit)', (notes ?? []).map(x => '- ' + x.text).join('\n'))}
${sec('WHAT THE OWNER HAS LEARNED TO LIKE (follow this closely)', taste?.profile ?? null)}
${sec('Tweets the owner APPROVED (match this quality and feel)', (approved ?? []).map(x => '- ' + x.text).join('\n'))}
${sec('Tweets the owner REJECTED (avoid this)', (rejected ?? []).map(x => '- ' + x.text + (x.reject_reason ? '   [reason: ' + x.reject_reason + ']' : '')).join('\n'))}
${sec('How the owner EDITED AI drafts (learn the preferred wording)', (edited ?? []).filter(x => x.original_text !== x.text).map(x => 'AI wrote: ' + x.original_text + '\nOwner changed to: ' + x.text).join('\n\n'))}
${sec('This account\'s best performing posts', (top ?? []).map(x => `- ${x.text}   (${x.likes} likes, ${x.reposts} reposts, ${x.impressions} views)`).join('\n'))}
${inspiredId ? '\n## THE OWNER PICKED THIS TWEET TO ADAPT\nIt worked well elsewhere. Keep the underlying insight and hook structure, but translate it into THIS account\'s niche, pillars and voice. Entirely new wording and examples, nothing that could pass as a copy. Give each of the ' + n + ' tweets a different angle.\n' : ''}${sec('Popular tweets from other accounts, for INSPIRATION ONLY (hook structure and angle, never wording)', inspo.map(x => `- [id ${x.tweet_id}] @${x.author}: ${x.text}   (${x.likes} likes, ${x.reposts} reposts)${x.has_media ? '   [this tweet had an image]' : ''}${x.analysis?.hook ? '   [hook: ' + x.analysis.hook + '; why it works: ' + (x.analysis.why ?? '') + ']' : ''}`).join('\n'))}
${sec('Already written recently (do NOT repeat these ideas)', (recent ?? []).slice(0, 25).map(x => '- ' + x.text).join('\n'))}

Return ONLY a JSON array of exactly ${n} objects, no markdown:
[{"text":"the tweet"${fmt === 'thread' || fmt === 'pinned' ? ',"thread":["follow-up 1","follow-up 2","follow-up 3"]' : ''},"topic":"which pillar it belongs to","format":"hot take | question | stat | story | list | myth vs reality | how-to","inspired_by":"the id of the inspiration tweet it drew on, or null","news_id":"the id (the part after 'news ') of the news item it reacts to, or null","image_text":"for tweets that would do better with an image card: a short punchy headline of at most 80 characters to put on the image, otherwise null (use for roughly a third of tweets, mainly stat, list and hot-take tweets and ones inspired by a tweet that had an image)"}]`

  const raw = await claudeText(system, user, 4000)
  const list = parseJson<Gen[]>(raw)
  const seen = new Set((recent ?? []).map(x => norm(x.text as string)))
  const rows = list
    .filter(g => g && typeof g.text === 'string')
    .map(g => ({ ...g, text: g.text.trim() }))
    .filter(g => g.text.length > 10 && g.text.length <= 280 && !seen.has(norm(g.text)))
    .filter(g => fmt !== 'thread' || (Array.isArray(g.thread) && g.thread.length >= 2 && g.thread.every(t => typeof t === 'string' && t.trim().length > 0 && t.length <= 280)))
    .map(g => ({ account_key: accountKey, image_text: typeof g.image_text === 'string' && g.image_text.trim() ? g.image_text.trim().slice(0, 100) : null, text: g.text, thread: (fmt === 'thread' || fmt === 'pinned') && Array.isArray(g.thread) && g.thread.length ? g.thread.filter(t => typeof t === 'string' && t.trim() && t.length <= 280).map(t => t.trim()) : null, news_title: g.news_id ? (newsRows ?? []).find(n => n.id === g.news_id)?.title ?? null : null, quote_tweet_id: fmt === 'quote' ? (inspiredId ?? '').split('_')[0] : null, topic: g.topic ?? null, format: fmt || (g.format ?? null), inspired_by: g.inspired_by && inspo.some(i => i.tweet_id === g.inspired_by) ? g.inspired_by : null, source: 'ai', status: 'pending' }))
  if (!rows.length) throw new Error('The AI returned no usable tweets. Try again.')
  const { error } = await d.from('x_drafts').insert(rows)
  if (error) throw new Error(error.message)
  const usedIds = rows.map(r => r.inspired_by).filter(Boolean) as string[]
  const usedNews = rows.map(r => (list.find(g => g.text.trim() === r.text)?.news_id)).filter(id => !!id && (newsRows ?? []).some(n => n.id === id)) as string[]
  if (usedNews.length) await d.from('x_news').update({ used: true }).in('id', usedNews)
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
    let mediaId: string | undefined
    if (dr.image_url) {
      const img = await fetch(dr.image_url as string, { cache: 'no-store' })
      if (!img.ok) throw new Error('Could not load the attached image (' + img.status + ')')
      const mime = (img.headers.get('content-type') ?? 'image/png').split(';')[0]
      mediaId = await uploadImage(dr.account_key as string, await img.arrayBuffer(), mime)
    }
    const { data } = await postTweet(dr.account_key as string, dr.text as string, { quoteId: (dr.quote_tweet_id as string | null) ?? undefined, mediaId })
    const now = new Date().toISOString()
    let threadError: string | null = null
    if (Array.isArray(dr.thread)) {
      let prev = data.id
      for (const t of dr.thread as string[]) {
        try { prev = (await postTweet(dr.account_key as string, t, { replyTo: prev })).data.id } catch (e) { threadError = 'Thread stopped part-way: ' + msg(e).slice(0, 200); break }
      }
    }
    await d.from('x_drafts').update({ status: 'posted', posted_at: now, tweet_id: data.id, error: threadError }).eq('id', draftId)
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
  const parsed = splitThread(text ?? [dr.text as string, ...((dr.thread as string[] | null) ?? [])].join('\n---\n'))
  const finalText = parsed.text
  const acct = await loadAccount(dr.account_key as string)
  const { data: taken } = await d.from('x_drafts').select('scheduled_for').eq('account_key', dr.account_key).eq('status', 'scheduled').not('scheduled_for', 'is', null)
  const slot = nextFreeSlot(acct.post_times, (taken ?? []).map(t => t.scheduled_for as string))
  await d.from('x_drafts').update({
    text: finalText, thread: parsed.thread, original_text: dr.original_text ?? (finalText !== dr.text ? dr.text : null),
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
    row = { tweet_id: id, account_key: accountKey, author: u?.username ?? 'unknown', text: t.text, posted_at: t.created_at ?? null, likes, reposts, replies, quotes, author_followers: followers, score: Math.round(((likes + 2 * reposts + 2 * replies + 2 * quotes) / Math.max(followers ?? 0, 500)) * 1000 * 100) / 100, scanned_at: new Date().toISOString(), has_media: !!t.attachments?.media_keys?.length }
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
        rows.set(t.id, { tweet_id: t.id, account_key: accountKey, author: u?.username ?? 'unknown', text: t.text, posted_at: t.created_at ?? null, likes, reposts, replies, quotes, author_followers: followers, score: Math.round(((likes + 2 * reposts + 2 * replies + 2 * quotes) / Math.max(followers ?? 0, 500)) * 1000 * 100) / 100, scanned_at: new Date().toISOString(), has_media: !!t.attachments?.media_keys?.length })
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

// ---------- why a tweet worked (hook analysis) ----------
export async function analyseTweet(tweetId: string) {
  const d = db()
  const { data: t } = await d.from('x_scouted').select('text,author,likes,reposts,replies,author_followers').eq('tweet_id', tweetId).maybeSingle()
  if (!t) throw new Error('Tweet not found')
  const raw = await claudeText('You analyse why tweets perform. Return ONLY JSON.',
    `Tweet by @${t.author} (${t.likes} likes, ${t.reposts} reposts, ${t.replies} replies${t.author_followers ? ', ' + t.author_followers + ' followers' : ''}):\n${t.text}\n\nReturn {"hook":"2-4 word name of the hook pattern, e.g. Stat Hook, Contrarian, Hard Truth, Relatable Loss, List, Story","why":"2 sentences on the psychological trigger and why it outperformed"}`, 500)
  const a = parseJson<{ hook?: string; why?: string }>(raw)
  const analysis = { hook: String(a.hook ?? '').slice(0, 60), why: String(a.why ?? '').slice(0, 400) }
  await d.from('x_scouted').update({ analysis }).eq('tweet_id', tweetId)
  return analysis
}

// ---------- video script for an idea ----------
export async function writeScript(noteId: string) {
  const d = db()
  const { data: n } = await d.from('x_notes').select('text,account_key').eq('id', noteId).maybeSingle()
  if (!n) throw new Error('Idea not found')
  const acct = await loadAccount(n.account_key as string)
  const script = await claudeText(`You write short talking-head video scripts (30 to 60 seconds) for the X account "${acct.name}". Voice: ${acct.voice}\nNo AI-sounding phrases, no em dashes, no invented statistics. Sound like a real person talking.`,
    `Idea: ${n.text}\n\nWrite: HOOK (the first 3 seconds, makes people stop), 3 to 4 short TALKING POINTS as bullets, and a punchy CLOSE. Label the sections.`, 700)
  await d.from('x_notes').update({ script }).eq('id', noteId)
  return { script }
}

// ---------- shared: turn an account's topics into X search queries ----------
async function buildQueries(acct: { name: string; pillars: string }, focus: string, extra = '') {
  const raw = await claudeText(
    'You write search queries for the X (Twitter) API v2 recent-search endpoint. Return ONLY a JSON array of 2 strings.',
    `${extra}Account: ${acct.name}\nTopics: ${focus || acct.pillars}\nRules: each query uses plain keywords or short phrases (OR between alternatives, quotes around phrases, at most 4 alternatives), must end with " -is:retweet -is:reply lang:en", under 200 characters, no other operators. The 2 queries cover different angles of the niche.`, 600)
  const q = parseJson<string[]>(raw).filter(x => typeof x === 'string' && x.length < 300).slice(0, 2)
  if (!q.length) throw new Error('Could not build a search. Try again.')
  return q
}

// ---------- Content Strategist: a 7-day plan ----------
export async function generatePlan(accountKey: string) {
  const d = db()
  const acct = await loadAccount(accountKey)
  const [{ data: taste }, { data: top }, { data: recent }, { data: inspo }, { data: notes }, { data: news }] = await Promise.all([
    d.from('x_taste').select('profile').eq('account_key', accountKey).maybeSingle(),
    d.from('x_posts').select('text,topic,format,likes,reposts,impressions').eq('account_key', accountKey).gt('checks', 0).order('likes', { ascending: false }).limit(8),
    d.from('x_drafts').select('text').eq('account_key', accountKey).order('created_at', { ascending: false }).limit(25),
    d.from('x_scouted').select('text,author,score,analysis').eq('account_key', accountKey).order('score', { ascending: false }).limit(8),
    d.from('x_notes').select('text').eq('account_key', accountKey).eq('done', false).limit(6),
    d.from('x_news').select('title,source').eq('account_key', accountKey).gte('fetched_at', new Date(Date.now() - 4 * 86400000).toISOString()).order('fetched_at', { ascending: false }).limit(10),
  ])
  const lines = (a: Record<string, unknown>[] | null, f: (x: Record<string, unknown>) => string) => (a ?? []).map(x => '- ' + f(x)).join('\n') || '(none yet)'
  const raw = await claudeText(
    `You are the content strategist for the X account "${acct.name}". Voice: ${acct.voice}\nPillars: ${acct.pillars}\n${RULES}`,
    `Build a 7-day content plan: one slot per day, starting today (${new Date().toLocaleDateString('en-GB', { timeZone: 'Europe/London', weekday: 'long' })}). Vary formats and pillars (include 1 or 2 funny days), double down on what works, cover gaps the niche is covering.

What the owner likes: ${taste?.profile || '(not learned yet)'}
Best performing own posts:
${lines(top, x => x.text + ' (' + x.likes + ' likes' + (x.format ? ', ' + x.format : '') + ')')}
Popular tweets in the niche right now:
${lines(inspo, x => '@' + x.author + ': ' + x.text + ((x.analysis as { hook?: string } | null)?.hook ? ' [' + (x.analysis as { hook: string }).hook + ']' : ''))}
Current news in the niche (at least half of the days must react to something current from here or the popular tweets):
${lines(news, x => x.title + (x.source ? ' (' + x.source + ')' : ''))}
Owner's saved ideas:
${lines(notes, x => String(x.text))}
Recently written (do not repeat):
${lines(recent, x => String(x.text))}

Return ONLY a JSON array of exactly 7 objects: [{"day":"Mon","topic":"which pillar","format":"one of: hot take | stat hook | explainer | news reaction | funny | thread","angle":"the specific idea in one sentence","hook":"a draft opening line"}]`, 2500)
  const items = parseJson<{ day: string; topic: string; format: string; angle: string; hook: string }[]>(raw)
    .filter(i => i && typeof i.angle === 'string').slice(0, 7)
    .map(i => ({ day: String(i.day ?? '').slice(0, 12), topic: String(i.topic ?? '').slice(0, 60), format: FORMAT_GUIDE[i.format] && i.format !== 'quote' ? i.format : 'hot take', angle: i.angle.slice(0, 300), hook: String(i.hook ?? '').slice(0, 280) }))
  if (!items.length) throw new Error('The AI returned no plan. Try again.')
  const { error } = await d.from('x_plan').insert({ account_key: accountKey, items })
  if (error) throw new Error(error.message)
  return { items: items.length }
}

const c0 = (u: string | undefined, set: Set<string>) => !!u && set.has(u.toLowerCase())
// ---------- Engagement Hunter: fresh conversations worth joining, with reply drafts ----------
// You post the replies yourself (X bans automated replies); this only finds the tweets and drafts options.
export async function huntEngagement(accountKey: string, topic?: string | null, mode: 'big' | 'fresh' = 'big') {
  const d = db()
  const acct = await loadAccount(accountKey)
  const queries = await buildQueries(acct, (topic ?? '').trim(), 'Find tweets someone in this niche could add a smart reply to.\n')
  const hours = mode === 'big' ? 24 : 12
  const since = new Date(Date.now() - hours * 3600_000).toISOString()
  const results = await Promise.all((mode === 'big' ? queries : queries.slice(0, 1)).map(q => searchRecent(accountKey, q, mode === 'big' ? 25 : 30, since).catch(() => ({ data: [] as never[], includes: { users: [] as never[] } }))))
  const r = { data: results.flatMap(x => x.data ?? []), includes: { users: results.flatMap(x => x.includes?.users ?? []) } }
  const { data: watched } = await d.from('x_watch').select('handle').eq('account_key', accountKey)
  const watchSet = new Set((watched ?? []).map(w => String(w.handle).toLowerCase()))
  const now = Date.now()
  const cands = (r.data ?? []).map(t => {
    const u = r.includes?.users?.find(x => x.id === t.author_id)
    const pm = t.public_metrics
    const hrs = Math.max(0.5, (now - new Date(t.created_at ?? now).getTime()) / 3600_000)
    const followers = u?.public_metrics?.followers_count ?? 0
    const likes = pm?.like_count ?? 0, replies = pm?.reply_count ?? 0
    const boost = c0(u?.username, watchSet) ? 1.5 : 1
    return { t, u, followers, likes, replies, score: ((likes + 2 * replies) / (hrs + 2)) * Math.log10(followers + 10) * boost }
  }).filter(c => c.u && (mode === 'big' ? c.followers >= 20000 && c.likes >= 50 && c.replies <= 400 : c.followers >= 500 && c.likes >= 3 && c.replies <= 80) && c.t.text.length > 40 && c.u.username.toLowerCase() !== (acct.handle ?? '').toLowerCase())
    .sort((a, b) => b.score - a.score).slice(0, 8)
  if (!cands.length) return { found: 0 }
  const { data: have } = await d.from('x_engage').select('tweet_id').eq('account_key', accountKey).in('tweet_id', cands.map(c => c.t.id))
  const haveSet = new Set((have ?? []).map(x => x.tweet_id as string))
  const fresh = cands.filter(c => !haveSet.has(c.t.id))
  if (!fresh.length) return { found: 0 }
  const raw = await claudeText(
    `You draft replies for the X account "${acct.name}". Voice: ${acct.voice}\nPillars: ${acct.pillars}`,
    `For each tweet below write 2 different reply options the account could post. Each reply: under 240 characters, adds a real insight, a sharp opinion or a good question, sounds like a person (not a brand), no links, no hashtags, no flattery ("great post"), no self-promotion, no invented facts, no AI-sounding phrases or em dashes.

${fresh.map(c => `[id ${c.t.id}] @${c.u!.username}: ${c.t.text}`).join('\n\n')}

Return ONLY JSON: [{"id":"the id","replies":["option 1","option 2"]}]`, 2500)
  const drafts = parseJson<{ id: string; replies: string[] }[]>(raw)
  const rows = fresh.map(c => ({
    account_key: accountKey, tweet_id: c.t.id, author: c.u!.username, author_followers: c.followers, text: c.t.text, likes: c.likes, replies: c.replies, posted_at: c.t.created_at ?? null,
    reply_options: (drafts.find(x => x.id === c.t.id)?.replies ?? []).filter(x => typeof x === 'string' && x.length <= 280).slice(0, 2),
  })).filter(x => x.reply_options.length)
  if (rows.length) { const { error } = await d.from('x_engage').insert(rows); if (error) throw new Error(error.message) }
  return { found: rows.length }
}

// ---------- Growth Analyst + Competitor Spy: plain-English review ----------
export async function reviewGrowth(accountKey: string) {
  const d = db()
  const acct = await loadAccount(accountKey)
  const [{ data: posts }, { data: follows }, { data: comp }] = await Promise.all([
    d.from('x_posts').select('text,topic,format,posted_at,likes,reposts,replies,impressions').eq('account_key', accountKey).gt('checks', 0).order('posted_at', { ascending: false }).limit(40),
    d.from('x_follower_log').select('day,followers').eq('account_key', accountKey).order('day', { ascending: false }).limit(30),
    d.from('x_scouted').select('text,author,likes,reposts,score,analysis').eq('account_key', accountKey).order('score', { ascending: false }).limit(10),
  ])
  if (!posts?.length) throw new Error('No measured posts yet. Post a few tweets and check back after a day.')
  const f = follows ?? []
  const gained = f.length > 1 ? f[0].followers - f[f.length - 1].followers : null
  const text = await claudeText(`You are a blunt, practical X growth analyst for "${acct.name}". Plain English, no hype, no AI-sounding phrases, no em dashes.`,
    `Pillars: ${acct.pillars}
Follower change over the period: ${gained === null ? 'unknown' : gained}
Own posts (newest first):
${posts.map(p => `- [${p.topic ?? '?'} / ${p.format ?? '?'} / ${new Date(p.posted_at as string).toLocaleString('en-GB', { timeZone: 'Europe/London', weekday: 'short', hour: '2-digit' })}] ${String(p.text).slice(0, 140)} => ${p.likes} likes, ${p.reposts} reposts, ${p.replies} replies, ${p.impressions ?? 0} views`).join('\n')}
Top tweets from competitors and the niche:
${(comp ?? []).map(c => `- @${c.author}: ${String(c.text).slice(0, 140)} (${c.likes} likes)${(c.analysis as { hook?: string } | null)?.hook ? ' [' + (c.analysis as { hook: string }).hook + ']' : ''}`).join('\n') || '(none scouted)'}

Write under 220 words in three short sections with these exact headings: "What is working", "Gaps vs competitors", "Do next week" (3 specific actions). Use only the data above.`, 900)
  return { review: text.trim() }
}

// ---------- weekly batch: fresh drafts for every connected account (cron) ----------
export async function weeklyDrafts(count = 6) {
  const out: Record<string, unknown> = {}
  for (const k of await connectedAccounts()) {
    try {
      const { count: pending } = await db().from('x_drafts').select('id', { count: 'exact', head: true }).eq('account_key', k).eq('status', 'pending')
      if ((pending ?? 0) >= 10) { out[k] = { skipped: 'already ' + pending + ' waiting for review' }; continue }
      await refreshNews(k).catch(() => null)   // fresh headlines first so the drafts are current
      out[k] = await generateDrafts(k, count)
    } catch (e) { out[k] = { error: msg(e) } }
  }
  return out
}

// ---------- current news (Claude web search) so tweets are timely ----------
export async function refreshNews(accountKey: string) {
  const d = db()
  const acct = await loadAccount(accountKey)
  const topics = (acct.news_queries ?? '').split('\n').map(x => x.trim()).filter(Boolean).slice(0, 6)
  if (!topics.length) throw new Error('Add news topics for this account in Setup first')
  const raw = await claudeSearch(
    'You are a news researcher. Use web search to find what is happening RIGHT NOW. Only report real, current stories from reputable sources, published in the last 48 hours where possible. Never invent a story or a URL.',
    `Find the most newsworthy, conversation-worthy current developments (last 48 hours) for an X account called "${acct.name}" about:\n${topics.map(t => '- ' + t).join('\n')}\n\nSearch up to 4 times, then reply with ONLY a JSON array of up to 10 items (most tweetable first): [{"title":"neutral factual headline, max 120 chars","source":"publisher","url":"the article URL","summary":"one factual sentence","age":"e.g. 5h ago"}]`, 3500, 4)
  const items = parseJson<{ title: string; source?: string; url: string; summary?: string; age?: string }[]>(raw)
    .filter(i => i && typeof i.title === 'string' && /^https?:\/\//.test(String(i.url)))
    .slice(0, 10)
    .map(i => ({ account_key: accountKey, title: i.title.slice(0, 200), source: i.source?.slice(0, 80) ?? null, url: i.url, summary: i.summary?.slice(0, 300) ?? null, age: i.age?.slice(0, 30) ?? null }))
  if (!items.length) return { found: 0 }
  const { error } = await d.from('x_news').upsert(items, { onConflict: 'account_key,url', ignoreDuplicates: true })
  if (error) throw new Error(error.message)
  return { found: items.length }
}
