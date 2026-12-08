'use client'
// Reference Bank clip picker (modal) + a hook that loads the bank once.
import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { X, Search, Scissors } from 'lucide-react'
import { CLIP_TAGS, listReferences, listClips, signedUrls, type MotionReference, type ReferenceClip } from '@/lib/references'

const C = { surface:'#12121a', card:'#1a1a26', border:'#2a2a3a', teal:'#2FB8AC', text:'#f0f0ff', sec:'#8888aa', muted:'#4a4a6a' }
const chip = (on: boolean): React.CSSProperties => ({
  padding:'0.22rem 0.5rem', borderRadius:999, fontSize:'0.68rem', cursor:'pointer', fontFamily:'inherit',
  border:'1px solid '+(on ? C.teal : C.border), background: on ? 'rgba(47,184,172,0.14)' : 'transparent', color: on ? C.teal : C.sec,
})

export type BankClip = ReferenceClip & { ref?: MotionReference }

export function useReferenceBank() {
  const [refs, setRefs] = useState<MotionReference[]>([])
  const [clips, setClips] = useState<ReferenceClip[]>([])
  const [urls, setUrls] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    (async () => {
      const [{ references, error }, { clips, error: e2 }] = await Promise.all([listReferences(), listClips()])
      setRefs(references); setClips(clips); setError(error ?? e2)
      setUrls(await signedUrls([...references.map(r => r.storage_path ?? ''), ...clips.flatMap(c => [c.still_path ?? '', c.recording_path ?? '', c.audio_sheet_path ?? '', ...(c.frame_sheets ?? [])])]))
    })()
  }, [])
  const byId = useMemo(() => {
    const refById = Object.fromEntries(refs.map(r => [r.id, r]))
    return Object.fromEntries(clips.map(c => [c.id, { ...c, ref: refById[c.reference_id] } as BankClip]))
  }, [refs, clips])
  const thumb = (c: BankClip) => (c.still_path && urls[c.still_path]) || (c.ref?.youtube_id ? `https://i.ytimg.com/vi/${c.ref.youtube_id}/mqdefault.jpg` : null)
  return { refs, clips, urls, byId, thumb, error }
}

export function ClipPicker({ title, exclude, bank, onPick, onClose }: {
  title: string; exclude: string[]; bank: ReturnType<typeof useReferenceBank>
  onPick: (id: string) => void; onClose: () => void
}) {
  const [q, setQ] = useState('')
  const [tags, setTags] = useState<string[]>([])
  const pool = Object.values(bank.byId).filter(c => !exclude.includes(c.id) && (!tags.length || tags.some(t => c.tags.includes(t))) &&
    (!q || (c.label + ' ' + (c.notes ?? '') + ' ' + (c.ref?.title ?? '')).toLowerCase().includes(q.toLowerCase())))
  return (
    <div onClick={onClose} style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.6)', zIndex:50, display:'grid', placeItems:'center', padding:16 }}>
      <div onClick={e => e.stopPropagation()} style={{ width:'min(920px,100%)', maxHeight:'85vh', overflow:'auto', background:C.surface, border:'1px solid '+C.border, borderRadius:12, padding:'1rem' }}>
        <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:10 }}>
          <div style={{ fontWeight:700, color:C.text }}>{title}</div>
          <div style={{ flex:1 }} />
          <button onClick={onClose} style={{ background:C.card, border:'1px solid '+C.border, borderRadius:8, color:C.text, padding:'0.3rem', cursor:'pointer' }} aria-label="Close"><X size={14} /></button>
        </div>
        <div style={{ display:'flex', gap:6, flexWrap:'wrap', alignItems:'center', marginBottom:12 }}>
          <div style={{ position:'relative', width:200 }}>
            <Search size={13} style={{ position:'absolute', left:9, top:9, color:C.muted }} />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search clips" style={{ width:'100%', padding:'0.42rem 0.6rem 0.42rem 28px', background:C.card, border:'1px solid '+C.border, borderRadius:8, color:C.text, fontFamily:'inherit', fontSize:'0.8rem', boxSizing:'border-box' }} />
          </div>
          {CLIP_TAGS.map(t => <button key={t} style={chip(tags.includes(t))} onClick={() => setTags(v => v.includes(t) ? v.filter(x => x !== t) : [...v, t])}>{t}</button>)}
        </div>
        {pool.length === 0 && <div style={{ color:C.sec, fontSize:'0.8rem' }}>{bank.clips.length ? 'No matching clips.' : <>No clips yet. Mark some in the <Link href="/references" style={{ color:C.teal }}>Reference Bank</Link>.</>}</div>}
        <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill,minmax(180px,1fr))', gap:10 }}>
          {pool.map(c => {
            const th = bank.thumb(c)
            return (
              <button key={c.id} onClick={() => { onPick(c.id); onClose() }} style={{ textAlign:'left', padding:0, background:C.card, border:'1px solid '+C.border, borderRadius:10, overflow:'hidden', cursor:'pointer', color:C.text, fontFamily:'inherit' }}>
                <div style={{ aspectRatio:'16 / 9', background:'#000', display:'grid', placeItems:'center' }}>
                  {th ? <img src={th} alt="" style={{ width:'100%', height:'100%', objectFit:'contain' }} /> : <Scissors size={18} color={C.muted} />}
                </div>
                <div style={{ padding:'0.45rem 0.55rem' }}>
                  <div style={{ fontWeight:700, fontSize:'0.76rem' }}>{c.label}</div>
                  <div style={{ fontSize:'0.64rem', color:C.sec }}>{c.ref?.title} · {(c.end_s - c.start_s).toFixed(1)}s{c.tags.length ? ' · ' + c.tags.join(', ') : ''}</div>
                </div>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
