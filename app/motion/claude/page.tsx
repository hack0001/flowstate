'use client'
// Claude build view — the page Claude opens (with Claude in Chrome) while building a plan's shots.
// Shows the build brief as text plus, for every shot, its reference recordings and frame sheets at full size,
// and lets Claude mark a shot Built with a link to the finished clip.
import { Suspense, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { C as BASE, MONO } from '@/lib/theme'
import { listPlans, listShots, updateShot, buildBrief, type MotionPlan, type MotionShot } from '@/lib/motionPlans'
import { useReferenceBank } from '@/components/motion/ClipPicker'
import { fmtTime } from '@/lib/references'

const C = { ...BASE, teal: '#2FB8AC' }

export default function ClaudeViewPage() {
  return <Suspense fallback={<div style={{ minHeight:'100vh', background:C.bg }} />}><ClaudeView /></Suspense>
}

function ClaudeView() {
  const params = useSearchParams()
  const planId = params.get('plan')
  const [plans, setPlans] = useState<MotionPlan[]>([])
  const [shots, setShots] = useState<MotionShot[]>([])
  const [all, setAll] = useState(params.get('all') === '1')
  const [err, setErr] = useState<string | null>(null)
  const [mounted, setMounted] = useState(false)
  const bank = useReferenceBank()
  useEffect(() => setMounted(true), [])

  useEffect(() => {
    (async () => {
      const { plans, error } = await listPlans(); setPlans(plans); if (error) setErr(error)
      if (planId) { const { shots, error: e2 } = await listShots(planId); setShots(shots); if (e2) setErr(e2) }
    })()
  }, [planId])

  const plan = plans.find(p => p.id === planId) ?? null
  const picked = useMemo(() => shots.filter(s => all ? s.status !== 'skip' : s.status === 'approved' || s.status === 'built'), [shots, all])
  const brief = plan ? buildBrief(plan, shots, bank.byId, { only: all ? 'all' : 'approved', origin: typeof window !== 'undefined' ? window.location.origin : '' }) : ''

  const markBuilt = async (s: MotionShot, url: string) => {
    const patch = { status: 'built' as const, ...(url.trim() ? { output_url: url.trim() } : {}) }
    const { error } = await updateShot(s.id, patch)
    if (error) { setErr(error); return }
    setShots(ss => ss.map(x => x.id === s.id ? { ...x, ...patch } : x))
  }

  if (!mounted) return <div style={{ minHeight:'100vh', background:C.bg }} />
  return (
    <div style={{ minHeight:'100vh', background:C.bg, color:C.text, fontFamily:'Inter, system-ui, sans-serif', padding:'1.25rem', maxWidth:1200, margin:'0 auto' }}>
      <h1 style={{ fontSize:'1.2rem', margin:'0 0 4px' }} id="claude-view">Claude build view{plan ? ` — ${plan.title}` : ''}</h1>
      <div style={{ color:C.sec, fontSize:'0.8rem', marginBottom:12 }}>
        For Claude, opened with Claude in Chrome while building. Each shot lists its reference clips with a recording and frame sheets
        (frames in order, labelled with frame number at 30 fps from the clip&apos;s in point). Measure timings from the labels.
      </div>
      {err && <div style={{ color:C.red, fontSize:'0.8rem', marginBottom:10 }}>{err}</div>}

      {!planId && (
        <div>
          <div style={{ fontWeight:700, marginBottom:8 }}>Plans</div>
          {plans.map(p => <div key={p.id}><a href={`/motion/claude?plan=${p.id}`} style={{ color:C.teal }}>{p.title}</a> <span style={{ color:C.muted, fontSize:'0.75rem' }}>({p.id})</span></div>)}
        </div>
      )}

      {plan && (
        <>
          <label style={{ display:'inline-flex', gap:6, alignItems:'center', fontSize:'0.78rem', color:C.sec, marginBottom:12 }}>
            <input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} /> Show every shot (not only approved and built)
          </label>
          <details open style={{ marginBottom:18 }}>
            <summary style={{ cursor:'pointer', fontWeight:700 }}>Build brief (text)</summary>
            <pre id="brief" style={{ whiteSpace:'pre-wrap', fontFamily:MONO, fontSize:'0.74rem', lineHeight:1.5, background:C.surface, border:'1px solid '+C.border, borderRadius:8, padding:'0.8rem', color:C.sec }}>{brief}</pre>
          </details>

          {picked.length === 0 && <div style={{ color:C.sec }}>No approved or built shots in this plan yet.</div>}
          {picked.map(s => {
            const n = shots.indexOf(s) + 1
            const clips = s.clip_ids.map(id => bank.byId[id]).filter(Boolean)
            return (
              <section key={s.id} id={`shot-${n}`} style={{ borderTop:'1px solid '+C.border, padding:'1rem 0' }}>
                <h2 style={{ fontSize:'1rem', margin:'0 0 6px' }}>Shot {n} — {s.section} <span style={{ color:C.muted, fontWeight:400, fontSize:'0.8rem' }}>· {s.mode} · {s.status}{s.output_name ? ` · ${s.output_name}` : ''}</span></h2>
                <BuiltControl shot={s} onBuilt={url => markBuilt(s, url)} />
                {s.audio_notes && <div style={{ fontSize:'0.82rem', margin:'0 0 8px' }}><b>Sound / SFX for this shot:</b> {s.audio_notes}</div>}
                {clips.length === 0 && <div style={{ color:C.muted, fontSize:'0.8rem' }}>No reference clips attached.</div>}
                {clips.map((c, k) => {
                  const ytLink = c.ref?.youtube_id ? `https://youtu.be/${c.ref.youtube_id}?t=${Math.floor(c.start_s)}` : null
                  return (
                    <div key={c.id} id={`shot-${n}-ref-${k + 1}`} style={{ margin:'10px 0 16px', padding:'0.75rem', background:C.surface, border:'1px solid '+C.border, borderRadius:10 }}>
                      <div style={{ fontWeight:700, fontSize:'0.88rem' }}>Reference {k + 1}: {c.label}</div>
                      <div style={{ color:C.sec, fontSize:'0.76rem', margin:'3px 0 8px' }}>
                        {c.ref?.title}{c.ref?.creator ? ` (${c.ref.creator})` : ''} · {fmtTime(c.start_s)}–{fmtTime(c.end_s)} ({(c.end_s - c.start_s).toFixed(2)} s){c.tags.length ? ` · ${c.tags.join(', ')}` : ''}
                        {ytLink && <> · <a href={ytLink} target="_blank" rel="noreferrer" style={{ color:C.teal }}>YouTube</a></>}
                      </div>
                      {c.notes && <div style={{ fontSize:'0.82rem', marginBottom:8 }}><b>What to take:</b> {c.notes}</div>}
                      {(c.audio_notes || c.has_audio) && <div style={{ fontSize:'0.82rem', marginBottom:8 }}><b>Sound:</b> {c.audio_notes ?? ''}{c.has_audio ? ` (${c.audio_onsets?.length ?? 0} hits${c.audio_bpm ? `, ~${c.audio_bpm} BPM` : ''}; hit frames: ${(c.audio_onsets ?? []).join(', ')})` : ''}</div>}
                      {c.audio_sheet_path && bank.urls[c.audio_sheet_path] && <img id={`shot-${n}-ref-${k + 1}-audio`} src={bank.urls[c.audio_sheet_path]} alt={`Audio sheet for ${c.label}`} style={{ display:'block', width:'100%', borderRadius:6, margin:'6px 0 10px' }} />}
                      {!c.frame_sheets?.length && <div style={{ color:C.gold, fontSize:'0.78rem' }}>No frames for this clip yet — ask the creator to press Record for Claude / Make frames on it in the Reference Bank.</div>}
                      {c.recording_path && bank.urls[c.recording_path] && (
                        <video src={bank.urls[c.recording_path]} controls loop muted playsInline style={{ width:'100%', maxHeight:420, background:'#000', borderRadius:8, marginBottom:8 }} />
                      )}
                      {(c.frame_sheets ?? []).map((p, i) => bank.urls[p]
                        ? <img key={p} id={`shot-${n}-ref-${k + 1}-sheet-${i + 1}`} src={bank.urls[p]} alt={`Frame sheet ${i + 1} for ${c.label}`} style={{ display:'block', width:'100%', borderRadius:6, margin:'6px 0' }} />
                        : null)}
                    </div>
                  )
                })}
              </section>
            )
          })}
        </>
      )}
    </div>
  )
}

function BuiltControl({ shot, onBuilt }: { shot: MotionShot; onBuilt: (url: string) => void }) {
  const [url, setUrl] = useState(shot.output_url ?? '')
  return (
    <div style={{ display:'flex', gap:8, alignItems:'center', margin:'4px 0 8px', flexWrap:'wrap' }}>
      <input value={url} onChange={e => setUrl(e.target.value)} placeholder="Link to the finished clip (Drive)" aria-label="Built clip link"
        style={{ flex:'1 1 320px', padding:'0.4rem 0.6rem', background:C.surface, border:'1px solid '+C.border, borderRadius:6, color:C.text, fontFamily:'inherit', fontSize:'0.78rem' }} />
      <button onClick={() => onBuilt(url)} style={{ padding:'0.4rem 0.8rem', borderRadius:6, border:'1px solid '+C.gold, background:'rgba(184,147,90,0.12)', color:C.gold, cursor:'pointer', fontFamily:'inherit', fontSize:'0.78rem', fontWeight:600 }}>
        {shot.status === 'built' ? 'Built ✓ (update link)' : 'Mark built'}
      </button>
      {shot.output_url && <a href={shot.output_url} target="_blank" rel="noreferrer" style={{ color:C.gold, fontSize:'0.78rem' }}>Open clip</a>}
    </div>
  )
}
