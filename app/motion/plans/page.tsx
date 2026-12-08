'use client'
// Animation Plans — go through a video's script section by section, draft animation ideas with Claude
// (using the SoundMoney motion system), attach Reference Bank clips, approve, and copy a build brief.
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import {
  ChevronLeft, Plus, Sparkles, Copy, Trash2, ArrowUp, ArrowDown, FileText, Film, Library, Scissors, X,
  ChevronDown, ChevronRight, Download, Loader2, Eye, ExternalLink, Music,
} from 'lucide-react'
import { C as BASE, MONO } from '@/lib/theme'
import {
  listPlans, createPlan, updatePlan, deletePlan, listShots, addShot, updateShot, deleteShot, reorderShots, listVideos,
  splitScript, estSeconds, buildBrief, SHOT_MODES, SHOT_STATUSES,
  type MotionPlan, type MotionShot, type VideoOption, type ShotStatus, type ShotMode, type PlanAudio,
} from '@/lib/motionPlans'
import { MOTION_STYLE_PROMPT, IDEA_FORMAT } from '@/lib/motionStylePrompt'
import { ClipPicker, useReferenceBank, type BankClip } from '@/components/motion/ClipPicker'

const C = { ...BASE, teal: '#2FB8AC' }
const MODELS = [
  { id: 'claude-sonnet-5', label: 'Sonnet 5 (good, fast)' },
  { id: 'claude-opus-4-8', label: 'Opus 4.8 (best)' },
  { id: 'claude-haiku-4-5-20251001', label: 'Haiku 4.5 (quick)' },
]
const inputStyle: React.CSSProperties = {
  width:'100%', padding:'0.5rem 0.65rem', background:C.surface, border:'1px solid '+C.border,
  borderRadius:'0.5rem', color:C.text, fontFamily:'inherit', fontSize:'0.82rem', outline:'none', boxSizing:'border-box',
}
const btn = (accent = false, danger = false): React.CSSProperties => ({
  display:'inline-flex', alignItems:'center', gap:6, padding:'0.45rem 0.75rem', borderRadius:'0.5rem', cursor:'pointer',
  border:'1px solid '+(accent ? C.teal : danger ? 'rgba(255,68,102,0.4)' : C.border),
  background: accent ? 'rgba(47,184,172,0.12)' : C.card, color: accent ? C.teal : danger ? C.red : C.text,
  fontSize:'0.78rem', fontWeight:600, fontFamily:'inherit', whiteSpace:'nowrap',
})
const label: React.CSSProperties = { fontSize:'0.66rem', fontWeight:700, color:C.sec, textTransform:'uppercase', letterSpacing:'0.06em', marginBottom:4, display:'block' }
const fmtDur = (sec: number) => sec < 90 ? `${Math.round(sec)} s` : `${Math.floor(sec / 60)} min ${Math.round(sec % 60)} s`
const slug = (s: string) => s.replace(/^\s*(section|part|chapter|scene)\s*\d+\s*[-–:.]?\s*/i, '').replace(/[^A-Za-z0-9]+/g, ' ').trim().split(' ').filter(Boolean).slice(0, 3).map(w => w[0].toUpperCase() + w.slice(1).toLowerCase()).join('') || 'Shot'

async function consult(systemPrompt: string, userPrompt: string, model: string): Promise<{ text: string; error: string | null }> {
  try {
    const res = await fetch('/api/content/consult', { method:'POST', headers:{ 'Content-Type':'application/json' }, body: JSON.stringify({ systemPrompt, userPrompt, model, maxTokens: 2500 }) })
    const data = await res.json()
    if (data?.error) return { text:'', error: typeof data.error === 'string' ? data.error : JSON.stringify(data.error) }
    const text = (data?.content ?? []).filter((b: { type: string }) => b.type === 'text').map((b: { text?: string }) => b.text ?? '').join('\n').trim()
    return text ? { text, error: null } : { text:'', error: 'Empty response from Claude' + (data?.stop_reason ? ` (${data.stop_reason})` : '') }
  } catch (e) { return { text:'', error: String(e) } }
}
function parseIdea(text: string): { idea: string; mode: ShotMode; shot_card: string } | null {
  const m = text.match(/\{[\s\S]*\}/)
  if (!m) return null
  try {
    const j = JSON.parse(m[0])
    const mode = SHOT_MODES.some(x => x.id === j.mode) ? j.mode : 'signature'
    const card = Array.isArray(j.shot_card) ? j.shot_card.map((x: string) => '- ' + x).join('\n') : String(j.shot_card ?? '')
    return { idea: String(j.idea ?? ''), mode, shot_card: card }
  } catch { return null }
}

export default function AnimationPlansPage() {
  return <Suspense fallback={<div style={{ minHeight:'100vh', background:C.bg }} />}><AnimationPlans /></Suspense>
}

function AnimationPlans() {
  const router = useRouter()
  const params = useSearchParams()
  const planId = params.get('id')
  const [mounted, setMounted] = useState(false)
  const [plans, setPlans] = useState<MotionPlan[]>([])
  const [counts, setCounts] = useState<Record<string, Record<string, number>>>({})
  const [err, setErr] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  useEffect(() => setMounted(true), [])

  const loadPlans = useCallback(async () => {
    const { plans, error } = await listPlans()
    setPlans(plans); if (error) setErr(error)
    // status counts per plan for the overview
    const entries = await Promise.all(plans.map(async p => {
      const { shots } = await listShots(p.id)
      const c: Record<string, number> = { total: shots.length }
      shots.forEach(s => { c[s.status] = (c[s.status] ?? 0) + 1 })
      return [p.id, c] as const
    }))
    setCounts(Object.fromEntries(entries))
  }, [])
  useEffect(() => { if (!planId) loadPlans() }, [planId, loadPlans])

  if (!mounted) return <div style={{ minHeight:'100vh', background:C.bg }} />
  if (planId) return <PlanView id={planId} onBack={() => router.push('/motion/plans')} />

  return (
    <div style={{ minHeight:'100vh', background:C.bg, color:C.text, fontFamily:'Inter, system-ui, sans-serif' }}>
      <Header title="Animation Plans" onBack={() => router.push('/')}>
        <button style={btn(true)} onClick={() => setCreating(c => !c)}><Plus size={14} />New plan</button>
      </Header>
      {err && <Banner text={err} error />}
      {creating && <NewPlan onCancel={() => setCreating(false)} onCreated={id => router.push('/motion/plans?id=' + id)} />}
      <div style={{ padding:'1rem 1.25rem', display:'grid', gridTemplateColumns:'repeat(auto-fill,minmax(280px,1fr))', gap:12 }}>
        {plans.length === 0 && !creating && (
          <div style={{ color:C.sec, fontSize:'0.85rem', lineHeight:1.7, maxWidth:620 }}>
            <div style={{ fontWeight:700, color:C.text, marginBottom:6 }}>How it works</div>
            1. <b>New plan</b>: pick a video and import its script from the Google Doc (or paste it). It&apos;s split into sections.<br />
            2. Go through each section: write a rough idea or press <b>Draft</b> and Claude proposes one using the SoundMoney motion rules.<br />
            3. Attach Reference Bank clips for the moves you want, then mark shots <b>Approved</b>.<br />
            4. <b>Copy build brief</b> and paste it into a Claude session on the Flowstate repo. Claude builds, renders and QA-checks the approved shots.
          </div>
        )}
        {plans.map(p => {
          const c = counts[p.id] ?? {}
          return (
            <button key={p.id} onClick={() => router.push('/motion/plans?id=' + p.id)} style={{ textAlign:'left', background:C.card, border:'1px solid '+C.border, borderRadius:12, padding:'0.9rem', cursor:'pointer', color:C.text, fontFamily:'inherit' }}>
              <div style={{ display:'flex', gap:8, alignItems:'center' }}>
                <span style={{ width:10, height:10, borderRadius:5, background: p.accent === 'gold' ? C.gold : C.teal }} />
                <div style={{ fontWeight:700, fontSize:'0.9rem', flex:1 }}>{p.title}</div>
                <span style={{ fontSize:'0.66rem', color:C.sec }}>{p.format === 'short' ? 'Short' : 'Long form'}</span>
              </div>
              <div style={{ fontSize:'0.72rem', color:C.sec, marginTop:6 }}>{c.total ?? 0} shots · {c.approved ?? 0} approved · {c.built ?? 0} built · {c['in-edit'] ?? 0} in edit</div>
              <Progress counts={c} />
              <div style={{ fontSize:'0.64rem', color:C.muted, marginTop:6 }}>Updated {new Date(p.updated_at).toLocaleString('en-GB')}</div>
            </button>
          )
        })}
      </div>
    </div>
  )
}

function Header({ title, onBack, children }: { title: string; onBack: () => void; children?: React.ReactNode }) {
  const router = useRouter()
  return (
    <div style={{ display:'flex', alignItems:'center', gap:10, padding:'0.9rem 1.25rem', borderBottom:'1px solid '+C.border, flexWrap:'wrap' }}>
      <button onClick={onBack} style={{ ...btn(), padding:'0.4rem' }} aria-label="Back"><ChevronLeft size={16} /></button>
      <div style={{ fontWeight:800, fontSize:'1rem' }}>{title}</div>
      <div style={{ flex:1 }} />
      <button style={btn()} onClick={() => router.push('/references')}><Library size={14} />Reference Bank</button>
      <button style={btn()} onClick={() => router.push('/motion')}><Film size={14} />Motion Studio</button>
      {children}
    </div>
  )
}
const Banner = ({ text, error }: { text: string; error?: boolean }) =>
  <div style={{ padding:'0.5rem 1.25rem', fontSize:'0.78rem', color: error ? C.red : C.teal, borderBottom:'1px solid '+C.border, whiteSpace:'pre-wrap' }}>{text}</div>

function Progress({ counts }: { counts: Record<string, number> }) {
  const total = counts.total || 0
  if (!total) return null
  return (
    <div style={{ display:'flex', height:5, borderRadius:3, overflow:'hidden', background:C.surface, marginTop:8 }}>
      {SHOT_STATUSES.filter(s => s.id !== 'idea').map(s => <div key={s.id} style={{ width: `${((counts[s.id] ?? 0) / total) * 100}%`, background:s.color }} />)}
    </div>
  )
}

// ---------------- New plan ----------------

function NewPlan({ onCancel, onCreated }: { onCancel: () => void; onCreated: (id: string) => void }) {
  const [videos, setVideos] = useState<VideoOption[]>([])
  const [videoId, setVideoId] = useState('')
  const [title, setTitle] = useState('')
  const [url, setUrl] = useState('')
  const [text, setText] = useState('')
  const [format, setFormat] = useState<'long' | 'short'>('long')
  const [accent, setAccent] = useState<'teal' | 'gold'>('teal')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => { listVideos().then(({ videos }) => setVideos(videos)) }, [])
  const sections = useMemo(() => text.trim() ? splitScript(text) : [], [text])

  const pickVideo = (id: string) => {
    setVideoId(id)
    const v = videos.find(x => x.id === id)
    if (!v) return
    setTitle(v.title)
    if (v.script_url) setUrl(v.script_url)
    if (/short/i.test(v.format ?? '') && !/long|both/i.test(v.format ?? '')) setFormat('short')
    if (/gold|wealth|history|empire|war|rich/i.test(v.title)) setAccent('gold')
  }
  const importDoc = async () => {
    if (!url.trim()) { setErr('Paste the Google Doc link, or pick a video that has one.'); return }
    setBusy(true); setErr(null)
    try {
      const res = await fetch('/api/gdocs?url=' + encodeURIComponent(url.trim()))
      const data = await res.json()
      if (data?.error) setErr('Could not read the doc: ' + data.error)
      else setText(String(data.text ?? ''))
    } catch (e) { setErr(String(e)) }
    setBusy(false)
  }
  const create = async () => {
    if (!title.trim()) { setErr('Give the plan a title.'); return }
    if (!sections.length) { setErr('Import or paste the script first.'); return }
    setBusy(true)
    const { plan, error } = await createPlan({ title: title.trim(), content_item_id: videoId || null, script_url: url.trim() || null, script_text: text, format, accent }, sections)
    setBusy(false)
    if (error || !plan) { setErr(error); return }
    onCreated(plan.id)
  }

  return (
    <div style={{ padding:'1rem 1.25rem', borderBottom:'1px solid '+C.border, background:C.surface }}>
      <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit,minmax(240px,1fr))', gap:12 }}>
        <div>
          <span style={label}>Video (from Content)</span>
          <select style={{ ...inputStyle, cursor:'pointer' }} value={videoId} onChange={e => pickVideo(e.target.value)}>
            <option value="">— None / paste a script —</option>
            {videos.map(v => <option key={v.id} value={v.id}>{v.title}{v.script_url ? '' : ' (no script link)'}</option>)}
          </select>
        </div>
        <div><span style={label}>Plan title</span><input style={inputStyle} value={title} onChange={e => setTitle(e.target.value)} placeholder="Video 02 — …" /></div>
        <div>
          <span style={label}>Format · accent</span>
          <div style={{ display:'flex', gap:6, flexWrap:'wrap' }}>
            <button style={btn(format === 'long')} onClick={() => setFormat('long')}>Long form</button>
            <button style={btn(format === 'short')} onClick={() => setFormat('short')}>Short</button>
            <button style={{ ...btn(accent === 'teal'), }} onClick={() => setAccent('teal')}><span style={{ width:9, height:9, borderRadius:5, background:C.teal }} />Teal</button>
            <button style={btn(accent === 'gold')} onClick={() => setAccent('gold')}><span style={{ width:9, height:9, borderRadius:5, background:C.gold }} />Gold</button>
          </div>
        </div>
      </div>
      <div style={{ marginTop:12 }}>
        <span style={label}>Script</span>
        <div style={{ display:'flex', gap:8 }}>
          <input style={inputStyle} value={url} onChange={e => setUrl(e.target.value)} placeholder="Google Doc link" />
          <button style={btn(true)} onClick={importDoc} disabled={busy}>{busy ? <Loader2 size={14} className="spin" /> : <FileText size={14} />}Import from Doc</button>
        </div>
        <textarea style={{ ...inputStyle, minHeight:140, marginTop:8, resize:'vertical', fontFamily:MONO, fontSize:'0.76rem' }} value={text} onChange={e => setText(e.target.value)} placeholder="…or paste the script here. Headings like “Section 3”, “# Title” or ALL-CAPS lines become sections; otherwise it's split every ~140 words." />
      </div>
      {sections.length > 0 && (
        <div style={{ marginTop:10, fontSize:'0.74rem', color:C.sec }}>
          <b style={{ color:C.text }}>{sections.length} sections</b> · ~{fmtDur(sections.reduce((a, s) => a + (estSeconds(s.script_excerpt) ?? 0), 0))} of VO:{' '}
          {sections.slice(0, 14).map(s => s.section).join(' · ')}{sections.length > 14 ? ' …' : ''}
        </div>
      )}
      {err && <div style={{ color:C.red, fontSize:'0.78rem', marginTop:10 }}>{err}</div>}
      <div style={{ display:'flex', gap:8, marginTop:12 }}>
        <button style={btn(true)} onClick={create} disabled={busy}><Plus size={14} />Create plan</button>
        <button style={btn()} onClick={onCancel}>Cancel</button>
      </div>
      <style>{`.spin{animation:spin 1s linear infinite}@keyframes spin{to{transform:rotate(360deg)}}`}</style>
    </div>
  )
}

// ---------------- Plan view ----------------

function PlanView({ id, onBack }: { id: string; onBack: () => void }) {
  const [plan, setPlan] = useState<MotionPlan | null>(null)
  const [shots, setShots] = useState<MotionShot[]>([])
  const [err, setErr] = useState<string | null>(null)
  const [flash, setFlash] = useState<string | null>(null)
  const [saveState, setSaveState] = useState<Record<string, 'pending' | 'saving' | 'saved' | 'error'>>({})
  const [model, setModel] = useState(MODELS[0].id)
  const [drafting, setDrafting] = useState<Record<string, boolean>>({})
  const [bulk, setBulk] = useState<{ done: number; total: number } | null>(null)
  const [picker, setPicker] = useState<string | null>(null)
  const [filter, setFilter] = useState<ShotStatus | 'all'>('all')
  const [showAudio, setShowAudio] = useState(false)
  const bank = useReferenceBank()
  const pending = useRef<Record<string, Partial<MotionShot>>>({})
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({})
  const planPending = useRef<Partial<MotionPlan>>({})
  const planTimer = useRef<ReturnType<typeof setTimeout>>()
  const shotsRef = useRef(shots); shotsRef.current = shots
  const stopBulk = useRef(false)

  useEffect(() => {
    (async () => {
      const [{ plans, error }, { shots, error: e2 }] = await Promise.all([listPlans(), listShots(id)])
      setPlan(plans.find(p => p.id === id) ?? null); setShots(shots); setErr(error ?? e2)
    })()
  }, [id])

  const showFlash = (t: string) => { setFlash(t); setTimeout(() => setFlash(null), 3500) }

  // ---- autosave (debounced per shot) ----
  const flushShot = useCallback(async (sid: string) => {
    const patch = pending.current[sid]; if (!patch) return
    delete pending.current[sid]
    setSaveState(s => ({ ...s, [sid]: 'saving' }))
    const { error } = await updateShot(sid, patch)
    if (error) { setSaveState(s => ({ ...s, [sid]: 'error' })); setErr('Not saved: ' + error); return }
    setSaveState(s => ({ ...s, [sid]: pending.current[sid] ? 'pending' : 'saved' }))
  }, [])
  const patchShot = useCallback((sid: string, patch: Partial<MotionShot>, immediate = false) => {
    setShots(ss => ss.map(s => s.id === sid ? { ...s, ...patch } : s))
    pending.current[sid] = { ...pending.current[sid], ...patch }
    setSaveState(s => ({ ...s, [sid]: 'pending' }))
    clearTimeout(timers.current[sid])
    timers.current[sid] = setTimeout(() => flushShot(sid), immediate ? 0 : 800)
  }, [flushShot])
  const patchPlan = (patch: Partial<MotionPlan>) => {
    setPlan(p => p ? { ...p, ...patch } : p)
    planPending.current = { ...planPending.current, ...patch }
    clearTimeout(planTimer.current)
    planTimer.current = setTimeout(async () => {
      const pp = planPending.current; planPending.current = {}
      const { error } = await updatePlan(id, pp); if (error) setErr('Not saved: ' + error)
    }, 800)
  }
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (Object.keys(pending.current).length || Object.keys(planPending.current).length) {
        Object.keys(pending.current).forEach(flushShot); e.preventDefault(); e.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', h); return () => window.removeEventListener('beforeunload', h)
  }, [flushShot])

  // ---- Claude drafting ----
  const draft = async (sid: string): Promise<boolean> => {
    const all = shotsRef.current, i = all.findIndex(s => s.id === sid), s = all[i]
    if (!s || !plan) return false
    setDrafting(d => ({ ...d, [sid]: true }))
    const prev = all.slice(Math.max(0, i - 3), i).filter(x => x.idea).map(x => `- ${x.section}: [${x.mode}] ${x.idea}`)
    const clips = s.clip_ids.map(cid => bank.byId[cid]).filter(Boolean) as BankClip[]
    const user = [
      `Video: "${plan.title}" · ${plan.format === 'short' ? 'YouTube Short, 1080x1920' : 'long-form, 1920x1080'} · accent: ${plan.accent}.`,
      prev.length ? `Previous sections' ideas (vary from these, keep the same visual world):\n${prev.join('\n')}` : 'This is the first section with an idea.',
      `SECTION ${i + 1} of ${all.length}: "${s.section}" (~${s.duration_s ?? estSeconds(s.script_excerpt) ?? '?'} s of VO)\nScript:\n"""\n${s.script_excerpt}\n"""`,
      s.idea.trim() ? `The creator's rough direction (build on it, keep its intent):\n${s.idea}` : '',
      clips.length ? `Reference clips the creator attached (match the motion, not the artwork):\n${clips.map(c => `- ${c.label} (${(c.end_s - c.start_s).toFixed(1)} s, ${c.tags.join(', ')}): ${c.notes ?? ''}${c.audio_notes ? ` · sound: ${c.audio_notes}` : ''}${c.audio_bpm ? ` · ~${c.audio_bpm} BPM, hits at frames ${(c.audio_onsets ?? []).slice(0, 12).join(', ')}` : ''}`).join('\n')}` : '',
      plan.audio && (plan.audio.music_title || plan.audio.mood || plan.audio.bpm) ? `Music for the video: ${[plan.audio.music_title, plan.audio.music_artist && 'by ' + plan.audio.music_artist, plan.audio.mood, plan.audio.bpm && plan.audio.bpm + ' BPM'].filter(Boolean).join(' · ')}` : '',
      plan.audio?.sfx_notes ? `Sound-effects style: ${plan.audio.sfx_notes}` : '',
      s.audio_notes ? `Sound cues the creator wants in this shot: ${s.audio_notes}` : '',
      s.notes ? `Creator notes: ${s.notes}` : '',
      IDEA_FORMAT,
    ].filter(Boolean).join('\n\n')
    const { text, error } = await consult(MOTION_STYLE_PROMPT, user, model)
    setDrafting(d => ({ ...d, [sid]: false }))
    if (error) { setErr('Draft failed: ' + error); return false }
    const parsed = parseIdea(text)
    if (!parsed) { setErr('Claude replied in an unexpected format. Try again.'); return false }
    patchShot(sid, { ...parsed, output_name: s.output_name || `S${i + 1}-01-${slug(s.section)}` }, true)
    return true
  }
  const draftAll = async () => {
    const todo = shotsRef.current.filter(s => !s.idea.trim() && s.status !== 'skip').map(s => s.id)
    if (!todo.length) { showFlash('Every shot already has an idea. Clear one to redraft it, or use Draft on a single shot.'); return }
    stopBulk.current = false
    setBulk({ done: 0, total: todo.length })
    for (let k = 0; k < todo.length; k++) {
      if (stopBulk.current) break
      const ok = await draft(todo[k])
      if (!ok) break
      setBulk({ done: k + 1, total: todo.length })
    }
    setBulk(null)
  }

  // ---- structure ----
  const insertAfter = async (idx: number) => {
    const base = shots[idx]
    const { shot, error } = await addShot({ plan_id: id, position: idx + 1, section: base ? base.section + ' (2)' : 'New shot' })
    if (error || !shot) { setErr(error); return }
    const next = [...shots.slice(0, idx + 1), shot, ...shots.slice(idx + 1)]
    setShots(next); reorderShots(next.map(s => s.id))
  }
  const move = (idx: number, dir: -1 | 1) => {
    const j = idx + dir; if (j < 0 || j >= shots.length) return
    const next = [...shots]; [next[idx], next[j]] = [next[j], next[idx]]
    setShots(next); reorderShots(next.map(s => s.id))
  }
  const remove = async (s: MotionShot) => {
    if (!window.confirm(`Delete shot "${s.section}"?`)) return
    const { error } = await deleteShot(s.id); if (error) { setErr(error); return }
    setShots(ss => ss.filter(x => x.id !== s.id))
  }
  const removePlan = async () => {
    if (!plan || !window.confirm(`Delete the plan "${plan.title}" and all its shots?`)) return
    const { error } = await deletePlan(id); if (error) { setErr(error); return }
    onBack()
  }

  // ---- briefs ----
  const copy = async (text: string, msg: string) => { await navigator.clipboard.writeText(text); showFlash(msg) }
  const approved = shots.filter(s => s.status === 'approved')
  const counts = useMemo(() => { const c: Record<string, number> = { total: shots.length }; shots.forEach(s => { c[s.status] = (c[s.status] ?? 0) + 1 }); return c }, [shots])
  const download = () => {
    if (!plan) return
    const blob = new Blob([buildBrief(plan, shots, bank.byId, { only: 'all', origin: window.location.origin })], { type:'text/markdown' })
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = plan.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase() + '-animation-plan.md'; a.click()
  }

  if (!plan) return (
    <div style={{ minHeight:'100vh', background:C.bg, color:C.text, fontFamily:'Inter, system-ui, sans-serif' }}>
      <Header title="Animation Plans" onBack={onBack} />
      {err ? <Banner text={err} error /> : <div style={{ padding:'1.25rem', color:C.sec }}>Loading…</div>}
    </div>
  )

  const visible = shots.filter(s => filter === 'all' || s.status === filter)
  const anySaving = Object.values(saveState).some(v => v === 'pending' || v === 'saving')

  return (
    <div style={{ minHeight:'100vh', background:C.bg, color:C.text, fontFamily:'Inter, system-ui, sans-serif' }}>
      <Header title="Animation Plans" onBack={onBack}>
        <span style={{ fontSize:'0.72rem', color: anySaving ? C.sec : C.teal }}>{anySaving ? 'Saving…' : 'All changes saved'}</span>
      </Header>
      {err && <div style={{ display:'flex', alignItems:'center' }}><div style={{ flex:1 }}><Banner text={err} error /></div><button onClick={() => setErr(null)} style={{ ...btn(), margin:'0 1rem', padding:'0.25rem' }} aria-label="Dismiss"><X size={12} /></button></div>}
      {flash && <Banner text={flash} />}

      {/* Plan bar */}
      <div style={{ padding:'0.9rem 1.25rem', borderBottom:'1px solid '+C.border, display:'grid', gap:10 }}>
        <div style={{ display:'flex', gap:10, alignItems:'center', flexWrap:'wrap' }}>
          <input value={plan.title} onChange={e => patchPlan({ title: e.target.value })} style={{ ...inputStyle, fontWeight:800, fontSize:'1.05rem', maxWidth:460, background:'transparent', border:'1px solid transparent' }} />
          <button style={btn(plan.format === 'long')} onClick={() => patchPlan({ format:'long' })}>Long form</button>
          <button style={btn(plan.format === 'short')} onClick={() => patchPlan({ format:'short' })}>Short</button>
          <button style={btn(plan.accent === 'teal')} onClick={() => patchPlan({ accent:'teal' })}><span style={{ width:9, height:9, borderRadius:5, background:C.teal }} />Teal</button>
          <button style={btn(plan.accent === 'gold')} onClick={() => patchPlan({ accent:'gold' })}><span style={{ width:9, height:9, borderRadius:5, background:C.gold }} />Gold</button>
          {plan.script_url && <a href={plan.script_url} target="_blank" rel="noreferrer" style={{ ...btn(), textDecoration:'none' }}><FileText size={13} />Script</a>}
          <div style={{ flex:1 }} />
          <button style={btn(false, true)} onClick={removePlan}><Trash2 size={13} />Delete plan</button>
        </div>
        <div style={{ display:'flex', gap:8, alignItems:'center', flexWrap:'wrap' }}>
          <div style={{ fontSize:'0.74rem', color:C.sec }}>
            {counts.total} shots · {counts.approved ?? 0} approved · {counts.built ?? 0} built · ~{fmtDur(shots.filter(s => s.status !== 'skip').reduce((a, s) => a + (Number(s.duration_s) || 0), 0))} of VO
          </div>
          <div style={{ width:160 }}><Progress counts={counts} /></div>
          <div style={{ flex:1 }} />
          <select value={model} onChange={e => setModel(e.target.value)} style={{ ...inputStyle, width:190, cursor:'pointer' }} title="Model used for drafting">
            {MODELS.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
          {bulk
            ? <button style={btn(true)} onClick={() => { stopBulk.current = true }}><Loader2 size={14} className="spin" />Drafting {bulk.done}/{bulk.total} · Stop</button>
            : <button style={btn(true)} onClick={draftAll}><Sparkles size={14} />Draft ideas for empty shots</button>}
          <button style={btn(approved.length > 0)} disabled={!approved.length} onClick={() => copy(buildBrief(plan, shots, bank.byId, { origin: window.location.origin }), `Build brief for ${approved.length} approved shot${approved.length === 1 ? '' : 's'} copied. Paste it into a Claude session on the Flowstate repo.`)}>
            <Copy size={14} />Copy build brief ({approved.length} approved)
          </button>
          <button style={btn()} onClick={download} title="Whole plan as a markdown file"><Download size={14} />.md</button>
          <a href={`/motion/claude?plan=${plan.id}`} target="_blank" rel="noreferrer" style={{ ...btn(), textDecoration:'none' }} title="The page Claude opens to see your reference clips while building"><Eye size={14} />Claude view</a>
          <button style={btn(showAudio || !!plan.audio?.music_title)} onClick={() => setShowAudio(v => !v)}><Music size={14} />Audio{plan.audio?.music_title ? `: ${plan.audio.music_title}` : ''}</button>
        </div>
        {showAudio && <AudioPanel audio={plan.audio ?? {}} onChange={a => patchPlan({ audio: a })} />}
        <div style={{ display:'flex', gap:5, flexWrap:'wrap' }}>
          {(['all', ...SHOT_STATUSES.map(s => s.id)] as const).map(f => (
            <button key={f} onClick={() => setFilter(f)} style={{ padding:'0.22rem 0.6rem', borderRadius:999, fontSize:'0.7rem', cursor:'pointer', fontFamily:'inherit', border:'1px solid '+(filter === f ? C.teal : C.border), background: filter === f ? 'rgba(47,184,172,0.14)' : 'transparent', color: filter === f ? C.teal : C.sec }}>
              {f === 'all' ? `All (${counts.total})` : `${SHOT_STATUSES.find(s => s.id === f)!.label} (${counts[f] ?? 0})`}
            </button>
          ))}
        </div>
      </div>

      {/* Shots */}
      <div style={{ padding:'1rem 1.25rem', display:'grid', gap:12 }}>
        {shots.length === 0 && <button style={btn(true)} onClick={() => insertAfter(-1)}><Plus size={14} />Add a shot</button>}
        {visible.map(s => {
          const idx = shots.indexOf(s)
          return (
            <ShotCard
              key={s.id} shot={s} n={idx + 1} last={idx === shots.length - 1} first={idx === 0}
              state={saveState[s.id]} drafting={!!drafting[s.id]} bank={bank}
              onPatch={(p, now) => patchShot(s.id, p, now)} onDraft={() => draft(s.id)}
              onAttach={() => setPicker(s.id)} onInsert={() => insertAfter(idx)} onMove={d => move(idx, d)} onDelete={() => remove(s)}
              onCopy={() => copy(buildBrief(plan, shots.map(x => x.id === s.id ? { ...x, status: 'approved' as const } : x).filter(x => x.id === s.id), bank.byId, { origin: window.location.origin }), `Brief for shot ${idx + 1} copied.`)}
            />
          )
        })}
      </div>
      {picker && (
        <ClipPicker
          title={`Attach to: ${shots.find(s => s.id === picker)?.section ?? 'shot'}`} bank={bank}
          exclude={shots.find(s => s.id === picker)?.clip_ids ?? []}
          onPick={cid => { const s = shots.find(x => x.id === picker); if (s) patchShot(s.id, { clip_ids: [...s.clip_ids, cid] }, true) }}
          onClose={() => setPicker(null)}
        />
      )}
      <style>{`.spin{animation:spin 1s linear infinite}@keyframes spin{to{transform:rotate(360deg)}}`}</style>
    </div>
  )
}

function ShotCard({ shot: s, n, first, last, state, drafting, bank, onPatch, onDraft, onAttach, onInsert, onMove, onDelete, onCopy }: {
  shot: MotionShot; n: number; first: boolean; last: boolean; state?: string; drafting: boolean
  bank: ReturnType<typeof useReferenceBank>
  onPatch: (p: Partial<MotionShot>, now?: boolean) => void; onDraft: () => void; onAttach: () => void
  onInsert: () => void; onMove: (d: -1 | 1) => void; onDelete: () => void; onCopy: () => void
}) {
  const [showScript, setShowScript] = useState(true)
  const status = SHOT_STATUSES.find(x => x.id === s.status)!
  const clips = s.clip_ids.map(id => bank.byId[id]).filter(Boolean) as BankClip[]
  const dim = s.status === 'skip'
  return (
    <div style={{ background:C.card, border:'1px solid '+C.border, borderLeft:'3px solid '+status.color, borderRadius:12, padding:'0.8rem 0.9rem', opacity: dim ? 0.55 : 1 }}>
      {/* Header row */}
      <div style={{ display:'flex', gap:8, alignItems:'center', flexWrap:'wrap' }}>
        <span style={{ fontFamily:MONO, fontSize:'0.75rem', color:C.muted, width:26 }}>{String(n).padStart(2, '0')}</span>
        <input value={s.section} onChange={e => onPatch({ section: e.target.value })} style={{ ...inputStyle, fontWeight:700, maxWidth:320, background:'transparent', border:'1px solid transparent' }} />
        <div style={{ display:'flex', gap:4 }}>
          {SHOT_STATUSES.map(x => (
            <button key={x.id} onClick={() => onPatch({ status: x.id }, true)} style={{ padding:'0.2rem 0.55rem', borderRadius:999, fontSize:'0.68rem', cursor:'pointer', fontFamily:'inherit', border:'1px solid '+(s.status === x.id ? x.color : C.border), background: s.status === x.id ? x.color + '22' : 'transparent', color: s.status === x.id ? x.color : C.sec }}>{x.label}</button>
          ))}
        </div>
        <div style={{ flex:1 }} />
        <span style={{ fontSize:'0.66rem', color: state === 'error' ? C.red : C.muted }}>{state === 'saving' ? 'Saving…' : state === 'pending' ? 'Unsaved…' : state === 'error' ? 'Not saved' : state === 'saved' ? 'Saved' : ''}</span>
        <button style={{ ...btn(), padding:'0.3rem' }} disabled={first} onClick={() => onMove(-1)} aria-label="Move up"><ArrowUp size={12} /></button>
        <button style={{ ...btn(), padding:'0.3rem' }} disabled={last} onClick={() => onMove(1)} aria-label="Move down"><ArrowDown size={12} /></button>
        <button style={{ ...btn(), padding:'0.3rem 0.5rem' }} onClick={onInsert} title="Add a shot below"><Plus size={12} />Shot</button>
        <button style={{ ...btn(false, true), padding:'0.3rem' }} onClick={onDelete} aria-label="Delete shot"><Trash2 size={12} /></button>
      </div>

      <div className="shot-grid" style={{ display:'grid', gridTemplateColumns:'minmax(0,1fr) minmax(0,1.3fr)', gap:14, marginTop:10 }}>
        {/* Script side */}
        <div>
          <button onClick={() => setShowScript(v => !v)} style={{ ...label, background:'none', border:'none', padding:0, cursor:'pointer', display:'flex', alignItems:'center', gap:4 }}>
            {showScript ? <ChevronDown size={12} /> : <ChevronRight size={12} />}Script · {s.duration_s ? `~${s.duration_s} s` : '—'}
          </button>
          {showScript && <textarea value={s.script_excerpt} onChange={e => onPatch({ script_excerpt: e.target.value, duration_s: estSeconds(e.target.value) })} style={{ ...inputStyle, minHeight:120, resize:'vertical', lineHeight:1.55, color:C.sec }} />}
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:8, marginTop:8 }}>
            <div>
              <span style={label}>Mode</span>
              <select value={s.mode} onChange={e => onPatch({ mode: e.target.value as ShotMode }, true)} style={{ ...inputStyle, cursor:'pointer' }} title={SHOT_MODES.find(m => m.id === s.mode)?.hint}>
                {SHOT_MODES.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
            </div>
            <div><span style={label}>Clip file name</span><input value={s.output_name ?? ''} onChange={e => onPatch({ output_name: e.target.value })} placeholder={`S${n}-01-Name`} style={{ ...inputStyle, fontFamily:MONO, fontSize:'0.74rem' }} /></div>
          </div>
          <div style={{ marginTop:8 }}><span style={label}>Sound / SFX cues</span><input value={s.audio_notes ?? ''} onChange={e => onPatch({ audio_notes: e.target.value })} placeholder="e.g. whoosh into the card, tick per number, hit on the big reveal" style={inputStyle} /></div>
          <div style={{ marginTop:8 }}><span style={label}>Notes</span><input value={s.notes ?? ''} onChange={e => onPatch({ notes: e.target.value })} placeholder="Anything Claude should know" style={inputStyle} /></div>
          {s.output_url && <a href={s.output_url} target="_blank" rel="noreferrer" style={{ display:'inline-flex', alignItems:'center', gap:5, marginTop:8, color:C.gold, fontSize:'0.76rem', textDecoration:'none' }}><ExternalLink size={12} />Built clip</a>}
        </div>

        {/* Idea side */}
        <div>
          <div style={{ display:'flex', alignItems:'center', gap:6, marginBottom:4 }}>
            <span style={{ ...label, marginBottom:0 }}>Animation idea</span>
            <div style={{ flex:1 }} />
            <button style={{ ...btn(true), padding:'0.28rem 0.6rem' }} onClick={onDraft} disabled={drafting} title={s.idea.trim() ? 'Claude refines your rough idea into a full shot' : 'Claude proposes an idea for this section'}>
              {drafting ? <Loader2 size={12} className="spin" /> : <Sparkles size={12} />}{drafting ? 'Drafting…' : s.idea.trim() ? 'Refine with Claude' : 'Draft with Claude'}
            </button>
          </div>
          <textarea value={s.idea} onChange={e => onPatch({ idea: e.target.value })} placeholder="Your rough idea (or leave empty and press Draft): e.g. a price tag that stays $4.99 while the pack shrinks behind it" style={{ ...inputStyle, minHeight:70, resize:'vertical', lineHeight:1.5 }} />
          <span style={{ ...label, marginTop:8 }}>Shot card (beats in frames @30 fps)</span>
          <textarea value={s.shot_card} onChange={e => onPatch({ shot_card: e.target.value })} placeholder={"- 0–6 f: clean hold\n- 6–16 f: card ENTER…"} style={{ ...inputStyle, minHeight:100, resize:'vertical', fontFamily:MONO, fontSize:'0.74rem', lineHeight:1.5 }} />
          <div style={{ display:'flex', gap:6, alignItems:'center', flexWrap:'wrap', marginTop:8 }}>
            <span style={{ ...label, marginBottom:0 }}>References</span>
            {clips.map(c => {
              const th = bank.thumb(c)
              return (
                <span key={c.id} style={{ display:'inline-flex', alignItems:'center', gap:6, background:C.surface, border:'1px solid '+C.border, borderRadius:8, padding:'3px 6px 3px 3px' }}>
                  <span style={{ width:34, height:22, borderRadius:4, background:'#000', overflow:'hidden', display:'inline-block' }}>{th && <img src={th} alt="" style={{ width:'100%', height:'100%', objectFit:'cover' }} />}</span>
                  <Link href={`/references?ref=${c.reference_id}&clip=${c.id}`} target="_blank" style={{ color:C.text, fontSize:'0.72rem', textDecoration:'none' }}>{c.label}</Link>
                  <button onClick={() => onPatch({ clip_ids: s.clip_ids.filter(x => x !== c.id) }, true)} style={{ background:'none', border:'none', color:C.sec, cursor:'pointer', padding:0 }} aria-label="Remove clip"><X size={12} /></button>
                </span>
              )
            })}
            <button style={{ ...btn(), padding:'0.25rem 0.55rem' }} onClick={onAttach}><Scissors size={12} />Attach clip</button>
            <div style={{ flex:1 }} />
            <button style={{ ...btn(), padding:'0.25rem 0.55rem' }} onClick={onCopy} title="Copy a build brief for just this shot"><Copy size={12} />Copy shot brief</button>
          </div>
        </div>
      </div>
      <style>{`@media (max-width: 900px){ .shot-grid{ grid-template-columns: 1fr !important; } }`}</style>
    </div>
  )
}


function AudioPanel({ audio: a, onChange }: { audio: PlanAudio; onChange: (a: PlanAudio) => void }) {
  const set = (p: Partial<PlanAudio>) => onChange({ ...a, ...p })
  const F = (p: { k: keyof PlanAudio; name: string; ph?: string; type?: string }) => <AudioField {...p} a={a} set={set} />
  return (
    <div style={{ background:C.card, border:'1px solid '+C.border, borderRadius:12, padding:'0.85rem', display:'grid', gap:10 }}>
      <div style={{ fontWeight:700, display:'flex', gap:8, alignItems:'center' }}><Music size={15} color={C.gold} />Audio for this video
        <span style={{ fontWeight:400, fontSize:'0.72rem', color:C.sec }}>music, voiceover and sound effects; goes into the drafts and the build brief</span></div>
      <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit,minmax(180px,1fr))', gap:8 }}>
        {F({k: "music_title",  name: "Music track"})}
        {F({k: "music_artist",  name: "Artist"})}
        <div><span style={label}>Where from</span>
          <select value={a.music_where ?? ''} onChange={e => set({ music_where: e.target.value })} style={{ ...inputStyle, cursor:'pointer' }}>
            <option value="">—</option>
            <option>YouTube app — Shorts sound library</option>
            <option>YouTube Audio Library (royalty-free)</option>
            <option>Epidemic Sound / licensed</option>
            <option>Own music</option>
          </select>
        </div>
        {F({k: "mood",  name: "Mood",  ph: "e.g. tense, lo-fi, cinematic"})}
        {F({k: "bpm",  name: "BPM",  type: "number"})}
        {F({k: "start_at",  name: "Start the song at",  ph: "0:00"})}
        {F({k: "link",  name: "Link (optional)",  ph: "track or reference link"})}
      </div>
      {F({k: "vo_notes",  name: "Voiceover",  ph: "e.g. VO recorded, ~2.6 words/s; or no VO, music only"})}
      {F({k: "sfx_notes",  name: "Sound-effects style",  ph: "e.g. soft ticks on counters, low whoosh on moves, no impacts"})}
      <div style={{ fontSize:'0.68rem', color:C.muted }}>Shorts: add music in the YouTube app (Shorts sound library) or use royalty-free tracks. A Short over 1 minute with a copyright claim is blocked.</div>
    </div>
  )
}

function AudioField({ k, name, ph, type, a, set }: { k: keyof PlanAudio; name: string; ph?: string; type?: string; a: PlanAudio; set: (p: Partial<PlanAudio>) => void }) {
  return (
    <div><span style={label}>{name}</span>
      <input type={type ?? 'text'} value={(a[k] as string | number | undefined) ?? ''} placeholder={ph} style={inputStyle}
        onChange={e => set({ [k]: type === 'number' ? (e.target.value ? Number(e.target.value) : null) : e.target.value } as Partial<PlanAudio>)} />
    </div>
  )
}
