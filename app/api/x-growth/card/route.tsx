import { NextRequest } from 'next/server'
import { ImageResponse } from 'next/og'
import { requireUser } from '@/lib/supabaseServer'

// Makes a branded image card (1200x675 PNG) from a short headline, to attach to a tweet.
export const runtime = 'nodejs'
const BRAND: Record<string, { bg: string; fg: string; accent: string; label: string }> = {
  soundmoney: { bg: '#14110b', fg: '#f6efe0', accent: '#d4a64a', label: 'SoundMoney' },
  wealthmack: { bg: '#07130d', fg: '#eafff4', accent: '#00e08a', label: 'WealthMack' },
  derivativemedia: { bg: '#07121a', fg: '#eef8ff', accent: '#00b8ff', label: 'Derivative Media' },
}
const LIGHT = { bg: '#f7f5ef', fg: '#15151a' }

export async function GET(req: NextRequest) {
  const auth = await requireUser()
  if (!auth.ok) return auth.response
  const q = req.nextUrl.searchParams
  const text = (q.get('text') ?? '').trim().slice(0, 160) || 'Your headline here'
  const b = BRAND[q.get('account') ?? ''] ?? BRAND.derivativemedia
  const light = q.get('style') === 'light'
  const handle = (q.get('handle') ?? '').replace(/[^A-Za-z0-9_]/g, '')
  const bg = light ? LIGHT.bg : b.bg, fg = light ? LIGHT.fg : b.fg
  const size = text.length > 110 ? 54 : text.length > 70 ? 66 : text.length > 40 ? 78 : 92
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', background: bg, color: fg, padding: '70px 80px' }}>
        <div style={{ width: 90, height: 10, background: b.accent, borderRadius: 5 }} />
        <div style={{ display: 'flex', fontSize: size, fontWeight: 800, lineHeight: 1.15, letterSpacing: -1 }}>{text}</div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 30, color: b.accent, fontWeight: 700 }}>
          <span>{b.label}</span>
          {handle && <span style={{ color: fg, opacity: 0.6 }}>@{handle}</span>}
        </div>
      </div>
    ),
    { width: 1200, height: 675 },
  )
}
