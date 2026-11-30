'use client'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import { getGscSites, getGscDaily, summarise, pctChange, siteLabel, addDays } from '@/lib/gscData'
import { DESK as D } from '@/lib/theme'
import { Grid } from '@/components/ui'

const nf = (n: number) => Math.round(n).toLocaleString('en-GB')
const box = { background: D.panel, border: '1px solid ' + D.line, borderRadius: 10, padding: '8px 10px', minWidth: 0 } as const
const cap = { fontSize: 9, letterSpacing: '.16em', textTransform: 'uppercase', color: D.mut } as const

// One small box per tracked Search Console site: clicks over the last 7 days + change vs the 7 before.
export function SeoStrip() {
  const router = useRouter()
  const [rows, setRows] = useState<{ site: string; clicks: number; impr: number; pct: number | null }[] | null>(null)
  useEffect(() => {
    (async () => {
      const { sites, error } = await getGscSites()
      if (error) { setRows([]); return }
      const tracked = sites.filter(s => s.tracked).map(s => s.site_url)
      const { rows: daily } = await getGscDaily(tracked, addDays(new Date().toISOString().slice(0, 10), -20))
      setRows(tracked.map(u => {
        const s = summarise(daily.filter(d => d.site_url === u), 7)
        return { site: u, clicks: s.now.clicks, impr: s.now.impressions, pct: s.hasPrev ? pctChange(s.now.clicks, s.prev.clicks) : null }
      }))
    })().catch(() => setRows([]))
  }, [])
  if (!rows || rows.length === 0) return null
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ ...cap, marginBottom: 5 }}>Sites · clicks, last 7 days</div>
      <Grid min={150} gap={8}>
        {rows.map(r => (
          <div key={r.site} onClick={() => router.push('/seo')} style={{ ...box, cursor: 'pointer' }}>
            <div style={{ ...cap, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textTransform: 'none', letterSpacing: 0, fontSize: 10 }}>{siteLabel(r.site)}</div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, marginTop: 2 }}>
              <span style={{ fontSize: 18, fontWeight: 700, color: D.teal }}>{nf(r.clicks)}</span>
              {r.pct !== null && isFinite(r.pct) && Math.abs(r.pct) >= 0.5 && (
                <span style={{ fontSize: 10, fontWeight: 700, color: r.pct > 0 ? D.teal : D.red }}>{r.pct > 0 ? '▲' : '▼'} {Math.abs(r.pct).toFixed(0)}%</span>
              )}
            </div>
            <div style={{ fontSize: 10, color: D.dim }}>{nf(r.impr)} impressions</div>
          </div>
        ))}
      </Grid>
    </div>
  )
}

type Stat = { platform: string; followers: number; prev_followers: number | null }
const DEFAULTS = ['X', 'Instagram', 'YouTube', 'TikTok']

// Follower boxes. Numbers are typed in by hand (click a box) -- none of these
// platforms give a free follower feed -- and the previous number is kept for the +/- change.
export function SocialStrip() {
  const [stats, setStats] = useState<Record<string, Stat>>({})
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [err, setErr] = useState(false)
  const [auto, setAuto] = useState<string[]>([])
  const load = () => supabase.from('social_stats').select('platform,followers,prev_followers').then(({ data, error }) => {
    if (error) { setErr(true); return }
    const m: Record<string, Stat> = {}
    for (const r of (data ?? []) as Stat[]) m[r.platform] = r
    setStats(m)
  })
  // Show what's stored, then ask the backend for fresh numbers (at most every 6h per browser).
  useEffect(() => {
    load().then(() => {
      let last = 0
      try { last = Number(localStorage.getItem('flowstate_social_refreshed') || 0) } catch {}
      if (Date.now() - last < 6 * 3600 * 1000) return
      fetch('/api/social/refresh', { method: 'POST' }).then(r => r.json()).then((d: { updated?: string[] }) => {
        try { localStorage.setItem('flowstate_social_refreshed', String(Date.now())) } catch {}
        setAuto(d.updated ?? [])
        if (d.updated?.length) load()
      }).catch(() => {})
    })
  }, [])
  const names = Array.from(new Set([...DEFAULTS, ...Object.keys(stats)]))

  async function save(platform: string) {
    const n = Math.max(0, parseInt(draft.replace(/[^\d]/g, ''), 10) || 0)
    const old = stats[platform]
    setEditing(null)
    if (draft.trim() === '' || (old && old.followers === n)) return
    const prev = old ? old.followers : null
    setStats(s => ({ ...s, [platform]: { platform, followers: n, prev_followers: prev } }))
    const { error } = await supabase.from('social_stats').upsert({ platform, followers: n, prev_followers: prev, updated_at: new Date().toISOString() }, { onConflict: 'platform' })
    if (error) setErr(true)
  }

  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ ...cap, marginBottom: 5 }}>Socials · followers {err && <span style={{ color: D.red, textTransform: 'none', letterSpacing: 0 }}>(run migration 063 to save)</span>}</div>
      <Grid min={110} gap={8}>
        {names.map(p => {
          const s = stats[p]
          const delta = s && s.prev_followers !== null ? s.followers - s.prev_followers : 0
          return (
            <div key={p} style={{ ...box, cursor: 'text' }} onClick={() => { if (editing !== p) { setEditing(p); setDraft(s ? String(s.followers) : '') } }}>
              <div style={cap}>{p}{auto.includes(p) && <span style={{ color: D.teal }}> · live</span>}</div>
              {editing === p ? (
                <input autoFocus value={draft} inputMode="numeric" onChange={e => setDraft(e.target.value)} onBlur={() => save(p)}
                  onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setEditing(null) }}
                  style={{ width: '100%', boxSizing: 'border-box', marginTop: 2, fontSize: 16, fontWeight: 700, background: 'transparent', color: D.fg, border: 'none', borderBottom: '1px solid ' + D.teal, outline: 'none', fontFamily: 'inherit' }} />
              ) : (
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, marginTop: 2 }}>
                  <span style={{ fontSize: 18, fontWeight: 700, color: s ? D.fg : D.dim }}>{s ? nf(s.followers) : '—'}</span>
                  {delta !== 0 && <span style={{ fontSize: 10, fontWeight: 700, color: delta > 0 ? D.teal : D.red }}>{delta > 0 ? '+' : ''}{nf(delta)}</span>}
                </div>
              )}
              {!s && editing !== p && <div style={{ fontSize: 10, color: D.dim }}>click to set</div>}
            </div>
          )
        })}
      </Grid>
    </div>
  )
}
