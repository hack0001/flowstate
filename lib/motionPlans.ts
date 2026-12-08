// Animation Plans data layer (migration 071). Tables: motion_plans, motion_shots.
import { supabase } from '@/lib/supabase'
import { fmtTime, type MotionReference, type ReferenceClip } from '@/lib/references'

export type ShotMode = 'signature' | 'document' | 'ledger' | 'meme' | 'none'
export type ShotStatus = 'idea' | 'approved' | 'built' | 'in-edit' | 'skip'
export const SHOT_MODES: { id: ShotMode; label: string; hint: string }[] = [
  { id: 'signature', label: 'Signature', hint: 'Default look: cards, props, icons on the dark stage' },
  { id: 'document', label: 'Document', hint: 'People, places, dates, evidence: archive wall, camera travel' },
  { id: 'ledger', label: 'Ledger', hint: 'Numbers and comparisons: paper, charts, counters' },
  { id: 'meme', label: 'Meme / B-roll', hint: 'Left for Premiere, no animation' },
  { id: 'none', label: 'No visual', hint: 'Talking head / VO only' },
]
export const SHOT_STATUSES: { id: ShotStatus; label: string; color: string }[] = [
  { id: 'idea', label: 'Idea', color: '#8888aa' },
  { id: 'approved', label: 'Approved', color: '#2FB8AC' },
  { id: 'built', label: 'Built', color: '#B8935A' },
  { id: 'in-edit', label: 'In edit', color: '#7aa2ff' },
  { id: 'skip', label: 'Skip', color: '#4a4a6a' },
]

export type PlanAudio = {
  music_title?: string; music_artist?: string; music_where?: string; mood?: string
  bpm?: number | null; start_at?: string; link?: string; vo_notes?: string; sfx_notes?: string
}

export type MotionPlan = {
  id: string
  title: string
  content_item_id: string | null
  script_url: string | null
  script_text: string
  format: 'long' | 'short'
  accent: 'teal' | 'gold'
  notes: string | null
  audio?: PlanAudio | null            // music / VO / SFX for the video (migration 074)
  created_at: string
  updated_at: string
}

export type MotionShot = {
  id: string
  plan_id: string
  position: number
  section: string
  script_excerpt: string
  idea: string
  shot_card: string
  mode: ShotMode
  duration_s: number | null
  status: ShotStatus
  clip_ids: string[]
  output_name: string | null
  output_url?: string | null          // link to the built clip (migration 073)
  audio_notes?: string | null         // sound / SFX cues for this shot (migration 074)
  notes: string | null
  created_at: string
  updated_at: string
}

export type VideoOption = { id: string; title: string; script_url: string | null; format: string | null; pipeline_stage: string | null }

function explain(msg: string): string {
  if (/schema cache|does not exist|PGRST205/i.test(msg))
    return `Animation Plans tables not found (${msg}). Run supabase/migrations/071_motion_plans.sql in the Supabase SQL editor; it ends by refreshing the API. If the SQL editor shows an error, that error is the problem.`
  return msg
}

export async function listVideos(): Promise<{ videos: VideoOption[]; error: string | null }> {
  const { data, error } = await supabase.from('content_items')
    .select('id,title,script_url,format,pipeline_stage').eq('archived', false).order('updated_at', { ascending: false }).limit(200)
  return { videos: (data as VideoOption[]) ?? [], error: error ? error.message : null }
}

export async function listPlans() {
  const { data, error } = await supabase.from('motion_plans').select('*').order('updated_at', { ascending: false })
  return { plans: (data as MotionPlan[]) ?? [], error: error ? explain(error.message) : null }
}

export async function createPlan(row: Partial<MotionPlan> & { title: string }, sections: { section: string; script_excerpt: string }[]) {
  const { data, error } = await supabase.from('motion_plans').insert(row).select().single()
  if (error || !data) return { plan: null, error: explain(error?.message ?? 'Could not create plan') }
  const plan = data as MotionPlan
  if (sections.length) {
    const rows = sections.map((s, i) => ({ plan_id: plan.id, position: i, section: s.section, script_excerpt: s.script_excerpt, duration_s: estSeconds(s.script_excerpt) }))
    const { error: e2 } = await supabase.from('motion_shots').insert(rows)
    if (e2) return { plan, error: explain(e2.message) }
  }
  return { plan, error: null }
}

export async function updatePlan(id: string, patch: Partial<MotionPlan>) {
  const { error } = await supabase.from('motion_plans').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id)
  return { error: error ? explain(error.message) : null }
}

export async function deletePlan(id: string) {
  const { error } = await supabase.from('motion_plans').delete().eq('id', id)
  return { error: error ? explain(error.message) : null }
}

export async function listShots(planId: string) {
  const { data, error } = await supabase.from('motion_shots').select('*').eq('plan_id', planId).order('position', { ascending: true })
  return { shots: (data as MotionShot[]) ?? [], error: error ? explain(error.message) : null }
}

export async function addShot(row: Partial<MotionShot> & { plan_id: string; position: number }) {
  const { data, error } = await supabase.from('motion_shots').insert(row).select().single()
  return { shot: data as MotionShot | null, error: error ? explain(error.message) : null }
}

export async function updateShot(id: string, patch: Partial<MotionShot>) {
  const { error } = await supabase.from('motion_shots').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id)
  return { error: error ? explain(error.message) : null }
}

export async function deleteShot(id: string) {
  const { error } = await supabase.from('motion_shots').delete().eq('id', id)
  return { error: error ? explain(error.message) : null }
}

/** Renumber positions after a move/insert. */
export async function reorderShots(ids: string[]) {
  const results = await Promise.all(ids.map((id, i) => supabase.from('motion_shots').update({ position: i }).eq('id', id)))
  const bad = results.find(r => r.error)
  return { error: bad?.error ? explain(bad.error.message) : null }
}

// ---------- script helpers ----------

/** Voiceover pace used across the motion system (01/09): 2.6 words per second. */
export const estSeconds = (text: string) => {
  const words = text.trim().split(/\s+/).filter(Boolean).length
  return words ? Math.round((words / 2.6) * 10) / 10 : null
}

const HEADING = /^\s*(?:#{1,6}\s+.+|(?:section|part|chapter|scene)\s*\d+[^\n]*|\[(?:section|part|chapter)[^\]]*\]|\d{1,2}[.)]\s+[A-Z].{0,80}|[A-Z0-9][A-Z0-9 ,'’:&?!-]{3,70})\s*$/i
const isHeading = (line: string) => {
  const t = line.trim()
  if (!t || t.length > 90) return false
  if (/^#{1,6}\s/.test(t) || /^(section|part|chapter|scene)\s*\d+/i.test(t) || /^\[(section|part|chapter)/i.test(t)) return true
  // ALL-CAPS short lines count as headings ("THE PRICE TAG"), but not if they end like a sentence.
  return HEADING.test(t) && t === t.toUpperCase() && /[A-Z]/.test(t) && !/[.!]$/.test(t)
}

/**
 * Split a script into sections. Uses headings ("Section 7", "# Title", "[PART 2]", ALL-CAPS lines) when the
 * script has them; otherwise groups paragraphs into ~110-word chunks so each is one shot's worth of VO.
 */
export function splitScript(text: string): { section: string; script_excerpt: string }[] {
  const lines = text.replace(/\r/g, '').split('\n')
  const headingIdx = lines.map((l, i) => isHeading(l) ? i : -1).filter(i => i >= 0)
  const out: { section: string; script_excerpt: string }[] = []
  if (headingIdx.length >= 2) {
    const pre = lines.slice(0, headingIdx[0]).join('\n').trim()
    if (pre) out.push({ section: 'Intro', script_excerpt: pre })
    headingIdx.forEach((h, k) => {
      const body = lines.slice(h + 1, headingIdx[k + 1] ?? lines.length).join('\n').trim()
      const title = lines[h].trim().replace(/^#{1,6}\s+/, '').replace(/^\[|\]$/g, '')
      if (body) out.push({ section: title, script_excerpt: body })
    })
    return out
  }
  const paras = text.replace(/\r/g, '').split(/\n\s*\n/).map(p => p.trim()).filter(Boolean)
  let buf: string[] = [], words = 0
  const flush = () => { if (buf.length) out.push({ section: `Part ${out.length + 1}`, script_excerpt: buf.join('\n\n') }); buf = []; words = 0 }
  for (const p of paras) {
    const w = p.split(/\s+/).length
    if (words && words + w > 140) flush()
    buf.push(p); words += w
  }
  flush()
  return out
}

// ---------- briefs ----------

type ClipWithRef = ReferenceClip & { ref?: MotionReference }

function clipLines(clips: ClipWithRef[]): string[] {
  return clips.flatMap(c => {
    const r = c.ref
    const where = r?.source === 'youtube' && r.youtube_id ? `https://youtu.be/${r.youtube_id}?t=${Math.floor(c.start_s)}` : `Reference Bank upload "${r?.title ?? ''}"`
    return [
      `  - **${c.label}** — ${r?.title ?? 'reference'}${r?.creator ? ` (${r.creator})` : ''}, ${fmtTime(c.start_s)}–${fmtTime(c.end_s)} (${(c.end_s - c.start_s).toFixed(1)} s) · ${where}`,
      ...(c.tags.length ? [`    - Tags: ${c.tags.join(', ')}`] : []),
      ...(c.notes ? [`    - What to take: ${c.notes}`] : []),
      ...(c.audio_notes || c.has_audio ? [`    - Sound: ${c.audio_notes ?? ''}${c.has_audio ? ` (audio sheet: ${c.audio_onsets?.length ?? 0} hits${c.audio_bpm ? `, ~${c.audio_bpm} BPM` : ''})` : ''}`] : []),
    ]
  })
}

/** Markdown hand-off for a Claude session on the Flowstate repo. */
export function buildBrief(plan: MotionPlan, shots: MotionShot[], clipsById: Record<string, ClipWithRef>, opts: { only?: 'approved' | 'all'; origin?: string } = {}): string {
  const picked = shots.filter(s => opts.only === 'all' ? s.status !== 'skip' : s.status === 'approved')
  const total = picked.reduce((a, s) => a + (s.duration_s ?? 0), 0)
  const L = [
    `# Build brief — ${plan.title}`,
    ``,
    `Read \`CLAUDE.md\`, then follow \`motion/style/SKILL.md\` (rules in \`motion/style/\`, reuse moves from \`motion/style/MOVES.md\`).`,
    `Format: ${plan.format === 'short' ? 'Short 1080x1920' : 'Long form 1920x1080'} · Accent: ${plan.accent} · ${picked.length} shot${picked.length === 1 ? '' : 's'} · ~${Math.round(total)} s of VO (est. 2.6 words/s)`,
    ...(plan.script_url ? [`Script: ${plan.script_url}`] : []),
    ...(plan.notes ? [``, `Plan notes: ${plan.notes}`] : []),
    ...audioLines(plan.audio),
    ``,
    `Build each shot below as its own composition, render it, run QA, and save the Shot Cards to \`motion/style/projects/\`. Never invent figures: anything unsourced shows [SOURCE NEEDED].`,
    ...(opts.origin ? [``, `**See the reference clips:** open ${opts.origin}/motion/claude?plan=${plan.id} with Claude in Chrome (signed in). It shows each shot's reference recordings and frame sheets (frame numbers at 30 fps) and has a Built button per shot.`] : []),
  ]
  picked.forEach((s) => {
    const n = shots.indexOf(s) + 1
    const clips = s.clip_ids.map(id => clipsById[id]).filter(Boolean)
    L.push(
      ``, `## Shot ${n} — ${s.section || 'Untitled'}${s.output_name ? ` → \`${s.output_name}\`` : ''}`,
      `Mode: ${s.mode} · Length: ${s.duration_s ? `~${s.duration_s} s` : 'match VO'} · Status: ${s.status}`,
      ``, `**Script (VO):**`, ...s.script_excerpt.split('\n').map(l => `> ${l}`),
      ``, `**Idea:** ${s.idea || '— (come up with one that fits the rules; vary from neighbouring shots)'}`,
      ...(s.shot_card.trim() ? [``, `**Shot card:**`, s.shot_card.trim()] : []),
      ...(clips.length ? [``, `**Reference clips (match the motion, not the artwork):**`, ...clipLines(clips)] : []),
      ...(s.audio_notes ? [``, `**Sound / SFX:** ${s.audio_notes}`] : []),
      ...(s.notes ? [``, `**Notes:** ${s.notes}`] : []),
    )
  })
  return L.join('\n')
}

function audioLines(a?: PlanAudio | null): string[] {
  if (!a) return []
  const m = [a.music_title, a.music_artist && `by ${a.music_artist}`].filter(Boolean).join(' ')
  const out = [
    m && `Music: ${m}${a.bpm ? ` · ${a.bpm} BPM` : ''}${a.mood ? ` · ${a.mood}` : ''}${a.start_at ? ` · start at ${a.start_at}` : ''}${a.music_where ? ` · ${a.music_where}` : ''}${a.link ? ` · ${a.link}` : ''}`,
    a.vo_notes && `Voiceover: ${a.vo_notes}`,
    a.sfx_notes && `Sound effects: ${a.sfx_notes}`,
  ].filter(Boolean) as string[]
  return out.length ? [``, `**Audio** (follow \`motion/style/09-sound-sync.md\`; land settles on beats/hits):`, ...out.map(l => `- ${l}`)] : []
}
