'use client'
import { C } from '@/lib/theme'

// "Phone alert" dropdown shared by tasks, reminders and habit blocks. The alert is written to the item's
// Google Calendar event, so the Google Calendar phone app is what actually notifies you.
export function AlertSelect({ value, onChange, nullLabel }: { value: number | null; onChange: (v: number | null) => void; nullLabel: string }) {
  return (
    <div>
      <label style={{ fontSize:'0.65rem', fontWeight:700, color:C.muted, textTransform:'uppercase', letterSpacing:'0.08em', display:'block', marginBottom:'0.3rem' }}>Phone alert (via Google Calendar)</label>
      <select value={value === null ? '' : String(value)} onChange={e => onChange(e.target.value === '' ? null : Number(e.target.value))}
        style={{ width:'100%', background:C.surface, border:'1px solid '+C.border, borderRadius:'0.5rem', color:C.text, fontFamily:'inherit', fontSize:'0.825rem', padding:'0.5rem 0.75rem', outline:'none' }}>
        <option value="">{nullLabel}</option>
        <option value="-1">No alert</option>
        <option value="0">At the time</option>
        <option value="10">10 minutes before</option>
        <option value="30">30 minutes before</option>
        <option value="60">1 hour before</option>
        <option value="1440">1 day before</option>
      </select>
    </div>
  )
}
