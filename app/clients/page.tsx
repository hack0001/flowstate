'use client'
import { useEffect, useMemo, useState, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { ChevronLeft, Plus, LayoutGrid, List, Upload, Search, ArrowRight } from 'lucide-react'
import { C } from '@/lib/theme'
import { type Client, CLIENT_STAGES, LOST_STAGE, CLOSED_STAGES, fetchClients, updateClient, defaultFollowUp, stageColor, daysSince, money, isDue, todayStr } from '@/lib/clients'
import { ClientModal } from '@/components/clients/ClientModal'
import { Spinner } from '@/components/Spinner'
import { ImportModal } from '@/components/clients/ImportModal'

// Client pipeline: prospective clients for website builds / redesigns, from first email through to launch.
// Board = one column per stage (drag a card, or tap the arrow, to move it); List = everyone in a sortable table.

const BOARD = [...CLIENT_STAGES, LOST_STAGE]
const fmtDate = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })

export default function ClientsPage() {
  const router = useRouter()
  const [clients, setClients] = useState<Client[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)
  const [view, setView] = useState<'board' | 'list'>('board')
  const [q, setQ] = useState('')
  const [edit, setEdit] = useState<Client | 'new' | null>(null)
  const [newStage, setNewStage] = useState('Lead')
  const [showImport, setShowImport] = useState(false)
  const [dragId, setDragId] = useState<string | null>(null)
  const [overStage, setOverStage] = useState<string | null>(null)
  const [showLost, setShowLost] = useState(false)

  const load = useCallback(async () => {
    const { data, error } = await fetchClients()
    setClients(data); setErr(error ?? null); setLoading(false)
  }, [])
  useEffect(() => { load() }, [load])

  const shown = useMemo(() => {
    const lo = q.trim().toLowerCase()
    return !lo ? clients : clients.filter(c => [c.business, c.contact_name, c.email, c.website, c.notes, c.stage].some(x => (x ?? '').toLowerCase().includes(lo)))
  }, [clients, q])

  // Move a client to another stage: logs it, resets the chase date sensibly, ticks the deposit box on "Deposit paid".
  async function move(c: Client, stage: string) {
    if (c.stage === stage) return
    const now = new Date().toISOString()
    const follow = CLOSED_STAGES.includes(stage) ? null : (c.follow_up && c.follow_up >= todayStr() ? c.follow_up : defaultFollowUp(stage))
    const patch: Partial<Client> = { stage, stage_changed_at: now, follow_up: follow, log: [...c.log, { at: now, text: 'Moved to ' + stage }], ...(stage === 'Deposit paid' ? { deposit_paid: true } : {}) }
    setClients(prev => prev.map(x => x.id === c.id ? { ...x, ...patch } : x))
    const error = await updateClient(c.id, patch)
    if (error) { setErr(error); load() }
  }
  const nextStage = (c: Client) => { const i = CLIENT_STAGES.findIndex(s => s.key === c.stage); return i >= 0 && i < CLIENT_STAGES.length - 1 ? CLIENT_STAGES[i + 1].key : null }

  // ---- summary numbers ----
  const active = clients.filter(c => !CLOSED_STAGES.includes(c.stage))
  const waiting = clients.filter(c => c.stage === 'Email sent').length
  const proposals = clients.filter(c => c.stage === 'Proposal sent')
  const won = clients.filter(c => ['Signed & agreed', 'Deposit paid', 'Building', 'Review & revisions', 'Launched', 'Retainer'].includes(c.stage))
  const due = clients.filter(isDue)
  const sum = (a: Client[]) => a.reduce((n, c) => n + (c.value ?? 0), 0)

  const stat = (label: string, big: string, sub: string, color: string, onClick?: () => void) => (
    <button onClick={onClick} style={{ flex: '1 1 8rem', textAlign: 'left', padding: '0.6rem 0.8rem', background: C.surface, border: '1px solid ' + C.border, borderLeft: '3px solid ' + color, borderRadius: '0.7rem', cursor: onClick ? 'pointer' : 'default', fontFamily: 'inherit', color: C.text }}>
      <div style={{ fontSize: '0.6rem', letterSpacing: '0.12em', textTransform: 'uppercase', color: C.muted, fontWeight: 700 }}>{label}</div>
      <div style={{ fontSize: '1.35rem', fontWeight: 800, color }}>{big}</div>
      <div style={{ fontSize: '0.7rem', color: C.sec }}>{sub}</div>
    </button>
  )

  const Card = ({ c }: { c: Client }) => {
    const overdue = isDue(c), nxt = nextStage(c)
    return (
      <div draggable onDragStart={e => { setDragId(c.id); e.dataTransfer.effectAllowed = 'move' }} onDragEnd={() => { setDragId(null); setOverStage(null) }}
        onClick={() => setEdit(c)}
        style={{ padding: '0.55rem 0.65rem', marginBottom: '0.45rem', background: C.card, border: '1px solid ' + (overdue ? C.red + '99' : C.border), borderRadius: '0.65rem', cursor: 'pointer', opacity: dragId === c.id ? 0.4 : 1 }}>
        <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'flex-start' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: '0.86rem', fontWeight: 700, color: C.text, overflowWrap: 'anywhere' }}>{c.business}</div>
            {c.contact_name && <div style={{ fontSize: '0.72rem', color: C.sec }}>{c.contact_name}</div>}
          </div>
          {nxt && <button title={'Move to ' + nxt} onClick={e => { e.stopPropagation(); move(c, nxt) }} style={{ flexShrink: 0, background: 'transparent', border: '1px solid ' + C.border, borderRadius: '0.4rem', color: stageColor(nxt), cursor: 'pointer', padding: '0.15rem 0.3rem', display: 'flex' }}><ArrowRight size={13} /></button>}
        </div>
        <div style={{ display: 'flex', gap: '0.3rem', flexWrap: 'wrap', marginTop: '0.4rem', alignItems: 'center' }}>
          <span style={{ fontSize: '0.62rem', padding: '0.05rem 0.4rem', borderRadius: '0.7rem', background: C.surface, color: C.sec, border: '1px solid ' + C.border }}>{c.job_type}</span>
          {c.value !== null && <span style={{ fontSize: '0.7rem', color: C.green, fontWeight: 700 }}>{money(c.value)}{c.deposit_paid ? ' ✓dep' : ''}</span>}
          {c.follow_up && !CLOSED_STAGES.includes(c.stage) && <span style={{ fontSize: '0.64rem', color: overdue ? C.red : C.amber, fontWeight: 700 }}>{overdue ? 'Chase ' : ''}{fmtDate(c.follow_up)}</span>}
          <span style={{ marginLeft: 'auto', fontSize: '0.62rem', color: C.muted }}>{daysSince(c.stage_changed_at)}d</span>
        </div>
      </div>
    )
  }

  const boardStages = BOARD.filter(s => s.key !== LOST_STAGE.key || showLost || shown.some(c => c.stage === LOST_STAGE.key))

  return (
    <div style={{ minHeight: '100vh', background: C.bg, color: C.text, fontFamily: 'system-ui,sans-serif', padding: '1rem 1.2rem 3rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.7rem', flexWrap: 'wrap', marginBottom: '0.9rem' }}>
        <button onClick={() => router.push('/')} style={{ background: 'transparent', border: 'none', color: C.sec, cursor: 'pointer', display: 'flex' }} aria-label="Back"><ChevronLeft size={20} /></button>
        <h1 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800 }}>Clients</h1>
        <span style={{ color: C.muted, fontSize: '0.78rem' }}>website builds &amp; redesigns</span>
        <span style={{ flex: 1 }} />
        <div style={{ position: 'relative' }}>
          <Search size={13} style={{ position: 'absolute', left: 9, top: 9, color: C.muted }} />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search" style={{ padding: '0.45rem 0.7rem 0.45rem 1.7rem', background: C.surface, border: '1px solid ' + C.border, borderRadius: '0.5rem', color: C.text, fontFamily: 'inherit', fontSize: '0.8rem', width: '9.5rem', outline: 'none' }} />
        </div>
        <div style={{ display: 'flex', border: '1px solid ' + C.border, borderRadius: '0.5rem', overflow: 'hidden' }}>
          {([['board', <LayoutGrid key="b" size={14} />], ['list', <List key="l" size={14} />]] as const).map(([v, icon]) => (
            <button key={v} onClick={() => setView(v)} title={v} style={{ padding: '0.4rem 0.6rem', background: view === v ? C.cyan : 'transparent', color: view === v ? '#001' : C.sec, border: 'none', cursor: 'pointer', display: 'flex' }}>{icon}</button>
          ))}
        </div>
        <button onClick={() => setShowImport(true)} style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '0.45rem 0.8rem', background: 'transparent', border: '1px solid ' + C.border, borderRadius: '0.5rem', color: C.text, cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.8rem', fontWeight: 700 }}><Upload size={14} /> Import</button>
        <button onClick={() => { setNewStage('Lead'); setEdit('new') }} style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '0.45rem 0.9rem', background: C.cyan, border: 'none', borderRadius: '0.5rem', color: '#001', cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.8rem', fontWeight: 800 }}><Plus size={14} /> Add</button>
      </div>

      {err && <div style={{ margin: '0 0 0.8rem', padding: '0.6rem 0.8rem', background: C.red + '18', border: '1px solid ' + C.red + '55', borderRadius: '0.6rem', color: C.red, fontSize: '0.8rem' }}>{err}</div>}

      <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
        {stat('In the pipeline', String(active.length), money(sum(active)) || 'no prices yet', C.cyan)}
        {stat('Waiting for reply', String(waiting), 'emails sent', '#60a5fa')}
        {stat('Proposals out', String(proposals.length), money(sum(proposals)) || '', C.amber)}
        {stat('Won', String(won.length), money(sum(won)) || '', C.green)}
        {stat('Chase now', String(due.length), due.length ? 'due or overdue' : 'all caught up', due.length ? C.red : C.green, due.length ? () => { setQ(''); setView('list') } : undefined)}
      </div>

      {loading ? <Spinner label="Loading clients…" /> : view === 'board' ? (
        <div style={{ display: 'flex', gap: '0.6rem', overflowX: 'auto', paddingBottom: '0.8rem', alignItems: 'flex-start' }}>
          {boardStages.map(s => {
            const list = shown.filter(c => c.stage === s.key)
            const over = overStage === s.key
            return (
              <div key={s.key}
                onDragOver={e => { e.preventDefault(); setOverStage(s.key) }} onDragLeave={() => setOverStage(null)}
                onDrop={e => { e.preventDefault(); const c = clients.find(x => x.id === dragId); setOverStage(null); setDragId(null); if (c) move(c, s.key) }}
                style={{ flex: '0 0 15.5rem', background: over ? s.color + '14' : C.surface, border: '1px solid ' + (over ? s.color : C.border), borderRadius: '0.8rem', padding: '0.6rem', minHeight: '8rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginBottom: '0.5rem' }}>
                  <span style={{ width: 8, height: 8, borderRadius: 4, background: s.color }} />
                  <span style={{ fontSize: '0.74rem', fontWeight: 800, color: C.text }} title={s.hint}>{s.key}</span>
                  <span style={{ fontSize: '0.7rem', color: C.muted }}>{list.length}</span>
                  <span style={{ flex: 1 }} />
                  {sum(list) > 0 && <span style={{ fontSize: '0.66rem', color: C.sec }}>{money(sum(list))}</span>}
                  <button title={'Add to ' + s.key} onClick={() => { setNewStage(s.key); setEdit('new') }} style={{ background: 'transparent', border: 'none', color: C.muted, cursor: 'pointer', display: 'flex', padding: 0 }}><Plus size={14} /></button>
                </div>
                {list.map(c => <Card key={c.id} c={c} />)}
                {list.length === 0 && <div style={{ fontSize: '0.7rem', color: C.muted, textAlign: 'center', padding: '0.8rem 0' }}>{s.hint}</div>}
              </div>
            )
          })}
          {!showLost && !shown.some(c => c.stage === LOST_STAGE.key) && <button onClick={() => setShowLost(true)} style={{ flex: '0 0 auto', alignSelf: 'flex-start', background: 'transparent', border: '1px dashed ' + C.border, borderRadius: '0.6rem', color: C.muted, cursor: 'pointer', padding: '0.5rem 0.8rem', fontFamily: 'inherit', fontSize: '0.74rem' }}>+ Not interested column</button>}
        </div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
            <thead><tr style={{ color: C.muted, textAlign: 'left', fontSize: '0.64rem', letterSpacing: '0.1em', textTransform: 'uppercase' }}>
              {['Business', 'Contact', 'Stage', 'Job', 'Value', 'Chase', 'In stage'].map(h => <th key={h} style={{ padding: '0.4rem 0.6rem', borderBottom: '1px solid ' + C.border, fontWeight: 700 }}>{h}</th>)}
            </tr></thead>
            <tbody>
              {[...shown].sort((a, b) => Number(isDue(b)) - Number(isDue(a)) || (a.follow_up ?? '9999').localeCompare(b.follow_up ?? '9999')).map(c => (
                <tr key={c.id} onClick={() => setEdit(c)} style={{ cursor: 'pointer', borderBottom: '1px solid ' + C.border + '66' }}>
                  <td style={{ padding: '0.5rem 0.6rem', fontWeight: 700 }}>{c.business}</td>
                  <td style={{ padding: '0.5rem 0.6rem', color: C.sec }}>{c.contact_name ?? ''}</td>
                  <td style={{ padding: '0.5rem 0.6rem' }}><span style={{ color: stageColor(c.stage), fontWeight: 700 }}>{c.stage}</span></td>
                  <td style={{ padding: '0.5rem 0.6rem', color: C.sec }}>{c.job_type}</td>
                  <td style={{ padding: '0.5rem 0.6rem', color: C.green }}>{money(c.value)}</td>
                  <td style={{ padding: '0.5rem 0.6rem', color: isDue(c) ? C.red : C.amber, fontWeight: isDue(c) ? 800 : 500 }}>{c.follow_up && !CLOSED_STAGES.includes(c.stage) ? fmtDate(c.follow_up) : ''}</td>
                  <td style={{ padding: '0.5rem 0.6rem', color: C.muted }}>{daysSince(c.stage_changed_at)}d</td>
                </tr>
              ))}
            </tbody>
          </table>
          {shown.length === 0 && <p style={{ color: C.muted, textAlign: 'center', marginTop: '2rem' }}>{clients.length ? 'No matches.' : 'No prospects yet. Add one, or paste a list with Import.'}</p>}
        </div>
      )}

      {edit && <ClientModal client={edit === 'new' ? null : edit} defaultStage={newStage} onClose={() => setEdit(null)}
        onSaved={c => { setClients(prev => prev.some(x => x.id === c.id) ? prev.map(x => x.id === c.id ? c : x) : [c, ...prev]); setEdit(null) }}
        onDeleted={id => { setClients(prev => prev.filter(x => x.id !== id)); setEdit(null) }} />}
      {showImport && <ImportModal onClose={() => setShowImport(false)} onDone={added => { setClients(prev => [...added, ...prev]); setShowImport(false) }} />}
    </div>
  )
}
