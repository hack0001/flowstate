'use client'
import { Suspense, useCallback, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { ChevronLeft } from 'lucide-react'
import { C } from '@/lib/theme'
import { supabase } from '@/lib/supabase'
import { Spinner } from '@/components/Spinner'
import { type XAcct, type XDraft, type XWatch, type XScouted, type XNote, type XPlan, type XEngage, type XNews, type XPost, type XFollow, xRun } from '@/lib/xTypes'
import { QueueTab } from '@/components/xgrowth/QueueTab'
import { NewsTab } from '@/components/xgrowth/NewsTab'
import { PlanTab } from '@/components/xgrowth/PlanTab'
import { EngageTab } from '@/components/xgrowth/EngageTab'
import { TodayTab } from '@/components/xgrowth/TodayTab'
import { IdeasTab } from '@/components/xgrowth/IdeasTab'
import { ScheduleTab } from '@/components/xgrowth/ScheduleTab'
import { ScoutTab } from '@/components/xgrowth/ScoutTab'
import { AnalyticsTab } from '@/components/xgrowth/AnalyticsTab'
import { SetupTab, type XStatus } from '@/components/xgrowth/SetupTab'

type Taste = { account_key: string; profile: string; based_on: number; updated_at: string }
const TABS = [['today', 'Today'], ['plan', 'Plan'], ['queue', 'Queue'], ['schedule', 'Schedule'], ['news', 'News'], ['scout', 'Scout'], ['engage', 'Engage'], ['ideas', 'Ideas'], ['analytics', 'Analytics'], ['setup', 'Setup']] as const
type Tab = typeof TABS[number][0]

function XGrowth() {
  const router = useRouter()
  const sp = useSearchParams()
  const [tab, setTab] = useState<Tab>((TABS.find(t => t[0] === sp.get('tab'))?.[0]) ?? 'today')
  const [accts, setAccts] = useState<XAcct[]>([])
  const [key, setKey] = useState<string>('')
  const [drafts, setDrafts] = useState<XDraft[]>([])
  const [watch, setWatch] = useState<XWatch[]>([])
  const [scouted, setScouted] = useState<XScouted[]>([])
  const [posts, setPosts] = useState<XPost[]>([])
  const [follows, setFollows] = useState<XFollow[]>([])
  const [notes, setNotes] = useState<XNote[]>([])
  const [plans, setPlans] = useState<XPlan[]>([])
  const [news, setNews] = useState<XNews[]>([])
  const [engage, setEngage] = useState<XEngage[]>([])
  const [tastes, setTastes] = useState<Taste[]>([])
  const [status, setStatus] = useState<XStatus>(null)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)
  const [credits, setCredits] = useState<string>('')

  const reload = useCallback(async () => {
    const [a, d, w, s, p, f, t, nt, pl, en, nw] = await Promise.all([
      supabase.from('x_accounts').select('*').order('name'),
      supabase.from('x_drafts').select('*').order('created_at', { ascending: false }).limit(300),
      supabase.from('x_watch').select('*').order('handle'),
      supabase.from('x_scouted').select('*').order('score', { ascending: false }).limit(300),
      supabase.from('x_posts').select('*').order('posted_at', { ascending: false }).limit(500),
      supabase.from('x_follower_log').select('*').order('day', { ascending: false }).limit(400),
      supabase.from('x_taste').select('*'),
      supabase.from('x_notes').select('*').order('created_at', { ascending: false }).limit(200),
      supabase.from('x_plan').select('*').order('created_at', { ascending: false }).limit(10),
      supabase.from('x_engage').select('*').order('created_at', { ascending: false }).limit(200),
      supabase.from('x_news').select('*').order('fetched_at', { ascending: false }).limit(120),
    ])
    const first = [a, d, w, s, p, f, t, nt, pl, en, nw].find(r => r.error)
    if (first?.error) setErr(/does not exist|schema cache/i.test(first.error.message) ? 'Tables missing. Run supabase/migrations/075_x_growth.sql and 076_x_growth_extras.sql and 077_x_plan_engage.sql, 078_x_images.sql and 079_x_news.sql in the Supabase SQL editor.' : first.error.message)
    else setErr(null)
    setAccts((a.data ?? []) as XAcct[]); setDrafts((d.data ?? []) as XDraft[]); setWatch((w.data ?? []) as XWatch[])
    setScouted((s.data ?? []) as XScouted[]); setPosts((p.data ?? []) as XPost[]); setFollows((f.data ?? []) as XFollow[]); setTastes((t.data ?? []) as Taste[]); setNotes((nt.data ?? []) as XNote[]); setPlans((pl.data ?? []) as XPlan[]); setEngage((en.data ?? []) as XEngage[]); setNews((nw.data ?? []) as XNews[])
    setKey(k => k || ((a.data ?? [])[0] as XAcct | undefined)?.key || '')
    setLoading(false)
  }, [])

  useEffect(() => { reload(); xRun<NonNullable<XStatus>>({ action: 'status' }).then(r => { if (!r.error) setStatus(r) }) }, [reload])

  const acct = accts.find(a => a.key === key)
  const loadCredits = useCallback(async () => {
    if (!key) return
    setCredits('…')
    const r = await xRun<{ total_balance: number; prepaid_balance: number }>({ action: 'credits', account: key })
    setCredits(r.error ? '' : 'X credit: $' + Number(r.total_balance).toFixed(2) + (r.prepaid_balance < 0 ? ' (overdrawn)' : ''))
  }, [key])
  useEffect(() => { if (acct?.connected_at) loadCredits(); else setCredits('') }, [key, acct?.connected_at, loadCredits])
  const connected = sp.get('connected'), error = sp.get('error')
  const pending = (k: string) => drafts.filter(d => d.account_key === k && d.status === 'pending').length

  return (
    <div style={{ minHeight: '100vh', background: C.bg, color: C.text, fontFamily: 'system-ui,sans-serif', padding: '1rem' }}>
      <div style={{ maxWidth: 1000, margin: '0 auto' }}>
        <button onClick={() => router.push('/')} style={{ background: 'none', border: 'none', color: C.sec, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.2rem', fontFamily: 'inherit', fontSize: '0.8rem', padding: 0 }}><ChevronLeft size={14} /> Home</button>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: '1rem', flexWrap: 'wrap', margin: '0.4rem 0 0.8rem' }}>
          <h1 style={{ fontSize: '1.4rem', margin: 0 }}>X Growth</h1>
          {credits && <button onClick={loadCredits} title="Refresh balance" style={{ background: 'none', border: '1px solid ' + C.border, borderRadius: '1rem', padding: '0.15rem 0.7rem', color: credits.includes('overdrawn') || credits.includes('$0.00') ? C.red : C.green, fontFamily: 'inherit', fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer' }}>{credits}</button>}
        </div>
        {connected && <div style={{ color: C.green, fontSize: '0.82rem', marginBottom: '0.6rem' }}>Connected {connected}.</div>}
        {error && <div style={{ color: C.red, fontSize: '0.82rem', marginBottom: '0.6rem', overflowWrap: 'anywhere' }}>Connect failed: {error}</div>}
        {err && <div style={{ color: C.red, fontSize: '0.84rem', marginBottom: '0.8rem' }}>{err}</div>}
        {loading ? <Spinner /> : !acct ? null : (
          <>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.8rem' }}>
              {accts.map(a => {
                const on = a.key === key, n = pending(a.key)
                return <button key={a.key} onClick={() => setKey(a.key)} style={{ padding: '0.45rem 0.9rem', borderRadius: '2rem', border: '1px solid ' + (on ? C.cyan : C.border), background: on ? C.cyan + '22' : C.card, color: on ? C.cyan : C.text, fontFamily: 'inherit', fontWeight: 700, fontSize: '0.84rem', cursor: 'pointer' }}>
                  {a.name}{n > 0 && <span style={{ marginLeft: '0.4rem', background: C.amber, color: '#000', borderRadius: '1rem', padding: '0 0.4rem', fontSize: '0.7rem' }}>{n}</span>}
                </button>
              })}
            </div>
            <div style={{ display: 'flex', gap: '1.2rem', borderBottom: '1px solid ' + C.border, marginBottom: '1rem', overflowX: 'auto', whiteSpace: 'nowrap' }}>
              {TABS.map(([k, label]) => <button key={k} onClick={() => setTab(k)} style={{ background: 'none', border: 'none', borderBottom: '2px solid ' + (tab === k ? C.cyan : 'transparent'), color: tab === k ? C.cyan : C.sec, padding: '0.5rem 0', fontFamily: 'inherit', fontWeight: 700, fontSize: '0.86rem', cursor: 'pointer' }}>{label}{k === 'schedule' && drafts.some(d => d.status === 'scheduled') ? ` (${drafts.filter(d => d.status === 'scheduled').length})` : ''}</button>)}
            </div>
            {tab === 'today' && <TodayTab key={acct.key} acct={acct} drafts={drafts} watch={watch} go={t => setTab(t as Tab)} />}
            {tab === 'plan' && <PlanTab key={acct.key} acct={acct} plan={plans.find(p => p.account_key === key) ?? null} reload={reload} />}
            {tab === 'engage' && <EngageTab acct={acct} items={engage} reload={reload} />}
            {tab === 'queue' && <QueueTab acct={acct} drafts={drafts.filter(d => d.account_key === key)} scouted={scouted} reload={reload} />}
            {tab === 'schedule' && <ScheduleTab accts={accts} drafts={drafts} reload={reload} />}
            {tab === 'news' && <NewsTab acct={acct} news={news} reload={reload} />}
            {tab === 'scout' && <ScoutTab acct={acct} watch={watch} scouted={scouted} reload={reload} />}
            {tab === 'ideas' && <IdeasTab acct={acct} notes={notes} reload={reload} />}
            {tab === 'analytics' && <AnalyticsTab acct={acct} posts={posts} follows={follows} reload={reload} />}
            {tab === 'setup' && <SetupTab key={acct.key} acct={acct} taste={tastes.find(t => t.account_key === key) ?? null} status={status} reload={reload} />}
          </>
        )}
      </div>
    </div>
  )
}

export default function Page() { return <Suspense fallback={<Spinner />}><XGrowth /></Suspense> }
