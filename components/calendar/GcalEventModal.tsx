'use client'
import { useState } from 'react'
import { Modal } from '@/components/ui'
import { C } from '@/lib/theme'
import { LinkRow } from '@/components/calendar/LinkRow'
import { GEvent, GCAL_COLOR, minutesToHHMM, hhmmToMinutes } from '@/lib/calendarUtils'

// Edit / delete one of your Google Calendar events from inside FlowState.
// Saving writes straight to Google (via /api/gcal) -- the Calendar page updates
// its own copy at the same time, so both stay in step.
export function GcalEventModal({ event, onSave, onDelete, onImport, onClose }: {
  event: GEvent
  onImport: () => void
  onSave: (patch: { title: string; date: string; startMin?: number; endMin?: number }) => void
  onDelete: () => void
  onClose: () => void
}) {
  const [title, setTitle] = useState(event.title)
  const [date, setDate] = useState(event.date)
  const [start, setStart] = useState(event.startMin !== null ? minutesToHHMM(event.startMin) : '')
  const [end, setEnd] = useState(event.endMin !== null ? minutesToHHMM(Math.min(event.endMin, 24 * 60 - 1)) : '')

  const field: React.CSSProperties = { width: '100%', boxSizing: 'border-box', background: C.surface, border: '1px solid ' + C.border, borderRadius: '0.5rem', padding: '0.5rem 0.7rem', color: C.text, fontFamily: 'inherit', fontSize: '0.85rem', outline: 'none' }
  const label: React.CSSProperties = { fontSize: '0.62rem', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: C.muted, margin: '0.8rem 0 0.25rem' }

  function save() {
    if (!title.trim()) return
    if (event.allDay) { onSave({ title: title.trim(), date }); return }
    const s = hhmmToMinutes(start), e = hhmmToMinutes(end)
    if (s === null || e === null || e <= s) return
    onSave({ title: title.trim(), date, startMin: s, endMin: e })
  }

  return (
    <Modal onClose={onClose} maxWidth="26rem">
      <p style={{ margin: '0 0 0.2rem', fontSize: '0.62rem', fontWeight: 800, letterSpacing: '0.1em', textTransform: 'uppercase', color: GCAL_COLOR }}>Google Calendar event</p>
      <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: C.text }}>Edit event</h2>

      <p style={label}>Title</p>
      <input value={title} onChange={e => setTitle(e.target.value)} style={field} autoFocus />

      <p style={label}>Date</p>
      <input type="date" value={date} onChange={e => setDate(e.target.value)} style={field} />

      {event.joinLink && <LinkRow value={event.joinLink} label="Meeting link" />}

      {!event.allDay && (
        <div style={{ display: 'flex', gap: '0.6rem' }}>
          <div style={{ flex: 1 }}><p style={label}>Start</p><input type="time" value={start} onChange={e => setStart(e.target.value)} style={field} /></div>
          <div style={{ flex: 1 }}><p style={label}>End</p><input type="time" value={end} onChange={e => setEnd(e.target.value)} style={field} /></div>
        </div>
      )}

      <button onClick={() => { if (window.confirm('Move this into FlowState only? It becomes a FlowState task and is deleted from Google Calendar.')) onImport() }}
        style={{ width: '100%', marginTop: '1.1rem', padding: '0.55rem', background: 'rgba(0,255,136,0.08)', border: '1px solid rgba(0,255,136,0.3)', borderRadius: '0.5rem', color: C.green, cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.78rem', fontWeight: 700 }}>
        Move to FlowState only (delete from Google)
      </button>

      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.9rem' }}>
        <button onClick={() => { if (window.confirm('Delete this event from Google Calendar?')) onDelete() }}
          style={{ padding: '0.5rem 0.8rem', background: 'transparent', border: '1px solid ' + C.red + '66', borderRadius: '0.5rem', color: C.red, cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.78rem' }}>Delete</button>
        {event.link && (
          <a href={event.link} target="_blank" rel="noopener noreferrer" style={{ fontSize: '0.74rem', color: GCAL_COLOR, textDecoration: 'none' }}>Open in Google</a>
        )}
        <span style={{ flex: 1 }} />
        <button onClick={onClose} style={{ padding: '0.5rem 0.9rem', background: 'transparent', border: '1px solid ' + C.border, borderRadius: '0.5rem', color: C.sec, cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.8rem' }}>Cancel</button>
        <button onClick={save} style={{ padding: '0.5rem 1.2rem', background: GCAL_COLOR, border: 'none', borderRadius: '0.5rem', color: '#001', fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.8rem' }}>Save</button>
      </div>
    </Modal>
  )
}
