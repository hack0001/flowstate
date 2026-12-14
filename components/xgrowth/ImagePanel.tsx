'use client'
import { useState } from 'react'
import { C } from '@/lib/theme'
import { supabase } from '@/lib/supabase'
import { type XAcct, type XDraft, xRun } from '@/lib/xTypes'

const btn = (on = false, color: string = C.cyan): React.CSSProperties => ({ padding: '0.3rem 0.65rem', borderRadius: '0.5rem', border: '1px solid ' + (on ? color : C.border), background: on ? color + '22' : C.card, color: on ? color : C.text, fontFamily: 'inherit', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer' })

async function storeImage(blob: Blob, mime: string): Promise<string> {
  const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : mime.includes('gif') ? 'gif' : 'jpg'
  const path = `${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.${ext}`
  const { error } = await supabase.storage.from('x-media').upload(path, blob, { contentType: mime, upsert: false })
  if (error) throw new Error(/bucket not found/i.test(error.message) ? 'Run migration 078_x_images.sql in Supabase first.' : error.message)
  return supabase.storage.from('x-media').getPublicUrl(path).data.publicUrl
}

export function ImagePanel({ d, acct, reload, setMsg }: { d: XDraft; acct: XAcct; reload: () => void; setMsg: (m: string | null) => void }) {
  const [busy, setBusy] = useState(false)
  const [card, setCard] = useState(false)
  const [ai, setAi] = useState(false)
  const [aiStyle, setAiStyle] = useState('photo')
  const [aiDir, setAiDir] = useState('')
  const [aiBusy, setAiBusy] = useState(false)
  async function generate() {
    setAiBusy(true); setMsg(null)
    const r = await xRun({ action: 'image', id: d.id, style: aiStyle, text: aiDir })
    setAiBusy(false)
    if (r.error) setMsg(r.error); else { setAi(false); reload() }
  }
  const [text, setText] = useState(d.image_text ?? d.text.slice(0, 100))
  const [style, setStyle] = useState<'dark' | 'light'>('dark')
  const set = async (url: string | null) => { await supabase.from('x_drafts').update({ image_url: url }).eq('id', d.id); reload() }

  async function upload(f: File | undefined) {
    if (!f) return
    if (!/^image\/(png|jpe?g|gif|webp)$/.test(f.type)) { setMsg('Use a JPG, PNG, GIF or WEBP image'); return }
    if (f.size > 5 * 1024 * 1024) { setMsg('Image is over 5 MB'); return }
    setBusy(true); setMsg(null)
    try { await set(await storeImage(f, f.type)) } catch (e) { setMsg(e instanceof Error ? e.message : 'Upload failed') }
    setBusy(false)
  }
  async function make() {
    setBusy(true); setMsg(null)
    try {
      const url = `/api/x-growth/card?account=${acct.key}&style=${style}&handle=${encodeURIComponent(acct.handle ?? '')}&text=${encodeURIComponent(text)}`
      const r = await fetch(url)
      if (!r.ok) throw new Error('Could not make the card (' + r.status + ')')
      await set(await storeImage(await r.blob(), 'image/png'))
      setCard(false)
    } catch (e) { setMsg(e instanceof Error ? e.message : 'Card failed') }
    setBusy(false)
  }

  return (
    <div style={{ margin: '0 0 0.6rem' }}>
      {d.image_url && (
        <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'flex-start', marginBottom: '0.4rem' }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={d.image_url} alt="Attached" style={{ maxWidth: 220, maxHeight: 130, borderRadius: '0.5rem', border: '1px solid ' + C.border }} />
          <button onClick={() => set(null)} style={btn(false, C.red)}>Remove image</button>
        </div>
      )}
      <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
        <label style={{ ...btn(), display: 'inline-block' }}>
          {d.image_url ? 'Replace with my image' : '＋ Add my image'}
          <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" onChange={e => { upload(e.target.files?.[0]); e.target.value = '' }} style={{ display: 'none' }} />
        </label>
        <button onClick={() => { setAi(a => !a); setCard(false) }} style={btn(ai, C.green)}>✨ Generate image{!d.image_url && d.image_text ? ' (suggested)' : ''}</button>
        <button onClick={() => { setCard(c => !c); setAi(false) }} style={btn(card, C.purple)}>🖼 Brand card</button>
        {busy && <span style={{ fontSize: '0.72rem', color: C.muted }}>working…</span>}
      </div>
      {ai && (
        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginTop: '0.5rem', alignItems: 'center' }}>
          <select value={aiStyle} onChange={e => setAiStyle(e.target.value)} style={{ background: C.surface, color: C.text, border: '1px solid ' + C.border, borderRadius: '0.5rem', padding: '0.4rem', fontFamily: 'inherit' }}>
            <option value="photo">Realistic photo</option><option value="meme">Meme / reaction</option><option value="chart">Chart / diagram</option><option value="notes">Notes-app screenshot</option>
          </select>
          <input value={aiDir} onChange={e => setAiDir(e.target.value)} onKeyDown={e => e.key === 'Enter' && generate()} placeholder="What should it show? (optional, blank = AI decides)" style={{ flex: '1 1 18rem', background: C.surface, border: '1px solid ' + C.border, borderRadius: '0.5rem', padding: '0.4rem 0.6rem', color: C.text, fontFamily: 'inherit', fontSize: '0.82rem', outline: 'none' }} />
          <button onClick={generate} disabled={aiBusy} style={{ ...btn(true, C.green), opacity: aiBusy ? 0.5 : 1 }}>{aiBusy ? 'Generating (10-30s)…' : 'Generate (~5p)'}</button>
        </div>
      )}
      {card && (
        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginTop: '0.5rem', alignItems: 'center' }}>
          <input value={text} onChange={e => setText(e.target.value)} maxLength={160} placeholder="Headline on the image" style={{ flex: '1 1 18rem', background: C.surface, border: '1px solid ' + C.border, borderRadius: '0.5rem', padding: '0.4rem 0.6rem', color: C.text, fontFamily: 'inherit', fontSize: '0.82rem', outline: 'none' }} />
          <select value={style} onChange={e => setStyle(e.target.value as 'dark' | 'light')} style={{ background: C.surface, color: C.text, border: '1px solid ' + C.border, borderRadius: '0.5rem', padding: '0.35rem', fontFamily: 'inherit' }}>
            <option value="dark">Dark</option><option value="light">Light</option>
          </select>
          <button onClick={make} disabled={busy || !text.trim()} style={{ ...btn(true, C.purple), opacity: busy || !text.trim() ? 0.5 : 1 }}>Create &amp; attach</button>
        </div>
      )}
    </div>
  )
}
