import { NextRequest } from 'next/server'
import { GET as summary } from '../morning-summary/route'

// Vercel Cron entry point for the evening push (tomorrow's summary). A separate path keeps the cron schedule free of
// query strings; it simply runs the morning-summary handler in "evening" mode.
export const maxDuration = 30

export async function GET(req: NextRequest) {
  const url = new URL(req.url)
  url.searchParams.set('mode', 'evening')
  return summary(new NextRequest(url, { headers: req.headers }))
}
