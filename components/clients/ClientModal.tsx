'use client'
import { useState } from 'react'
import { Modal } from '@/components/ui'
import { C } from '@/lib/theme'
import { LinkRow } from '@/components/calendar/LinkRow'
import { copyText, normaliseUrl } from '@/lib/links'
import { type Client, type ClientLogEntry, ALL_CLIENT_STAGES, CLOSED_STAGES, JOB_TYPES, addClient, updateClient, deleteClient, defaultFollowUp, addDaysStr, todayStr, stageColor, daysSince } from '@/lib/clients'

const field: React.CSSProperties = { width: '100%', boxSizing: 'border-box', background: C.surface, border: '1px solid ' + C.border, borderRadius: '0.5rem', padding: '0.5rem 0.7rem', color: C.text, fontFamily: 'inherit', fontSize: '0.85rem', outline: 'none' }
const lab: React.CSSProperties = { fontSize: '0.62rem', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: C.muted, margin: '0.8rem 0 0.25rem' }
const chip = (on: boolean, color: string = C.cyan): React.CSSProperties => ({ padding: '0.3rem 0.6rem', borderRadius: '0.45rem', border: '1px solid ' + (on ? color : C.border), background: on ? color + '22' : 'transparent', color: on ? color : C.sec, fontFamily: 'inherit', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer' })

// Add or edit one prospective client: contact details, job + price, stage, chase date, notes and a dated log.
export function ClientModal({ client, defaultStage = 'Lead', onClose, onSaved, onDeleted }: {
  client: Client | null; defaultStage?: string; onClose: () => void; onSaved: (c: Client) => void; onDeleted: (id: string) => void
}) {
  const [business, setBusiness] = useState(client?.business ?? '')
  const [contact, setContact] = useState(client?.contact_name ?? '')
  const [email, setEmail] = useState(client?.email ?? '')
  const [phone, setPhone] = useState(client?.phone ?? '')
  const [website, setWebsite] = useState(client?.website ?? '')
  const [jobType, setJobType] = useState(client?.job_type ?? 'New site')
  const [value, setValue] = useState(client?.value !== null && client?.value !== undefined ? String(client.value) : '')
  const [deposit, setDeposit] = useState(client?.deposit_paid ?? false)
  const [stage, setStage] = useState(client?.stage ?? defaultStage)
  const [followUp, setFollowUp] = useState(client?.follow_up ?? (client ? '' : defaultFollowUp(defaultStage) ?? ''))
  const [notes, setNotes] = useState(client?.notes ?? '')
  const [log, setLog] = useState<ClientLogEntry[]>(client?.log ?? [])
  const [logText, setLogText] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  const stamp = () => new Date().toISOString()
  function pickStage(s: string) {
    if (s === stage) return
    setLog(l => [...l, { at: stamp(), text: 'Moved to ' + s }])
    setStage(s)
    if (s === 'Deposit paid') setDeposit(true)
    if (CLOSED_STAGES.includes(s)) setFollowUp('')
    else { const d = defaultFollowUp(s); if (d && (!followUp || followUp < todayStr())) setFollowUp(d) }
  }
  const addLog = () => { if (logText.trim()) { setLog(l => [...l, { at: stamp(), text: logText.trim() }]); setLogText('') } }

  async function save() {
    if (!business.trim() || busy) return
    setBusy(true); setErr(null)
    const entries = logText.trim() ? [...log, { at: stamp(), text: logText.trim() }] : log
    const body = {
      business: business.trim(), contact_name: contact.trim() || null, email: email.trim() || null, phone: phone.trim() || null,
      website: normaliseUrl(website) || null, job_type: jobType, value: value.trim() === '' ? null : Number(value.replace(/[£,\s]/g, '')) || 0,
      deposit_paid: deposit, stage, follow_up: followUp || null, notes: notes.trim() || null, log: entries,
    }
    if (!client) {
      const { data, error } = await addClient({ ...body, log: [{ at: stamp(), text: 'Added as ' + stage }, ...entries] })
      if (error || !data) { setErr(error ?? 'Could not save'); setBusy(false); return }
      onSaved(data); return
    }
    const changedStage = stage !== client.stage
    const patch = { ...body, ...(changedStage ? { stage_changed_at: stamp() } : {}) }
    const error = await updateClient(client.id, patch)
    if (error) { setErr(error); setBusy(false); return }
    onSaved({ ...client, ...patch } as Client)
  }

  async function remove() {
    if (!client || !window.confirm('Delete ' + client.business + ' from the pipeline? This cannot be undone.')) return
    const error = await deleteClient(client.id)
    if (error) { setErr(error); return }
    onDeleted(client.id)
  }

  return (
    <Modal onClose={onClose} maxWidth="36rem">
      <p style={{ margin: '0 0 0.2rem', fontSize: '0.62rem', fontWeight: 800, letterSpacing: '0.1em', textTransform: 'uppercase', color: stageColor(stage) }}>{client ? stage + (client ? ' · ' + daysSince(client.stage_changed_at) + 'd in stage' : '') : 'New prospect'}</p>
      <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: C.text }}>{client ? 'Edit client' : 'Add prospective client'}</h2>

      <p style={lab}>Business *</p>
      <input value={business} onChange={e => setBusiness(e.target.value)} style={field} autoFocus={!client} placeholder="e.g. Bryn Bakery" />

      <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 12rem' }}><p style={lab}>Contact name</p><input value={contact} onChange={e => setContact(e.target.value)} style={field} /></div>
        <div style={{ flex: '1 1 12rem' }}><p style={lab}>Phone</p><input value={phone} onChange={e => setPhone(e.target.value)} style={field} inputMode="tel" /></div>
      </div>

      <p style={lab}>Email</p>
      <div style={{ display: 'flex', gap: '0.4rem' }}>
        <input value={email} onChange={e => setEmail(e.target.value)} style={field} inputMode="email" autoCapitalize="off" />
        {email.trim() && <>
          <button type="button" onClick={async () => { if (await copyText(email.trim())) { setCopied(true); setTimeout(() => setCopied(false), 1500) } }} style={chip(copied, C.green)}>{copied ? 'Copied ✓' : 'Copy'}</button>
          <a href={'mailto:' + email.trim()} style={{ ...chip(false), textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}>Email</a>
        </>}
      </div>

      <LinkRow label="Website" value={website} onChange={setWebsite} />

      <p style={lab}>Job</p>
      <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
        {JOB_TYPES.map(j => <button key={j} onClick={() => setJobType(j)} style={chip(jobType === j)}>{j}</button>)}
        <span style={{ flex: 1 }} />
        <span style={{ color: C.sec, fontSize: '0.85rem' }}>£</span>
        <input value={value} onChange={e => setValue(e.target.value)} placeholder="price" inputMode="decimal" style={{ ...field, width: '6.5rem' }} />
        <label style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.76rem', color: C.sec, cursor: 'pointer' }}><input type="checkbox" checked={deposit} onChange={e => setDeposit(e.target.checked)} /> Deposit paid</label>
      </div>

      <p style={lab}>Stage</p>
      <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
        {ALL_CLIENT_STAGES.map(s => <button key={s.key} onClick={() => pickStage(s.key)} title={s.hint} style={chip(stage === s.key, s.color)}>{s.key}</button>)}
      </div>

      <p style={lab}>Chase / follow up on</p>
      <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
        <input type="date" value={followUp} onChange={e => setFollowUp(e.target.value)} style={{ ...field, width: '10.5rem' }} />
        {[[2, '+2d'], [5, '+5d'], [7, '+1 wk'], [14, '+2 wks']].map(([n, l]) => <button key={l as string} onClick={() => setFollowUp(addDaysStr(todayStr(), n as number))} style={chip(false)}>{l}</button>)}
        {followUp && <button onClick={() => setFollowUp('')} style={chip(false, C.red)}>Clear</button>}
      </div>

      <p style={lab}>Notes</p>
      <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={3} style={{ ...field, resize: 'vertical' }} placeholder="What they need, tone, budget, anything to remember" />

      <p style={lab}>Log (emails sent, replies, calls)</p>
      <div style={{ display: 'flex', gap: '0.4rem' }}>
        <input value={logText} onChange={e => setLogText(e.target.value)} onKeyDown={e => e.key === 'Enter' && addLog()} style={field} placeholder="e.g. Sent intro email with 3 example sites" />
        <button onClick={addLog} style={chip(false)}>Add</button>
      </div>
      <div style={{ marginTop: '0.5rem', display: 'flex', flexDirection: 'column', gap: '0.25rem', maxHeight: '9rem', overflowY: 'auto' }}>
        {[...log].reverse().map((l, i) => (
          <div key={i} style={{ fontSize: '0.76rem', color: C.sec, display: 'flex', gap: '0.6rem' }}>
            <span style={{ color: C.muted, flexShrink: 0 }}>{new Date(l.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span><span style={{ overflowWrap: 'anywhere' }}>{l.text}</span>
          </div>
        ))}
        {log.length === 0 && <span style={{ fontSize: '0.74rem', color: C.muted }}>Nothing logged yet.</span>}
      </div>

      {err && <p style={{ color: C.red, fontSize: '0.78rem', margin: '0.8rem 0 0' }}>{err}</p>}
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '1.1rem' }}>
        {client && <button onClick={remove} style={{ ...chip(false, C.red), color: C.red }}>Delete</button>}
        <span style={{ flex: 1 }} />
        <button onClick={onClose} style={chip(false)}>Cancel</button>
        <button onClick={save} disabled={busy || !business.trim()} style={{ padding: '0.5rem 1.3rem', background: C.cyan, border: 'none', borderRadius: '0.5rem', color: '#001', fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.82rem', opacity: busy || !business.trim() ? 0.5 : 1 }}>{busy ? 'Saving…' : 'Save'}</button>
      </div>
    </Modal>
  )
}
