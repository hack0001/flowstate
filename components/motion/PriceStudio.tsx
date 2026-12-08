'use client'
// Motion Studio — "Price every year" template editor: title, data table, comparison line, event tags,
// length/colour, music notes. Live preview, autosave to motion_projects (template 'price-every-year').
import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Player, type PlayerRef } from '@remotion/player'
import { ChevronLeft, Save, Download, Copy, Check, Trash2, FolderOpen, Plus, Music, AlertTriangle } from 'lucide-react'
import { PriceEveryYear, priceLen, parseRows, rowsToText, type PriceContent, type PriceEvent } from '@/motion/templates/price-every-year/PriceEveryYear'
import { PRICE_PRESETS } from '@/motion/templates/price-every-year/presets'
import { listMotionProjects, saveMotionProject, deleteMotionProject, type MotionProject } from '@/lib/motion'

const TEMPLATE_ID = 'price-every-year'
const C = { bg:'#0a0a0f', surface:'#12121a', card:'#1a1a26', border:'#2a2a3a', teal:'#2FB8AC', gold:'#B8935A', red:'#ff4466', text:'#f0f0ff', sec:'#8888aa', muted:'#4a4a6a' }
const clone = <X,>(x: X): X => JSON.parse(JSON.stringify(x))
const inputStyle: React.CSSProperties = { width:'100%', padding:'0.45rem 0.6rem', background:C.surface, border:'1px solid '+C.border, borderRadius:'0.5rem', color:C.text, fontFamily:'inherit', fontSize:'0.82rem', outline:'none', boxSizing:'border-box' }
const btn = (accent = false): React.CSSProperties => ({ display:'inline-flex', alignItems:'center', gap:6, padding:'0.45rem 0.75rem', borderRadius:'0.5rem', cursor:'pointer', border:'1px solid '+(accent ? C.teal : C.border), background: accent ? 'rgba(47,184,172,0.12)' : C.card, color: accent ? C.teal : C.text, fontSize:'0.78rem', fontWeight:600, fontFamily:'inherit', whiteSpace:'nowrap' })
const label: React.CSSProperties = { fontSize:'0.66rem', fontWeight:700, color:C.sec, textTransform:'uppercase', letterSpacing:'0.06em', marginBottom:4, display:'block' }
const section: React.CSSProperties = { background:C.card, border:'1px solid '+C.border, borderRadius:12, padding:'0.85rem', display:'grid', gap:10 }
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length

function Field({ name, children, hint }: { name: string; children: React.ReactNode; hint?: string }) {
  return <div><span style={label}>{name}</span>{children}{hint && <div style={{ fontSize:'0.66rem', color:C.muted, marginTop:3 }}>{hint}</div>}</div>
}

export function PriceStudio({ tabs }: { tabs?: React.ReactNode }) {
  const router = useRouter()
  const player = useRef<PlayerRef>(null)
  const [content, setContent] = useState<PriceContent>(() => clone(PRICE_PRESETS[0].content))
  const [name, setName] = useState('Untitled price short')
  const [projects, setProjects] = useState<MotionProject[]>([])
  const [projectId, setProjectId] = useState<string | undefined>()
  const [status, setStatus] = useState<{ msg: string; err?: boolean } | null>(null)
  const [showProjects, setShowProjects] = useState(false)
  const [copied, setCopied] = useState<string | null>(null)
  const [dataText, setDataText] = useState(() => rowsToText(PRICE_PRESETS[0].content.rows))
  const [dataErr, setDataErr] = useState<string[]>([])

  // ---- persistence (same pattern as the Kinetic Short editor) ----
  const idRef = useRef<string | undefined>()
  const baseline = useRef('')
  const latest = useRef({ content, name }); latest.current = { content, name }
  const chain = useRef<Promise<void>>(Promise.resolve())
  const [ready, setReady] = useState(false)
  const [saveState, setSaveState] = useState<'idle' | 'pending' | 'saving' | 'saved' | 'error'>('idle')
  const [savedAt, setSavedAt] = useState<Date | null>(null)
  const snap = (v: { content: unknown; name: string }) => JSON.stringify(v)
  const setId = (id?: string) => { idRef.current = id; setProjectId(id) }

  const refresh = async () => {
    const { projects: all, error } = await listMotionProjects()
    const ps = all.filter(p => p.template === TEMPLATE_ID)
    setProjects(ps); if (error) setStatus({ msg: error, err: true })
    return ps
  }
  function apply(p: MotionProject) {
    const c = { ...PRICE_PRESETS[0].content, ...(p.content as PriceContent) }
    baseline.current = snap({ content: c, name: p.name })
    setContent(c); setName(p.name); setDataText(rowsToText(c.rows)); setDataErr([]); setId(p.id); setSaveState('saved'); setSavedAt(new Date(p.updated_at))
  }
  useEffect(() => {
    refresh().then(ps => { if (ps[0]) apply(ps[0]); else baseline.current = snap(latest.current); setReady(true) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const persist = () => {
    chain.current = chain.current.then(async () => {
      const cur = latest.current, s0 = snap(cur)
      if (s0 === baseline.current) { setSaveState(st => st === 'pending' ? 'saved' : st); return }
      setSaveState('saving')
      const { project, error } = await saveMotionProject({ id: idRef.current, name: cur.name, template: TEMPLATE_ID, content: cur.content })
      if (error || !project) { setSaveState('error'); setStatus({ msg: 'Not saved: ' + (error ?? 'unknown error'), err: true }); return }
      baseline.current = s0
      if (!idRef.current) { setId(project.id); refresh() } else setProjects(ps => ps.map(x => x.id === project.id ? { ...x, ...project } : x))
      setSaveState(snap(latest.current) === s0 ? 'saved' : 'pending'); setSavedAt(new Date()); setStatus(st => st?.err ? null : st)
    })
    return chain.current
  }
  useEffect(() => {
    if (!ready || snap({ content, name }) === baseline.current) return
    setSaveState('pending'); const t = setTimeout(persist, 1000); return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [content, name, ready])
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => { if (snap(latest.current) !== baseline.current) { persist(); e.preventDefault(); e.returnValue = '' } }
    window.addEventListener('beforeunload', h); return () => window.removeEventListener('beforeunload', h)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const set = (patch: Partial<PriceContent>) => setContent(c => ({ ...c, ...patch }))
  const setMusic = (patch: Partial<NonNullable<PriceContent['music']>>) => setContent(c => ({ ...c, music: { ...(c.music ?? {}), ...patch } }))
  const applyData = (text: string) => {
    setDataText(text)
    const { rows, errors } = parseRows(text)
    setDataErr(errors)
    if (rows.length >= 2) set({ rows, useB: content.useB && rows.every(r => typeof r.b === 'number') ? true : content.useB })
  }
  const setEvent = (i: number, patch: Partial<PriceEvent>) => set({ events: content.events.map((e, k) => k === i ? { ...e, ...patch } : e) })
  const startFrom = async (id: string) => {
    await persist()
    const p = PRICE_PRESETS.find(x => x.id === id)!
    setId(undefined); baseline.current = ''
    setContent(clone(p.content)); setDataText(rowsToText(p.content.rows)); setDataErr([])
    setName(p.name + ' ' + new Date().toLocaleDateString('en-GB')); setShowProjects(false)
  }
  const load = async (p: MotionProject) => { await persist(); apply(p); setShowProjects(false); setStatus({ msg: 'Opened ' + p.name }) }
  const remove = async (p: MotionProject) => {
    if (!window.confirm('Delete "' + p.name + '"?')) return
    const { error } = await deleteMotionProject(p.id); if (error) { setStatus({ msg: error, err: true }); return }
    if (p.id === idRef.current) { setId(undefined); baseline.current = '' }
    refresh()
  }

  const len = priceLen(content)
  const inputProps = useMemo(() => ({ content }), [content])
  const slug = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'price-short'
  const cmd = `npm run motion:render -- PriceEveryYear out/${slug}.mp4 --props=./${slug}.json --crf=18`
  const rows = content.rows
  const hasB = rows.length > 0 && rows.every(r => typeof r.b === 'number')
  const ax = rows.length ? rows[rows.length - 1].a / (rows[0].a || 1) : 0
  const bx = hasB ? (rows[rows.length - 1].b as number) / ((rows[0].b as number) || 1) : 0
  const copy = async (text: string, what: string) => { await navigator.clipboard.writeText(text); setCopied(what); setTimeout(() => setCopied(null), 1500) }
  const downloadProps = () => {
    const blob = new Blob([JSON.stringify({ content }, null, 2)], { type: 'application/json' })
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = slug + '.json'; a.click(); URL.revokeObjectURL(a.href)
  }
  const brief = [
    `# Render brief — ${name}`, '',
    'Render the "Price every year" template (motion/templates/price-every-year) with the props below: composition `PriceEveryYear`, 1080x1920, ' + content.seconds + ' s.',
    'Check every figure against the stated source before rendering; flag anything that looks wrong. Deliver the MP4 (silent) to the Short\'s Drive folder and send it in chat.',
    content.music?.title ? `Music (added in the YouTube app, not in the file): ${content.music.title}${content.music.artist ? ' — ' + content.music.artist : ''}${content.music.bpm ? `, ${content.music.bpm} BPM` : ''}.` : '',
    '', '```json', JSON.stringify({ content }, null, 2), '```',
  ].filter(l => l !== undefined).join('\n')
  const music = content.music ?? {}

  return (
    <div style={{ minHeight:'100vh', background:C.bg, color:C.text, fontFamily:'Inter, system-ui, sans-serif' }}>
      {tabs}
      <div style={{ display:'flex', alignItems:'center', gap:12, padding:'0.9rem 1.25rem', borderBottom:'1px solid '+C.border, flexWrap:'wrap' }}>
        <button onClick={() => router.push('/')} style={{ ...btn(), padding:'0.4rem' }} aria-label="Back"><ChevronLeft size={16} /></button>
        <div style={{ fontWeight:800, fontSize:'1rem' }}>Motion Studio</div>
        <div style={{ color:C.sec, fontSize:'0.78rem' }}>Price every year</div>
        <div style={{ flex:1 }} />
        <input style={{ ...inputStyle, width:240 }} value={name} onChange={e => setName(e.target.value)} placeholder="Project name" />
        <span style={{ fontSize:'0.72rem', color: saveState === 'error' ? C.red : saveState === 'saved' ? C.teal : C.sec, minWidth:110, textAlign:'right' }}>
          {saveState === 'saving' ? 'Saving…' : saveState === 'pending' ? 'Unsaved changes…' : saveState === 'error' ? 'Not saved' : saveState === 'saved' && savedAt ? `Saved ${savedAt.toLocaleTimeString('en-GB', { hour:'2-digit', minute:'2-digit' })}` : ''}
        </span>
        <button style={btn(true)} onClick={() => persist()}><Save size={14} />Save now</button>
        <button style={btn()} onClick={() => setShowProjects(s => !s)}><FolderOpen size={14} />Projects ({projects.length})</button>
      </div>
      {status && <div style={{ padding:'0.5rem 1.25rem', fontSize:'0.78rem', color: status.err ? C.red : C.teal, borderBottom:'1px solid '+C.border }}>{status.msg}</div>}
      {showProjects && (
        <div style={{ padding:'0.75rem 1.25rem', borderBottom:'1px solid '+C.border, background:C.surface }}>
          <div style={{ display:'flex', gap:8, flexWrap:'wrap', alignItems:'center', marginBottom:8 }}>
            <span style={label}>Start new from</span>
            {PRICE_PRESETS.map(p => <button key={p.id} style={btn()} onClick={() => startFrom(p.id)}><Plus size={12} />{p.name}</button>)}
          </div>
          {projects.length === 0 && <div style={{ color:C.sec, fontSize:'0.8rem' }}>No saved price shorts yet.</div>}
          <div style={{ display:'grid', gap:6 }}>
            {projects.map(p => (
              <div key={p.id} style={{ display:'flex', alignItems:'center', gap:8, padding:'0.45rem 0.6rem', background:C.card, borderRadius:8, border:'1px solid '+(p.id === projectId ? C.teal : C.border) }}>
                <button onClick={() => load(p)} style={{ flex:1, textAlign:'left', background:'none', border:'none', color:C.text, cursor:'pointer', fontFamily:'inherit', fontSize:'0.82rem' }}>{p.name} <span style={{ color:C.muted, fontSize:'0.7rem' }}>· {new Date(p.updated_at).toLocaleString('en-GB')}</span></button>
                <button onClick={() => remove(p)} style={{ ...btn(), padding:'0.3rem' }} aria-label="Delete"><Trash2 size={13} /></button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="price-grid" style={{ display:'grid', gridTemplateColumns:'minmax(0,1fr) minmax(300px,400px)', alignItems:'start' }}>
        <div style={{ padding:'1rem 1.25rem', display:'grid', gap:12 }}>
          {/* Text */}
          <div style={section}>
            <div style={{ fontWeight:700 }}>Title</div>
            <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:8 }}>
              <Field name="Title line 1"><input style={inputStyle} value={content.title1} onChange={e => set({ title1: e.target.value })} /></Field>
              <Field name="Title line 2"><input style={inputStyle} value={content.title2} onChange={e => set({ title2: e.target.value })} /></Field>
              <Field name="Word in colour" hint="Must appear in a title line"><input style={inputStyle} value={content.highlight} onChange={e => set({ highlight: e.target.value })} /></Field>
              <Field name="Subtitle"><input style={inputStyle} value={content.subtitle} onChange={e => set({ subtitle: e.target.value })} /></Field>
              <Field name="Brand line"><input style={inputStyle} value={content.brand} onChange={e => set({ brand: e.target.value })} /></Field>
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:8 }}>
                <Field name="Before number"><input style={inputStyle} value={content.prefix} onChange={e => set({ prefix: e.target.value })} placeholder="$" /></Field>
                <Field name="After number"><input style={inputStyle} value={content.suffix} onChange={e => set({ suffix: e.target.value })} placeholder="" /></Field>
              </div>
            </div>
          </div>

          {/* Data */}
          <div style={section}>
            <div style={{ display:'flex', alignItems:'baseline', gap:8 }}>
              <div style={{ fontWeight:700 }}>Data</div>
              <div style={{ fontSize:'0.72rem', color:C.sec }}>{rows.length ? `${rows[0].y}–${rows[rows.length - 1].y} · ${rows.length} years · ${content.prefix}${rows[0].a} → ${content.prefix}${rows[rows.length - 1].a} (${ax.toFixed(ax < 10 ? 1 : 0)}×)${hasB ? ` · comparison ${bx.toFixed(bx < 10 ? 1 : 0)}×` : ''}` : 'no data'}</div>
            </div>
            <Field name="One row per year: year, value[, comparison value]" hint="Paste from a spreadsheet (tabs or commas). $/£ signs and 1,000s separators are fine. Every year must be there, in order. Use real, sourced figures only.">
              <textarea style={{ ...inputStyle, minHeight:170, fontFamily:'ui-monospace, Menlo, Consolas, monospace', fontSize:'0.76rem', resize:'vertical' }} value={dataText} onChange={e => applyData(e.target.value)} spellCheck={false} />
            </Field>
            {dataErr.length > 0 && <div style={{ color:C.red, fontSize:'0.74rem', display:'flex', gap:6 }}><AlertTriangle size={14} />{dataErr.slice(0, 3).join(' · ')}{dataErr.length > 3 ? ` (+${dataErr.length - 3} more)` : ''}</div>}
            <Field name="Main series name"><input style={inputStyle} value={content.labelA} onChange={e => set({ labelA: e.target.value })} /></Field>
            <label style={{ display:'flex', gap:8, alignItems:'center', fontSize:'0.8rem' }}>
              <input type="checkbox" checked={content.useB && hasB} disabled={!hasB} onChange={e => set({ useB: e.target.checked })} />
              Show comparison line {hasB ? '' : <span style={{ color:C.muted }}>(add a 3rd column to the data first)</span>}
            </label>
            {content.useB && hasB && (
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:8 }}>
                <Field name="Comparison name"><input style={inputStyle} value={content.labelB} onChange={e => set({ labelB: e.target.value })} /></Field>
                <Field name="Text before comparison number"><input style={inputStyle} value={content.compareText} onChange={e => set({ compareText: e.target.value })} /></Field>
                <Field name="Legend when ahead"><input style={inputStyle} value={content.aheadText} onChange={e => set({ aheadText: e.target.value })} /></Field>
                <Field name="Legend when behind"><input style={inputStyle} value={content.behindText} onChange={e => set({ behindText: e.target.value })} /></Field>
              </div>
            )}
            <Field name="Source line (shown on screen)"><input style={inputStyle} value={content.source} onChange={e => set({ source: e.target.value })} /></Field>
          </div>

          {/* Events */}
          <div style={section}>
            <div style={{ display:'flex', alignItems:'center', gap:8 }}>
              <div style={{ fontWeight:700 }}>Event tags</div>
              <div style={{ fontSize:'0.72rem', color:C.sec }}>pop up when the run reaches the year · max 6 words · red = policy moment</div>
              <div style={{ flex:1 }} />
              <button style={btn()} onClick={() => set({ events: [...content.events, { y: rows[Math.floor(rows.length / 2)]?.y ?? 2000, text: 'NEW TAG', d: 3 }] })}><Plus size={12} />Tag</button>
            </div>
            {content.events.length === 0 && <div style={{ color:C.muted, fontSize:'0.76rem' }}>No tags yet.</div>}
            {content.events.map((e, i) => (
              <div key={i} style={{ display:'grid', gridTemplateColumns:'80px 1fr 80px 70px 34px', gap:6, alignItems:'center' }}>
                <input type="number" style={inputStyle} value={e.y} onChange={ev => setEvent(i, { y: Number(ev.target.value) })} aria-label="Year" />
                <input style={{ ...inputStyle, borderColor: words(e.text) > 6 ? C.red : C.border }} value={e.text} onChange={ev => setEvent(i, { text: ev.target.value.toUpperCase() })} aria-label="Tag text" />
                <input type="number" step="0.5" style={inputStyle} value={e.d} onChange={ev => setEvent(i, { d: Number(ev.target.value) })} title="How many years it stays up" aria-label="Years shown" />
                <label style={{ display:'flex', gap:4, alignItems:'center', fontSize:'0.72rem' }}><input type="checkbox" checked={!!e.red} onChange={ev => setEvent(i, { red: ev.target.checked })} />red</label>
                <button style={{ ...btn(), padding:'0.3rem' }} onClick={() => set({ events: content.events.filter((_, k) => k !== i) })} aria-label="Remove tag"><Trash2 size={12} /></button>
              </div>
            ))}
          </div>

          {/* Timing & look */}
          <div style={section}>
            <div style={{ fontWeight:700 }}>Length & look</div>
            <div style={{ display:'flex', gap:6, flexWrap:'wrap', alignItems:'center' }}>
              <span style={label}>Length</span>
              {[30, 45, 60, 90].map(sec => <button key={sec} style={btn(content.seconds === sec)} onClick={() => set({ seconds: sec })}>{sec} s</button>)}
              <span style={{ ...label, marginLeft:12 }}>Colour</span>
              {(['gold', 'teal', 'red'] as const).map(a => <button key={a} style={btn(content.accent === a)} onClick={() => set({ accent: a })}><span style={{ width:9, height:9, borderRadius:5, background: a === 'gold' ? '#B8935A' : a === 'teal' ? '#2FB8AC' : '#C15049' }} />{a}</button>)}
            </div>
            <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:8 }}>
              <Field name="Speed up early years before (optional)" hint="e.g. 1971 — years before it run faster"><input type="number" style={inputStyle} value={content.splitYear ?? ''} onChange={e => set({ splitYear: e.target.value ? Number(e.target.value) : null })} /></Field>
              <Field name="Share of time before that year" hint="0.1–0.9 · blank = even pace"><input type="number" step="0.05" style={inputStyle} value={content.splitShare ?? ''} onChange={e => set({ splitShare: e.target.value ? Number(e.target.value) : null })} /></Field>
            </div>
            <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr 1fr', gap:8 }}>
              <Field name="End card small line"><input style={inputStyle} value={content.endKicker} onChange={e => set({ endKicker: e.target.value })} /></Field>
              <Field name="End card line 1" hint="{ax} = main ×, {y0} = first year"><input style={inputStyle} value={content.endA} onChange={e => set({ endA: e.target.value })} /></Field>
              <Field name="End card line 2" hint="{bx} = comparison ×"><input style={inputStyle} value={content.endB} onChange={e => set({ endB: e.target.value })} /></Field>
            </div>
          </div>

          {/* Music */}
          <div style={section}>
            <div style={{ display:'flex', alignItems:'center', gap:8 }}><Music size={15} color={C.gold} /><div style={{ fontWeight:700 }}>Music</div><div style={{ fontSize:'0.72rem', color:C.sec }}>a note of the track — it&apos;s added in the YouTube app, not baked into the video</div></div>
            <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr 1fr', gap:8 }}>
              <Field name="Track"><input style={inputStyle} value={music.title ?? ''} onChange={e => setMusic({ title: e.target.value })} /></Field>
              <Field name="Artist"><input style={inputStyle} value={music.artist ?? ''} onChange={e => setMusic({ artist: e.target.value })} /></Field>
              <Field name="Where from">
                <select style={{ ...inputStyle, cursor:'pointer' }} value={music.where ?? ''} onChange={e => setMusic({ where: e.target.value })}>
                  <option value="YouTube app → Use this sound (Shorts library)">YouTube app — Shorts sound library</option>
                  <option value="YouTube Audio Library (royalty-free)">YouTube Audio Library (royalty-free)</option>
                  <option value="Own / licensed track">Own / licensed track</option>
                </select>
              </Field>
              <Field name="Start the song at"><input style={inputStyle} value={music.startAt ?? ''} onChange={e => setMusic({ startAt: e.target.value })} placeholder="0:00" /></Field>
              <Field name="BPM (optional)"><input type="number" style={inputStyle} value={music.bpm ?? ''} onChange={e => setMusic({ bpm: e.target.value ? Number(e.target.value) : null })} /></Field>
              <Field name="Notes"><input style={inputStyle} value={music.notes ?? ''} onChange={e => setMusic({ notes: e.target.value })} /></Field>
            </div>
            {content.seconds > 60 && (music.where ?? '').includes('Shorts') && (
              <div style={{ fontSize:'0.74rem', color:C.gold, display:'flex', gap:6 }}><AlertTriangle size={14} />Over 60 s: some Shorts-library songs only cover 60 or 30 s (the app shows how much). A Short over 1 minute with a copyright claim is blocked, so never add the song to the file itself.</div>
            )}
          </div>
        </div>

        {/* Preview */}
        <div style={{ borderLeft:'1px solid '+C.border, padding:'1rem', position:'sticky', top:0 }}>
          <div style={{ borderRadius:10, overflow:'hidden', border:'1px solid '+C.border, background:'#000' }}>
            <Player key={len} ref={player} component={PriceEveryYear} inputProps={inputProps} durationInFrames={len} initialFrame={Math.min(len - 1, 150)} compositionWidth={1080} compositionHeight={1920} fps={30} controls loop acknowledgeRemotionLicense style={{ width:'100%', aspectRatio:'9 / 16' }} />
          </div>
          <div style={{ display:'flex', gap:8, marginTop:10, flexWrap:'wrap' }}>
            <button style={btn(true)} onClick={() => copy(brief, 'brief')}>{copied === 'brief' ? <Check size={14} /> : <Copy size={14} />}Copy render brief for Claude</button>
            <button style={btn()} onClick={downloadProps}><Download size={14} />Props JSON</button>
            <button style={btn()} onClick={() => copy(cmd, 'cmd')}>{copied === 'cmd' ? <Check size={14} /> : <Copy size={14} />}Render command</button>
          </div>
          <div style={{ marginTop:8, fontSize:'0.68rem', color:C.muted, lineHeight:1.5 }}>
            Easiest: <b>Copy render brief</b> and paste it to Claude; it renders the MP4 and sends it back. Or save the JSON in the repo root and run:<br /><code style={{ color:C.sec, wordBreak:'break-all' }}>{cmd}</code>
          </div>
        </div>
      </div>
      <style>{`@media (max-width: 900px) { .price-grid { grid-template-columns: 1fr !important; } .price-grid > div { position: static !important; border: none !important; } }`}</style>
    </div>
  )
}
