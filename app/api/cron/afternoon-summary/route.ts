import { NextRequest } from 'next/server'
import { GET as summary } from '../morning-summary/route'

// Vercel Cron entry point for the afternoon push: the rest of today (from 12:00).
export const maxDuration = 30

export async function GET(req: NextRequest) {
  const url = new URL(req.url)
  url.searchParams.set('mode', 'afternoon')
  return summary(new NextRequest(url, { headers: req.headers }))
}
