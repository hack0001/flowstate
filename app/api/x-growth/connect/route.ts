import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import { requireUser } from '@/lib/supabaseServer'
import { X_SCOPES, xConfigured } from '@/lib/xApi'
import { ACCOUNT_KEYS } from '@/lib/xGrowth'

// Step 1 of connecting an X account: send the browser to X's consent screen (OAuth 2.0 with PKCE).
// IMPORTANT: be logged in to the account you are connecting (in this browser) before pressing Connect.
export async function GET(req: NextRequest) {
  const auth = await requireUser()
  if (!auth.ok) return auth.response
  const account = req.nextUrl.searchParams.get('account') ?? ''
  if (!(ACCOUNT_KEYS as readonly string[]).includes(account)) return NextResponse.json({ error: 'Unknown account' }, { status: 400 })
  if (!xConfigured()) return NextResponse.redirect(new URL('/x-growth?tab=setup&error=' + encodeURIComponent('Set X_CLIENT_ID and X_CLIENT_SECRET in Vercel first'), req.url))

  const state = crypto.randomBytes(16).toString('hex')
  const verifier = crypto.randomBytes(48).toString('base64url')
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url')
  const redirectUri = process.env.X_REDIRECT_URI?.trim() || new URL('/api/x-growth/callback', req.url).toString()
  const url = new URL('https://x.com/i/oauth2/authorize')
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('client_id', process.env.X_CLIENT_ID!.trim())
  url.searchParams.set('redirect_uri', redirectUri)
  url.searchParams.set('scope', X_SCOPES)
  url.searchParams.set('state', state)
  url.searchParams.set('code_challenge', challenge)
  url.searchParams.set('code_challenge_method', 'S256')

  const res = NextResponse.redirect(url)
  res.cookies.set('x_oauth', JSON.stringify({ state, verifier, account, redirectUri }), { httpOnly: true, secure: true, sameSite: 'lax', maxAge: 600, path: '/api/x-growth' })
  return res
}
