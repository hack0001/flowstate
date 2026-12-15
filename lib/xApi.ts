import { createSupabaseServiceClient } from '@/lib/supabaseServer'

// Server-only X (Twitter) API v2 client. One X developer app (OAuth 2.0, X_CLIENT_ID + X_CLIENT_SECRET); each of the
// three accounts is connected through "Connect" in FlowState, which stores that account's tokens in x_tokens
// (service-role only). Every call refreshes the access token when it is about to expire.
const API = 'https://api.x.com/2'
export const X_SCOPES = 'tweet.read tweet.write users.read offline.access media.write'
export const xConfigured = () => !!(process.env.X_CLIENT_ID?.trim() && process.env.X_CLIENT_SECRET?.trim())
const basic = () => 'Basic ' + Buffer.from(`${process.env.X_CLIENT_ID!.trim()}:${process.env.X_CLIENT_SECRET!.trim()}`).toString('base64')

export async function tokenRequest(params: Record<string, string>) {
  const res = await fetch(API + '/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: basic() },
    body: new URLSearchParams({ client_id: process.env.X_CLIENT_ID!.trim(), ...params }).toString(),
  })
  const j = await res.json().catch(() => ({})) as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; error?: string; error_description?: string }
  if (!res.ok || !j.access_token) throw new Error('X token error ' + res.status + ': ' + (j.error_description ?? j.error ?? 'unknown'))
  return j
}

export async function saveTokens(accountKey: string, j: { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string }) {
  const db = createSupabaseServiceClient()
  const { error } = await db.from('x_tokens').upsert({
    account_key: accountKey, access_token: j.access_token, refresh_token: j.refresh_token ?? null,
    expires_at: new Date(Date.now() + (j.expires_in ?? 7200) * 1000).toISOString(), scope: j.scope ?? X_SCOPES, updated_at: new Date().toISOString(),
  }, { onConflict: 'account_key' })
  if (error) throw new Error('Could not save X tokens: ' + error.message)
}

export async function hasToken(accountKey: string): Promise<boolean> {
  const { data } = await createSupabaseServiceClient().from('x_tokens').select('account_key').eq('account_key', accountKey).maybeSingle()
  return !!data
}

async function accessToken(accountKey: string): Promise<string> {
  const db = createSupabaseServiceClient()
  const { data } = await db.from('x_tokens').select('*').eq('account_key', accountKey).maybeSingle()
  if (!data) throw new Error('Account not connected to X yet')
  if (data.expires_at && new Date(data.expires_at).getTime() > Date.now() + 90_000) return data.access_token as string
  if (!data.refresh_token) throw new Error('X token expired: reconnect the account')
  const j = await tokenRequest({ grant_type: 'refresh_token', refresh_token: data.refresh_token as string })
  await saveTokens(accountKey, j)
  return j.access_token as string
}

async function call<T>(accountKey: string, path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(API + path, { ...init, headers: { ...(init.headers ?? {}), Authorization: 'Bearer ' + await accessToken(accountKey), 'Content-Type': 'application/json' }, cache: 'no-store' })
  const text = await res.text()
  if (!res.ok) {
    let hint = ''
    if (res.status === 401 || res.status === 403) {
      const { data } = await createSupabaseServiceClient().from('x_tokens').select('scope').eq('account_key', accountKey).maybeSingle()
      const scope = String(data?.scope ?? '')
      hint = scope.includes('tweet.write')
        ? ' | Token has write scope. Check the X app is set to "Read and write" and the Client ID/Secret in Vercel belong to this app, then Reconnect.'
        : ' | This account\'s token has no tweet.write permission (granted: ' + (scope || 'unknown') + '). In the X developer console set the app permissions to "Read and write", then press Reconnect in Setup.'
    }
    throw new Error('X API ' + res.status + ': ' + text.slice(0, 220) + hint)
  }
  return (text ? JSON.parse(text) : {}) as T
}

export type XMetrics = { like_count: number; retweet_count: number; reply_count: number; quote_count: number; impression_count?: number }
export type XUser = { id: string; username: string; name?: string; pinned_tweet_id?: string; public_metrics?: { followers_count: number; following_count: number; tweet_count: number } }
export type XTweet = { id: string; text: string; created_at?: string; public_metrics?: XMetrics; attachments?: { media_keys?: string[] } }

export const getMe = (k: string) => call<{ data: XUser }>(k, '/users/me?user.fields=public_metrics,pinned_tweet_id')
export const getUserByHandle = (k: string, handle: string) => call<{ data?: XUser }>(k, '/users/by/username/' + encodeURIComponent(handle.replace(/^@/, '')) + '?user.fields=public_metrics')
export const getUserTweets = (k: string, userId: string, max = 5) =>
  call<{ data?: XTweet[] }>(k, `/users/${userId}/tweets?max_results=${Math.max(5, Math.min(100, max))}&exclude=replies,retweets&tweet.fields=public_metrics,created_at,attachments`)
export const getTweets = (k: string, ids: string[]) => call<{ data?: XTweet[] }>(k, '/tweets?ids=' + ids.slice(0, 100).join(',') + '&tweet.fields=public_metrics')
export const postTweet = (k: string, text: string, opts: { replyTo?: string; quoteId?: string; mediaId?: string } = {}) =>
  call<{ data: { id: string; text: string } }>(k, '/tweets', { method: 'POST', body: JSON.stringify({
    text, ...(opts.replyTo ? { reply: { in_reply_to_tweet_id: opts.replyTo } } : {}), ...(opts.quoteId ? { quote_tweet_id: opts.quoteId } : {}), ...(opts.mediaId ? { media: { media_ids: [opts.mediaId] } } : {}) }) })

export type XCredits = { total_balance: number; prepaid_balance: number; free_balance: number }
export const getCredits = (k: string) => call<{ data: XCredits }>(k, '/usage/credits')

// Connection check: what the saved token is allowed to do, and whether X accepts it for reading.
export async function diagnose(k: string) {
  const { data } = await createSupabaseServiceClient().from('x_tokens').select('scope,expires_at,updated_at').eq('account_key', k).maybeSingle()
  if (!data) return { connected: false as const }
  let me: string | null = null, meError: string | null = null
  try { me = (await getMe(k)).data.username } catch (e) { meError = e instanceof Error ? e.message : String(e) }
  return { connected: true as const, scope: String(data.scope ?? ''), expires_at: data.expires_at as string, saved_at: data.updated_at as string, me, meError }
}

export const getTweetWithAuthor = (k: string, id: string) =>
  call<{ data?: XTweet & { author_id?: string }; includes?: { users?: XUser[] } }>(k, '/tweets/' + encodeURIComponent(id) + '?tweet.fields=public_metrics,created_at,author_id,attachments&expansions=author_id&user.fields=username,public_metrics')

// Recent search (last 7 days), most relevant first. Each tweet returned is billed as a post read.
export const searchRecent = (k: string, query: string, max = 25, startTime?: string) =>
  call<{ data?: (XTweet & { author_id?: string })[]; includes?: { users?: XUser[] } }>(k,
    '/tweets/search/recent?query=' + encodeURIComponent(query) + '&max_results=' + Math.max(10, Math.min(100, max)) +
    '&sort_order=relevancy&tweet.fields=public_metrics,created_at,author_id,attachments&expansions=author_id&user.fields=username,public_metrics' + (startTime ? '&start_time=' + encodeURIComponent(startTime) : ''))

// Upload one image (JPG/PNG/GIF/WEBP, up to 5 MB) and return its media id for use in a post.
export async function uploadImage(k: string, bytes: ArrayBuffer, mime: string): Promise<string> {
  if (bytes.byteLength > 5 * 1024 * 1024) throw new Error('Image is over 5 MB')
  const form = new FormData()
  form.append('media', new Blob([bytes], { type: mime }), 'image')
  form.append('media_category', 'tweet_image')
  form.append('media_type', mime)
  const res = await fetch(API + '/media/upload', { method: 'POST', headers: { Authorization: 'Bearer ' + await accessToken(k) }, body: form, cache: 'no-store' })
  const text = await res.text()
  if (!res.ok) throw new Error('X image upload ' + res.status + ': ' + text.slice(0, 200) + (res.status === 401 || res.status === 403 ? ' | Reconnect this account in Setup so it gets image permission.' : ''))
  const j = JSON.parse(text) as { data?: { id?: string } }
  if (!j.data?.id) throw new Error('X image upload returned no id')
  return j.data.id
}
