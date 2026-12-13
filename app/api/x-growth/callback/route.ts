import { NextRequest, NextResponse } from 'next/server'
import { requireUser, createSupabaseServiceClient } from '@/lib/supabaseServer'
import { getMe, saveTokens, tokenRequest } from '@/lib/xApi'

// Step 2: X sends the browser back here with a code; swap it for tokens, save them (server only) and record the handle.
export async function GET(req: NextRequest) {
  const auth = await requireUser()
  if (!auth.ok) return auth.response
  const back = (q: string) => NextResponse.redirect(new URL('/x-growth?tab=setup&' + q, req.url))
  const p = req.nextUrl.searchParams
  if (p.get('error')) return back('error=' + encodeURIComponent('X said: ' + (p.get('error_description') ?? p.get('error'))))
  let saved: { state: string; verifier: string; account: string; redirectUri: string } | null = null
  try { saved = JSON.parse(req.cookies.get('x_oauth')?.value ?? '') } catch { /* below */ }
  if (!saved || saved.state !== p.get('state') || !p.get('code')) return back('error=' + encodeURIComponent('Connection expired. Press Connect again.'))
  try {
    const tokens = await tokenRequest({ grant_type: 'authorization_code', code: p.get('code')!, redirect_uri: saved.redirectUri, code_verifier: saved.verifier })
    await saveTokens(saved.account, tokens)
    const { data: u } = await getMe(saved.account)
    await createSupabaseServiceClient().from('x_accounts').update({
      handle: u.username, x_user_id: u.id, followers: u.public_metrics?.followers_count ?? null, following: u.public_metrics?.following_count ?? null, connected_at: new Date().toISOString(),
    }).eq('key', saved.account)
    const res = back('connected=' + saved.account + '&as=' + encodeURIComponent(u.username))
    res.cookies.delete('x_oauth')
    return res
  } catch (e) {
    return back('error=' + encodeURIComponent(e instanceof Error ? e.message : 'Could not connect'))
  }
}
