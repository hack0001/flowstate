'use client'
import { useState } from 'react'
import { C } from '@/lib/theme'
import { copyText, normaliseUrl } from '@/lib/links'

// A link with Copy and Open buttons. Editable (a text box) or read-only (shows the link).
export function LinkRow({ value, onChange, label = 'Link', big = false }: { value: string; onChange?: (v: string) => void; label?: string; big?: boolean }) {
  const [copied, setCopied] = useState(false)
  const href = normaliseUrl(value)
  const b: React.CSSProperties = { flexShrink: 0, padding: big ? '0.6rem 0.8rem' : '0.4rem 0.6rem', background: C.card, border: '1px solid ' + C.border, borderRadius: '0.5rem', color: C.text, fontFamily: 'inherit', fontSize: big ? '0.82rem' : '0.74rem', fontWeight: 700, cursor: 'pointer', textDecoration: 'none' }
  return (
    <div>
      <label style={{ fontSize: '0.65rem', fontWeight: 700, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.08em', display: 'block', margin: '0.8rem 0 0.3rem' }}>{label}</label>
      <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
        {onChange
          ? <input value={value} onChange={e => onChange(e.target.value)} placeholder="Paste a Skype / Zoom / Meet link" inputMode="url" autoCapitalize="off" autoCorrect="off" style={{ flex: 1, minWidth: 0, boxSizing: 'border-box', padding: big ? '0.65rem 0.7rem' : '0.5rem 0.7rem', background: C.surface, border: '1px solid ' + C.border, borderRadius: '0.5rem', color: C.text, fontSize: big ? '1rem' : '0.85rem', fontFamily: 'inherit' }} />
          : <span style={{ flex: 1, minWidth: 0, fontSize: '0.8rem', color: C.cyan, overflowWrap: 'anywhere' }}>{value}</span>}
        {value.trim() && <>
          <button type="button" onClick={async () => { if (await copyText(href)) { setCopied(true); setTimeout(() => setCopied(false), 1500) } }} style={{ ...b, color: copied ? C.green : C.text }}>{copied ? 'Copied ✓' : 'Copy'}</button>
          <a href={href} target="_blank" rel="noopener noreferrer" style={b}>Open</a>
        </>}
      </div>
    </div>
  )
}
