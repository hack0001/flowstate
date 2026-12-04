import { supabase } from '@/lib/supabase'

// Client pipeline: prospective clients for website builds / redesigns. Table: 072_clients.sql.
export const CLIENT_STAGES = [
  { key: 'Lead',               color: '#8888aa', hint: 'Found, not contacted yet' },
  { key: 'Email sent',         color: '#60a5fa', hint: 'First email out, waiting' },
  { key: 'Replied',            color: '#00d4ff', hint: 'They have answered' },
  { key: 'Call / meeting',     color: '#14b8a6', hint: 'Call or meeting booked / done' },
  { key: 'Proposal sent',      color: '#ffb800', hint: 'Quote and proposal with them' },
  { key: 'Signed & agreed',    color: '#00ff88', hint: 'Yes: scope and price agreed' },
  { key: 'Deposit paid',       color: '#3ee08f', hint: 'Deposit received, ready to start' },
  { key: 'Building',           color: '#8b5cf6', hint: 'Site being built / redone' },
  { key: 'Review & revisions', color: '#ec4899', hint: 'With them for feedback' },
  { key: 'Launched',           color: '#f97316', hint: 'Live, final payment' },
  { key: 'Retainer',           color: '#B8935A', hint: 'Ongoing hosting / maintenance' },
] as const
export const LOST_STAGE = { key: 'Not interested', color: '#4a4a6a', hint: 'Said no or went quiet' } as const
export const ALL_CLIENT_STAGES = [...CLIENT_STAGES, LOST_STAGE]
export const JOB_TYPES = ['New site', 'Redesign', 'Other'] as const
/** Stages where a chase date is no longer needed. */
export const CLOSED_STAGES: string[] = ['Launched', 'Retainer', 'Not interested']

export type ClientLogEntry = { at: string; text: string }
export type Client = {
  id: string; business: string; contact_name: string | null; email: string | null; phone: string | null; website: string | null
  job_type: string; value: number | null; deposit_paid: boolean; stage: string; follow_up: string | null; notes: string | null
  log: ClientLogEntry[]; stage_changed_at: string; created_at: string
}

export const stageColor = (key: string) => ALL_CLIENT_STAGES.find(s => s.key === key)?.color ?? '#8888aa'
const friendly = (m: string | undefined) => /relation .*clients.* does not exist|clients.*schema cache|Could not find the table/i.test(m ?? '')
  ? 'Setup needed: run supabase/migrations/072_clients.sql in the Supabase SQL editor first.' : (m ?? 'Unknown error')

export async function fetchClients(): Promise<{ data: Client[]; error?: string }> {
  const { data, error } = await supabase.from('clients').select('*').order('created_at', { ascending: false })
  if (error) return { data: [], error: friendly(error.message) }
  return { data: (data ?? []).map(r => ({ ...r, log: Array.isArray(r.log) ? r.log : [] })) as Client[] }
}

export type ClientInput = Partial<Omit<Client, 'id' | 'created_at' | 'stage_changed_at'>> & { business: string }
export async function addClient(c: ClientInput): Promise<{ data?: Client; error?: string }> {
  const { data, error } = await supabase.from('clients').insert(c).select().single()
  return error ? { error: friendly(error.message) } : { data: { ...data, log: Array.isArray(data.log) ? data.log : [] } as Client }
}
export async function updateClient(id: string, patch: Partial<Client>): Promise<string | undefined> {
  const { error } = await supabase.from('clients').update(patch).eq('id', id)
  return error ? friendly(error.message) : undefined
}
export async function deleteClient(id: string): Promise<string | undefined> {
  const { error } = await supabase.from('clients').delete().eq('id', id)
  return error ? friendly(error.message) : undefined
}

export const todayStr = () => new Date().toLocaleDateString('en-CA')
export const addDaysStr = (d: string, n: number) => new Date(new Date(d + 'T12:00:00').getTime() + n * 86400000).toLocaleDateString('en-CA')
export const daysSince = (iso: string) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400000))
export const money = (n: number | null | undefined) => n === null || n === undefined ? '' : '£' + Math.round(n).toLocaleString('en-GB')
export const isDue = (c: Client) => !!c.follow_up && c.follow_up <= todayStr() && !CLOSED_STAGES.includes(c.stage)

/** Sensible chase date when a client lands in a stage (null = none needed). */
export function defaultFollowUp(stage: string): string | null {
  const t = todayStr()
  switch (stage) {
    case 'Email sent': return addDaysStr(t, 5)
    case 'Replied': return addDaysStr(t, 2)
    case 'Call / meeting': return addDaysStr(t, 3)
    case 'Proposal sent': return addDaysStr(t, 4)
    case 'Signed & agreed': return addDaysStr(t, 2)
    case 'Building': case 'Review & revisions': return addDaysStr(t, 7)
    default: return null
  }
}

/** Parse pasted prospects, one per line. Fields can be separated by tabs, commas or " | " in any order:
 *  business, contact name, email, website, phone, "redesign"/"new site". Emails/sites/phones are recognised by shape. */
export function parseBulk(text: string): ClientInput[] {
  const out: ClientInput[] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim().replace(/^(?:[-*•]|\d+[.)])\s+/, '')   // drop list markers ("1. ", "- ")
    if (!line) continue
    const c: ClientInput = { business: '' }
    const rest: string[] = []
    for (const tok of line.split(/\t|\s*\|\s*|\s*,\s*|\s+[–—-]\s+/).map(t => t.trim()).filter(Boolean)) {
      if (/\S+@\S+\.\S+/.test(tok)) c.email = tok.match(/\S+@\S+\.\S+/)![0]
      else if (/^(https?:\/\/|www\.)\S+/i.test(tok) || /^[\w-]+(\.[\w-]+)*\.(com|co\.uk|uk|net|org|io|wales|cymru|biz|info)(\/\S*)?$/i.test(tok)) c.website = tok
      else if (/^\+?[\d\s()-]{7,}$/.test(tok)) c.phone = tok
      else if (/^(redesign|redo|rebuild|refresh)/i.test(tok)) c.job_type = 'Redesign'
      else if (/^(new( site| website)?|build|from scratch)$/i.test(tok)) c.job_type = 'New site'
      else rest.push(tok)
    }
    c.business = rest[0] ?? c.website ?? c.email ?? ''
    if (rest[1]) c.contact_name = rest[1]
    if (rest.length > 2) c.notes = rest.slice(2).join(', ')
    if (c.business) out.push(c)
  }
  return out
}
