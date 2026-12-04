'use client'
import { useMemo, useState } from 'react'
import { Modal } from '@/components/ui'
import { C } from '@/lib/theme'
import { type Client, CLIENT_STAGES, parseBulk, addClient, defaultFollowUp } from '@/lib/clients'

// Paste a list of prospects (one per line) from ChatGPT / another chat and add them all in one go.
export function ImportModal({ onClose, onDone }: { onClose: () => void; onDone: (added: Client[]) => void }) {
  const [text, setText] = useState('')
  const [stage, setStage] = useState<string>('Lead')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const rows = useMemo(() => parseBulk(text), [text])

  async function run() {
    if (!rows.length || busy) return
    setBusy(true); setErr(null)
    const added: Client[] = []
    for (const r of rows) {
      const { data, error } = await addClient({ ...r, stage, follow_up: defaultFollowUp(stage), log: [{ at: new Date().toISOString(), text: 'Imported as ' + stage }] })
      if (error) { setErr(error + (added.length ? ' (' + added.length + ' were added before this)' : '')); setBusy(false); if (added.length) onDone(added); return }
      if (data) added.push(data)
    }
    onDone(added)
  }

  return (
    <Modal onClose={onClose} maxWidth="38rem">
      <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: C.text }}>Import prospects</h2>
      <p style={{ color: C.sec, fontSize: '0.78rem', margin: '0.4rem 0 0.6rem' }}>One per line. Any order, separated by commas, tabs or |: business, contact name, email, website, phone, and "redesign" or "new site". Emails, websites and phone numbers are spotted automatically.</p>
      <textarea value={text} onChange={e => setText(e.target.value)} rows={8} placeholder={'Bryn Bakery, Sian Evans, sian@brynbakery.co.uk, brynbakery.co.uk, redesign\nTy Coffi | Dai Jones | dai@tycoffi.com'} style={{ width: '100%', boxSizing: 'border-box', background: C.surface, border: '1px solid ' + C.border, borderRadius: '0.5rem', padding: '0.6rem 0.7rem', color: C.text, fontFamily: 'inherit', fontSize: '0.82rem', outline: 'none', resize: 'vertical' }} />
      <p style={{ fontSize: '0.62rem', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: C.muted, margin: '0.8rem 0 0.3rem' }}>Add them at stage</p>
      <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
        {CLIENT_STAGES.slice(0, 5).map(s => <button key={s.key} onClick={() => setStage(s.key)} style={{ padding: '0.3rem 0.6rem', borderRadius: '0.45rem', border: '1px solid ' + (stage === s.key ? s.color : C.border), background: stage === s.key ? s.color + '22' : 'transparent', color: stage === s.key ? s.color : C.sec, fontFamily: 'inherit', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer' }}>{s.key}</button>)}
      </div>
      {rows.length > 0 && (
        <div style={{ marginTop: '0.8rem', maxHeight: '9rem', overflowY: 'auto', fontSize: '0.74rem', color: C.sec, border: '1px solid ' + C.border, borderRadius: '0.5rem', padding: '0.4rem 0.6rem' }}>
          {rows.map((r, i) => <div key={i} style={{ padding: '0.1rem 0' }}><b style={{ color: C.text }}>{r.business}</b>{[r.contact_name, r.email, r.website, r.phone, r.job_type].filter(Boolean).map((x, j) => <span key={j} style={{ color: C.muted }}> · {x}</span>)}</div>)}
        </div>
      )}
      {err && <p style={{ color: C.red, fontSize: '0.78rem', margin: '0.7rem 0 0' }}>{err}</p>}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '1rem' }}>
        <button onClick={onClose} style={{ padding: '0.5rem 0.9rem', background: 'transparent', border: '1px solid ' + C.border, borderRadius: '0.5rem', color: C.sec, cursor: 'pointer', fontFamily: 'inherit' }}>Cancel</button>
        <button onClick={run} disabled={!rows.length || busy} style={{ padding: '0.5rem 1.2rem', background: C.cyan, border: 'none', borderRadius: '0.5rem', color: '#001', fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit', opacity: !rows.length || busy ? 0.5 : 1 }}>{busy ? 'Adding…' : 'Add ' + rows.length + ' prospect' + (rows.length === 1 ? '' : 's')}</button>
      </div>
    </Modal>
  )
}
