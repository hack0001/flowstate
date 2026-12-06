'use client'
import { C } from '@/lib/theme'

// Small loading spinner with an optional label. Use it instead of showing the previous screen's data while new data loads.
export function Spinner({ label = 'Loading…', size = 28 }: { label?: string; size?: number }) {
  return (
    <div role="status" aria-live="polite" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.7rem', padding: '3rem 0', color: C.muted, fontSize: '0.8rem' }}>
      <style>{'@keyframes fs-spin{to{transform:rotate(360deg)}}'}</style>
      <span style={{ width: size, height: size, borderRadius: '50%', border: '3px solid ' + C.border, borderTopColor: C.cyan, animation: 'fs-spin 0.8s linear infinite' }} />
      {label && <span>{label}</span>}
    </div>
  )
}
